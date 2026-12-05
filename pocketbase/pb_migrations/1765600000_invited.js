/// <reference path="../pb_data/types.d.ts" />

// users.invited: hvornår spilleren fik velkomstmailen. Spillere kan oprettes
// uden invitation (fx alle fra Holdsport på én gang) – de får ingen mails om
// bøder eller sæsonbidrag, før de er inviteret (eller selv har logget ind).
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users")
    users.fields.add(new DateField({ name: "invited" }))
    app.save(users)
    // alle eksisterende brugere regnes som inviteret
    for (const u of app.findAllRecords("users")) {
      u.set("invited", u.getString("created"))
      app.unsafeWithoutHooks().save(u)
    }
  },
  (app) => {
    const users = app.findCollectionByNameOrId("users")
    users.fields.removeByName("invited")
    app.save(users)
  },
)
