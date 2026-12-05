/// <reference path="../pb_data/types.d.ts" />

// seasons: holdets sæsoner. Den aktuelle sæson er den uden end_date.
// Bødekasse-administratoren afslutter en sæson via /api/bk/seasons/close, og så
// starter en ny samme øjeblik. Rangliste, titler, statistik og Wrapped følger
// sæsonen – saldoen (gæld og forudbetaling) følger med over i den nye sæson.
//
// Ved oprettelsen dannes sæsoner bagud (1. aug – 31. jul) fra den første bøde.
const AUTH = '@request.auth.id != ""'
const ADMIN = '@request.auth.role = "admin"'

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users")
    const seasons = new Collection({
      type: "base",
      name: "seasons",
      listRule: AUTH,
      viewRule: AUTH,
      createRule: null,
      // Kun navnet kan rettes (se pb_hooks); afslutning sker via /api/bk/seasons/close
      updateRule: ADMIN,
      deleteRule: null,
      fields: [
        { name: "name", type: "text", required: true, max: 40 },
        { name: "start_date", type: "date", required: true },
        { name: "end_date", type: "date" },
        { name: "closed_by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: [
        "CREATE INDEX idx_seasons_start ON seasons (start_date)",
        // Højst én aktuel sæson ad gangen
        "CREATE UNIQUE INDEX idx_seasons_open ON seasons (end_date) WHERE end_date = ''",
      ],
    })
    app.save(seasons)

    const label = (y) => `${String(y).slice(2)}/${String(y + 1).slice(2)}`
    const iso = (y) => `${y}-08-01 00:00:00.000Z`
    const now = new Date()
    const current = now.getUTCMonth() >= 7 ? now.getUTCFullYear() : now.getUTCFullYear() - 1

    let first = current
    const r = arrayOf(new DynamicModel({ d: "" }))
    app.db().newQuery("SELECT MIN(date) AS d FROM fines").all(r)
    if (r.length && r[0].d) {
      const d = new Date(String(r[0].d).replace(" ", "T"))
      if (!isNaN(d.getTime())) first = Math.min(current, d.getUTCMonth() >= 7 ? d.getUTCFullYear() : d.getUTCFullYear() - 1)
    }
    for (let y = first; y <= current; y++) {
      const s = new Record(seasons)
      s.set("name", label(y))
      s.set("start_date", iso(y))
      if (y < current) s.set("end_date", iso(y + 1))
      app.save(s)
    }
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("seasons"))
  },
)
