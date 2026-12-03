/// <reference path="../pb_data/types.d.ts" />

// Indstillinger (én post): MobilePay Box som spillerne betaler bøder til.
migrate(
  (app) => {
    const settings = new Collection({
      type: "base",
      name: "settings",
      listRule: '@request.auth.id != ""',
      viewRule: '@request.auth.id != ""',
      createRule: null,
      updateRule: '@request.auth.role = "admin"',
      deleteRule: null,
      fields: [
        { name: "mobilepay_url", type: "url" },
        { name: "mobilepay_name", type: "text", max: 100 },
        { name: "mobilepay_code", type: "text", max: 20 },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    })
    app.save(settings)

    const r = new Record(settings)
    r.set("mobilepay_url", "https://qr.mobilepay.dk/box/7ada5a6a-9184-4216-8bda-f3264a864acf/pay-in")
    r.set("mobilepay_name", "Bødekassen Talentholdet")
    r.set("mobilepay_code", "5819RD")
    app.save(r)
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("settings"))
  },
)
