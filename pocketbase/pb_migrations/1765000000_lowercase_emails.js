/// <reference path="../pb_data/types.d.ts" />

// Gør eksisterende e-mails til små bogstaver, så login ikke afhænger af store/små bogstaver.
migrate((app) => {
  const users = app.findAllRecords("users")
  for (const u of users) {
    const email = u.email()
    if (email && email !== email.toLowerCase()) {
      u.setEmail(email.toLowerCase())
      app.saveNoValidate(u)
    }
  }
})
