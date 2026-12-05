/// <reference path="../../pb_data/types.d.ts" />

// MCP-server for bødekassen. Kaldes fra pb_hooks/mcp.pb.js.
//
// Protokol: JSON-RPC 2.0 over "Streamable HTTP" uden sessioner.
// Understøtter initialize, ping, tools/list og tools/call.

const SERVER_INFO = { name: "boedekasse", title: "Bødekassen", version: "1.0.0" }
const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]
const MIN_TOKEN_LENGTH = 32

const INSTRUCTIONS = `Administration af Bødekassen (Køge Håndbold Herresenior).
Beløb er i hele kroner. Spillere identificeres med deres id (fra list_users).
Bødetakster kan angives med kode (fx "Ø01") eller id.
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
  const d = new Date(s)
  if (isNaN(d.getTime())) fail(`${name} er ikke en gyldig dato (brug fx 2026-12-05).`)
  return d.toISOString()
}

function findUser(app, id) {
  const s = str(id)
  if (!s) fail("Spillerens id mangler.")
  try {
    return app.findRecordById("users", s)
  } catch (_) {
    fail(`Fandt ingen spiller med id "${s}".`)
  }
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

function userOut(u) {
  return {
    id: u.id,
    name: u.getString("name"),
    email: u.email(),
    role: u.getString("role") || "player",
    active: u.getBool("active"),
    number: u.getInt("number") || null,
    verified: u.verified(),
    created: u.getString("created"),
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
      balances.forEach((b) => {
        fines += b.getInt("fines_total")
        paid += b.getInt("paid_total")
      })
      return {
        players_active: app.countRecords("users", $dbx.hashExp({ active: true })),
        players_total: app.countRecords("users"),
        admins: adminCount(app),
        fines_count: app.countRecords("fines"),
        payments_count: app.countRecords("payments"),
        fines_total_kr: fines,
        paid_total_kr: paid,
        outstanding_kr: fines - paid,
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
    description: "Viser spillere med rolle, aktiv-status, trøjenummer og saldo (skyldigt beløb).",
    annotations: READ,
    inputSchema: {
      type: "object",
      properties: {
        include_inactive: { type: "boolean", description: "Medtag deaktiverede spillere. Standard: false." },
        search: { type: "string", description: "Søg i navn eller e-mail." },
      },
    },
    run(app, a) {
      const parts = []
      const params = {}
      if (!a.include_inactive) parts.push("active = true")
      const search = str(a.search)
      if (search) {
        parts.push("(name ~ {:s} || email ~ {:s})")
        params.s = search
      }
      const users = app.findRecordsByFilter("users", parts.join(" && "), "name", 0, 0, params)
      const bal = {}
      app.findRecordsByFilter("balances", "", "", 0, 0).forEach((b) => (bal[b.id] = b))
      return {
        count: users.length,
        users: users.map((u) => {
          const b = bal[u.id]
          return Object.assign(userOut(u), {
            fines_total_kr: b ? b.getInt("fines_total") : 0,
            paid_total_kr: b ? b.getInt("paid_total") : 0,
            balance_kr: b ? b.getInt("balance") : 0,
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
        send_invite: { type: "boolean", description: "Send velkomstmail. Standard: true." },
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
      app.save(u)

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
      return { created: userOut(u), invite }
    },
  },
  {
    name: "update_user",
    title: "Redigér spiller",
    description:
      "Ændrer navn, e-mail, rolle, trøjenummer eller aktiv-status for en spiller. " +
      "Deaktivér med active=false (spilleren kan så ikke få automatiske bøder, men historikken bevares).",
    annotations: Object.assign({}, WRITE, { idempotentHint: true }),
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        email: { type: "string" },
        role: { type: "string", enum: ["player", "admin"] },
        active: { type: "boolean" },
        number: { type: ["integer", "null"], minimum: 0, maximum: 99, description: "null fjerner nummeret." },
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

      app.save(u)
      return { updated: userOut(u) }
    },
  },
  {
    name: "send_invite",
    title: "Send velkomstmail",
    description: "Sender (igen) velkomstmail med link til at vælge adgangskode. Linket gælder i 3 døgn.",
    annotations: WRITE,
    inputSchema: { type: "object", required: ["id"], properties: { id: { type: "string" } } },
    run(app, a, ctx) {
      const u = findUser(app, a.id)
      if (!mailEnabled(app)) fail("Der er ikke sat mail op (RESEND_API_KEY eller SMTP).")
      require(`${__hooks}/lib/mail.js`).sendInvite(app, u, ctx.user ? ctx.user.getString("name") : "")
      return { sent: true, email: u.email() }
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
        player_id: { type: "string" },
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
        params.p = str(a.player_id)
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
        player_ids: { type: "array", items: { type: "string" }, minItems: 1 },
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
        player_id: { type: "string" },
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
      return { id: r.id, player: p.getString("name"), amount_kr: amount, method, new_balance_kr: b.getInt("balance") }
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

function callTool(ctx, params) {
  const app = ctx.app
  const name = str(params && params.name)
  const tool = TOOLS_BY_NAME[name]
  if (!tool) return { error: [-32602, `Ukendt værktøj: ${name}`] }
  const args = (params && params.arguments) || {}
  const write = !tool.annotations.readOnlyHint

  try {
    const result = tool.run(app, args, ctx)
    if (write) app.logger().info("MCP: " + name, "tool", name, "by", actor(ctx), "args", JSON.stringify(args))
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
