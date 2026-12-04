/// <reference path="../pb_data/types.d.ts" />

// Danske mailskabeloner (glemt adgangskode) der linker til appens egen side,
// samt app-navn/afsender og app-URL som standard.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users")
  users.resetPasswordTemplate.subject = "Nulstil din adgangskode til Bødekassen"
  users.resetPasswordTemplate.body = `<p>Hej {RECORD:name},</p>
<p>Du (eller nogen andre) har bedt om at nulstille din adgangskode til Bødekassen.</p>
<p><a href="{APP_URL}/adgangskode/{TOKEN}" style="background:#1f3864;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold;display:inline-block">Vælg ny adgangskode</a></p>
<p>Har du ikke bedt om det, kan du bare ignorere denne mail.</p>
<p>Bødekassen · Køge Håndbold Herresenior</p>`
  // Linket bruges også i velkomstmails, så det skal kunne bruges i nogle dage
  users.passwordResetToken.duration = 3 * 24 * 60 * 60
  app.save(users)

  const settings = app.settings()
  settings.meta.appName = "Bødekassen"
  settings.meta.senderName = "Bødekassen"
  if (!settings.meta.appURL || settings.meta.appURL.indexOf("localhost") >= 0 || settings.meta.appURL.indexOf("127.0.0.1") >= 0) {
    settings.meta.appURL = $os.getenv("APP_URL") || "https://xn--bdekasse-54a.com"
  }
  app.save(settings)
})
