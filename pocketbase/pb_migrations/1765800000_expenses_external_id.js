/// <reference path="../pb_data/types.d.ts" />

// expenses.external_id: id på MobilePay-transaktionen, så udgifter fra et
// MobilePay Box-udtræk (udbetalinger, gebyrer) aldrig importeres to gange.
migrate(
  (app) => {
    const expenses = app.findCollectionByNameOrId("expenses")
    expenses.fields.add(new TextField({ name: "external_id", max: 200 }))
    expenses.indexes.push("CREATE UNIQUE INDEX idx_expenses_external_id ON expenses (external_id) WHERE external_id != ''")
    app.save(expenses)
  },
  (app) => {
    const expenses = app.findCollectionByNameOrId("expenses")
    expenses.indexes = expenses.indexes.filter((i) => i.indexOf("idx_expenses_external_id") < 0)
    expenses.fields.removeByName("external_id")
    app.save(expenses)
  },
)
