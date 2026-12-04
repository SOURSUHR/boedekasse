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
  return e.json(200, { created })
}, $apis.requireAuth("users"))
