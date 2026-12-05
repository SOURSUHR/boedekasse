/// <reference path="../../pb_data/types.d.ts" />

// Aktivitetslog (collection activity_log): hvem gjorde hvad og hvornår.
// Kaldes fra pb_hooks/activity.pb.js (appen/dashboardet), boedekasse.pb.js
// (egne endpoints og cron) og lib/mcp.js (MCP-værktøjer).

// Disse collections logges ikke (tekniske eller selve loggen)
const SKIP = {
  activity_log: true,
  login_links: true,
  mcp_oauth_clients: true,
  mcp_oauth_codes: true,
  mcp_oauth_tokens: true,
  _mfas: true,
  _otps: true,
  _externalAuths: true,
  _authOrigins: true,
}
// Felter der ikke tages med i snapshots/ændringer
const SKIP_FIELDS = { password: true, tokenKey: true, created: true, updated: true }

function skip(collectionName) {
  return !!SKIP[collectionName]
}

// Hvem står bag en request: { actor, actorName, source }
function actorOf(auth) {
  if (!auth) return { actor: "", actorName: "", source: "app" }
  if (auth.collection().name === "_superusers") return { actor: "", actorName: "Superuser " + auth.email(), source: "dashboard" }
  return { actor: auth.id, actorName: auth.getString("name"), source: "app" }
}

function plain(v) {
  if (v === undefined || v === null) return null
  try {
    return JSON.parse(JSON.stringify(v))
  } catch (_) {
    return String(v)
  }
}

// Feltværdier (uden adgangskode, token og tidsstempler)
function snapshot(rec) {
  const out = {}
  if (!rec) return out
  for (const f of rec.collection().fields) {
    const name = f.getName()
    if (SKIP_FIELDS[name] || f.type() === "password") continue
    out[name] = plain(rec.get(name))
  }
  return out
}

// { felt: [før, efter] } for de felter der er ændret
function diff(before, after) {
  const out = {}
  const keys = {}
  Object.keys(before || {}).forEach((k) => (keys[k] = true))
  Object.keys(after || {}).forEach((k) => (keys[k] = true))
  Object.keys(keys).forEach((k) => {
    const a = before ? before[k] : undefined
    const b = after ? after[k] : undefined
    if (JSON.stringify(a) !== JSON.stringify(b)) out[k] = [a === undefined ? null : a, b === undefined ? null : b]
  })
  return out
}

function nameOf(app, id) {
  if (!id) return "?"
  try {
    return app.findRecordById("users", id).getString("name")
  } catch (_) {
    return id
  }
}

function fineTypeLabel(app, id) {
  try {
    const t = app.findRecordById("fine_types", id)
    return `${t.getString("code")} ${t.getString("description")}`.trim()
  } catch (_) {
    return id || "?"
  }
}

function fineLabel(app, fineId) {
  try {
    const f = app.findRecordById("fines", fineId)
    return `bøden ${fineTypeLabel(app, f.getString("fine_type"))} til ${nameOf(app, f.getString("player"))}`
  } catch (_) {
    return "en slettet bøde"
  }
}

const VERB = { create: "Oprettede", update: "Rettede", delete: "Slettede" }

// Kort dansk beskrivelse af en handling på en record
function describe(app, action, rec, changes) {
  const c = rec.collection().name
  const g = (k) => rec.getString(k)
  const kr = (k) => `${rec.getInt(k)} kr`
  const verb = VERB[action] || action
  const fields = changes ? Object.keys(changes) : []
  const what = action === "update" && fields.length ? ` (${fields.join(", ")})` : ""
  switch (c) {
    case "fines":
      if (action === "create") return `Gav bøde ${fineTypeLabel(app, g("fine_type"))} til ${nameOf(app, g("player"))} (${kr("amount")})`
      return `${verb} bøde ${fineTypeLabel(app, g("fine_type"))} til ${nameOf(app, g("player"))} (${kr("amount")})${what}`
    case "payments":
      return `${action === "create" ? "Registrerede" : verb} indbetaling ${kr("amount")} fra ${nameOf(app, g("player"))}${what}`
    case "expenses":
      return `${action === "create" ? "Registrerede" : verb} udgift ${kr("amount")}: ${g("description")}${what}`
    case "fine_suggestions": {
      const s = `bødeforslag ${fineTypeLabel(app, g("fine_type"))} til ${nameOf(app, g("player"))}`
      if (action === "create") return `Foreslog ${s}`
      if (action === "update" && changes && changes.status) {
        if (g("status") === "approved") return `Godkendte ${s}`
        if (g("status") === "rejected") return `Afviste ${s}` + (g("reject_reason") ? `: ${g("reject_reason")}` : "")
      }
      if (action === "delete") return `Trak ${s} tilbage`
      return `${verb} ${s}${what}`
    }
    case "fine_reactions":
      return `${action === "delete" ? "Fjernede reaktion" : "Reagerede"} ${g("emoji")} på ${fineLabel(app, g("fine"))}`
    case "fine_comments":
      return `${action === "create" ? "Kommenterede" : verb + " kommentar på"} ${fineLabel(app, g("fine"))}: "${g("text").slice(0, 200)}"`
    case "users":
      return `${verb} spiller ${g("name")}${what}`
    case "fine_types":
      return `${verb} takst ${g("code")} ${g("description")}${what}`
    case "seasons":
      return `${verb} sæson ${g("name")}${what}`
    case "settings":
      return `${verb} indstillinger${what}`
    case "player_phones":
      return `${verb} mobilnummer for ${nameOf(app, g("player"))}`
    case "push_subscriptions":
      return action === "delete" ? "Slog push-notifikationer fra på en enhed" : "Slog push-notifikationer til på en enhed"
    default:
      return `${verb} ${c} ${rec.id}${what}`
  }
}

// Gem en linje i aktivitetsloggen. Fejler aldrig – en fejl her må ikke
// stoppe den handling der logges.
function log(app, entry) {
  try {
    const r = new Record(app.findCollectionByNameOrId("activity_log"))
    r.set("actor", entry.actor || "")
    r.set("actor_name", String(entry.actorName || "").slice(0, 200))
    r.set("source", entry.source || "app")
    r.set("action", String(entry.action || "").slice(0, 60))
    r.set("collection", entry.collection || "")
    r.set("record_id", entry.recordId || "")
    r.set("summary", String(entry.summary || "").slice(0, 500))
    let details = entry.details === undefined ? null : entry.details
    if (details !== null && JSON.stringify(details).length > 90000) details = { truncated: JSON.stringify(details).slice(0, 90000) }
    r.set("details", details)
    app.save(r)
  } catch (err) {
    app.logger().warn("Aktivitetslog kunne ikke gemmes", "action", entry && entry.action, "error", String(err))
  }
}

// Log en create/update/delete fra en request (kaldes efter e.next())
function logRecord(e, action, before) {
  const rec = e.record
  const who = actorOf(e.auth)
  let details = null
  if (action === "create") details = snapshot(rec)
  else if (action === "delete") details = before
  else {
    details = diff(before, snapshot(rec))
    const body = e.requestInfo().body || {}
    if (body.password) details.password = "ændret"
    if (!Object.keys(details).length) return // intet ændret
  }
  log(e.app, {
    actor: who.actor,
    actorName: who.actorName,
    source: who.source,
    action,
    collection: rec.collection().name,
    recordId: rec.id,
    summary: describe(e.app, action, rec, action === "update" ? details : null),
    details,
  })
}

module.exports = { skip, actorOf, snapshot, diff, describe, log, logRecord }
