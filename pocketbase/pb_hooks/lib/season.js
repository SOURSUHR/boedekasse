/// <reference path="../../pb_data/types.d.ts" />

// Tildeler månedlige automatiske bøder (fx S01 "Sæsonbidrag øl") til alle aktive
// spillere. Idempotent: en spiller får højst én bøde pr. takst pr. måned.
// Returnerer antal oprettede bøder.
function pad(n) {
  return n < 10 ? "0" + n : "" + n
}

function monthBounds(year, month /* 1-12 */) {
  const start = `${year}-${pad(month)}-01 00:00:00.000Z`
  const ny = month === 12 ? year + 1 : year
  const nm = month === 12 ? 1 : month + 1
  const end = `${ny}-${pad(nm)}-01 00:00:00.000Z`
  return { start, end }
}

function applyMonthlyFees(app, year, month) {
  const now = new Date()
  year = year || now.getUTCFullYear()
  month = month || now.getUTCMonth() + 1
  const { start, end } = monthBounds(year, month)

  const types = app.findRecordsByFilter("fine_types", "auto_monthly = true && active = true", "sort", 0, 0)
  const players = app.findRecordsByFilter("users", "active = true", "name", 0, 0)

  let created = 0
  const fines = app.findCollectionByNameOrId("fines")

  app.runInTransaction((txApp) => {
    for (const type of types) {
      for (const player of players) {
        const existing = txApp.findRecordsByFilter(
          "fines",
          "player = {:player} && fine_type = {:type} && date >= {:start} && date < {:end}",
          "",
          1,
          0,
          { player: player.id, type: type.id, start, end },
        )
        if (existing.length > 0) continue

        const fine = new Record(fines)
        fine.set("player", player.id)
        fine.set("fine_type", type.id)
        fine.set("quantity", 1)
        fine.set("date", start)
        fine.set("comment", "Automatisk månedlig bøde")
        txApp.save(fine)
        created++
      }
    }
  })

  return created
}

module.exports = { applyMonthlyFees, monthBounds }
