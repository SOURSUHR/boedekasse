/// <reference path="../../pb_data/types.d.ts" />

// MCP-server for bødekassen. Kaldes fra pb_hooks/mcp.pb.js.
//
// Protokol: JSON-RPC 2.0 over "Streamable HTTP" uden sessioner.
// Understøtter initialize, ping, tools/list og tools/call.

const SERVER_INFO = { name: "boedekasse", title: "Bødekassen", version: "1.0.0" }
const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]
const MIN_TOKEN_LENGTH = 32

const INSTRUCTIONS = `Administration af Bødekassen (Køge Håndbold Herresenior).
Beløb er i hele kroner. Spillere kan angives med id (fra list_users), fulde navn,
trøjenummer (fx "#7") eller mobilnummer (8 cifre).
Bødetakster kan angives med kode (fx "Ø01") eller id.
Udtræk fra MobilePay Box (CSV, Excel, PDF eller skærmbillede) importeres med import_mobilepay:
læs transaktionerne ud af udtrækket, kør først med dry_run=true, vis resultatet, og kør
derefter med dry_run=false. Indbetalinger matches på mobilnummer, derefter navn.
Udbetalinger og gebyrer (negative beløb) registreres som udgifter, én udgift pr. transaktion.
Spillere slettes ikke via MCP – brug update_user med active=false for at deaktivere.
Bøder og indbetalinger registreres i den indloggede administrators navn.`

// PocketBase' log-niveauer (slog)
const LEVELS = { debug: -4, info: 0, warn: 4, error: 8 }
const LEVEL_NAMES = { "-4": "debug", 0: "info", 4: "warn", 8: "error" }

// ---------------------------------------------------------------- hjælpere

class ToolError extends Error {}

function fail(msg) {
  throw new ToolError(msg)
}

function str(v) {
  return v === undefined || v === null ? "" : String(v).trim()
}

function intArg(v, name, { min, max, def } = {}) {
  if (v === undefined || v === null || v === "") return def
  const n = Number(v)
  if (!Number.isInteger(n)) fail(`${name} skal være et helt tal.`)
  if (min !== undefined && n < min) fail(`${name} skal være mindst ${min}.`)
  if (max !== undefined && n > max) fail(`${name} må højst være ${max}.`)
  return n
}

function dateArg(v, name) {
  const s = str(v)
  if (!s) return ""
  // Dansk format fra MobilePay: 05.12.2026 14:32 / 5-12-2026 / 05/12/2026
  const dk = /^(\d{1,2})[.\-\/](\d{1,2})[.\-\/](\d{4})(?:[ T,]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?$/.exec(s)
  const d = dk
    ? new Date(+dk[3], +dk[2] - 1, +dk[1], +(dk[4] || 12), +(dk[5] || 0), +(dk[6] || 0))
    : new Date(s)
  if (isNaN(d.getTime())) fail(`${name} er ikke en gyldig dato (brug fx 2026-12-05).`)
  return d.toISOString()
}

// Mobilnummer -> 8 cifre (fjerner +45/0045, mellemrum m.m.). "" hvis ugyldigt.
function normPhone(v) {
  let d = str(v).replace(/\D/g, "")
  if (d.length === 12 && d.indexOf("0045") === 0) d = d.slice(4)
  if (d.length === 10 && d.indexOf("45") === 0) d = d.slice(2)
  return d.length === 8 ? d : ""
}

function normName(v) {
  return str(v).toLowerCase().replace(/\s+/g, " ")
}

// { playerId: "12345678" }
function phoneMap(app) {
  const m = {}
  app.findRecordsByFilter("player_phones", "", "", 0, 0).forEach((r) => (m[r.getString("player")] = r.getString("phone")))
  return m
}

function phoneOf(app, playerId) {
  try {
    return app.findFirstRecordByFilter("player_phones", "player = {:p}", { p: playerId }).getString("phone")
  } catch (_) {
    return ""
  }
}

function userByPhone(app, phone) {
  try {
    const r = app.findFirstRecordByFilter("player_phones", "phone = {:p}", { p: phone })
    return app.findRecordById("users", r.getString("player"))
  } catch (_) {
    return null
  }
}

// Sætter (eller med "" / null fjerner) en spillers mobilnummer.
function setPhone(app, user, value) {
  let existing = null
  try {
    existing = app.findFirstRecordByFilter("player_phones", "player = {:p}", { p: user.id })
  } catch (_) {}
  if (value === null || str(value) === "") {
    if (existing) app.delete(existing)
    return ""
  }
  const phone = normPhone(value)
  if (!phone) fail(`"${str(value)}" er ikke et gyldigt dansk mobilnummer (8 cifre).`)
  const other = userByPhone(app, phone)
  if (other && other.id !== user.id) fail(`Nummeret ${phone} tilhører allerede ${other.getString("name")}.`)
  const r = existing || new Record(app.findCollectionByNameOrId("player_phones"))
  r.set("player", user.id)
  r.set("phone", phone)
  app.save(r)
  return phone
}

// Finder en spiller ud fra id, mobilnummer, trøjenummer ("#7" eller "7") eller navn.
function findUser(app, ref) {
  const s = str(ref)
  if (!s) fail("Spilleren mangler (id, navn, trøjenummer eller mobilnummer).")
  try {
    return app.findRecordById("users", s)
  } catch (_) {}

  const phone = normPhone(s)
  if (phone && /^[+\d\s-]+$/.test(s)) {
    const u = userByPhone(app, phone)
    if (u) return u
    fail(`Ingen spiller har mobilnummeret ${phone}.`)
  }

  const num = /^#?\s*(\d{1,2})$/.exec(s)
  if (num) {
    const hits = app.findRecordsByFilter("users", "number = {:n} && active = true", "", 0, 0, { n: +num[1] })
    if (hits.length === 1) return hits[0]
    if (hits.length > 1) fail(`Flere aktive spillere har nummer ${num[1]}: ${hits.map((u) => u.getString("name")).join(", ")}.`)
    fail(`Ingen aktiv spiller har trøjenummer ${num[1]}.`)
  }

  const all = app.findRecordsByFilter("users", "", "-active,name", 0, 0)
  const n = normName(s)
  const pick = (list, what) => {
    const active = list.filter((u) => u.getBool("active"))
    const use = active.length ? active : list
    if (use.length === 1) return use[0]
    if (use.length > 1) fail(`"${s}" passer på flere spillere (${what}): ${use.map((u) => u.getString("name")).join(", ")}. Brug id.`)
    return null
  }
  return (
    pick(all.filter((u) => normName(u.getString("name")) === n), "navn") ||
    pick(all.filter((u) => normName(u.getString("name")).indexOf(n) >= 0), "del af navn") ||
    fail(`Fandt ingen spiller, der passer på "${s}". Brug list_users.`)
  )
}

function findFineType(app, ref) {
  const s = str(ref)
  if (!s) fail("Bødetaksten mangler.")
  try {
    return app.findFirstRecordByFilter("fine_types", "code = {:c} || id = {:c}", { c: s })
  } catch (_) {}
  try {
    return app.findFirstRecordByFilter("fine_types", "code = {:c}", { c: s.toUpperCase() })
  } catch (_) {
    fail(`Fandt ingen bødetakst med kode eller id "${s}". Brug list_fine_types.`)
  }
}

function userOut(u, phone) {
  return {
    id: u.id,
    name: u.getString("name"),
    email: u.email(),
    role: u.getString("role") || "player",
    active: u.getBool("active"),
    number: u.getInt("number") || null,
    phone: phone || null,
    app: u.getString("app_platform") || null,
    verified: u.verified(),
    invited: !!u.getString("invited"),
    created: u.getString("created"),
  }
}

function sumExpenses(app) {
  const r = arrayOf(new DynamicModel({ s: 0 }))
  app.db().newQuery("SELECT COALESCE(SUM(amount), 0) AS s FROM expenses").all(r)
  return r.length ? r[0].s : 0
}

const EXPENSE_CATEGORIES = ["Øl og mad", "Arrangement", "Udstyr", "Gebyr", "Andet"]

function expenseOut(x) {
  return {
    id: x.id,
    date: x.getString("date"),
    amount_kr: x.getInt("amount"),
    description: x.getString("description"),
    category: x.getString("category") || null,
    paid_to: x.getString("paid_to") || null,
    has_receipt: !!x.getString("receipt"),
  }
}

function fineTypeOut(t) {
  return {
    id: t.id,
    code: t.getString("code"),
    category: t.getString("category"),
    description: t.getString("description"),
    amount: t.getInt("amount"),
    points: t.getInt("points"),
    note: t.getString("note"),
    per_unit: t.getBool("per_unit"),
    unit_label: t.getString("unit_label"),
    auto_monthly: t.getBool("auto_monthly"),
    active: t.getBool("active"),
  }
}

function nameOf(app, cache, id) {
  if (!id) return ""
  if (cache[id] === undefined) {
    try {
      cache[id] = app.findRecordById("users", id).getString("name")
    } catch (_) {
      cache[id] = ""
    }
  }
  return cache[id]
}

function adminCount(app) {
  return app.findRecordsByFilter("users", "role = 'admin'", "", 0, 0).length
}

function mailEnabled(app) {
  return require(`${__hooks}/lib/mail.js`).mailEnabled(app)
}

// ---------------------------------------------------------------- værktøjer

// UTC-tidsstempel fra PocketBase -> dansk tid ("2026-12-05 14:35:13")
function dkTime(utc) {
  const d = new Date(String(utc).replace(" ", "T").replace(/Z?$/, "Z"))
  if (isNaN(d.getTime())) return String(utc)
  const y = d.getUTCFullYear()
  const lastSun = (m) => {
    const t = new Date(Date.UTC(y, m + 1, 0, 1))
    t.setUTCDate(t.getUTCDate() - t.getUTCDay())
    return t.getTime()
  }
  const summer = d.getTime() >= lastSun(2) && d.getTime() < lastSun(9)
  return new Date(d.getTime() + (summer ? 2 : 1) * 3600000).toISOString().replace("T", " ").slice(0, 19)
}

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }

const TOOLS = [
  {
    name: "read_logs",
    title: "Læs logs",
    description:
      "Læser PocketBase-loggen (API-kald, fejl, cron-job, mails m.m.), nyeste først. " +
      "Filtrér på mindste niveau, tidsrum og tekst i beskeden eller data.",
    annotations: READ,
    inputSchema: {
      type: "object",
      properties: {
        level: { type: "string", enum: ["debug", "info", "warn", "error"], description: "Mindste niveau. Standard: info." },
        since_minutes: { type: "integer", minimum: 1, description: "Kun logs fra de seneste N minutter. Standard: 1440 (et døgn)." },
        search: { type: "string", description: "Tekst der skal indgå i beskeden eller data (fx en URL, e-mail eller fejltekst)." },
        limit: { type: "integer", minimum: 1, maximum: 200, description: "Maks. antal linjer. Standard: 50." },
      },
    },
    run(app, a) {
      const level = LEVELS[str(a.level) || "info"]
      if (level === undefined) fail("level skal være debug, info, warn eller error.")
      const minutes = intArg(a.since_minutes, "since_minutes", { min: 1, max: 60 * 24 * 90, def: 1440 })
      const limit = intArg(a.limit, "limit", { min: 1, max: 200, def: 50 })
      const since = new Date(Date.now() - minutes * 60000).toISOString().replace("T", " ")

      const q = app
        .logQuery()
        .andWhere($dbx.exp("level >= {:level}", { level }))
        .andWhere($dbx.exp("created >= {:since}", { since }))
      const search = str(a.search)
      if (search) q.andWhere($dbx.or($dbx.like("message", search), $dbx.like("data", search)))

      const rows = arrayOf(new DynamicModel({ id: "", created: "", level: 0, message: "", data: {} }))
      q.orderBy("created DESC").limit(limit).all(rows)

      return {
        count: rows.length,
        logs: rows.map((r) => ({
          created: r.created,
          level: LEVEL_NAMES[r.level] || String(r.level),
          message: r.message,
          data: r.data,
        })),
      }
    },
  },
  {
    name: "list_activity",
    title: "Aktivitetslog",
    description:
      "Hvem har gjort hvad: alle oprettelser, rettelser og sletninger fra appen og dashboardet " +
      "(bøder, indbetalinger, forslag, reaktioner, kommentarer, profiler, takster m.m.), logins, " +
      "admin-handlinger (invitationer, sæsonafslutning, sæsonbidrag) og skrivende MCP-kald. Nyeste først. " +
      "Med user og include_requests=true kommer også spillerens API-kald fra request-loggen " +
      "(hvilke sider/data der er hentet, også sessionsfornyelser). Tider er dansk tid (tid) og UTC (created).",
    annotations: READ,
    inputSchema: {
      type: "object",
      properties: {
        user: { type: "string", description: "Kun handlinger udført af denne spiller/admin (id, navn, trøjenummer eller mobilnummer)." },
        since_minutes: { type: "integer", minimum: 1, description: "Kun de seneste N minutter. Standard: 10080 (en uge)." },
        source: { type: "string", enum: ["app", "dashboard", "mcp", "system"], description: "Kun fra denne kilde." },
        action: { type: "string", description: "Fx create, update, delete, login, invite, season_close, monthly_fees eller et MCP-værktøj (give_fine)." },
        collection: { type: "string", description: "Fx fines, payments, expenses, fine_suggestions, fine_comments, fine_reactions, users." },
        search: { type: "string", description: "Tekst i beskrivelsen (fx et navn eller en bødekode)." },
        include_details: { type: "boolean", description: "Tag felter/ændringer med for hver linje. Standard: true." },
        include_requests: { type: "boolean", description: "Kræver user: medtag spillerens API-kald fra request-loggen." },
        limit: { type: "integer", minimum: 1, maximum: 500, description: "Maks. antal linjer. Standard: 100." },
      },
    },
    run(app, a) {
      const minutes = intArg(a.since_minutes, "since_minutes", { min: 1, max: 60 * 24 * 730, def: 60 * 24 * 7 })
      const limit = intArg(a.limit, "limit", { min: 1, max: 500, def: 100 })
      const since = new Date(Date.now() - minutes * 60000).toISOString().replace("T", " ")
      const user = str(a.user) ? findUser(app, a.user) : null
      const details = a.include_details !== false

      const parts = ["created >= {:since}"]
      const params = { since }
      if (user) {
        parts.push("actor = {:actor}")
        params.actor = user.id
      }
      for (const k of ["source", "action", "collection"]) {
        if (str(a[k])) {
          parts.push(`${k} = {:${k}}`)
          params[k] = str(a[k])
        }
      }
      if (str(a.search)) {
        parts.push("(summary ~ {:search} || actor_name ~ {:search})")
        params.search = str(a.search)
      }
      const rows = app.findRecordsByFilter("activity_log", parts.join(" && "), "-created", limit, 0, params)
      const out = {
        user: user ? { id: user.id, name: user.getString("name") } : undefined,
        count: rows.length,
        activity: rows.map((r) => {
          const o = {
            tid: dkTime(r.getString("created")),
            created: r.getString("created"),
            who: r.getString("actor_name") || (r.getString("source") === "mcp" ? "MCP_TOKEN" : ""),
            source: r.getString("source"),
            action: r.getString("action"),
            summary: r.getString("summary"),
          }
          if (r.getString("collection")) o.collection = r.getString("collection")
          if (r.getString("record_id")) o.record_id = r.getString("record_id")
          if (details) {
            let v = null
            try {
              v = JSON.parse(r.getString("details") || "null")
            } catch (_) {}
            if (v !== null && !(typeof v === "object" && !Object.keys(v).length)) o.details = v
          }
          return o
        }),
      }

      if (a.include_requests) {
        if (!user) fail("include_requests kræver user.")
        const reqs = arrayOf(new DynamicModel({ created: "", data: "" }))
        app
          .logQuery()
          .andWhere($dbx.exp("created >= {:since}", { since }))
          .andWhere($dbx.exp("json_extract(data, '$.authId') = {:id}", { id: user.id }))
          .orderBy("created DESC")
          .limit(limit)
          .all(reqs)
        out.requests = reqs.map((r) => {
          let d = {}
          try {
            d = JSON.parse(r.data || "{}")
          } catch (_) {}
          return {
            tid: dkTime(r.created),
            method: d.method,
            url: d.url,
            status: d.status,
            userAgent: d.userAgent,
            ip: d.userIP || d.remoteIP,
          }
        })
        out.requests_note =
          "Request-loggen har kun bruger-id fra det tidspunkt, hvor aktivitetsloggen blev slået til, og gemmes i 90 dage."
      }
      return out
    },
  },
  {
    name: "app_status",
    title: "Status",
    description: "Overblik: antal spillere, bøder og indbetalinger, samlet saldo, mailopsætning og seneste fejl i loggen.",
    annotations: READ,
    inputSchema: { type: "object", properties: {} },
    run(app) {
      const s = app.settings()
      const since = new Date(Date.now() - 86400000).toISOString().replace("T", " ")
      const errs = arrayOf(new DynamicModel({ n: 0 }))
      app.logQuery().select("count(*) as n").andWhere($dbx.exp("level >= 8 AND created >= {:since}", { since })).all(errs)
      const balances = app.findRecordsByFilter("balances", "", "", 0, 0)
      let fines = 0
      let paid = 0
      let owed = 0
      let credit = 0
      balances.forEach((b) => {
        fines += b.getInt("fines_total")
        paid += b.getInt("paid_total")
        const bal = b.getInt("balance")
        if (bal > 0) owed += bal
        else credit -= bal
      })
      return {
        players_active: app.countRecords("users", $dbx.hashExp({ active: true })),
        players_total: app.countRecords("users"),
        admins: adminCount(app),
        fines_count: app.countRecords("fines"),
        payments_count: app.countRecords("payments"),
        fines_total_kr: fines,
        paid_total_kr: paid,
        outstanding_kr: owed,
        prepaid_credit_kr: credit,
        expenses_total_kr: sumExpenses(app),
        cash_balance_kr: paid - sumExpenses(app),
        mail: (() => { const m = require(`${__hooks}/lib/mail.js`).mailInfo(app); return { enabled: m.enabled, via: m.via, host: m.host, sender: m.sender, app_url: m.appURL } })(),
        push: {
          enabled: !!($os.getenv("VAPID_PUBLIC_KEY") && $os.getenv("VAPID_PRIVATE_KEY")),
          devices: app.countRecords("push_subscriptions"),
          reminder_enabled: (() => { try { return app.findFirstRecordByFilter("settings", "id != ''").getBool("push_reminder_enabled") } catch (_) { return false } })(),
        },
        errors_last_24h: errs.length ? errs[0].n : 0,
      }
    },
  },
  {
    name: "list_users",
    title: "Vis spillere",
    description: "Viser spillere med rolle, aktiv-status, trøjenummer, mobilnummer og saldo (balance_kr: positiv = skylder, negativ = indbetalt på forskud (udbetales ikke, bruges til kommende bøder), se også credit_kr).",
    annotations: READ,
    inputSchema: {
      type: "object",
      properties: {
        include_inactive: { type: "boolean", description: "Medtag deaktiverede spillere. Standard: false." },
        search: { type: "string", description: "Søg i navn, e-mail eller mobilnummer." },
        without_phone: { type: "boolean", description: "Kun spillere uden mobilnummer." },
      },
    },
    run(app, a) {
      const phones = phoneMap(app)
      const search = normName(a.search)
      const searchPhone = normPhone(a.search) || (/^\d{3,}$/.test(search) ? search : "")
      const users = app
        .findRecordsByFilter("users", a.include_inactive ? "" : "active = true", "name", 0, 0)
        .filter((u) => {
          if (a.without_phone && phones[u.id]) return false
          if (!search) return true
          if (searchPhone && (phones[u.id] || "").indexOf(searchPhone) >= 0) return true
          return normName(u.getString("name")).indexOf(search) >= 0 || u.email().toLowerCase().indexOf(search) >= 0
        })
      const bal = {}
      app.findRecordsByFilter("balances", "", "", 0, 0).forEach((b) => (bal[b.id] = b))
      return {
        count: users.length,
        users: users.map((u) => {
          const b = bal[u.id]
          return Object.assign(userOut(u, phones[u.id]), {
            fines_total_kr: b ? b.getInt("fines_total") : 0,
            paid_total_kr: b ? b.getInt("paid_total") : 0,
            balance_kr: b ? b.getInt("balance") : 0,
            credit_kr: b ? Math.max(0, -b.getInt("balance")) : 0,
            points: b ? b.getInt("points_total") : 0,
          })
        }),
      }
    },
  },
  {
    name: "create_user",
    title: "Opret spiller",
    description:
      "Opretter en spiller (eller administrator). Sender som standard en velkomstmail med link, " +
      "hvor spilleren selv vælger adgangskode (kræver at SMTP er sat op).",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      required: ["email", "name"],
      properties: {
        email: { type: "string", description: "Login-e-mail." },
        name: { type: "string", description: "Fulde navn." },
        role: { type: "string", enum: ["player", "admin"], description: "Standard: player." },
        number: { type: "integer", minimum: 0, maximum: 99, description: "Trøjenummer." },
        phone: { type: "string", description: "Mobilnummer (8 cifre, bruges til at matche MobilePay-indbetalinger)." },
        send_invite: { type: "boolean", description: "Send velkomstmail. Standard: true. Med false oprettes spilleren uden invitation og får ingen mails, før invite_pending eller send_invite sendes." },
      },
    },
    run(app, a, ctx) {
      const email = str(a.email).toLowerCase()
      const name = str(a.name)
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Ugyldig e-mail.")
      if (!name) fail("Navn mangler.")
      const role = str(a.role) || "player"
      if (role !== "player" && role !== "admin") fail("role skal være player eller admin.")
      const number = intArg(a.number, "number", { min: 0, max: 99 })
      const phone = str(a.phone) ? normPhone(a.phone) : ""
      if (str(a.phone) && !phone) fail(`"${str(a.phone)}" er ikke et gyldigt dansk mobilnummer (8 cifre).`)
      if (phone) {
        const other = userByPhone(app, phone)
        if (other) fail(`Nummeret ${phone} tilhører allerede ${other.getString("name")}.`)
      }

      try {
        app.findFirstRecordByFilter("users", "email = {:e}", { e: email })
        fail(`Der findes allerede en bruger med e-mailen ${email}.`)
      } catch (err) {
        if (err instanceof ToolError) throw err
      }

      const u = new Record(app.findCollectionByNameOrId("users"))
      u.setEmail(email)
      u.setPassword($security.randomString(32))
      u.setVerified(true)
      u.set("name", name)
      u.set("role", role)
      u.set("active", true)
      if (number !== undefined) u.set("number", number)
      app.runInTransaction((tx) => {
        tx.save(u)
        if (phone) setPhone(tx, u, phone)
      })

      let invite = "ikke sendt"
      if (a.send_invite !== false) {
        if (!mailEnabled(app)) {
          invite = "ikke sendt: der er ikke sat mail op"
        } else {
          try {
            require(`${__hooks}/lib/mail.js`).sendInvite(app, u, ctx.user ? ctx.user.getString("name") : "")
            invite = "sendt"
          } catch (err) {
            invite = "fejlede: " + String(err)
          }
        }
      }
      return { created: userOut(u, phone), invite }
    },
  },
  {
    name: "update_user",
    title: "Redigér spiller",
    description:
      "Ændrer navn, e-mail, rolle, trøjenummer, mobilnummer eller aktiv-status for en spiller. " +
      "Deaktivér med active=false (spilleren kan så ikke få automatiske bøder, men historikken bevares).",
    annotations: Object.assign({}, WRITE, { idempotentHint: true }),
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "Id, navn, trøjenummer eller mobilnummer." },
        name: { type: "string" },
        email: { type: "string" },
        role: { type: "string", enum: ["player", "admin"] },
        active: { type: "boolean" },
        number: { type: ["integer", "null"], minimum: 0, maximum: 99, description: "null fjerner nummeret." },
        phone: { type: ["string", "null"], description: "Mobilnummer (8 cifre). null eller tom fjerner det." },
      },
    },
    run(app, a) {
      const u = findUser(app, a.id)
      const wasAdmin = u.getString("role") === "admin"
      if (a.name !== undefined) {
        if (!str(a.name)) fail("Navn må ikke være tomt.")
        u.set("name", str(a.name))
      }
      if (a.email !== undefined) {
        const email = str(a.email).toLowerCase()
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Ugyldig e-mail.")
        u.setEmail(email)
      }
      if (a.role !== undefined) {
        if (a.role !== "player" && a.role !== "admin") fail("role skal være player eller admin.")
        u.set("role", a.role)
      }
      if (a.active !== undefined) u.set("active", !!a.active)
      if (a.number !== undefined) u.set("number", a.number === null ? 0 : intArg(a.number, "number", { min: 0, max: 99 }))

      const losesAdmin = wasAdmin && (u.getString("role") !== "admin" || !u.getBool("active"))
      if (losesAdmin && adminCount(app) <= 1) fail("Der skal være mindst én aktiv bødekasse-administrator.")

      let phone = phoneOf(app, u.id)
      app.runInTransaction((tx) => {
        tx.save(u)
        if (a.phone !== undefined) phone = setPhone(tx, u, a.phone)
      })
      return { updated: userOut(u, phone) }
    },
  },
  {
    name: "send_invite",
    title: "Send velkomstmail",
    description: "Sender (igen) velkomstmail med link til at vælge adgangskode. Linket gælder i 3 døgn.",
    annotations: WRITE,
    inputSchema: { type: "object", required: ["id"], properties: { id: { type: "string", description: "Id, navn, trøjenummer eller mobilnummer." } } },
    run(app, a, ctx) {
      const u = findUser(app, a.id)
      if (!mailEnabled(app)) fail("Der er ikke sat mail op (RESEND_API_KEY eller SMTP).")
      require(`${__hooks}/lib/mail.js`).sendInvite(app, u, ctx.user ? ctx.user.getString("name") : "")
      return { sent: true, email: u.email() }
    },
  },
  {
    name: "invite_pending",
    title: "Invitér alle ikke-inviterede",
    description:
      "Sender velkomstmail til alle aktive spillere, der er oprettet uden invitation. Kør først med dry_run=true (standard) for at se, hvem der får mail.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      properties: { dry_run: { type: "boolean", description: "Vis kun hvem der ville få mail. Standard: true." } },
    },
    run(app, a, ctx) {
      // spillere uden rigtig e-mail har en pladsholder på .invalid
      const pending = app.findRecordsByFilter("users", "active = true && invited = '' && email !~ '%.invalid'", "name", 0, 0)
      const list = pending.map((u) => ({ id: u.id, name: u.getString("name"), email: u.email() }))
      if (a.dry_run !== false) return { dry_run: true, count: list.length, players: list }
      if (!mailEnabled(app)) fail("Der er ikke sat mail op (RESEND_API_KEY eller SMTP).")
      const { sendInvite } = require(`${__hooks}/lib/mail.js`)
      const by = ctx.user ? ctx.user.getString("name") : ""
      const sent = []
      const failed = []
      pending.forEach((u, i) => {
        if (i > 0) sleep(600) // Resend tillader få mails i sekundet
        try {
          sendInvite(app, u, by)
          sent.push(u.getString("name"))
        } catch (err) {
          failed.push({ name: u.getString("name"), error: String(err) })
        }
      })
      return { sent: sent.length, failed, players: sent }
    },
  },
  {
    name: "list_expenses",
    title: "Vis udgifter og kassebeholdning",
    description: "Viser bødekassens udgifter (nyeste først) og kassens saldo: alle indbetalinger minus alle udgifter.",
    annotations: READ,
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "Fra og med dato, fx 2026-08-01." },
        limit: { type: "integer", minimum: 1, maximum: 500, description: "Standard: 100." },
      },
    },
    run(app, a) {
      const from = dateArg(a.from, "from").replace("T", " ")
      const limit = intArg(a.limit, "limit", { min: 1, max: 500, def: 100 })
      const list = app.findRecordsByFilter("expenses", from ? "date >= {:from}" : "", "-date,-created", limit, 0, from ? { from } : {})
      const paid = arrayOf(new DynamicModel({ s: 0 }))
      app.db().newQuery("SELECT COALESCE(SUM(amount), 0) AS s FROM payments").all(paid)
      const paidIn = paid.length ? paid[0].s : 0
      const spent = sumExpenses(app)
      return { paid_in_total_kr: paidIn, expenses_total_kr: spent, cash_balance_kr: paidIn - spent, expenses: list.map(expenseOut) }
    },
  },
  {
    name: "add_expense",
    title: "Registrér udgift",
    description: "Registrerer en udgift betalt af bødekassen (fx øl, arrangement, udlæg eller MobilePay-gebyr). Udgifter er synlige for alle spillere.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      required: ["amount", "description"],
      properties: {
        amount: { type: "integer", minimum: 1, description: "Beløb i hele kroner." },
        description: { type: "string", description: "Hvad pengene gik til." },
        category: { type: "string", enum: EXPENSE_CATEGORIES, description: "Standard: Andet." },
        paid_to: { type: "string", description: "Hvem pengene blev udbetalt til (fx en spiller, der har lagt ud)." },
        date: { type: "string", description: "Standard: nu." },
      },
    },
    run(app, a, ctx) {
      const amount = intArg(a.amount, "amount", { min: 1, max: 1000000 })
      if (amount === undefined) fail("amount mangler.")
      const description = str(a.description).slice(0, 200)
      if (!description) fail("description mangler.")
      const category = str(a.category) || "Andet"
      if (EXPENSE_CATEGORIES.indexOf(category) < 0) fail(`category skal være en af: ${EXPENSE_CATEGORIES.join(", ")}.`)
      const r = new Record(app.findCollectionByNameOrId("expenses"))
      r.set("amount", amount)
      r.set("description", description)
      r.set("category", category)
      r.set("paid_to", str(a.paid_to).slice(0, 100))
      r.set("date", dateArg(a.date, "date") || new Date().toISOString())
      if (ctx.user) r.set("registered_by", ctx.user.id)
      app.save(r)
      return { created: expenseOut(r), expenses_total_kr: sumExpenses(app) }
    },
  },
  {
    name: "delete_expense",
    title: "Slet udgift",
    description: "Sletter en fejlregistreret udgift.",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    inputSchema: { type: "object", required: ["id"], properties: { id: { type: "string", description: "Udgiftens id (fra list_expenses)." } } },
    run(app, a) {
      const r = app.findRecordById("expenses", str(a.id))
      const out = expenseOut(r)
      app.delete(r)
      return { deleted: out }
    },
  },
  {
    name: "list_fine_types",
    title: "Vis bødetakster",
    description: "Viser bødetaksterne (kode, beløb, point, om de ganges med antal).",
    annotations: READ,
    inputSchema: {
      type: "object",
      properties: { include_inactive: { type: "boolean", description: "Medtag inaktive takster." } },
    },
    run(app, a) {
      const types = app.findRecordsByFilter("fine_types", a.include_inactive ? "" : "active = true", "sort,code", 0, 0)
      return { count: types.length, fine_types: types.map(fineTypeOut) }
    },
  },
  {
    name: "list_fines",
    title: "Vis bøder",
    description: "Viser givne bøder, nyeste først. Kan filtreres på spiller og periode.",
    annotations: READ,
    inputSchema: {
      type: "object",
      properties: {
        player_id: { type: "string", description: "Id, navn, trøjenummer eller mobilnummer." },
        from: { type: "string", description: "Fra og med dato, fx 2026-08-01." },
        to: { type: "string", description: "Til (ikke med) dato." },
        limit: { type: "integer", minimum: 1, maximum: 500, description: "Standard: 50." },
      },
    },
    run(app, a) {
      const parts = []
      const params = {}
      if (str(a.player_id)) {
        parts.push("player = {:p}")
        params.p = findUser(app, a.player_id).id
      }
      if (str(a.from)) {
        parts.push("date >= {:from}")
        params.from = dateArg(a.from, "from").replace("T", " ")
      }
      if (str(a.to)) {
        parts.push("date < {:to}")
        params.to = dateArg(a.to, "to").replace("T", " ")
      }
      const limit = intArg(a.limit, "limit", { min: 1, max: 500, def: 50 })
      const fines = app.findRecordsByFilter("fines", parts.join(" && "), "-date,-created", limit, 0, params)
      const names = {}
      const types = {}
      app.findRecordsByFilter("fine_types", "", "", 0, 0).forEach((t) => (types[t.id] = t))
      return {
        count: fines.length,
        fines: fines.map((f) => {
          const t = types[f.getString("fine_type")]
          return {
            id: f.id,
            date: f.getString("date"),
            player_id: f.getString("player"),
            player: nameOf(app, names, f.getString("player")),
            code: t ? t.getString("code") : "",
            description: t ? t.getString("description") : "",
            quantity: f.getInt("quantity"),
            amount_kr: f.getInt("amount"),
            points: f.getInt("points"),
            comment: f.getString("comment"),
            issued_by: nameOf(app, names, f.getString("issued_by")),
          }
        }),
      }
    },
  },
  {
    name: "give_fine",
    title: "Giv bøde",
    description:
      "Giver en bøde til en eller flere spillere. Beløb og point beregnes ud fra taksten " +
      "(ganges med quantity for takster pr. gang/udvisning/påbegyndt 5 min).",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      required: ["player_ids", "fine_type"],
      properties: {
        player_ids: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          description: "Spillerne: id, fulde navn, trøjenummer (fx \"#7\") eller mobilnummer.",
        },
        fine_type: { type: "string", description: "Kode (fx Ø01) eller id." },
        quantity: { type: "integer", minimum: 1, description: "Antal. Standard: 1." },
        comment: { type: "string" },
        date: { type: "string", description: "Dato for forseelsen. Standard: nu." },
      },
    },
    run(app, a, ctx) {
      const ids = Array.isArray(a.player_ids) ? a.player_ids : [a.player_ids]
      if (!ids.length || !str(ids[0])) fail("player_ids mangler.")
      if (ids.length > 50) fail("Højst 50 spillere ad gangen.")
      const type = findFineType(app, a.fine_type)
      const qty = intArg(a.quantity, "quantity", { min: 1, max: 100, def: 1 })
      const date = dateArg(a.date, "date") || new Date().toISOString()
      const comment = str(a.comment).slice(0, 500)
      const players = ids.map((id) => findUser(app, id))
      const seen = {}
      players.forEach((p) => {
        if (seen[p.id]) fail(`${p.getString("name")} er angivet flere gange.`)
        seen[p.id] = true
      })

      const out = []
      app.runInTransaction((tx) => {
        const col = tx.findCollectionByNameOrId("fines")
        players.forEach((p) => {
          const f = new Record(col)
          f.set("player", p.id)
          f.set("fine_type", type.id)
          f.set("quantity", qty)
          f.set("date", date)
          f.set("comment", comment)
          if (ctx.user) f.set("issued_by", ctx.user.id)
          tx.save(f)
          out.push({ id: f.id, player: p.getString("name"), amount_kr: f.getInt("amount"), points: f.getInt("points") })
        })
      })
      return { fine_type: type.getString("code") + " " + type.getString("description"), created: out }
    },
  },
  {
    name: "register_payment",
    title: "Registrér indbetaling",
    description: "Registrerer en indbetaling fra en spiller.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      required: ["player_id", "amount"],
      properties: {
        player_id: { type: "string", description: "Id, navn, trøjenummer eller mobilnummer." },
        amount: { type: "integer", minimum: 1, description: "Beløb i hele kroner." },
        method: { type: "string", enum: ["MobilePay", "Kontant", "Bankoverførsel", "Andet"], description: "Standard: MobilePay." },
        note: { type: "string" },
        date: { type: "string", description: "Standard: nu." },
      },
    },
    run(app, a, ctx) {
      const p = findUser(app, a.player_id)
      const amount = intArg(a.amount, "amount", { min: 1, max: 100000 })
      if (amount === undefined) fail("amount mangler.")
      const method = str(a.method) || "MobilePay"
      if (["MobilePay", "Kontant", "Bankoverførsel", "Andet"].indexOf(method) < 0) fail("Ugyldig betalingsmetode.")
      const r = new Record(app.findCollectionByNameOrId("payments"))
      r.set("player", p.id)
      r.set("amount", amount)
      r.set("method", method)
      r.set("note", str(a.note).slice(0, 500))
      r.set("date", dateArg(a.date, "date") || new Date().toISOString())
      if (ctx.user) r.set("registered_by", ctx.user.id)
      app.save(r)
      const b = app.findRecordById("balances", p.id)
      const nb = b.getInt("balance")
      return { id: r.id, player: p.getString("name"), amount_kr: amount, method, new_balance_kr: nb, credit_kr: Math.max(0, -nb) }
    },
  },  {
    name: "import_mobilepay",
    title: "Importér MobilePay Box-udtræk",
    description:
      "Registrerer indbetalinger og udgifter fra et udtræk af holdets MobilePay Box. Læs transaktionerne ud af udtrækket " +
      "(CSV, Excel, PDF eller skærmbillede) og send dem her. Hver transaktion matches til en spiller: " +
      "angivet player → mobilnummer → navn → spillerens fulde navn i beskeden. " +
      "Kør altid først med dry_run=true (standard) og vis resultatet; kør så med dry_run=false. " +
      "Samme transaktion registreres aldrig to gange, og indbetalinger der ligner en allerede manuelt " +
      "registreret indbetaling (samme spiller, beløb og dag) springes over, medmindre force=true. " +
      "Når en betaling matches på navn, gemmes betalerens mobilnummer på spilleren, så næste import matcher på nummer. " +
      "Udbetalinger og gebyrer (negative beløb, eller type=\"udgift\") registreres 1:1 som udgifter i kassen – " +
      "én udgift pr. transaktion, aldrig lagt sammen. Send dem med negativt beløb; teksten fra udtrækket bruges som beskrivelse. " +
      "En udgift der ligner en allerede manuelt registreret udgift (samme beløb og dag) springes over, medmindre force=true.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      required: ["transactions"],
      properties: {
        transactions: {
          type: "array",
          minItems: 1,
          maxItems: 500,
          items: {
            type: "object",
            required: ["amount"],
            properties: {
              id: { type: "string", description: "Transaktions-id fra udtrækket, hvis der er et." },
              date: { type: "string", description: "Tidspunkt, fx 2026-12-05T14:32 eller 05.12.2026 14:32." },
              amount: {
                type: ["number", "string"],
                description: "Beløb i kr. (fx 150 eller \"150,00\"). Negativt beløb (fx -45) = udbetaling/gebyr, registreres som udgift.",
              },
              type: {
                type: "string",
                enum: ["indbetaling", "udgift"],
                description: "Tving typen. Standard: udgift hvis beløbet er negativt, ellers indbetaling.",
              },
              description: { type: "string", description: "Kun udgifter: beskrivelse. Standard: beskeden/teksten fra udtrækket." },
              category: {
                type: "string",
                enum: EXPENSE_CATEGORIES,
                description: "Kun udgifter. Standard: gættes ud fra teksten (Gebyr, Øl og mad), ellers Andet.",
              },
              name: { type: "string", description: "Betalerens navn (for udgifter: modtageren)." },
              phone: { type: "string", description: "Betalerens mobilnummer." },
              message: { type: "string", description: "Besked fra betaleren." },
              player: { type: "string", description: "Tving match til denne spiller (id, navn, trøjenummer eller mobilnummer)." },
              force: { type: "boolean", description: "Registrér selv om den ligner en allerede registreret indbetaling." },
            },
          },
        },
        dry_run: { type: "boolean", description: "Vis kun hvad der ville ske. Standard: true." },
        save_phones: { type: "boolean", description: "Gem betalerens mobilnummer på spilleren ved match på navn. Standard: true." },
      },
    },
    run(app, a, ctx) {
      const list = Array.isArray(a.transactions) ? a.transactions : []
      if (!list.length) fail("transactions mangler.")
      if (list.length > 500) fail("Højst 500 transaktioner ad gangen.")
      const dryRun = a.dry_run !== false
      const savePhones = a.save_phones !== false

      const users = app.findRecordsByFilter("users", "", "-active,name", 0, 0)
      const byId = {}
      users.forEach((u) => (byId[u.id] = u))
      const phones = phoneMap(app)
      const playerByPhone = {}
      Object.keys(phones).forEach((pid) => (playerByPhone[phones[pid]] = pid))

      const uniqueActive = (list) => {
        const act = list.filter((u) => u.getBool("active"))
        const use = act.length ? act : list
        return use.length === 1 ? use[0] : use.length > 1 ? use : null
      }

      const parseAmount = (v) => {
        if (typeof v === "number") return v
        let t = str(v).replace(/kr\.?|dkk|\s/gi, "")
        if (t.indexOf(",") >= 0) t = t.replace(/\./g, "").replace(",", ".")
        const n = Number(t)
        return isNaN(n) ? null : n
      }

      const usedManual = {}
      const seenKeys = {}
      const rows = []

      list.forEach((t, i) => {
        t = t || {}
        const row = { line: i + 1, name: str(t.name), phone: normPhone(t.phone) || str(t.phone) || null, message: str(t.message) }
        rows.push(row)
        try {
          const amt = parseAmount(t.amount)
          if (amt === null) fail(`Ugyldigt beløb "${str(t.amount)}".`)
          const kind = str(t.type).toLowerCase()
          if (kind && kind !== "indbetaling" && kind !== "udgift") fail(`Ugyldig type "${str(t.type)}" (indbetaling eller udgift).`)
          row.amount_kr = Math.round(Math.abs(amt))
          if (row.amount_kr === 0) {
            row.status = "springes over"
            row.reason = "Beløbet er 0."
            return
          }
          if (row.amount_kr !== Math.abs(amt)) row.note = `Afrundet fra ${Math.abs(amt)} kr.`
          row.date = dateArg(t.date, "date") || new Date().toISOString()
          row.type = kind || (amt < 0 ? "udgift" : "indbetaling")

          if (row.type === "udgift") {
            const text = [str(t.description), row.message, row.name].join(" ")
            row.description = (str(t.description) || row.message || (row.name ? `MobilePay til ${row.name}` : "MobilePay-udbetaling")).slice(0, 200)
            row.category =
              str(t.category) ||
              (/gebyr|fee/i.test(text) ? "Gebyr" : /(^|[^a-zæøå])øl|bajer|mad|pizza|netto|føtex|rema|bilka|lidl|meny|kiosk/i.test(text) ? "Øl og mad" : "Andet")
            if (EXPENSE_CATEGORIES.indexOf(row.category) < 0) fail(`category skal være en af: ${EXPENSE_CATEGORIES.join(", ")}.`)
            const key =
              "mp:" +
              (str(t.id) ||
                ["ud", row.date.slice(0, 16), row.amount_kr, normPhone(t.phone) || normName(row.name) || normName(row.description)].join("|"))
            row.external_id = key
            if (seenKeys[key]) {
              row.status = "dublet"
              row.reason = `Samme transaktion som linje ${seenKeys[key]}.`
              return
            }
            seenKeys[key] = row.line
            try {
              app.findFirstRecordByFilter("expenses", "external_id = {:k}", { k: key })
              row.status = "allerede importeret"
              return
            } catch (_) {}
            if (!t.force) {
              const day = row.date.slice(0, 10)
              const manual = app
                .findRecordsByFilter(
                  "expenses",
                  "amount = {:a} && external_id = '' && date >= {:d1} && date < {:d2}",
                  "date",
                  0,
                  0,
                  { a: row.amount_kr, d1: day + " 00:00:00", d2: day + " 23:59:59.999" },
                )
                .filter((r) => !usedManual[r.id])
              if (manual.length) {
                usedManual[manual[0].id] = true
                row.status = "muligvis allerede registreret"
                row.reason = `Der er allerede en udgift på ${row.amount_kr} kr. samme dag ("${manual[0].getString("description")}", registreret manuelt). Brug force=true hvis det er en ny udgift.`
                return
              }
            }
            row.status = dryRun ? "vil blive registreret" : "registreret"
            return
          }

          // 1) tvunget spiller, 2) mobilnummer, 3) navn, 4) navn i beskeden
          let player = null
          if (str(t.player)) {
            player = findUser(app, t.player)
            row.matched_by = "player"
          }
          const phone = normPhone(t.phone)
          if (!player && phone && playerByPhone[phone]) {
            player = byId[playerByPhone[phone]]
            row.matched_by = "mobilnummer"
          }
          if (!player && row.name) {
            const n = normName(row.name)
            const hit = uniqueActive(users.filter((u) => normName(u.getString("name")) === n))
            if (Array.isArray(hit)) fail(`Navnet passer på flere spillere: ${hit.map((u) => u.getString("name")).join(", ")}. Angiv player.`)
            if (hit) {
              player = hit
              row.matched_by = "navn"
            }
          }
          if (!player && row.message) {
            const m = normName(row.message)
            const hit = uniqueActive(users.filter((u) => {
              const n = normName(u.getString("name"))
              return n.length >= 5 && m.indexOf(n) >= 0
            }))
            if (Array.isArray(hit)) fail(`Beskeden nævner flere spillere: ${hit.map((u) => u.getString("name")).join(", ")}. Angiv player.`)
            if (hit) {
              player = hit
              row.matched_by = "besked"
            }
          }
          if (!player) {
            row.status = "ukendt betaler"
            row.reason = "Ingen spiller matcher nummer eller navn. Angiv player for denne linje (og evt. mobilnummer med update_user)."
            return
          }
          row.player_id = player.id
          row.player = player.getString("name")

          // Dubletter: samme transaktion importeret før / to gange i udtrækket
          const key =
            "mp:" +
            (str(t.id) || [row.date.slice(0, 16), row.amount_kr, phone || normName(row.name) || player.id].join("|"))
          row.external_id = key
          if (seenKeys[key]) {
            row.status = "dublet"
            row.reason = `Samme transaktion som linje ${seenKeys[key]}.`
            return
          }
          seenKeys[key] = row.line
          try {
            app.findFirstRecordByFilter("payments", "external_id = {:k}", { k: key })
            row.status = "allerede importeret"
            return
          } catch (_) {}

          // Ligner en manuelt registreret indbetaling (samme spiller, beløb og dag)?
          if (!t.force) {
            const day = row.date.slice(0, 10)
            const manual = app
              .findRecordsByFilter(
                "payments",
                "player = {:p} && amount = {:a} && external_id = '' && date >= {:d1} && date < {:d2}",
                "date",
                0,
                0,
                { p: player.id, a: row.amount_kr, d1: day + " 00:00:00", d2: day + " 23:59:59.999" },
              )
              .filter((r) => !usedManual[r.id])
            if (manual.length) {
              usedManual[manual[0].id] = true
              row.status = "muligvis allerede registreret"
              row.reason = `${player.getString("name")} har allerede en indbetaling på ${row.amount_kr} kr. samme dag (registreret manuelt). Brug force=true hvis det er en ny betaling.`
              return
            }
          }

          if (phone && !phones[player.id] && !playerByPhone[phone] && savePhones) {
            row.save_phone = phone
            phones[player.id] = phone
            playerByPhone[phone] = player.id
          }
          row.status = dryRun ? "vil blive registreret" : "registreret"
        } catch (err) {
          if (!(err instanceof ToolError)) throw err
          row.status = "fejl"
          row.reason = err.message
        }
      })

      const willCreate = rows.filter((r) => r.status === "registreret" || r.status === "vil blive registreret")
      const toCreate = willCreate.filter((r) => r.type !== "udgift")
      const toExpense = willCreate.filter((r) => r.type === "udgift")
      if (!dryRun && willCreate.length) {
        app.runInTransaction((tx) => {
          const ecol = tx.findCollectionByNameOrId("expenses")
          toExpense.forEach((r) => {
            const x = new Record(ecol)
            x.set("amount", r.amount_kr)
            x.set("description", r.description)
            x.set("category", r.category)
            x.set("paid_to", r.name.slice(0, 100))
            x.set("date", r.date)
            x.set("external_id", r.external_id)
            if (ctx.user) x.set("registered_by", ctx.user.id)
            tx.save(x)
            r.expense_id = x.id
          })
          const col = tx.findCollectionByNameOrId("payments")
          toCreate.forEach((r) => {
            const p = new Record(col)
            p.set("player", r.player_id)
            p.set("amount", r.amount_kr)
            p.set("method", "MobilePay")
            p.set("date", r.date)
            p.set("external_id", r.external_id)
            const note = ["MobilePay Box", r.name, r.message].filter((x) => x).join(" – ")
            p.set("note", note.slice(0, 500))
            if (ctx.user) p.set("registered_by", ctx.user.id)
            tx.save(p)
            r.payment_id = p.id
            if (r.save_phone) setPhone(tx, byId[r.player_id], r.save_phone)
          })
        })
      }

      const count = (s) => rows.filter((r) => r.status === s).length
      const total = toCreate.reduce((sum, r) => sum + r.amount_kr, 0)
      return {
        dry_run: dryRun,
        summary: {
          transactions: rows.length,
          [dryRun ? "will_register" : "registered"]: toCreate.length,
          [dryRun ? "will_register_kr" : "registered_kr"]: total,
          [dryRun ? "will_register_expenses" : "registered_expenses"]: toExpense.length,
          [dryRun ? "will_register_expenses_kr" : "registered_expenses_kr"]: toExpense.reduce((sum, r) => sum + r.amount_kr, 0),
          already_imported: count("allerede importeret"),
          possibly_registered_manually: count("muligvis allerede registreret"),
          unknown_payer: count("ukendt betaler"),
          skipped: count("springes over") + count("dublet"),
          errors: count("fejl"),
          phones_saved: toCreate.filter((r) => r.save_phone).length,
        },
        rows: rows.map((r) => {
          const o = Object.assign({}, r)
          delete o.external_id
          return o
        }),
      }
    },
  },
  {
    name: "import_fines",
    title: "Importér historiske bøder",
    description:
      "Importerer gamle bøder (fx fra det tidligere regneark) med deres oprindelige dato. " +
      "Beløb og point beregnes ud fra taksten. Der sendes INGEN mail eller push til spillerne. " +
      "Bøder der allerede findes (samme spiller, takst og dag) springes over, så importen kan køres igen. " +
      "Kør altid først med dry_run=true (standard) og vis resultatet; kør så med dry_run=false.",
    annotations: WRITE,
    inputSchema: {
      type: "object",
      required: ["fines"],
      properties: {
        fines: {
          type: "array",
          minItems: 1,
          maxItems: 500,
          items: {
            type: "object",
            required: ["player", "fine_type", "date"],
            properties: {
              player: { type: "string", description: "Id, fulde navn, trøjenummer eller mobilnummer." },
              fine_type: { type: "string", description: "Kode (fx Ø01) eller id." },
              date: { type: "string", description: "Dato, fx 2026-08-11." },
              quantity: { type: "integer", minimum: 1, description: "Standard: 1." },
              comment: { type: "string" },
            },
          },
        },
        dry_run: { type: "boolean", description: "Vis kun hvad der ville ske. Standard: true." },
      },
    },
    run(app, a, ctx) {
      const list = Array.isArray(a.fines) ? a.fines : []
      if (!list.length) fail("fines mangler.")
      if (list.length > 500) fail("Højst 500 bøder ad gangen.")
      const dryRun = a.dry_run !== false
      const users = {}
      const types = {}
      const errors = []
      const rows = []
      list.forEach((f, i) => {
        try {
          const pRef = str(f.player)
          const p = users[pRef] || (users[pRef] = findUser(app, pRef))
          const tRef = str(f.fine_type)
          const t = types[tRef] || (types[tRef] = findFineType(app, tRef))
          let d = str(f.date)
          if (/^\d{4}-\d{2}-\d{2}$/.test(d)) d += "T12:00:00Z"
          const date = dateArg(d, `fines[${i}].date`)
          if (!date) fail(`fines[${i}].date mangler.`)
          let qty = intArg(f.quantity, `fines[${i}].quantity`, { min: 1, max: 100, def: 1 })
          if (!t.getBool("per_unit")) qty = 1
          rows.push({ i, p, t, date, day: date.slice(0, 10), qty, comment: str(f.comment).slice(0, 500) })
        } catch (err) {
          errors.push({ row: i, error: String((err && err.message) || err) })
        }
      })
      if (errors.length) return { dry_run: true, errors, note: "Ret fejlene og prøv igen. Intet er importeret." }

      // Hvor mange findes allerede pr. (spiller, takst, dag, antal)?
      const existing = {}
      const out = []
      rows.forEach((r) => {
        const key = `${r.p.id}|${r.t.id}|${r.day}|${r.qty}`
        if (existing[key] === undefined) {
          const recs = app.findRecordsByFilter(
            "fines",
            "player = {:p} && fine_type = {:t} && quantity = {:q} && date >= {:a} && date <= {:b}",
            "",
            0,
            0,
            { p: r.p.id, t: r.t.id, q: r.qty, a: r.day + " 00:00:00.000Z", b: r.day + " 23:59:59.999Z" },
          )
          existing[key] = recs.length
        }
        const skip = existing[key] > 0
        if (skip) existing[key]--
        out.push({
          r,
          status: skip ? "findes allerede" : "importeres",
          player: r.p.getString("name"),
          code: r.t.getString("code"),
          date: r.day,
          quantity: r.qty,
          amount_kr: r.t.getInt("amount") * r.qty,
          points: r.t.getInt("points") * r.qty,
        })
      })

      const todo = out.filter((o) => o.status === "importeres")
      if (!dryRun) {
        app.runInTransaction((tx) => {
          const col = tx.findCollectionByNameOrId("fines")
          todo.forEach((o) => {
            const f = new Record(col)
            f.set("player", o.r.p.id)
            f.set("fine_type", o.r.t.id)
            f.set("quantity", o.r.qty)
            f.set("date", o.r.date)
            f.set("comment", o.r.comment)
            f.set("imported", true)
            if (ctx.user) f.set("issued_by", ctx.user.id)
            tx.save(f)
            o.id = f.id
          })
        })
      }

      const perPlayer = {}
      todo.forEach((o) => {
        const s = perPlayer[o.player] || (perPlayer[o.player] = { player: o.player, fines: 0, amount_kr: 0, points: 0 })
        s.fines++
        s.amount_kr += o.amount_kr
        s.points += o.points
      })
      return {
        dry_run: dryRun,
        imported: dryRun ? 0 : todo.length,
        to_import: todo.length,
        skipped_existing: out.length - todo.length,
        amount_kr: todo.reduce((n, o) => n + o.amount_kr, 0),
        per_player: Object.values(perPlayer).sort((x, y) => y.amount_kr - x.amount_kr),
        skipped: out.filter((o) => o.status !== "importeres").map((o) => ({ player: o.player, code: o.code, date: o.date })),
      }
    },
  },
]

const TOOLS_BY_NAME = {}
TOOLS.forEach((t) => (TOOLS_BY_NAME[t.name] = t))

// ---------------------------------------------------------------- JSON-RPC

function actor(ctx) {
  return ctx.user ? `${ctx.user.getString("name")} (${ctx.user.id})` : "MCP_TOKEN"
}

function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result }
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id: id === undefined ? null : id, error: { code, message } }
}

// Kort uddrag af argumenterne til aktivitetsloggens beskrivelse
function mcpSummary(args) {
  const bits = []
  for (const k of ["user", "player", "name", "fine_type", "amount", "description"]) {
    if (args[k] !== undefined && args[k] !== null && typeof args[k] !== "object") bits.push(`${k}=${String(args[k]).slice(0, 60)}`)
  }
  if (args.player_ids) bits.push(`spillere=${[].concat(args.player_ids).join(", ").slice(0, 120)}`)
  if (Array.isArray(args.transactions)) bits.push(`${args.transactions.length} transaktioner`)
  if (Array.isArray(args.fines)) bits.push(`${args.fines.length} bøder`)
  if (args.dry_run) bits.push("dry_run")
  return bits.length ? ` (${bits.join(", ")})` : ""
}

function callTool(ctx, params) {
  const app = ctx.app
  const name = str(params && params.name)
  const tool = TOOLS_BY_NAME[name]
  if (!tool) return { error: [-32602, `Ukendt værktøj: ${name}`] }
  const args = (params && params.arguments) || {}
  const write = !tool.annotations.readOnlyHint

  try {
    const result = tool.run(app, args, ctx)
    if (write) {
      app.logger().info("MCP: " + name, "tool", name, "by", actor(ctx), "args", JSON.stringify(args))
      require(`${__hooks}/lib/activity.js`).log(app, {
        actor: ctx.user ? ctx.user.id : "",
        actorName: ctx.user ? ctx.user.getString("name") : "MCP_TOKEN",
        source: "mcp",
        action: name,
        summary: `MCP: ${tool.title}` + mcpSummary(args),
        details: { args, result },
      })
    }
    return {
      result: {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
        isError: false,
      },
    }
  } catch (err) {
    const msg = err instanceof ToolError ? err.message : "Fejl: " + String((err && err.message) || err)
    if (write) app.logger().warn("MCP: " + name + " fejlede", "tool", name, "by", actor(ctx), "error", msg)
    return { result: { content: [{ type: "text", text: msg }], isError: true } }
  }
}

function dispatch(ctx, msg) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return rpcError(msg && msg.id, -32600, "Ugyldig JSON-RPC-besked.")
  }
  const isNotification = msg.id === undefined || msg.id === null
  if (isNotification) return null

  switch (msg.method) {
    case "initialize": {
      const asked = msg.params && msg.params.protocolVersion
      return rpcResult(msg.id, {
        protocolVersion: PROTOCOL_VERSIONS.indexOf(asked) >= 0 ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      })
    }
    case "ping":
      return rpcResult(msg.id, {})
    case "tools/list":
      return rpcResult(msg.id, {
        tools: TOOLS.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: Object.assign({ title: t.title }, t.annotations),
        })),
      })
    case "tools/call": {
      const r = callTool(ctx, msg.params)
      return r.error ? rpcError(msg.id, r.error[0], r.error[1]) : rpcResult(msg.id, r.result)
    }
    default:
      return rpcError(msg.id, -32601, `Metoden understøttes ikke: ${msg.method}`)
  }
}

// ---------------------------------------------------------------- HTTP

// Returnerer { user } (OAuth), { user: null } (fast token), false (afvist) eller null (slået fra)
function authorize(e, oauth) {
  const staticToken = ($os.getenv("MCP_TOKEN") || "").trim()
  const staticOn = staticToken.length >= MIN_TOKEN_LENGTH
  if (!staticOn && !oauth.enabled()) return null

  const header = e.request.header.get("Authorization") || ""
  const m = /^Bearer\s+(.+)$/i.exec(header)
  if (!m) return false
  const token = m[1].trim()
  if (staticOn && $security.equal(token, staticToken)) return { user: null }
  const user = oauth.userForAccessToken(e.app, token)
  return user ? { user } : false
}

function handle(e) {
  const oauth = require(`${__hooks}/lib/oauth.js`)
  const auth = authorize(e, oauth)
  if (auth === null) return e.json(404, { error: "MCP er ikke slået til (sæt MCP_ENABLED=true eller MCP_TOKEN)." })
  if (!auth) {
    e.response
      .header()
      .set("WWW-Authenticate", oauth.enabled() ? oauth.wwwAuthenticate(e.app) : 'Bearer realm="boedekasse-mcp"')
    return e.json(401, { error: "Ugyldig, udløbet eller manglende token." })
  }

  let msg
  try {
    msg = JSON.parse(toString(e.request.body, 1 << 20))
  } catch (_) {
    return e.json(400, rpcError(null, -32700, "Kunne ikke læse JSON."))
  }
  if (Array.isArray(msg)) return e.json(400, rpcError(null, -32600, "Batch-kald understøttes ikke."))

  const res = dispatch({ app: e.app, user: auth.user }, msg)
  if (res === null) return e.noContent(202)
  return e.json(200, res)
}

module.exports = { handle }
