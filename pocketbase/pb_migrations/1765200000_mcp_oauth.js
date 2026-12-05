/// <reference path="../pb_data/types.d.ts" />

// OAuth 2.1 til MCP-serveren (så den kan bruges som connector i claude.ai m.fl.)
//  - mcp_oauth_clients: klienter registreret via Dynamic Client Registration
//  - mcp_oauth_codes:   kortlivede authorization codes (PKCE)
//  - mcp_oauth_tokens:  access/refresh tokens (kun hashes gemmes)
// Ingen API-regler: kun serveren (hooks) og superusers kan læse dem.

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users")

    const clients = new Collection({
      type: "base",
      name: "mcp_oauth_clients",
      fields: [
        { name: "client_id", type: "text", required: true, max: 100 },
        { name: "secret_hash", type: "text", max: 100 },
        { name: "client_name", type: "text", max: 200 },
        { name: "redirect_uris", type: "json", maxSize: 20000 },
        { name: "created", type: "autodate", onCreate: true },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_mcp_oauth_clients_cid ON mcp_oauth_clients (client_id)"],
    })
    app.save(clients)

    const codes = new Collection({
      type: "base",
      name: "mcp_oauth_codes",
      fields: [
        { name: "code_hash", type: "text", required: true, max: 100 },
        { name: "client_id", type: "text", required: true, max: 100 },
        { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "redirect_uri", type: "text", required: true, max: 2000 },
        { name: "code_challenge", type: "text", required: true, max: 200 },
        { name: "scope", type: "text", max: 200 },
        { name: "resource", type: "text", max: 2000 },
        { name: "expires", type: "date", required: true },
        { name: "created", type: "autodate", onCreate: true },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_mcp_oauth_codes_hash ON mcp_oauth_codes (code_hash)"],
    })
    app.save(codes)

    const tokens = new Collection({
      type: "base",
      name: "mcp_oauth_tokens",
      fields: [
        { name: "access_hash", type: "text", required: true, max: 100 },
        { name: "refresh_hash", type: "text", required: true, max: 100 },
        { name: "client_id", type: "text", required: true, max: 100 },
        { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "scope", type: "text", max: 200 },
        { name: "access_expires", type: "date", required: true },
        { name: "refresh_expires", type: "date", required: true },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: [
        "CREATE UNIQUE INDEX idx_mcp_oauth_tokens_access ON mcp_oauth_tokens (access_hash)",
        "CREATE UNIQUE INDEX idx_mcp_oauth_tokens_refresh ON mcp_oauth_tokens (refresh_hash)",
      ],
    })
    app.save(tokens)
  },
  (app) => {
    for (const name of ["mcp_oauth_tokens", "mcp_oauth_codes", "mcp_oauth_clients"]) {
      try {
        app.delete(app.findCollectionByNameOrId(name))
      } catch (_) {}
    }
  },
)
