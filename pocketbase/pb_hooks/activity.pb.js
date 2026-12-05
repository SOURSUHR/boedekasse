/// <reference path="../pb_data/types.d.ts" />

// ---------------------------------------------------------------------------
// Aktivitetslog: alle oprettelser, rettelser og sletninger via appen og
// dashboardet samt alle logins gemmes i activity_log (se lib/activity.js).
// Hooks'ene her ligger yderst (filen indlæses først), så de ser resultatet af
// de øvrige hooks og kun logger, når handlingen lykkes.
// ---------------------------------------------------------------------------

onRecordCreateRequest((e) => {
  e.next()
  const a = require(`${__hooks}/lib/activity.js`)
  if (!a.skip(e.collection.name)) a.logRecord(e, "create")
})

onRecordUpdateRequest((e) => {
  const a = require(`${__hooks}/lib/activity.js`)
  const before = a.skip(e.collection.name) ? null : a.snapshot(e.record.original())
  e.next()
  if (before) a.logRecord(e, "update", before)
})

onRecordDeleteRequest((e) => {
  const a = require(`${__hooks}/lib/activity.js`)
  const before = a.skip(e.collection.name) ? null : a.snapshot(e.record)
  e.next()
  if (before) a.logRecord(e, "delete", before)
})

// Logins (adgangskode, login-link fra mail m.m.). Fornyelse af en eksisterende
// session (auth-refresh) logges ikke her – den kan ses i request-loggen.
onRecordAuthRequest((e) => {
  e.next()
  if (!e.authMethod) return
  const a = require(`${__hooks}/lib/activity.js`)
  const who = a.actorOf(e.record)
  let ip = ""
  let ua = ""
  try {
    ip = e.realIP()
    ua = (e.requestInfo().headers || {})["user_agent"] || ""
  } catch (_) {}
  const METHODS = { password: "adgangskode", link: "login-link fra mail", oauth2: "OAuth2", otp: "engangskode" }
  a.log(e.app, {
    actor: who.actor,
    actorName: who.actorName,
    source: who.source,
    action: "login",
    collection: e.collection.name,
    recordId: e.record.id,
    summary: `Loggede ind (${METHODS[e.authMethod] || e.authMethod})`,
    details: { method: e.authMethod, ip: ip, userAgent: ua },
  })
})

// Aktivitetsloggen gemmes i to år
cronAdd("activity_log_cleanup", "40 3 * * *", () => {
  const cutoff = new Date(Date.now() - 730 * 86400000).toISOString().replace("T", " ")
  $app.db().newQuery("DELETE FROM activity_log WHERE created < {:c}").bind({ c: cutoff }).execute()
})
