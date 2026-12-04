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

function assertMailReady(app) {
  if (!app.settings().smtp.enabled) {
    throw new BadRequestError("Der er ikke sat en mailserver (SMTP) op endnu. Se README: 'E-mails'.")
  }
}

// Velkomstmail med link til at vælge adgangskode (gyldigt i den tid PocketBase' reset-token gælder)
function sendInvite(app, user, invitedBy) {
  assertMailReady(app)
  const token = user.newPasswordResetToken()
  const link = `${appUrl(app)}/adgangskode/${token}`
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
}

module.exports = { sendInvite, layout, button }
