/// <reference path="../pb_data/types.d.ts" />

// ---------------------------------------------------------------------------
// MCP-server (Model Context Protocol) på /mcp
//
// Gør det muligt at administrere bødekassen fra Claude og andre MCP-klienter:
// læse logs, oprette/redigere spillere, give bøder, registrere indbetalinger m.m.
//
// Transport: "Streamable HTTP" uden sessioner (hver POST er et JSON-RPC-kald).
// Adgang:
//  - OAuth 2.1 (MCP_ENABLED=true): fx som connector i claude.ai. En bødekasse-
//    administrator logger ind og giver adgang. Se lib/oauth.js.
//  - Fast token (MCP_TOKEN): Authorization: Bearer <MCP_TOKEN>, fx til Claude Code.
// Uden nogen af dem er endpointet slået fra. Se README: "MCP-server".
// ---------------------------------------------------------------------------

routerAdd("POST", "/mcp", (e) => {
  return require(`${__hooks}/lib/mcp.js`).handle(e)
})

// Serveren sender ikke beskeder på eget initiativ (ingen SSE-strøm) og har ingen sessioner.
routerAdd("GET", "/mcp", (e) => {
  return e.json(405, { error: "Brug POST." })
})

routerAdd("DELETE", "/mcp", (e) => {
  return e.json(405, { error: "Serveren bruger ikke sessioner." })
})

// ---------------------------------------------------------------- OAuth

routerAdd("GET", "/.well-known/oauth-protected-resource", (e) => {
  return require(`${__hooks}/lib/oauth.js`).protectedResourceMetadata(e)
})

routerAdd("GET", "/.well-known/oauth-protected-resource/mcp", (e) => {
  return require(`${__hooks}/lib/oauth.js`).protectedResourceMetadata(e)
})

routerAdd("GET", "/.well-known/oauth-authorization-server", (e) => {
  return require(`${__hooks}/lib/oauth.js`).authorizationServerMetadata(e)
})

routerAdd("POST", "/oauth/register", (e) => {
  return require(`${__hooks}/lib/oauth.js`).register(e)
})

routerAdd("GET", "/oauth/authorize", (e) => {
  return require(`${__hooks}/lib/oauth.js`).authorizeGet(e)
})

routerAdd("POST", "/oauth/authorize", (e) => {
  return require(`${__hooks}/lib/oauth.js`).authorizePost(e)
})

routerAdd("POST", "/oauth/token", (e) => {
  return require(`${__hooks}/lib/oauth.js`).token(e)
})

// Ryd udløbne koder og tokens op hver nat
cronAdd("mcp_oauth_cleanup", "30 3 * * *", () => {
  const n = require(`${__hooks}/lib/oauth.js`).cleanup($app)
  if (n) $app.logger().info("MCP OAuth: oprydning", "deleted", n)
})
