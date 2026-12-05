/// <reference path="../../pb_data/types.d.ts" />

function esc(s) {
  return String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
}

function appUrl(app) {
  return (app.settings().meta.appURL || "").replace(/\/+$/, "")
}

function layout(title, bodyHtml) {
  return `<!doctype html><html lang="da"><body style="margin:0;background:#f3f5f9;font-family:Arial,Helvetica,sans-serif;color:#1b2333">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:#1f3864;color:#fff;padding:18px 24px;font-size:18px;font-weight:bold">${esc(title)}</td></tr>
<tr><td style="padding:24px;font-size:15px;line-height:1.5">${bodyHtml}</td></tr>
<tr><td style="padding:0 24px 20px;color:#667085;font-size:12px">Bødekassen · Køge Håndbold Herresenior</td></tr>
</table></td></tr></table></body></html>`
}

function button(href, label) {
  return `<p style="margin:24px 0"><a href="${esc(href)}" style="background:#1f3864;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold;display:inline-block">${esc(label)}</a></p>`
}

// ---------------------------------------------------------------------------
// Resend HTTP-API (https://resend.com/docs/api-reference/emails/send-email)
// Bruges når RESEND_API_KEY er sat. Mails sendes med skabeloner, der ligger i
// Resend (aliasser nedenfor), så tekst og design rettes i Resend-dashboardet.
// Uden nøglen falder appen tilbage til SMTP med den indbyggede HTML.
// ---------------------------------------------------------------------------
const TEMPLATES = {
  invite: () => env("RESEND_TEMPLATE_INVITE") || "bk-velkomst",
  reset: () => env("RESEND_TEMPLATE_RESET") || "bk-nulstil-adgangskode",
}

function env(k) {
  return ($os.getenv(k) || "").trim()
}

function resendKey() {
  return env("RESEND_API_KEY")
}

function mailEnabled(app) {
  return !!resendKey() || !!app.settings().smtp.enabled
}

function mailInfo(app) {
  const s = app.settings()
  return {
    enabled: mailEnabled(app),
    via: resendKey() ? "resend-api" : s.smtp.enabled ? "smtp" : "",
    host: resendKey() ? "api.resend.com" : s.smtp.host,
    sender: s.meta.senderAddress,
    appURL: s.meta.appURL,
  }
}

function assertMailReady(app) {
  if (!mailEnabled(app)) {
    throw new BadRequestError("Der er ikke sat mail op endnu (RESEND_API_KEY eller SMTP). Se README: 'E-mails'.")
  }
}

function sendTemplate(app, template, to, toName, variables) {
  const meta = app.settings().meta
  const payload = {
    to: [toName ? `${toName.replace(/[<>"]/g, "")} <${to}>` : to],
    template: { id: template, variables: variables },
  }
  if (meta.senderAddress) payload.from = meta.senderName ? `${meta.senderName} <${meta.senderAddress}>` : meta.senderAddress
  const res = $http.send({
    url: "https://api.resend.com/emails",
    method: "POST",
    headers: { "Authorization": "Bearer " + resendKey(), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    timeout: 20,
  })
  if (res.statusCode < 200 || res.statusCode >= 300) {
    const msg = (res.json && (res.json.message || res.json.name)) || res.raw || ""
    app.logger().error("Resend: mail kunne ikke sendes", "template", template, "to", to, "status", res.statusCode, "error", msg)
    throw new Error(`Resend svarede ${res.statusCode}: ${msg}`)
  }
  app.logger().info("Resend: mail sendt", "template", template, "to", to, "id", (res.json && res.json.id) || "")
}

// Velkomstmail med link til at vælge adgangskode (gyldigt i den tid PocketBase' reset-token gælder)
function sendInvite(app, user, invitedBy) {
  assertMailReady(app)
  if (user.email().endsWith(".invalid")) {
    throw new BadRequestError(`${user.getString("name")} har ingen rigtig e-mail endnu. Ret e-mailen først.`)
  }
  const token = user.newPasswordResetToken()
  const link = `${appUrl(app)}/adgangskode/${token}`
  if (resendKey()) {
    sendTemplate(app, TEMPLATES.invite(), user.email(), user.getString("name"), {
      // {{{…}}} i Resend escaper ikke, så værdierne escapes her
      NAVN: esc(user.getString("name") || "spiller"),
      INTRO: invitedBy ? `${esc(invitedBy)} har oprettet dig i holdets bødekasse.` : "Du er blevet oprettet i holdets bødekasse.",
      LINK: esc(link),
      LOGIN_EMAIL: esc(user.email()),
    })
    markInvited(app, user)
    return
  }
  const meta = app.settings().meta
  const html = layout(
    "Velkommen til Bødekassen",
    `<p>Hej ${esc(user.getString("name") || "spiller")},</p>
<p>${invitedBy ? esc(invitedBy) + " har" : "Du er blevet"} oprettet${invitedBy ? " dig" : ""} i holdets bødekasse. Her kan du se dine bøder, ranglisten og betale med MobilePay.</p>
<p>Tryk på knappen for at vælge din adgangskode:</p>
${button(link, "Vælg adgangskode")}
<p>Dit login er din e-mail: <strong>${esc(user.email())}</strong></p>
<p style="color:#667085;font-size:13px">Linket virker kun én gang og udløber efter et stykke tid. Er det udløbet, kan du bruge "Glemt adgangskode?" på login-siden.</p>
<p style="color:#667085;font-size:13px">Tip: Læg appen på hjemmeskærmen – på iPhone via Del → Føj til hjemmeskærm.</p>`,
  )
  app.newMailClient().send(
    new MailerMessage({
      from: { address: meta.senderAddress, name: meta.senderName },
      to: [{ address: user.email(), name: user.getString("name") }],
      subject: "Velkommen til Bødekassen – vælg din adgangskode",
      html,
    }),
  )
  markInvited(app, user)
}

// Gem hvornår spilleren blev inviteret (før det sendes ingen bøde-mails)
function markInvited(app, user) {
  try {
    const u = app.findRecordById("users", user.id)
    u.set("invited", new Date().toISOString())
    app.save(u)
  } catch (err) {
    app.logger().warn("Kunne ikke markere spiller som inviteret", "user", user.id, "error", String(err))
  }
}

// "Glemt adgangskode?" – kaldes fra onMailerRecordPasswordResetSend
function sendPasswordReset(app, user, token) {
  sendTemplate(app, TEMPLATES.reset(), user.email(), user.getString("name"), {
    NAVN: esc(user.getString("name") || "spiller"),
    LINK: esc(`${appUrl(app)}/adgangskode/${token}`),
  })
}

module.exports = { sendInvite, sendPasswordReset, resendKey, mailEnabled, mailInfo, layout, button }
