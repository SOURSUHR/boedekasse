/// <reference path="../pb_data/types.d.ts" />

// expenses: udgifter betalt af bødekassen (øl, arrangementer, gebyrer …).
// Alle indloggede kan se dem; kun bødekasse-administratorer kan oprette,
// rette og slette. Kassens saldo = alle indbetalinger − alle udgifter.
const AUTH = '@request.auth.id != ""'
const ADMIN = '@request.auth.role = "admin"'

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users")
    const expenses = new Collection({
      type: "base",
      name: "expenses",
      listRule: AUTH,
      viewRule: AUTH,
      createRule: ADMIN,
      updateRule: ADMIN,
      deleteRule: ADMIN,
      fields: [
        { name: "date", type: "date", required: true },
        { name: "amount", type: "number", required: true, min: 1, onlyInt: true },
        { name: "description", type: "text", required: true, max: 200 },
        { name: "category", type: "select", maxSelect: 1, values: ["Øl og mad", "Arrangement", "Udstyr", "Gebyr", "Andet"] },
        { name: "paid_to", type: "text", max: 100 },
        {
          name: "receipt",
          type: "file",
          maxSelect: 1,
          maxSize: 10 * 1024 * 1024,
          mimeTypes: ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"],
          protected: true,
        },
        { name: "registered_by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE INDEX idx_expenses_date ON expenses (date)"],
    })
    app.save(expenses)
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("expenses"))
  },
)
