/// <reference path="../pb_data/types.d.ts" />

// Det sociale lag:
//  - fine_suggestions: spillerne foreslår bøder, bødekasse-administratoren
//    godkender (så oprettes bøden) eller afviser. Alle kan se forslagene.
//  - fine_reactions: emoji-reaktioner på bøder (én pr. emoji pr. spiller)
//  - fine_comments: kommentarer på bøder
// Hvem der foreslår/reagerer/kommenterer sættes altid af serveren (pb_hooks).
const AUTH = '@request.auth.id != ""'
const ADMIN = '@request.auth.role = "admin"'
const EMOJIS = ["😂", "🍺", "🤡", "🔥", "😇", "👏"]

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users")
    const fineTypes = app.findCollectionByNameOrId("fine_types")
    const fines = app.findCollectionByNameOrId("fines")

    const suggestions = new Collection({
      type: "base",
      name: "fine_suggestions",
      listRule: AUTH,
      viewRule: AUTH,
      createRule: `${AUTH} && @request.auth.active = true`,
      updateRule: ADMIN,
      // Forslagsstilleren kan trække sit eget ventende forslag tilbage
      deleteRule: `(suggested_by = @request.auth.id && status = "pending") || ${ADMIN}`,
      fields: [
        { name: "player", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "fine_type", type: "relation", required: true, collectionId: fineTypes.id, maxSelect: 1, cascadeDelete: true },
        { name: "quantity", type: "number", onlyInt: true, min: 1, max: 100 },
        { name: "date", type: "date" },
        { name: "comment", type: "text", max: 300 },
        { name: "suggested_by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "status", type: "select", maxSelect: 1, values: ["pending", "approved", "rejected"] },
        { name: "decided_by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
        { name: "decided_at", type: "date" },
        { name: "reject_reason", type: "text", max: 200 },
        { name: "fine", type: "relation", collectionId: fines.id, maxSelect: 1, cascadeDelete: false },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE INDEX idx_fine_suggestions_status ON fine_suggestions (status, created)"],
    })
    app.save(suggestions)

    const reactions = new Collection({
      type: "base",
      name: "fine_reactions",
      listRule: AUTH,
      viewRule: AUTH,
      createRule: AUTH,
      updateRule: null,
      deleteRule: "user = @request.auth.id",
      fields: [
        { name: "fine", type: "relation", required: true, collectionId: fines.id, maxSelect: 1, cascadeDelete: true },
        { name: "user", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "emoji", type: "select", required: true, maxSelect: 1, values: EMOJIS },
        { name: "created", type: "autodate", onCreate: true },
      ],
      indexes: [
        "CREATE UNIQUE INDEX idx_fine_reactions_unique ON fine_reactions (fine, user, emoji)",
        "CREATE INDEX idx_fine_reactions_fine ON fine_reactions (fine)",
      ],
    })
    app.save(reactions)

    const comments = new Collection({
      type: "base",
      name: "fine_comments",
      listRule: AUTH,
      viewRule: AUTH,
      createRule: AUTH,
      updateRule: null,
      deleteRule: `user = @request.auth.id || ${ADMIN}`,
      fields: [
        { name: "fine", type: "relation", required: true, collectionId: fines.id, maxSelect: 1, cascadeDelete: true },
        { name: "user", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "text", type: "text", required: true, max: 300 },
        { name: "created", type: "autodate", onCreate: true },
      ],
      indexes: ["CREATE INDEX idx_fine_comments_fine ON fine_comments (fine, created)"],
    })
    app.save(comments)
  },
  (app) => {
    for (const name of ["fine_comments", "fine_reactions", "fine_suggestions"]) {
      try {
        app.delete(app.findCollectionByNameOrId(name))
      } catch (_) {}
    }
  },
)
