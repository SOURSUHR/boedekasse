/// <reference path="../pb_data/types.d.ts" />

// Opretter datamodellen til bødekassen:
//  - users (udvidet med rolle, aktiv-flag og trøjenummer)
//  - fine_types (bødetaksterne)
//  - fines (uddelte bøder)
//  - payments (indbetalinger)
//  - balances (view: saldo, point og antal bøder pr. spiller)

const AUTH = '@request.auth.id != ""'
const ADMIN = '@request.auth.role = "admin"'

migrate(
  (app) => {
    // ---------------------------------------------------------------- users
    const users = app.findCollectionByNameOrId("users")

    users.fields.add(
      new SelectField({
        name: "role",
        values: ["player", "admin"],
        maxSelect: 1,
      }),
    )
    users.fields.add(new BoolField({ name: "active" }))
    users.fields.add(new NumberField({ name: "number", onlyInt: true, min: 0, max: 99 }))

    users.listRule = AUTH
    users.viewRule = AUTH
    users.createRule = ADMIN
    // En spiller må selv rette navn/adgangskode, men ikke sin rolle eller aktiv-status.
    users.updateRule =
      `(id = @request.auth.id && @request.body.role:isset = false && @request.body.active:isset = false) || ${ADMIN}`
    users.deleteRule = ADMIN
    // Bødekasse-administratoren kan nulstille andres adgangskode uden den gamle.
    users.manageRule = ADMIN
    app.save(users)

    // ----------------------------------------------------------- fine_types
    const fineTypes = new Collection({
      type: "base",
      name: "fine_types",
      listRule: AUTH,
      viewRule: AUTH,
      createRule: ADMIN,
      updateRule: ADMIN,
      deleteRule: ADMIN,
      fields: [
        { name: "code", type: "text", required: true, max: 10 },
        { name: "category", type: "select", required: true, maxSelect: 1, values: ["Øl", "Fest", "Sæson"] },
        { name: "description", type: "text", required: true, max: 200 },
        { name: "amount", type: "number", min: 0, onlyInt: true },
        { name: "points", type: "number", min: 0, onlyInt: true },
        { name: "note", type: "text", max: 200 },
        // true = beløbet ganges med antal (pr. gang / pr. påbegyndt 5 min / pr. udvisning)
        { name: "per_unit", type: "bool" },
        { name: "unit_label", type: "text", max: 50 },
        // true = tildeles automatisk alle aktive spillere den 1. i hver måned
        { name: "auto_monthly", type: "bool" },
        { name: "active", type: "bool" },
        { name: "sort", type: "number", onlyInt: true },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_fine_types_code ON fine_types (code)"],
    })
    app.save(fineTypes)

    // ---------------------------------------------------------------- fines
    const fines = new Collection({
      type: "base",
      name: "fines",
      listRule: AUTH,
      viewRule: AUTH,
      createRule: ADMIN,
      updateRule: ADMIN,
      deleteRule: ADMIN,
      fields: [
        { name: "player", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "fine_type", type: "relation", required: true, collectionId: fineTypes.id, maxSelect: 1, cascadeDelete: false },
        { name: "quantity", type: "number", min: 1, onlyInt: true },
        // amount/points gemmes som snapshot, så senere prisændringer ikke ændrer historikken
        { name: "amount", type: "number", min: 0, onlyInt: true },
        { name: "points", type: "number", min: 0, onlyInt: true },
        { name: "date", type: "date", required: true },
        { name: "comment", type: "text", max: 500 },
        { name: "issued_by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: [
        "CREATE INDEX idx_fines_player ON fines (player)",
        "CREATE INDEX idx_fines_date ON fines (date)",
      ],
    })
    app.save(fines)

    // ------------------------------------------------------------- payments
    const payments = new Collection({
      type: "base",
      name: "payments",
      listRule: `${ADMIN} || player = @request.auth.id`,
      viewRule: `${ADMIN} || player = @request.auth.id`,
      createRule: ADMIN,
      updateRule: ADMIN,
      deleteRule: ADMIN,
      fields: [
        { name: "player", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "amount", type: "number", required: true, min: 1, onlyInt: true },
        { name: "date", type: "date", required: true },
        { name: "method", type: "select", maxSelect: 1, values: ["MobilePay", "Kontant", "Bankoverførsel", "Andet"] },
        { name: "note", type: "text", max: 500 },
        { name: "registered_by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE INDEX idx_payments_player ON payments (player)"],
    })
    app.save(payments)

    // ------------------------------------------------------------- balances
    const balances = new Collection({
      type: "view",
      name: "balances",
      listRule: AUTH,
      viewRule: AUTH,
      viewQuery: `
        SELECT
          u.id AS id,
          u.name AS name,
          u.number AS number,
          u.active AS active,
          CAST(COALESCE((SELECT SUM(f.amount) FROM fines f WHERE f.player = u.id), 0) AS INTEGER) AS fines_total,
          CAST(COALESCE((SELECT SUM(f.points) FROM fines f WHERE f.player = u.id), 0) AS INTEGER) AS points_total,
          CAST(COALESCE((SELECT COUNT(*) FROM fines f WHERE f.player = u.id), 0) AS INTEGER) AS fines_count,
          CAST(COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.player = u.id), 0) AS INTEGER) AS paid_total,
          CAST(
            COALESCE((SELECT SUM(f.amount) FROM fines f WHERE f.player = u.id), 0)
            - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.player = u.id), 0)
          AS INTEGER) AS balance
        FROM users u
      `,
    })
    app.save(balances)

    // ------------------------------------------------- seed: bødetakster
    const seed = [
      ["Ø01", "Øl", "For sent til træning (>5 min)", 10, 1, "Pr. påbegyndt 5 min", true, "påbegyndt 5 min"],
      ["Ø02", "Øl", "For sent til kamp (>5 min)", 20, 2, "Pr. påbegyndt 5 min", true, "påbegyndt 5 min"],
      ["Ø03", "Øl", "Glemt udstyr (skiftetøj/sko)", 25, 1, "", false, ""],
      ["Ø04", "Øl", "Udeblivelse uden afbud (træning)", 100, 2, "", false, ""],
      ["Ø05", "Øl", "Rødt kort", 100, 4, "", false, ""],
      ["Ø06", "Øl", "2-minutters udvisning for brok", 50, 2, "Pr. udvisning", true, "udvisning"],
      ["Ø07", "Øl", "Brændt straffe", 20, 2, "", true, "straffe"],
      ["Ø08", "Øl", "For lille håndklæde (skal nå rundt om kroppen)", 50, 2, "", false, ""],
      ["Ø09", "Øl", "Ølsjusk", 25, 1, "", false, ""],
      ["Ø10", "Øl", "Bold i loft", 10, 1, "Pr. gang", true, "gang"],
      ["Ø11", "Øl", "Tabt fodboldkamp", 20, 2, "", false, ""],
      ["Ø12", "Øl", "Afbud efter kl 12 på træningsdag", 50, 3, "", false, ""],
      ["Ø13", "Øl", "Udeblivelse uden afbud (Kamp)", 500, 5, "+ en ramme øl", false, ""],
      ["Ø14", "Øl", "Afbud på kampdag", 100, 3, "", false, ""],
      ["Ø15", "Øl", "Træde på kamptøj", 50, 2, "", false, ""],
      ["Ø16", "Øl", "Kongestuds, ankelstrømper, grebet ud", 50, 3, "", false, ""],
      ["F01", "Fest", "Nik og Jay bøde", 100, 4, "F.eks. Kasket til træning m.v.", false, ""],
      ["F02", "Fest", "Månedens Legende", 75, 3, "", false, ""],
      ["F03", "Fest", "Månedens duks", 75, 2, "Færreste bøder på en måned i beløb", false, ""],
      ["S01", "Sæson", "Sæsonbidrag øl", 100, 0, "Månedligt automatisk", false, ""],
    ]

    seed.forEach((row, i) => {
      const r = new Record(fineTypes)
      r.set("code", row[0])
      r.set("category", row[1])
      r.set("description", row[2])
      r.set("amount", row[3])
      r.set("points", row[4])
      r.set("note", row[5])
      r.set("per_unit", row[6])
      r.set("unit_label", row[7])
      r.set("auto_monthly", row[0] === "S01")
      r.set("active", true)
      r.set("sort", (i + 1) * 10)
      app.save(r)
    })

    // ----------------------------------- seed: første bødekasse-administrator
    // Sæt BK_ADMIN_EMAIL og BK_ADMIN_PASSWORD (og evt. BK_ADMIN_NAME) første gang
    // PocketBase startes, så oprettes administratoren automatisk.
    const adminEmail = $os.getenv("BK_ADMIN_EMAIL")
    const adminPassword = $os.getenv("BK_ADMIN_PASSWORD")
    if (adminEmail && adminPassword) {
      const admin = new Record(users)
      admin.setEmail(adminEmail)
      admin.setPassword(adminPassword)
      admin.setVerified(true)
      admin.set("name", $os.getenv("BK_ADMIN_NAME") || "Bødekasse-admin")
      admin.set("role", "admin")
      admin.set("active", true)
      app.save(admin)
    }
  },
  (app) => {
    for (const name of ["balances", "payments", "fines", "fine_types"]) {
      try {
        app.delete(app.findCollectionByNameOrId(name))
      } catch (_) {}
    }
    const users = app.findCollectionByNameOrId("users")
    for (const f of ["role", "active", "number"]) users.fields.removeByName(f)
    users.listRule = "id = @request.auth.id"
    users.viewRule = "id = @request.auth.id"
    users.createRule = ""
    users.updateRule = "id = @request.auth.id"
    users.deleteRule = "id = @request.auth.id"
    users.manageRule = null
    app.save(users)
  },
)
