/// <reference path="../pb_data/types.d.ts" />

// App og login-links i mails:
//  - users.app_platform / app_seen: sættes når spilleren åbner den installerede
//    app (fra hjemmeskærmen). Bruges til at tilpasse mails og til admin-overblik.
//  - login_links: engangs-links i mails, så man er logget ind når man trykker på
//    linket (fx i Safari på iPhone, som ikke deler login med appen). Kun serveren
//    læser/skriver (pocketbase/server/applink.go); tokenet gemmes kun som hash.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users")
    users.fields.add(new SelectField({ name: "app_platform", maxSelect: 1, values: ["ios", "android", "desktop"] }))
    users.fields.add(new DateField({ name: "app_seen" }))
    app.save(users)

    const links = new Collection({
      type: "base",
      name: "login_links",
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "token_hash", type: "text", required: true, max: 100 },
        { name: "target", type: "text", max: 300 },
        { name: "expires", type: "date", required: true },
        { name: "used", type: "date" },
        { name: "created", type: "autodate", onCreate: true },
      ],
      indexes: [
        "CREATE UNIQUE INDEX idx_login_links_token ON login_links (token_hash)",
        "CREATE INDEX idx_login_links_expires ON login_links (expires)",
      ],
    })
    app.save(links)
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("login_links"))
    const users = app.findCollectionByNameOrId("users")
    users.fields.removeByName("app_platform")
    users.fields.removeByName("app_seen")
    app.save(users)
  },
)
