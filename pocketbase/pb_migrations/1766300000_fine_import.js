/// <reference path="../pb_data/types.d.ts" />

// Historiske bøder importeret via MCP (import_fines) markeres "imported",
// så der ikke sendes mail/push til spillerne for gamle bøder.
// Stikkerrabat (Ø20) giver -2 point som i det gamle regneark.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId("fines")
    if (!col.fields.getByName("imported")) {
      col.fields.add(new BoolField({ name: "imported", hidden: false }))
      app.save(col)
    }
    try {
      const t = app.findFirstRecordByFilter("fine_types", "code = 'Ø20'")
      if (t.getInt("points") === 0) {
        t.set("points", -2)
        app.save(t)
      }
    } catch (_) {}
  },
  (app) => {
    const col = app.findCollectionByNameOrId("fines")
    if (col.fields.getByName("imported")) {
      col.fields.removeByName("imported")
      app.save(col)
    }
  }
)
