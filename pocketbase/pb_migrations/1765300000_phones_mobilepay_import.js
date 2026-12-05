/// <reference path="../pb_data/types.d.ts" />

// Telefonnumre og import af MobilePay Box-udtræk:
//  - player_phones: spillerens mobilnummer (8 cifre). Ligger i sin egen samling,
//    så kun administratorer kan se numrene (users kan læses af alle spillere).
//  - payments.external_id: id på MobilePay-transaktionen, så samme udtræk ikke
//    kan importeres to gange.

const ADMIN = '@request.auth.role = "admin"'

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users")

    const phones = new Collection({
      type: "base",
      name: "player_phones",
      listRule: ADMIN,
      viewRule: ADMIN,
      createRule: ADMIN,
      updateRule: ADMIN,
      deleteRule: ADMIN,
      fields: [
        { name: "player", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "phone", type: "text", required: true, min: 8, max: 8, pattern: "^[0-9]{8}$" },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: [
        "CREATE UNIQUE INDEX idx_player_phones_player ON player_phones (player)",
        "CREATE UNIQUE INDEX idx_player_phones_phone ON player_phones (phone)",
      ],
    })
    app.save(phones)

    const payments = app.findCollectionByNameOrId("payments")
    payments.fields.add(new TextField({ name: "external_id", max: 200 }))
    payments.indexes.push("CREATE UNIQUE INDEX idx_payments_external_id ON payments (external_id) WHERE external_id != ''")
    app.save(payments)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId("player_phones"))
    } catch (_) {}
    const payments = app.findCollectionByNameOrId("payments")
    payments.indexes = payments.indexes.filter((i) => i.indexOf("idx_payments_external_id") < 0)
    payments.fields.removeByName("external_id")
    app.save(payments)
  },
)
