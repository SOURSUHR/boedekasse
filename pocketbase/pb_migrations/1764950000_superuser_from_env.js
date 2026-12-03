/// <reference path="../pb_data/types.d.ts" />

// Opretter en PocketBase-superuser (adgang til /_/ dashboardet) ud fra
// PB_SUPERUSER_EMAIL og PB_SUPERUSER_PASSWORD, hvis der ikke allerede findes en.
migrate((app) => {
  const email = $os.getenv("PB_SUPERUSER_EMAIL")
  const password = $os.getenv("PB_SUPERUSER_PASSWORD")
  if (!email || !password) return

  const existing = app.countRecords("_superusers")
  if (existing > 0) return

  const su = new Record(app.findCollectionByNameOrId("_superusers"))
  su.setEmail(email)
  su.setPassword(password)
  app.save(su)
})
