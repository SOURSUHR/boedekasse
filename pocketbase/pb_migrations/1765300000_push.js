/// <reference path="../pb_data/types.d.ts" />

// Push-notifikationer:
//  - push_subscriptions: ét push-abonnement pr. enhed (kun serveren læser/skriver,
//    via /api/bk/push/subscribe og /unsubscribe i pocketbase/server/push.go)
//  - users.push_prefs: spillerens valg, fx {"fines":true,"reminders":false}
//    (mangler en nøgle, er typen slået til)
//  - settings.push_reminder_enabled / push_reminder_min: ugentlig påmindelse
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users")

    const subs = new Collection({
      type: "base",
      name: "push_subscriptions",
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "endpoint", type: "text", required: true, max: 2000 },
        { name: "p256dh", type: "text", required: true, max: 200 },
        { name: "auth", type: "text", required: true, max: 100 },
        { name: "user_agent", type: "text", max: 300 },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: [
        "CREATE UNIQUE INDEX idx_push_subscriptions_endpoint ON push_subscriptions (endpoint)",
        "CREATE INDEX idx_push_subscriptions_user ON push_subscriptions (user)",
      ],
    })
    app.save(subs)

    users.fields.add(new JSONField({ name: "push_prefs", maxSize: 2000 }))
    app.save(users)

    const settings = app.findCollectionByNameOrId("settings")
    settings.fields.add(new BoolField({ name: "push_reminder_enabled" }))
    settings.fields.add(new NumberField({ name: "push_reminder_min", onlyInt: true, min: 0 }))
    app.save(settings)

    for (const r of app.findAllRecords("settings")) {
      r.set("push_reminder_enabled", true)
      r.set("push_reminder_min", 100)
      app.save(r)
    }
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("push_subscriptions"))

    const users = app.findCollectionByNameOrId("users")
    users.fields.removeByName("push_prefs")
    app.save(users)

    const settings = app.findCollectionByNameOrId("settings")
    settings.fields.removeByName("push_reminder_enabled")
    settings.fields.removeByName("push_reminder_min")
    app.save(settings)
  },
)
