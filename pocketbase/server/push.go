package main

// Web Push-notifikationer til spillerne.
//
//   - Spilleren slår notifikationer til i appen (Min profil). Browseren giver et
//     push-abonnement, som gemmes i push_subscriptions via /api/bk/push/subscribe.
//   - Når en bøde eller indbetaling oprettes, får spilleren en notifikation på
//     alle sine enheder (hvis typen er slået til i users.push_prefs).
//   - Hver søndag kl. 18 (dansk tid) får spillere, der skylder mindst
//     settings.push_reminder_min kr., en påmindelse (settings.push_reminder_enabled).
//
// Miljøvariabler: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (lav dem med
// "pocketbase vapid") og evt. VAPID_SUBJECT (standard: APP_URL).

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/routine"
)

// Typer af notifikationer – nøglerne i users.push_prefs
const (
	prefFines       = "fines"
	prefPayments    = "payments"
	prefMonthly     = "monthly"
	prefReminders   = "reminders"
	prefSuggestions = "suggestions"
	prefComments    = "comments"
)

type pushMessage struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	URL   string `json:"url"`
	Tag   string `json:"tag,omitempty"`
}

type pusher struct {
	publicKey  string
	privateKey string
	subject    string
	client     *http.Client
	mail       *mailer
}

func (p *pusher) enabled() bool { return p.publicKey != "" && p.privateKey != "" }

var danishMonths = []string{"januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"}

func copenhagen() *time.Location {
	if loc, err := time.LoadLocation("Europe/Copenhagen"); err == nil {
		return loc
	}
	return time.UTC
}

// printVAPIDKeys udskriver et nyt nøglepar ("pocketbase vapid")
func printVAPIDKeys() {
	priv, pub, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Printf("VAPID_PUBLIC_KEY=%s\nVAPID_PRIVATE_KEY=%s\n", pub, priv)
}

func registerPush(app *pocketbase.PocketBase) {
	env := func(k string) string { return strings.TrimSpace(os.Getenv(k)) }
	p := &pusher{
		publicKey:  env("VAPID_PUBLIC_KEY"),
		privateKey: env("VAPID_PRIVATE_KEY"),
		subject:    env("VAPID_SUBJECT"),
		client:     &http.Client{Timeout: 15 * time.Second},
		mail:       newMailer(),
	}
	if p.subject == "" {
		p.subject = env("APP_URL")
	}
	if p.subject == "" {
		p.subject = "https://xn--bdekasse-54a.com"
	}

	app.OnServe().BindFunc(func(se *core.ServeEvent) error {
		if !p.enabled() {
			se.App.Logger().Warn("Push-notifikationer er slået fra: VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY mangler")
		}
		// Kvittering fra service workeren på telefonen: logger at en push er
		// modtaget og om notifikationen kunne vises. Kræver ikke login (service
		// workeren har ikke adgang til login-tokenet) og gemmer kun i loggen.
		se.Router.POST("/api/bk/push/ack", func(e *core.RequestEvent) error {
			var body struct {
				Tag        string `json:"tag"`
				Shown      bool   `json:"shown"`
				Error      string `json:"error"`
				Permission string `json:"permission"`
				Visible    int    `json:"visible"`
			}
			_ = json.NewDecoder(io.LimitReader(e.Request.Body, 2048)).Decode(&body)
			cut := func(s string, n int) string {
				if len(s) > n {
					return s[:n]
				}
				return s
			}
			e.App.Logger().Info("Push modtaget på enhed",
				"tag", cut(body.Tag, 60),
				"shown", body.Shown,
				"error", cut(body.Error, 300),
				"permission", cut(body.Permission, 20),
				"visible", body.Visible,
				"user_agent", cut(e.Request.UserAgent(), 200),
			)
			return e.NoContent(http.StatusNoContent)
		})

		g := se.Router.Group("/api/bk/push")
		g.Bind(apis.RequireAuth("users"))

		g.GET("/config", func(e *core.RequestEvent) error {
			return e.JSON(http.StatusOK, map[string]any{"enabled": p.enabled(), "publicKey": p.publicKey})
		})

		g.POST("/subscribe", func(e *core.RequestEvent) error {
			var body webpush.Subscription
			if err := e.BindBody(&body); err != nil || !strings.HasPrefix(body.Endpoint, "https://") || body.Keys.P256dh == "" || body.Keys.Auth == "" {
				return e.BadRequestError("Ugyldigt push-abonnement.", err)
			}
			col, err := e.App.FindCollectionByNameOrId("push_subscriptions")
			if err != nil {
				return err
			}
			rec, err := e.App.FindFirstRecordByData(col, "endpoint", body.Endpoint)
			if err != nil {
				rec = core.NewRecord(col)
				rec.Set("endpoint", body.Endpoint)
			}
			rec.Set("user", e.Auth.Id)
			rec.Set("p256dh", body.Keys.P256dh)
			rec.Set("auth", body.Keys.Auth)
			ua := e.Request.UserAgent()
			if len(ua) > 300 {
				ua = ua[:300]
			}
			rec.Set("user_agent", ua)
			if err := e.App.Save(rec); err != nil {
				return e.BadRequestError("Abonnementet kunne ikke gemmes.", err)
			}
			return e.JSON(http.StatusOK, map[string]any{"ok": true})
		})

		g.POST("/unsubscribe", func(e *core.RequestEvent) error {
			var body struct {
				Endpoint string `json:"endpoint"`
			}
			if err := e.BindBody(&body); err != nil {
				return e.BadRequestError("Ugyldig forespørgsel.", err)
			}
			recs, _ := e.App.FindRecordsByFilter("push_subscriptions", "endpoint = {:ep} && user = {:u}", "", 0, 0,
				dbx.Params{"ep": body.Endpoint, "u": e.Auth.Id})
			for _, r := range recs {
				_ = e.App.Delete(r)
			}
			return e.JSON(http.StatusOK, map[string]any{"ok": true})
		})

		g.POST("/test", func(e *core.RequestEvent) error {
			if !p.enabled() {
				return e.BadRequestError("Push-notifikationer er ikke sat op på serveren (VAPID-nøgler mangler).", nil)
			}
			n := p.sendToUser(e.App, e.Auth.Id, "", pushMessage{
				Title: "Det virker! 🎉",
				Body:  "Du får nu notifikationer fra Bødekassen på denne enhed.",
				URL:   "/profil",
				Tag:   "test",
			})
			if n == 0 {
				return e.BadRequestError("Ingen notifikation kunne sendes. Slå notifikationer fra og til igen.", nil)
			}
			return e.JSON(http.StatusOK, map[string]any{"sent": n})
		})

		// Send påmindelser nu (kun administrator) – samme som søndagens job
		g.POST("/reminders", func(e *core.RequestEvent) error {
			if e.Auth.GetString("role") != "admin" {
				return e.ForbiddenError("Kun bødekasse-administratorer.", nil)
			}
			if !p.enabled() {
				return e.BadRequestError("Push-notifikationer er ikke sat op på serveren (VAPID-nøgler mangler).", nil)
			}
			players, devices := p.sendReminders(e.App, true)
			return e.JSON(http.StatusOK, map[string]any{"players": players, "devices": devices})
		})

		return se.Next()
	})

	// Ny bøde (også automatisk sæsonbidrag): push og e-mail
	app.OnRecordAfterCreateSuccess("fines").BindFunc(func(e *core.RecordEvent) error {
		// Importerede historiske bøder (import_fines) giver ingen mail/push
		if (p.enabled() || p.mail.enabled()) && !e.Record.GetBool("imported") {
			fine := e.Record
			routine.FireAndForget(func() { p.notifyFine(app, fine) })
		}
		return e.Next()
	})

	// Ny indbetaling
	app.OnRecordAfterCreateSuccess("payments").BindFunc(func(e *core.RecordEvent) error {
		if p.enabled() {
			pay := e.Record
			routine.FireAndForget(func() { p.notifyPayment(app, pay) })
		}
		return e.Next()
	})

	// Nyt bødeforslag: til bødekasse-administratorerne
	app.OnRecordAfterCreateSuccess("fine_suggestions").BindFunc(func(e *core.RecordEvent) error {
		if p.enabled() {
			s := e.Record
			routine.FireAndForget(func() { p.notifySuggestion(app, s) })
		}
		return e.Next()
	})

	// Forslag godkendt/afvist: til den, der foreslog
	app.OnRecordAfterUpdateSuccess("fine_suggestions").BindFunc(func(e *core.RecordEvent) error {
		orig := e.Record.Original()
		if p.enabled() && orig.GetString("status") == "pending" && e.Record.GetString("status") != "pending" {
			s := e.Record
			routine.FireAndForget(func() { p.notifyDecision(app, s) })
		}
		return e.Next()
	})

	// Ny kommentar: til spilleren, der har fået bøden
	app.OnRecordAfterCreateSuccess("fine_comments").BindFunc(func(e *core.RecordEvent) error {
		if p.enabled() {
			c := e.Record
			routine.FireAndForget(func() { p.notifyComment(app, c) })
		}
		return e.Next()
	})

	// Ugentlig påmindelse: jobbet kører hver time og sender søndag kl. 18 dansk tid
	// (uafhængigt af sommer-/vintertid og af cron-tidszonen for de øvrige jobs)
	app.Cron().MustAdd("bk_push_reminder", "0 * * * *", func() {
		now := time.Now().In(copenhagen())
		if now.Weekday() != time.Sunday || now.Hour() != 18 || !p.enabled() {
			return
		}
		p.sendReminders(app, false)
	})
}

// sendToUser sender til alle brugerens enheder og returnerer antal leverede.
// pref = "" sender uanset brugerens valg (fx testnotifikation).
func (p *pusher) sendToUser(app core.App, userID, pref string, msg pushMessage) int {
	if !p.enabled() {
		return 0
	}
	user, err := app.FindRecordById("users", userID)
	if err != nil || !user.GetBool("active") {
		return 0
	}
	if pref != "" && !prefOn(user, pref) {
		return 0
	}
	subs, err := app.FindRecordsByFilter("push_subscriptions", "user = {:u}", "", 0, 0, dbx.Params{"u": userID})
	if err != nil || len(subs) == 0 {
		return 0
	}
	data, _ := json.Marshal(msg)
	sent := 0
	for _, s := range subs {
		resp, err := webpush.SendNotification(data, &webpush.Subscription{
			Endpoint: s.GetString("endpoint"),
			Keys:     webpush.Keys{P256dh: s.GetString("p256dh"), Auth: s.GetString("auth")},
		}, &webpush.Options{
			HTTPClient:      p.client,
			Subscriber:      p.subject,
			VAPIDPublicKey:  p.publicKey,
			VAPIDPrivateKey: p.privateKey,
			TTL:             24 * 60 * 60,
			// webpush-go fylder som standard op til 4096 byte, så den krypterede
			// besked bliver ca. 4,2 KB. Apple (iPhone) tager imod den med 201,
			// men viser den ikke. 2048 er rigeligt til vores korte beskeder.
			RecordSize: 2048,
			Urgency:    webpush.UrgencyNormal,
		})
		if err != nil {
			app.Logger().Error("Push kunne ikke sendes", "user", userID, "tag", msg.Tag, "error", err.Error())
			continue
		}
		resp.Body.Close()
		host := s.GetString("endpoint")
		if i := strings.Index(host, "://"); i >= 0 {
			host = host[i+3:]
		}
		if i := strings.Index(host, "/"); i >= 0 {
			host = host[:i]
		}
		app.Logger().Info("Push-svar", "user", userID, "tag", msg.Tag, "service", host, "status", resp.StatusCode, "apns-id", resp.Header.Get("apns-id"))
		switch {
		case resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone:
			// Abonnementet er udløbet eller trukket tilbage på enheden
			_ = app.Delete(s)
			app.Logger().Info("Push-abonnement udløbet og slettet", "user", userID, "status", resp.StatusCode)
		case resp.StatusCode >= 400:
			app.Logger().Error("Push afvist", "user", userID, "tag", msg.Tag, "status", resp.StatusCode)
		default:
			sent++
		}
	}
	if sent > 0 {
		app.Logger().Info("Push sendt", "user", userID, "tag", msg.Tag, "devices", sent)
	}
	return sent
}

func prefOn(user *core.Record, key string) bool {
	prefs := map[string]bool{}
	raw, _ := json.Marshal(user.Get("push_prefs"))
	_ = json.Unmarshal(raw, &prefs)
	on, ok := prefs[key]
	return !ok || on // ikke valgt = slået til
}

func balanceOf(app core.App, userID string) (int, bool) {
	b, err := app.FindRecordById("balances", userID)
	if err != nil {
		return 0, false
	}
	return b.GetInt("balance"), true
}

// balanceLabel: positiv saldo = skylder, negativ = indbetalt på forskud (udbetales ikke)
func balanceLabel(bal int) string {
	switch {
	case bal > 0:
		return fmt.Sprintf("Du skylder %d kr.", bal)
	case bal < 0:
		return fmt.Sprintf("Du har %d kr. indbetalt på forskud.", -bal)
	default:
		return "Du skylder ingenting."
	}
}

func saldoText(app core.App, userID string) string {
	if bal, ok := balanceOf(app, userID); ok {
		return " " + balanceLabel(bal)
	}
	return ""
}

func (p *pusher) notifyFine(app core.App, fine *core.Record) {
	playerID := fine.GetString("player")
	ft, err := app.FindRecordById("fine_types", fine.GetString("fine_type"))
	if err != nil {
		return
	}
	amount := fine.GetInt("amount")
	label := strings.TrimSpace(ft.GetString("code") + " " + ft.GetString("description"))

	if ft.GetBool("auto_monthly") {
		month, monthYear := "", ""
		if d := fine.GetDateTime("date"); !d.IsZero() {
			t := d.Time().In(copenhagen())
			month = " for " + danishMonths[t.Month()-1]
			monthYear = fmt.Sprintf("%s %d", danishMonths[t.Month()-1], t.Year())
		}
		p.mail.mailFine(app, fine, label, true, monthYear)
		p.sendToUser(app, playerID, prefMonthly, pushMessage{
			Title: "Sæsonbidrag 📅",
			Body:  fmt.Sprintf("%s – %d kr. er tilføjet%s.%s", label, amount, month, saldoText(app, playerID)),
			URL:   "/profil",
			Tag:   "monthly",
		})
		return
	}

	if q := fine.GetInt("quantity"); q > 1 {
		unit := ft.GetString("unit_label")
		if unit == "" {
			unit = "gange"
		}
		label += fmt.Sprintf(" (%d × %s)", q, unit)
	}
	p.mail.mailFine(app, fine, label, false, "")
	body := fmt.Sprintf("%s – %d kr.", label, amount)
	if c := strings.TrimSpace(fine.GetString("comment")); c != "" {
		body += " “" + c + "”"
	}
	p.sendToUser(app, playerID, prefFines, pushMessage{
		Title: "Ny bøde 🧾",
		Body:  body + saldoText(app, playerID),
		URL:   "/boeder",
		Tag:   "fine-" + fine.Id,
	})
}

func (p *pusher) notifyPayment(app core.App, pay *core.Record) {
	playerID := pay.GetString("player")
	method := ""
	if m := pay.GetString("method"); m != "" {
		method = " (" + m + ")"
	}
	p.sendToUser(app, playerID, prefPayments, pushMessage{
		Title: "Indbetaling registreret ✅",
		Body:  fmt.Sprintf("Tak! %d kr.%s er registreret.%s", pay.GetInt("amount"), method, saldoText(app, playerID)),
		URL:   "/profil",
		Tag:   "payment-" + pay.Id,
	})
}

// sendReminders sender til alle, der skylder mindst grænsen. force = send selvom
// den ugentlige påmindelse er slået fra. Returnerer antal spillere og enheder.
func (p *pusher) sendReminders(app core.App, force bool) (int, int) {
	settings, err := app.FindFirstRecordByFilter("settings", "id != ''")
	if err != nil || (!force && !settings.GetBool("push_reminder_enabled")) {
		return 0, 0
	}
	min := settings.GetInt("push_reminder_min")
	if min < 1 {
		min = 1
	}
	rows, err := app.FindRecordsByFilter("balances", "active = true && balance >= {:min}", "", 0, 0, dbx.Params{"min": min})
	if err != nil {
		app.Logger().Error("Påmindelser: saldi kunne ikke hentes", "error", err.Error())
		return 0, 0
	}
	total := 0
	for _, b := range rows {
		total += p.sendToUser(app, b.Id, prefReminders, pushMessage{
			Title: "Husk bødekassen ⏰",
			Body:  fmt.Sprintf("Du skylder %d kr. Tryk for at betale med MobilePay.", b.GetInt("balance")),
			URL:   "/profil",
			Tag:   "reminder",
		})
	}
	app.Logger().Info("Påmindelser sendt", "players", len(rows), "devices", total)
	return len(rows), total
}

func nameOf(app core.App, userID string) string {
	if u, err := app.FindRecordById("users", userID); err == nil {
		return u.GetString("name")
	}
	return "Nogen"
}

func fineLabel(app core.App, typeID string, qty int) string {
	t, err := app.FindRecordById("fine_types", typeID)
	if err != nil {
		return "en bøde"
	}
	l := t.GetString("code") + " " + t.GetString("description")
	if qty > 1 {
		l += fmt.Sprintf(" ×%d", qty)
	}
	return l
}

func (p *pusher) notifySuggestion(app core.App, s *core.Record) {
	admins, err := app.FindRecordsByFilter("users", "role = 'admin' && active = true", "", 0, 0)
	if err != nil {
		return
	}
	by := s.GetString("suggested_by")
	body := fmt.Sprintf("%s foreslår %s til %s.", nameOf(app, by), fineLabel(app, s.GetString("fine_type"), s.GetInt("quantity")), nameOf(app, s.GetString("player")))
	if c := s.GetString("comment"); c != "" {
		body += " »" + c + "«"
	}
	for _, a := range admins {
		if a.Id == by {
			continue
		}
		p.sendToUser(app, a.Id, prefSuggestions, pushMessage{
			Title: "Nyt bødeforslag 🕵️",
			Body:  body,
			URL:   "/boeder#forslag",
			Tag:   "suggestion-" + s.Id,
		})
	}
}

func (p *pusher) notifyDecision(app core.App, s *core.Record) {
	by := s.GetString("suggested_by")
	if by == "" || by == s.GetString("decided_by") {
		return
	}
	label := fineLabel(app, s.GetString("fine_type"), s.GetInt("quantity"))
	player := nameOf(app, s.GetString("player"))
	msg := pushMessage{URL: "/boeder#forslag", Tag: "suggestion-" + s.Id}
	if s.GetString("status") == "approved" {
		msg.Title = "Dit bødeforslag er godkendt ⚖️"
		msg.Body = fmt.Sprintf("%s har fået %s.", player, label)
		msg.URL = "/boeder"
	} else {
		msg.Title = "Dit bødeforslag blev afvist"
		msg.Body = fmt.Sprintf("%s til %s blev ikke godkendt.", label, player)
		if r := s.GetString("reject_reason"); r != "" {
			msg.Body += " »" + r + "«"
		}
	}
	p.sendToUser(app, by, prefSuggestions, msg)
}

func (p *pusher) notifyComment(app core.App, c *core.Record) {
	fine, err := app.FindRecordById("fines", c.GetString("fine"))
	if err != nil {
		return
	}
	player := fine.GetString("player")
	author := c.GetString("user")
	if player == author {
		return
	}
	text := c.GetString("text")
	if r := []rune(text); len(r) > 120 {
		text = string(r[:120]) + "…"
	}
	p.sendToUser(app, player, prefComments, pushMessage{
		Title: fmt.Sprintf("%s kommenterede din bøde 💬", nameOf(app, author)),
		Body:  fmt.Sprintf("%s: »%s«", fineLabel(app, fine.GetString("fine_type"), fine.GetInt("quantity")), text),
		URL:   "/boeder?bode=" + fine.Id,
		Tag:   "comment-" + c.Id,
	})
}
