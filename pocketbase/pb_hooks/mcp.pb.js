/// <reference path="../pb_data/types.d.ts" />

// ---------------------------------------------------------------------------
// MCP-server (Model Context Protocol) på /mcp
//
// Gør det muligt at administrere bødekassen fra Claude og andre MCP-klienter:
// læse logs, oprette/redigere spillere, give bøder, registrere indbetalinger m.m.
//
// Transport: "Streamable HTTP" uden sessioner (hver POST er et JSON-RPC-kald).
// Adgang: Authorization: Bearer <MCP_TOKEN>. Uden MCP_TOKEN er endpointet slået fra.
// Se README: "MCP-server".
// ---------------------------------------------------------------------------

routerAdd("POST", "/mcp", (e) => {
  const mcp = require(`${__hooks}/lib/mcp.js`)
  return mcp.handle(e)
})

// Serveren sender ikke beskeder på eget initiativ (ingen SSE-strøm) og har ingen sessioner.
routerAdd("GET", "/mcp", (e) => {
  return e.json(405, { error: "Brug POST." })
})

routerAdd("DELETE", "/mcp", (e) => {
  return e.json(405, { error: "Serveren bruger ikke sessioner." })
})
