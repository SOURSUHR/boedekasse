/// <reference path="../pb_data/types.d.ts" />

// ---------------------------------------------------------------------------
// Bøder: beregn beløb og point ud fra taksten (snapshot på oprettelsestidspunktet)
// ---------------------------------------------------------------------------
onRecordCreate((e) => {
  const type = e.app.findRecordById("fine_types", e.record.getString("fine_type"))
  let qty = e.record.getInt("quantity")
  if (qty < 1 || !type.getBool("per_unit")) qty = 1
  e.record.set("quantity", qty)
  e.record.set("amount", type.getInt("amount") * qty)
  e.record.set("points", type.getInt("points") * qty)
  if (!e.record.getString("date")) e.record.set("date", new Date().toISOString())
  e.next()
}, "fines")

onRecordUpdate((e) => {
  const orig = e.record.original()
  const typeChanged = orig.getString("fine_type") !== e.record.getString("fine_type")
  const qtyChanged = orig.getInt("quantity") !== e.record.getInt("quantity")
  if (typeChanged || qtyChanged) {
    const type = e.app.findRecordById("fine_types", e.record.getString("fine_type"))
    let qty = e.record.getInt("quantity")
    if (qty < 1 || !type.getBool("per_unit")) qty = 1
    e.record.set("quantity", qty)
    e.record.set("amount", type.getInt("amount") * qty)
    e.record.set("points", type.getInt("points") * qty)
  }
  e.next()
}, "fines")

// Hvem gav bøden / registrerede indbetalingen
onRecordCreateRequest((e) => {
  if (e.auth && e.auth.collection().name === "users") e.record.set("issued_by", e.auth.id)
  e.next()
}, "fines")

onRecordCreateRequest((e) => {
  if (e.auth && e.auth.collection().name === "users") e.record.set("registered_by", e.auth.id)
  if (!e.record.getString("date")) e.record.set("date", new Date().toISOString())
  e.next()
}, "payments")

// ---------------------------------------------------------------------------
// Nye brugere er aktive spillere som udgangspunkt
// ---------------------------------------------------------------------------
onRecordCreate((e) => {
  if (!e.record.getString("role")) e.record.set("role", "player")
  e.next()
}, "users")

// E-mails gemmes altid med små bogstaver, så login ikke er følsomt over for store/små bogstaver
onRecordCreate((e) => {
  const email = e.record.email()
  if (email && email !== email.toLowerCase()) e.record.setEmail(email.toLowerCase())
  e.next()
}, "users")

onRecordUpdate((e) => {
  const email = e.record.email()
  if (email && email !== email.toLowerCase()) e.record.setEmail(email.toLowerCase())
  e.next()
}, "users")

// Login: slå e-mailen op uden hensyn til store/små bogstaver
onRecordAuthWithPasswordRequest((e) => {
  if (!e.record && e.identity) {
    try {
      e.record = e.app.findFirstRecordByFilter("users", "email = {:email}", { email: e.identity.trim().toLowerCase() })
    } catch (_) {
      // ingen bruger – PocketBase svarer med den sædvanlige login-fejl
    }
  }
  e.next()
}, "users")

onRecordCreateRequest((e) => {
  const body = e.requestInfo().body || {}
  if (body.active === undefined) e.record.set("active", true)
  e.next()
}, "users")

// Undgå at den sidste administrator fjerner sin egen admin-rolle
onRecordUpdateRequest((e) => {
  const orig = e.record.original()
  if (orig.getString("role") === "admin" && e.record.getString("role") !== "admin") {
    const admins = e.app.findRecordsByFilter("users", "role = 'admin'", "", 0, 0)
    if (admins.length <= 1) {
      throw new BadRequestError("Der skal være mindst én bødekasse-administrator.")
    }
  }
  e.next()
}, "users")

// ---------------------------------------------------------------------------
// Månedlig automatisk bøde (S01 Sæsonbidrag) – kl. 06:00 UTC den 1. i måneden
// ---------------------------------------------------------------------------
cronAdd("monthly_fees", "0 6 1 * *", () => {
  const { applyMonthlyFees } = require(`${__hooks}/lib/season.js`)
  const n = applyMonthlyFees($app)
  if (n) {
    require(`${__hooks}/lib/activity.js`).log($app, {
      actorName: "Systemet",
      source: "system",
      action: "monthly_fees",
      summary: `Gav sæsonbidrag til ${n} spillere (automatisk)`,
      details: { created: n },
    })
  }
  $app.logger().info("Månedlige bøder tildelt", "count", n)
})

// Manuel kørsel fra admin-siden (idempotent for den valgte måned)
routerAdd("POST", "/api/bk/monthly-fees", (e) => {
  if (!e.auth || e.auth.getString("role") !== "admin") {
    throw new ForbiddenError("Kun bødekasse-administratorer.")
  }
  const body = e.requestInfo().body || {}
  const { applyMonthlyFees } = require(`${__hooks}/lib/season.js`)
  const created = applyMonthlyFees(e.app, body.year || 0, body.month || 0)
  const a = require(`${__hooks}/lib/activity.js`)
  a.log(e.app, Object.assign(a.actorOf(e.auth), {
    action: "monthly_fees",
    summary: `Gav sæsonbidrag til ${created} spillere`,
    details: { year: body.year || null, month: body.month || null, created },
  }))
  return e.json(200, { created })
}, $apis.requireAuth("users"))

// ---------------------------------------------------------------------------
// E-mail: Resend-API eller SMTP og afsender fra miljøvariabler (sættes ved hver opstart)
//   RESEND_API_KEY (foretrukket – HTTP-API med skabeloner i Resend)
//   SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_TLS
//   MAIL_SENDER_ADDRESS, MAIL_SENDER_NAME, APP_URL
// ---------------------------------------------------------------------------
onBootstrap((e) => {
  e.next()
  const env = (k) => ($os.getenv(k) || "").trim()
  const settings = e.app.settings()
  let changed = false

  if (env("APP_URL")) {
    settings.meta.appURL = env("APP_URL").replace(/\/+$/, "")
    changed = true
  }
  if (env("MAIL_SENDER_ADDRESS")) {
    settings.meta.senderAddress = env("MAIL_SENDER_ADDRESS")
    settings.meta.senderName = env("MAIL_SENDER_NAME") || "Bødekassen"
    changed = true
  }
  if (env("SMTP_HOST")) {
    settings.smtp.enabled = true
    settings.smtp.host = env("SMTP_HOST")
    settings.smtp.port = parseInt(env("SMTP_PORT") || "587", 10)
    settings.smtp.username = env("SMTP_USERNAME")
    settings.smtp.password = env("SMTP_PASSWORD")
    // TLS fra start (port 465); ellers STARTTLS
    settings.smtp.tls = env("SMTP_TLS") ? env("SMTP_TLS") === "true" : settings.smtp.port === 465
    changed = true
  }
  // Bag en reverse proxy (Dokploy/Traefik, Caddy, Nginx): læs klientens IP fra fx X-Forwarded-For
  if (env("PB_TRUSTED_PROXY_HEADERS")) {
    settings.trustedProxy.headers = env("PB_TRUSTED_PROXY_HEADERS").split(",").map((h) => h.trim()).filter((h) => h)
    settings.trustedProxy.useLeftmostIP = env("PB_TRUSTED_PROXY_LEFTMOST") === "true"
    changed = true
  }
  if (changed) e.app.save(settings)
})

// ---------------------------------------------------------------------------
// PocketBase-superuser (dashboardet på /_/) fra miljøvariabler ved hver opstart:
// PB_SUPERUSER_EMAIL + PB_SUPERUSER_PASSWORD opretter superuseren eller sætter
// en ny adgangskode, ligesom "pocketbase superuser upsert". Fjern variablerne
// igen bagefter, hvis adgangskoden ikke skal ligge i miljøet.
// ---------------------------------------------------------------------------
onBootstrap((e) => {
  e.next()
  const email = ($os.getenv("PB_SUPERUSER_EMAIL") || "").trim().toLowerCase()
  const password = $os.getenv("PB_SUPERUSER_PASSWORD") || ""
  if (!email || !password) return
  if (password.length < 10) {
    e.app.logger().error("PB_SUPERUSER_PASSWORD skal være mindst 10 tegn – superuser ikke oprettet")
    return
  }
  try {
    let su = null
    try {
      su = e.app.findAuthRecordByEmail("_superusers", email)
    } catch (_) {}
    if (su && su.validatePassword(password)) return
    const created = !su
    if (!su) {
      su = new Record(e.app.findCollectionByNameOrId("_superusers"))
      su.setEmail(email)
    }
    su.setPassword(password)
    e.app.save(su)
    e.app.logger().info(created ? "Superuser oprettet fra miljøvariabler" : "Superuser-adgangskode opdateret fra miljøvariabler", "email", email)
  } catch (err) {
    e.app.logger().error("Superuser kunne ikke oprettes fra miljøvariabler", "error", String(err))
  }
})

// Send velkomstmail/invitation til en spiller (kun admin)
routerAdd("POST", "/api/bk/invite/{id}", (e) => {
  if (!e.auth || e.auth.getString("role") !== "admin") {
    throw new ForbiddenError("Kun bødekasse-administratorer.")
  }
  const user = e.app.findRecordById("users", e.request.pathValue("id"))
  const { sendInvite } = require(`${__hooks}/lib/mail.js`)
  try {
    sendInvite(e.app, user, e.auth.getString("name"))
  } catch (err) {
    if (err instanceof BadRequestError) throw err
    e.app.logger().error("Invitation kunne ikke sendes", "error", String(err))
    throw new BadRequestError("Mailen kunne ikke sendes: " + String(err))
  }
  const a = require(`${__hooks}/lib/activity.js`)
  a.log(e.app, Object.assign(a.actorOf(e.auth), {
    action: "invite",
    collection: "users",
    recordId: user.id,
    summary: `Sendte invitation til ${user.getString("name")}`,
    details: { email: user.email() },
  }))
  return e.json(200, { sent: true, email: user.email() })
}, $apis.requireAuth("users"))

// Er der sat en mailserver op? (bruges af admin-siden)
routerAdd("GET", "/api/bk/mail-status", (e) => {
  if (!e.auth || e.auth.getString("role") !== "admin") throw new ForbiddenError()
  return e.json(200, require(`${__hooks}/lib/mail.js`).mailInfo(e.app))
}, $apis.requireAuth("users"))

// "Glemt adgangskode?": send via Resend-skabelonen i stedet for SMTP, når RESEND_API_KEY er sat
onMailerRecordPasswordResetSend((e) => {
  const mail = require(`${__hooks}/lib/mail.js`)
  if (!mail.resendKey()) return e.next()
  mail.sendPasswordReset(e.app, e.record, e.meta["token"])
}, "users")

// ---------------------------------------------------------------------------
// Bødeforslag, reaktioner og kommentarer (lib/social.js)
// ---------------------------------------------------------------------------
onRecordCreateRequest((e) => {
  if (!e.auth || e.auth.collection().name !== "users") throw new ForbiddenError()
  require(`${__hooks}/lib/social.js`).prepareSuggestion(e)
  e.next()
}, "fine_suggestions")

onRecordUpdateRequest((e) => {
  require(`${__hooks}/lib/social.js`).decideSuggestion(e)
  e.next()
}, "fine_suggestions")

onRecordUpdate((e) => {
  require(`${__hooks}/lib/social.js`).approveSuggestion(e)
  e.next()
}, "fine_suggestions")

onRecordCreateRequest((e) => {
  if (!e.auth || e.auth.collection().name !== "users") throw new ForbiddenError()
  require(`${__hooks}/lib/social.js`).prepareReaction(e)
  e.next()
}, "fine_reactions")

onRecordCreateRequest((e) => {
  if (!e.auth || e.auth.collection().name !== "users") throw new ForbiddenError()
  require(`${__hooks}/lib/social.js`).prepareComment(e)
  e.next()
}, "fine_comments")

// ---------------------------------------------------------------------------
// Sæsoner: kun navnet kan rettes; en sæson afsluttes via /api/bk/seasons/close
// ---------------------------------------------------------------------------
onRecordUpdateRequest((e) => {
  const body = e.requestInfo().body || {}
  for (const k of Object.keys(body)) {
    if (k !== "name") throw new BadRequestError("Kun sæsonens navn kan rettes.")
  }
  e.record.set("name", e.record.getString("name").trim())
  if (!e.record.getString("name")) throw new BadRequestError("Sæsonen skal have et navn.")
  e.next()
}, "seasons")

// Afslut den aktuelle sæson og start en ny. Rangliste, titler og statistik
// starter forfra; saldoen følger med.
routerAdd("POST", "/api/bk/seasons/close", (e) => {
  if (!e.auth || e.auth.getString("role") !== "admin") throw new ForbiddenError("Kun bødekasse-administratorer.")
  const body = e.requestInfo().body || {}
  const now = new Date()
  let name = String(body.name || "").trim().slice(0, 40)
  if (!name) {
    // Afsluttes sæsonen i maj eller senere, hedder den nye fx 27/28
    const y = now.getMonth() >= 4 ? now.getFullYear() : now.getFullYear() - 1
    name = `${String(y).slice(2)}/${String(y + 1).slice(2)}`
  }
  let created = null
  e.app.runInTransaction((tx) => {
    let open = null
    try {
      open = tx.findFirstRecordByFilter("seasons", "end_date = ''")
    } catch (_) {}
    const stamp = now.toISOString()
    if (open) {
      const started = new Date(open.getString("start_date").replace(" ", "T"))
      if (now.getTime() - started.getTime() < 24 * 3600 * 1000) {
        throw new BadRequestError("Sæsonen er lige startet – den kan tidligst afsluttes efter et døgn.")
      }
      if (open.getString("name") === name) throw new BadRequestError(`Den nye sæson skal have et andet navn end "${name}".`)
      open.set("end_date", stamp)
      open.set("closed_by", e.auth.id)
      tx.save(open)
    }
    const s = new Record(tx.findCollectionByNameOrId("seasons"))
    s.set("name", name)
    s.set("start_date", stamp)
    tx.save(s)
    created = { id: s.id, name, start_date: s.getString("start_date"), closed: open ? open.getString("name") : null }
  })
  const act = require(`${__hooks}/lib/activity.js`)
  act.log(e.app, Object.assign(act.actorOf(e.auth), {
    action: "season_close",
    collection: "seasons",
    recordId: created.id,
    summary: created.closed ? `Afsluttede sæson ${created.closed} og startede ${name}` : `Startede sæson ${name}`,
    details: created,
  }))
  e.app.logger().info("Sæson afsluttet", "by", e.auth.getString("name"), "closed", created.closed, "new", name)
  return e.json(200, created)
}, $apis.requireAuth("users"))
