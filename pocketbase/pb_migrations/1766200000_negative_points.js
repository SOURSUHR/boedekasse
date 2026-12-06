/// <reference path="../pb_data/types.d.ts" />

// Takster (og dermed bøder) kan give minuspoint, fx "Stikker en bøde": 0 kr og -1 point.
// Beløbet kan stadig ikke være negativt.
migrate(
  (app) => {
    for (const name of ["fine_types", "fines"]) {
      const col = app.findCollectionByNameOrId(name)
      const f = col.fields.getByName("points")
      f.min = -1000
      f.max = 1000
      app.save(col)
    }
  },
  (app) => {
    for (const name of ["fine_types", "fines"]) {
      const col = app.findCollectionByNameOrId(name)
      const f = col.fields.getByName("points")
      f.min = 0
      f.max = null
      app.save(col)
    }
  }
)
