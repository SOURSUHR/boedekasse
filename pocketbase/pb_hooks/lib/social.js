// Bødeforslag, reaktioner og kommentarer (se migrationen 1765900000_social.js).
// Hook-handlerne i boedekasse.pb.js kalder disse funktioner.

const EMOJIS = ["😂", "🍺", "🤡", "🔥", "😇", "👏"]

// Ny bødeforslag fra en spiller: forslagsstiller og status sættes af serveren
function prepareSuggestion(e) {
  const r = e.record
  r.set("suggested_by", e.auth.id)
  r.set("status", "pending")
  r.set("decided_by", "")
  r.set("decided_at", "")
  r.set("reject_reason", "")
  r.set("fine", "")

  const type = e.app.findRecordById("fine_types", r.getString("fine_type"))
  if (!type.getBool("active")) throw new BadRequestError("Den bøde kan ikke længere gives.")
  if (type.getBool("auto_monthly")) throw new BadRequestError("Sæsonbidraget gives automatisk og kan ikke foreslås.")
  const player = e.app.findRecordById("users", r.getString("player"))
  if (!player.getBool("active")) throw new BadRequestError("Spilleren er ikke aktiv.")

  let qty = r.getInt("quantity")
  if (qty < 1 || !type.getBool("per_unit")) qty = 1
  r.set("quantity", qty)
  if (!r.getString("date")) r.set("date", new Date().toISOString())
  r.set("comment", r.getString("comment").trim())

  // Lidt værn mod spam: højst 20 ventende forslag pr. spiller
  const pending = e.app.countRecords("fine_suggestions", $dbx.hashExp({ suggested_by: e.auth.id, status: "pending" }))
  if (pending >= 20) throw new BadRequestError("Du har allerede 20 forslag, der venter på at blive behandlet.")
}

// Administratoren godkender/afviser: kun status og afvisningsgrund må ændres,
// og kun et ventende forslag kan behandles
function decideSuggestion(e) {
  const r = e.record
  const orig = r.original()
  const body = e.requestInfo().body || {}
  for (const k of Object.keys(body)) {
    if (k !== "status" && k !== "reject_reason") throw new BadRequestError(`Feltet "${k}" kan ikke ændres på et forslag.`)
  }
  const status = r.getString("status")
  if (status === orig.getString("status")) return
  if (orig.getString("status") !== "pending") throw new BadRequestError("Forslaget er allerede behandlet.")
  if (status !== "approved" && status !== "rejected") throw new BadRequestError("Ugyldig status.")
  if (e.auth) r.set("decided_by", e.auth.id)
}

// Når et forslag godkendes, oprettes bøden (i samme transaktion)
function approveSuggestion(e) {
  const r = e.record
  const orig = r.original()
  const status = r.getString("status")
  if (status === orig.getString("status")) return
  r.set("decided_at", new Date().toISOString())
  if (status !== "approved" || r.getString("fine")) return

  let by = ""
  try {
    by = e.app.findRecordById("users", r.getString("suggested_by")).getString("name")
  } catch (_) {}
  const comment = [by ? `Foreslået af ${by}` : "Foreslået", r.getString("comment")].filter((x) => x).join(": ")

  const fine = new Record(e.app.findCollectionByNameOrId("fines"))
  fine.set("player", r.getString("player"))
  fine.set("fine_type", r.getString("fine_type"))
  fine.set("quantity", r.getInt("quantity") || 1)
  fine.set("date", r.getString("date") || new Date().toISOString())
  fine.set("comment", comment.slice(0, 500))
  if (r.getString("decided_by")) fine.set("issued_by", r.getString("decided_by"))
  e.app.save(fine)
  r.set("fine", fine.id)
}

function prepareReaction(e) {
  e.record.set("user", e.auth.id)
  if (EMOJIS.indexOf(e.record.getString("emoji")) < 0) throw new BadRequestError("Ugyldig reaktion.")
}

function prepareComment(e) {
  e.record.set("user", e.auth.id)
  const text = e.record.getString("text").trim()
  if (!text) throw new BadRequestError("Kommentaren er tom.")
  e.record.set("text", text)
}

module.exports = { prepareSuggestion, decideSuggestion, approveSuggestion, prepareReaction, prepareComment, EMOJIS }
