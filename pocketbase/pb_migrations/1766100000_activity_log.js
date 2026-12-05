/// <reference path="../pb_data/types.d.ts" />

// activity_log: hvem gjorde hvad. Hver oprettelse, rettelse og sletning via
// appen/dashboardet, hvert login og hvert skrivende MCP-kald gemmes her af
// pb_hooks/activity.pb.js og lib/activity.js. Kun superusers har adgang
// (MCP-værktøjet list_activity læser den).
//
// Samtidig slås bruger-id og IP til i PocketBase' request-log, så man også kan
// se hvilke sider/data en spiller har hentet, og loggen gemmes i 90 dage.

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users")
    const col = new Collection({
      type: "base",
      name: "activity_log",
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        // Hvem: spilleren/admin (tom for superuser, MCP_TOKEN og systemet)
        { name: "actor", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
        { name: "actor_name", type: "text", max: 200 },
        { name: "source", type: "select", required: true, maxSelect: 1, values: ["app", "dashboard", "mcp", "system"] },
        // create, update, delete, login, eller et handlingsnavn (fx season_close, give_fine)
        { name: "action", type: "text", required: true, max: 60 },
        { name: "collection", type: "text", max: 60 },
        { name: "record_id", type: "text", max: 40 },
        { name: "summary", type: "text", max: 500 },
        { name: "details", type: "json", maxSize: 100000 },
        { name: "created", type: "autodate", onCreate: true },
      ],
      indexes: [
        "CREATE INDEX idx_activity_created ON activity_log (created)",
        "CREATE INDEX idx_activity_actor ON activity_log (actor, created)",
        "CREATE INDEX idx_activity_record ON activity_log (collection, record_id)",
      ],
    })
    app.save(col)

    const s = app.settings()
    s.logs.logAuthId = true
    s.logs.logIP = true
    if (s.logs.maxDays < 90) s.logs.maxDays = 90
    app.save(s)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId("activity_log"))
    } catch (_) {}
    const s = app.settings()
    s.logs.logAuthId = false
    app.save(s)
  }
)
