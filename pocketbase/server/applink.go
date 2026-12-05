package main

// Installeret app og login-links i mails.
//
//   - POST /api/bk/app/seen  {platform}: appen melder, at den kører fra
//     hjemmeskærmen (ios/android/desktop). Gemmes på spilleren.
//   - POST /api/bk/link-login {token}: logger ind med et engangs-link fra en
//     mail. Linket gælder i 24 timer og kan kun bruges én gang.
//
// Links i mails ser sådan ud: https://…/link?to=%2Fprofil#t=<token>
// Tokenet står efter # og sendes derfor aldrig til serveren eller Cloudflare
// som en del af URL'en – siden /link sender det i en POST.

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

const loginLinkTTL = 24 * time.Hour

var appPlatforms = map[string]bool{"ios": true, "android": true, "desktop": true}

func registerAppLinks(app *pocketbase.PocketBase) {
	app.OnServe().BindFunc(func(se *core.ServeEvent) error {
		se.Router.POST("/api/bk/app/seen", func(e *core.RequestEvent) error {
			var body struct {
				Platform string `json:"platform"`
			}
			if err := e.BindBody(&body); err != nil || !appPlatforms[body.Platform] {
				return e.BadRequestError("Ugyldig platform.", err)
			}
			user, err := e.App.FindRecordById("users", e.Auth.Id)
			if err != nil {
				return e.NotFoundError("", err)
			}
			// gem kun ved ændring eller højst én gang i døgnet
			seen := user.GetDateTime("app_seen")
			if user.GetString("app_platform") != body.Platform || seen.IsZero() || time.Since(seen.Time()) > 12*time.Hour {
				user.Set("app_platform", body.Platform)
				user.Set("app_seen", types.NowDateTime())
				if err := e.App.Save(user); err != nil {
					return e.BadRequestError("Kunne ikke gemmes.", err)
				}
			}
			return e.NoContent(http.StatusNoContent)
		}).Bind(apis.RequireAuth("users"))

		se.Router.POST("/api/bk/link-login", func(e *core.RequestEvent) error {
			var body struct {
				Token string `json:"token"`
			}
			if err := e.BindBody(&body); err != nil || len(body.Token) < 20 || len(body.Token) > 100 {
				return e.BadRequestError("Ugyldigt link.", err)
			}
			fail := e.BadRequestError("Linket er udløbet eller allerede brugt. Log ind som normalt.", nil)

			var user *core.Record
			err := e.App.RunInTransaction(func(tx core.App) error {
				link, err := tx.FindFirstRecordByData("login_links", "token_hash", hashToken(body.Token))
				if err != nil {
					return fail
				}
				if !link.GetDateTime("used").IsZero() || link.GetDateTime("expires").Time().Before(time.Now()) {
					return fail
				}
				u, err := tx.FindRecordById("users", link.GetString("user"))
				if err != nil || !u.GetBool("active") {
					return fail
				}
				link.Set("used", types.NowDateTime())
				if err := tx.Save(link); err != nil {
					return err
				}
				user = u
				return nil
			})
			if err != nil {
				e.App.Logger().Info("Login-link afvist", "error", err.Error())
				return fail
			}
			e.App.Logger().Info("Login via link fra mail", "user", user.Id)
			return apis.RecordAuthResponse(e, user, "link", nil)
		}).Bind(apis.SkipSuccessActivityLog())

		return se.Next()
	})

	// Logger en spiller ind uden invitation (fx med en adgangskode fra en
	// administrator), regnes spilleren som inviteret fra nu af.
	app.OnRecordAuthRequest("users").BindFunc(func(e *core.RecordAuthRequestEvent) error {
		if e.Record != nil && e.Record.GetDateTime("invited").IsZero() {
			if u, err := e.App.FindRecordById("users", e.Record.Id); err == nil {
				u.Set("invited", types.NowDateTime())
				if err := e.App.Save(u); err != nil {
					e.App.Logger().Warn("Kunne ikke markere spiller som inviteret", "user", u.Id, "error", err.Error())
				}
			}
		}
		return e.Next()
	})

	// Ryd op i udløbne links én gang i timen
	app.Cron().MustAdd("bk_login_links_cleanup", "17 * * * *", func() {
		_, err := app.DB().NewQuery("DELETE FROM login_links WHERE expires < {:now}").
			Bind(dbx.Params{"now": types.NowDateTime().Add(-loginLinkTTL).String()}).Execute()
		if err != nil {
			app.Logger().Warn("Oprydning af login-links fejlede", "error", err.Error())
		}
	})
}

func hashToken(t string) string {
	sum := sha256.Sum256([]byte(t))
	return hex.EncodeToString(sum[:])
}

// loginLink laver et engangs-login-link til target (fx /profil). Fejler det,
// returneres et almindeligt link, så mailen stadig kan sendes.
func loginLink(app core.App, userID, target string) string {
	plain := appURL(app) + target
	buf := make([]byte, 24)
	if _, err := rand.Read(buf); err != nil {
		return plain
	}
	token := base64.RawURLEncoding.EncodeToString(buf)
	col, err := app.FindCollectionByNameOrId("login_links")
	if err != nil {
		return plain
	}
	rec := core.NewRecord(col)
	rec.Set("user", userID)
	rec.Set("token_hash", hashToken(token))
	rec.Set("target", target)
	rec.Set("expires", types.NowDateTime().Add(loginLinkTTL))
	if err := app.Save(rec); err != nil {
		app.Logger().Warn("Login-link kunne ikke oprettes", "error", err.Error())
		return plain
	}
	return appURL(app) + "/link?to=" + url.QueryEscape(target) + "#t=" + token
}

// appHint er en linje til mails, afhængigt af om spilleren har appen installeret
func appHint(user *core.Record) string {
	switch strings.TrimSpace(user.GetString("app_platform")) {
	case "ios":
		return "📱 Har du Bødekassen på hjemmeskærmen, kan du også åbne den derfra. Knappen ovenfor åbner i browseren og logger dig ind automatisk (linket virker én gang i 24 timer)."
	case "android":
		return "📱 Knappen åbner Bødekassen-appen og logger dig ind automatisk (linket virker én gang i 24 timer)."
	case "desktop":
		return "Knappen logger dig ind automatisk (linket virker én gang i 24 timer)."
	default:
		return "📱 Tip: Læg Bødekassen på din telefon som en app, så får du også besked med det samme. iPhone: åbn bødekasse.com i Safari → Del → Føj til hjemmeskærm. Android: åbn i Chrome → ⋮ → Installér app."
	}
}
