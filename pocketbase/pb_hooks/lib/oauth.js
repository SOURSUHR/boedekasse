/// <reference path="../../pb_data/types.d.ts" />

// OAuth 2.1-autorisationsserver til MCP-serveren (/mcp).
//
// Følger MCP-specifikationens autorisationsdel:
//  - Protected Resource Metadata (RFC 9728)   /.well-known/oauth-protected-resource[/mcp]
//  - Authorization Server Metadata (RFC 8414) /.well-known/oauth-authorization-server
//  - Dynamic Client Registration (RFC 7591)   POST /oauth/register
//  - Authorization code + PKCE (S256)         /oauth/authorize, POST /oauth/token
//  - Refresh tokens med rotation
//
// Kun aktive bødekasse-administratorer (role = admin) kan give adgang.
// Tokens gemmes kun som SHA-256-hashes.

const SCOPE = "mcp"
const CODE_TTL_SEC = 10 * 60
const ACCESS_TTL_SEC = 60 * 60
const REFRESH_TTL_SEC = 30 * 24 * 60 * 60
const MAX_CLIENTS = 1000
const LOGIN_FAILS_MAX = 10
const LOGIN_FAILS_WINDOW_MS = 15 * 60 * 1000
const REGISTER_MAX_PER_HOUR = 30

// ---------------------------------------------------------------- generelt

function enabled() {
  return ($os.getenv("MCP_ENABLED") || "").trim().toLowerCase() === "true"
}

function baseUrl(app) {
  return (app.settings().meta.appURL || "").replace(/\/+$/, "")
}

function resourceUrl(app) {
  return baseUrl(app) + "/mcp"
}

function nowIso(offsetSec) {
  return new Date(Date.now() + (offsetSec || 0) * 1000).toISOString().replace("T", " ")
}

function expired(record, field) {
  const s = record.getString(field)
  return !s || new Date(s.replace(" ", "T")).getTime() <= Date.now()
}

function hash(s) {
  return $security.sha256(String(s))
}

function newSecret() {
  return $security.randomString(48)
}

function str(v) {
  return v === undefined || v === null ? "" : String(v).trim()
}

function esc(s) {
  return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c])
}

// base64url af SHA-256 (til PKCE S256)
function sha256Base64Url(s) {
  const hex = $security.sha256(String(s))
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
  const bytes = []
  for (let i = 0; i < hex.length; i += 2) bytes.push(parseInt(hex.substr(i, 2), 16))
  let out = ""
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0
    const n = (b0 << 16) | (b1 << 8) | b2
    out += chars[(n >> 18) & 63] + chars[(n >> 12) & 63]
    if (i + 1 < bytes.length) out += chars[(n >> 6) & 63]
    if (i + 2 < bytes.length) out += chars[n & 63]
  }
  return out
}

// Simpel begrænsning pr. IP i hukommelsen (nulstilles ved genstart)
function tooMany(app, key, max, windowMs) {
  const store = app.store()
  const now = Date.now()
  let entry = store.get(key)
  if (!entry || now - entry.start > windowMs) entry = { start: now, n: 0 }
  return { entry, blocked: entry.n >= max, hit: () => store.set(key, { start: entry.start, n: entry.n + 1 }), reset: () => store.remove(key) }
}

function noStore(e) {
  e.response.header().set("Cache-Control", "no-store")
  e.response.header().set("Pragma", "no-cache")
}

function oauthError(e, status, error, description) {
  noStore(e)
  return e.json(status, { error, error_description: description || "" })
}

function validRedirectUri(u) {
  const m = /^(https?):\/\/([^/?#]+)([^#]*)$/i.exec(u)
  if (!m) return false
  const host = m[2].toLowerCase().replace(/:\d+$/, "")
  if (m[1].toLowerCase() === "https") return true
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]"
}

function withParams(uri, params) {
  const qs = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== "")
    .map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(params[k]))
    .join("&")
  return uri + (uri.indexOf("?") >= 0 ? "&" : "?") + qs
}

function findClient(app, clientId) {
  if (!clientId) return null
  try {
    return app.findFirstRecordByFilter("mcp_oauth_clients", "client_id = {:c}", { c: clientId })
  } catch (_) {
    return null
  }
}

function clientRedirectUris(client) {
  // JSON-felter kommer ud som rå bytes (types.JSONRaw)
  try {
    const v = JSON.parse(toString(client.get("redirect_uris")) || "[]")
    return Array.isArray(v) ? v.filter((u) => typeof u === "string") : []
  } catch (_) {
    return []
  }
}

function isActiveAdmin(user) {
  return !!user && user.getString("role") === "admin" && user.getBool("active")
}

// ---------------------------------------------------------------- metadata

function protectedResourceMetadata(e) {
  if (!enabled()) return e.json(404, { error: "MCP OAuth er ikke slået til." })
  const base = baseUrl(e.app)
  return e.json(200, {
    resource: resourceUrl(e.app),
    authorization_servers: [base],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "Bødekassen",
  })
}

function authorizationServerMetadata(e) {
  if (!enabled()) return e.json(404, { error: "MCP OAuth er ikke slået til." })
  const base = baseUrl(e.app)
  return e.json(200, {
    issuer: base,
    authorization_endpoint: base + "/oauth/authorize",
    token_endpoint: base + "/oauth/token",
    registration_endpoint: base + "/oauth/register",
    scopes_supported: [SCOPE],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    code_challenge_methods_supported: ["S256"],
  })
}

// Header til 401-svar fra /mcp, så klienten kan finde login
function wwwAuthenticate(app) {
  return `Bearer resource_metadata="${baseUrl(app)}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"`
}

// ---------------------------------------------------------------- registrering

function register(e) {
  if (!enabled()) return e.json(404, { error: "MCP OAuth er ikke slået til." })
  const rl = tooMany(e.app, "oauth_reg:" + e.realIP(), REGISTER_MAX_PER_HOUR, 3600000)
  if (rl.blocked) return oauthError(e, 429, "invalid_request", "For mange registreringer. Prøv igen senere.")
  rl.hit()

  const body = e.requestInfo().body || {}
  const uris = body.redirect_uris
  if (!Array.isArray(uris) || !uris.length || uris.length > 10) {
    return oauthError(e, 400, "invalid_redirect_uri", "redirect_uris skal være en liste med 1-10 adresser.")
  }
  for (const u of uris) {
    if (typeof u !== "string" || u.length > 2000 || !validRedirectUri(u)) {
      return oauthError(e, 400, "invalid_redirect_uri", "Ugyldig redirect_uri: " + String(u).slice(0, 200))
    }
  }
  const method = str(body.token_endpoint_auth_method) || "none"
  if (["none", "client_secret_post", "client_secret_basic"].indexOf(method) < 0) {
    return oauthError(e, 400, "invalid_client_metadata", "token_endpoint_auth_method understøttes ikke.")
  }
  const grantTypes = Array.isArray(body.grant_types) && body.grant_types.length ? body.grant_types : ["authorization_code", "refresh_token"]
  if (grantTypes.some((g) => g !== "authorization_code" && g !== "refresh_token")) {
    return oauthError(e, 400, "invalid_client_metadata", "grant_types understøttes ikke.")
  }
  if (e.app.countRecords("mcp_oauth_clients") >= MAX_CLIENTS) {
    return oauthError(e, 400, "invalid_request", "Der er registreret for mange klienter.")
  }

  const clientId = "bk_" + $security.randomString(24)
  const secret = method === "none" ? "" : newSecret()
  const name = str(body.client_name).slice(0, 200) || "MCP-klient"
  const r = new Record(e.app.findCollectionByNameOrId("mcp_oauth_clients"))
  r.set("client_id", clientId)
  r.set("secret_hash", secret ? hash(secret) : "")
  r.set("client_name", name)
  r.set("redirect_uris", uris)
  e.app.save(r)
  e.app.logger().info("MCP OAuth: klient registreret", "client_id", clientId, "client_name", name)

  const out = {
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: name,
    redirect_uris: uris,
    grant_types: grantTypes,
    response_types: ["code"],
    token_endpoint_auth_method: method,
    scope: SCOPE,
  }
  if (secret) {
    out.client_secret = secret
    out.client_secret_expires_at = 0
  }
  noStore(e)
  return e.json(201, out)
}

// ---------------------------------------------------------------- authorize

function page(title, bodyHtml) {
  return `<!doctype html><html lang="da"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>
body{margin:0;background:#f3f5f9;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;color:#1b2333}
.card{max-width:420px;margin:40px auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,.06)}
.head{background:#1f3864;color:#fff;padding:18px 24px;font-size:18px;font-weight:700}
.body{padding:24px;font-size:15px;line-height:1.5}
label{display:block;font-weight:600;margin:14px 0 6px}
input[type=email],input[type=password]{width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid #cfd6e4;border-radius:8px;font-size:16px}
.btns{display:flex;gap:10px;margin-top:22px}
button{flex:1;padding:12px;border-radius:8px;border:0;font-size:15px;font-weight:700;cursor:pointer}
.ok{background:#1f3864;color:#fff}.no{background:#e9edf4;color:#1b2333}
.err{background:#fdecec;color:#a11;padding:10px 12px;border-radius:8px;margin-bottom:12px}
.muted{color:#667085;font-size:13px}
code{background:#f3f5f9;padding:1px 5px;border-radius:4px}
</style></head><body><div class="card"><div class="head">${esc(title)}</div><div class="body">${bodyHtml}</div></div></body></html>`
}

function sendPage(e, status, title, bodyHtml) {
  noStore(e)
  e.response.header().set("X-Frame-Options", "DENY")
  e.response.header().set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
  e.response.header().set("Referrer-Policy", "no-referrer")
  return e.html(status, page(title, bodyHtml))
}

function errorPage(e, msg) {
  return sendPage(e, 400, "Kan ikke give adgang", `<p>${esc(msg)}</p><p class="muted">Gå tilbage til appen, du kom fra, og prøv at forbinde igen.</p>`)
}

// Fælles validering af parametrene til /oauth/authorize (GET og POST)
function readAuthorizeParams(e, src) {
  const p = {
    response_type: str(src.response_type),
    client_id: str(src.client_id),
    redirect_uri: str(src.redirect_uri),
    code_challenge: str(src.code_challenge),
    code_challenge_method: str(src.code_challenge_method),
    state: str(src.state),
    scope: str(src.scope),
    resource: str(src.resource),
  }
  const client = findClient(e.app, p.client_id)
  if (!client) return { fatal: "Ukendt klient (client_id). Forbind igen fra appen." }
  const uris = clientRedirectUris(client)
  if (!p.redirect_uri && uris.length === 1) p.redirect_uri = uris[0]
  if (uris.indexOf(p.redirect_uri) < 0) return { fatal: "redirect_uri passer ikke til klientens registrering." }

  const fail = (error, desc) => ({ redirect: withParams(p.redirect_uri, { error, error_description: desc, state: p.state }) })
  if (p.response_type !== "code") return fail("unsupported_response_type", "Kun response_type=code understøttes.")
  if (!p.code_challenge || p.code_challenge_method !== "S256") return fail("invalid_request", "PKCE med S256 er påkrævet.")
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(p.code_challenge)) return fail("invalid_request", "Ugyldig code_challenge.")
  if (p.scope && p.scope.split(/\s+/).some((s) => s !== SCOPE)) return fail("invalid_scope", "Ukendt scope.")
  if (p.resource && p.resource.replace(/\/+$/, "") !== resourceUrl(e.app)) return fail("invalid_target", "Ukendt resource.")
  return { p, client }
}

function loginForm(e, p, client, errorMsg, email) {
  const host = (/^https?:\/\/([^/?#]+)/i.exec(p.redirect_uri) || [])[1] || p.redirect_uri
  const hidden = Object.keys(p)
    .map((k) => `<input type="hidden" name="${esc(k)}" value="${esc(p[k])}">`)
    .join("")
  return sendPage(
    e,
    errorMsg ? 401 : 200,
    "Forbind til Bødekassen",
    `${errorMsg ? `<div class="err">${esc(errorMsg)}</div>` : ""}
<p><strong>${esc(client.getString("client_name"))}</strong> vil have administratoradgang til Bødekassen: se spillere, bøder og logs, oprette spillere, give bøder og registrere indbetalinger.</p>
<p class="muted">Du sendes tilbage til <code>${esc(host)}</code>. Log kun ind, hvis du selv har startet forbindelsen.</p>
<form method="post" action="/oauth/authorize">
${hidden}
<label for="email">E-mail</label>
<input id="email" name="email" type="email" autocomplete="username" required value="${esc(email || "")}">
<label for="password">Adgangskode</label>
<input id="password" name="password" type="password" autocomplete="current-password" required>
<div class="btns">
<button class="no" type="submit" name="decision" value="deny" formnovalidate>Afvis</button>
<button class="ok" type="submit" name="decision" value="approve">Giv adgang</button>
</div>
</form>
<p class="muted">Kun bødekasse-administratorer kan give adgang.</p>`,
  )
}

function authorizeGet(e) {
  if (!enabled()) return e.json(404, { error: "MCP OAuth er ikke slået til." })
  const r = readAuthorizeParams(e, e.requestInfo().query || {})
  if (r.fatal) return errorPage(e, r.fatal)
  if (r.redirect) return e.redirect(302, r.redirect)
  return loginForm(e, r.p, r.client, "", "")
}

function authorizePost(e) {
  if (!enabled()) return e.json(404, { error: "MCP OAuth er ikke slået til." })
  const body = e.requestInfo().body || {}
  const r = readAuthorizeParams(e, body)
  if (r.fatal) return errorPage(e, r.fatal)
  if (r.redirect) return e.redirect(302, r.redirect)
  const { p, client } = r

  if (str(body.decision) !== "approve") {
    return e.redirect(302, withParams(p.redirect_uri, { error: "access_denied", error_description: "Adgang afvist.", state: p.state }))
  }

  const rl = tooMany(e.app, "oauth_login:" + e.realIP(), LOGIN_FAILS_MAX, LOGIN_FAILS_WINDOW_MS)
  if (rl.blocked) return loginForm(e, p, client, "For mange forkerte forsøg. Vent et kvarter og prøv igen.", "")

  const email = str(body.email).toLowerCase()
  const password = String(body.password || "")
  let user = null
  try {
    user = e.app.findFirstRecordByFilter("users", "email = {:e}", { e: email })
  } catch (_) {}
  if (!user || !password || !user.validatePassword(password)) {
    rl.hit()
    e.app.logger().warn("MCP OAuth: forkert login", "email", email, "ip", e.realIP())
    return loginForm(e, p, client, "Forkert e-mail eller adgangskode.", email)
  }
  if (!isActiveAdmin(user)) {
    e.app.logger().warn("MCP OAuth: afvist, ikke administrator", "user", user.id)
    return loginForm(e, p, client, "Kun aktive bødekasse-administratorer kan give adgang.", email)
  }
  rl.reset()

  const code = newSecret()
  const rec = new Record(e.app.findCollectionByNameOrId("mcp_oauth_codes"))
  rec.set("code_hash", hash(code))
  rec.set("client_id", p.client_id)
  rec.set("user", user.id)
  rec.set("redirect_uri", p.redirect_uri)
  rec.set("code_challenge", p.code_challenge)
  rec.set("scope", SCOPE)
  rec.set("resource", p.resource)
  rec.set("expires", nowIso(CODE_TTL_SEC))
  e.app.save(rec)
  e.app.logger().info("MCP OAuth: adgang givet", "user", user.id, "name", user.getString("name"), "client", client.getString("client_name"))

  return e.redirect(302, withParams(p.redirect_uri, { code, state: p.state, iss: baseUrl(e.app) }))
}

// ---------------------------------------------------------------- token

function authenticateClient(e, body) {
  let clientId = str(body.client_id)
  let secret = str(body.client_secret)
  const auth = e.request.header.get("Authorization") || ""
  const m = /^Basic\s+(.+)$/i.exec(auth)
  if (m) {
    const raw = decodeBasic(m[1])
    if (raw && raw.indexOf(":") > 0) {
      const i = raw.indexOf(":")
      clientId = decodeURIComponent(raw.slice(0, i))
      secret = decodeURIComponent(raw.slice(i + 1))
    }
  }
  const client = findClient(e.app, clientId)
  if (!client) return null
  const secretHash = client.getString("secret_hash")
  if (secretHash && !(secret && $security.equal(hash(secret), secretHash))) return null
  return client
}

function decodeBasic(b64) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
  const s = String(b64).replace(/[^A-Za-z0-9+/]/g, "")
  let bits = 0
  let val = 0
  const bytes = []
  for (const c of s) {
    val = (val << 6) | chars.indexOf(c)
    bits += 6
    if (bits >= 8) {
      bits -= 8
      bytes.push((val >> bits) & 255)
    }
  }
  try {
    return decodeURIComponent(bytes.map((b) => "%" + ("0" + b.toString(16)).slice(-2)).join(""))
  } catch (_) {
    return ""
  }
}

function issueTokens(e, clientId, userId, existing) {
  const access = newSecret()
  const refresh = newSecret()
  const rec = existing || new Record(e.app.findCollectionByNameOrId("mcp_oauth_tokens"))
  rec.set("access_hash", hash(access))
  rec.set("refresh_hash", hash(refresh))
  rec.set("client_id", clientId)
  rec.set("user", userId)
  rec.set("scope", SCOPE)
  rec.set("access_expires", nowIso(ACCESS_TTL_SEC))
  rec.set("refresh_expires", nowIso(REFRESH_TTL_SEC))
  e.app.save(rec)
  noStore(e)
  return e.json(200, {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TTL_SEC,
    refresh_token: refresh,
    scope: SCOPE,
  })
}

function token(e) {
  if (!enabled()) return e.json(404, { error: "MCP OAuth er ikke slået til." })
  const body = e.requestInfo().body || {}
  const client = authenticateClient(e, body)
  if (!client) return oauthError(e, 401, "invalid_client", "Ukendt klient eller forkert client_secret.")
  const clientId = client.getString("client_id")
  const grant = str(body.grant_type)

  if (grant === "authorization_code") {
    const code = str(body.code)
    let rec = null
    try {
      rec = e.app.findFirstRecordByFilter("mcp_oauth_codes", "code_hash = {:h}", { h: hash(code) })
    } catch (_) {}
    if (!code || !rec) return oauthError(e, 400, "invalid_grant", "Ugyldig eller allerede brugt kode.")
    // Koden kan kun bruges én gang
    e.app.delete(rec)
    if (expired(rec, "expires")) return oauthError(e, 400, "invalid_grant", "Koden er udløbet.")
    if (rec.getString("client_id") !== clientId) return oauthError(e, 400, "invalid_grant", "Koden tilhører en anden klient.")
    if (str(body.redirect_uri) && str(body.redirect_uri) !== rec.getString("redirect_uri")) {
      return oauthError(e, 400, "invalid_grant", "redirect_uri passer ikke.")
    }
    const verifier = str(body.code_verifier)
    if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier) || sha256Base64Url(verifier) !== rec.getString("code_challenge")) {
      return oauthError(e, 400, "invalid_grant", "PKCE-verifikation fejlede.")
    }
    let user = null
    try {
      user = e.app.findRecordById("users", rec.getString("user"))
    } catch (_) {}
    if (!isActiveAdmin(user)) return oauthError(e, 400, "invalid_grant", "Brugeren er ikke længere administrator.")
    return issueTokens(e, clientId, user.id, null)
  }

  if (grant === "refresh_token") {
    const rt = str(body.refresh_token)
    let rec = null
    try {
      rec = e.app.findFirstRecordByFilter("mcp_oauth_tokens", "refresh_hash = {:h}", { h: hash(rt) })
    } catch (_) {}
    if (!rt || !rec || rec.getString("client_id") !== clientId) return oauthError(e, 400, "invalid_grant", "Ugyldigt refresh token.")
    if (expired(rec, "refresh_expires")) {
      e.app.delete(rec)
      return oauthError(e, 400, "invalid_grant", "Refresh token er udløbet.")
    }
    let user = null
    try {
      user = e.app.findRecordById("users", rec.getString("user"))
    } catch (_) {}
    if (!isActiveAdmin(user)) {
      e.app.delete(rec)
      return oauthError(e, 400, "invalid_grant", "Brugeren er ikke længere administrator.")
    }
    // Rotation: det gamle refresh token holder op med at virke
    return issueTokens(e, clientId, user.id, rec)
  }

  return oauthError(e, 400, "unsupported_grant_type", "grant_type understøttes ikke.")
}

// ---------------------------------------------------------------- brug i /mcp

// Returnerer brugeren bag et gyldigt access token, ellers null
function userForAccessToken(app, accessToken) {
  if (!enabled() || !accessToken) return null
  let rec = null
  try {
    rec = app.findFirstRecordByFilter("mcp_oauth_tokens", "access_hash = {:h}", { h: hash(accessToken) })
  } catch (_) {
    return null
  }
  if (expired(rec, "access_expires")) return null
  let user = null
  try {
    user = app.findRecordById("users", rec.getString("user"))
  } catch (_) {
    return null
  }
  return isActiveAdmin(user) ? user : null
}

// Oprydning i udløbne koder og tokens
function cleanup(app) {
  const now = nowIso(0)
  let n = 0
  app.findRecordsByFilter("mcp_oauth_codes", "expires < {:now}", "", 0, 0, { now }).forEach((r) => {
    app.delete(r)
    n++
  })
  app.findRecordsByFilter("mcp_oauth_tokens", "refresh_expires < {:now}", "", 0, 0, { now }).forEach((r) => {
    app.delete(r)
    n++
  })
  return n
}

module.exports = {
  enabled,
  protectedResourceMetadata,
  authorizationServerMetadata,
  wwwAuthenticate,
  register,
  authorizeGet,
  authorizePost,
  token,
  userForAccessToken,
  cleanup,
}
