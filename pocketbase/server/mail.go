package main

// E-mails ved nye bøder og sæsonbidrag via Resends HTTP-API med skabeloner,
// der ligger i Resend (bk-ny-boede og bk-saesonbidrag). Mails sendes fra én
// kø med lidt pause imellem, så Resends grænse (2 kald/sek.) ikke rammes, når
// sæsonbidraget tildeles hele holdet på én gang.
//
// Miljøvariabler: RESEND_API_KEY (samme som velkomstmails),
// RESEND_TEMPLATE_FINE og RESEND_TEMPLATE_MONTHLY (valgfri andre skabeloner).

import (
	"bytes"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/pocketbase/pocketbase/core"
)

// Nøgler i users.push_prefs for e-mails (mangler en nøgle, er den slået til)
const (
	prefMailFines   = "mail_fines"
	prefMailMonthly = "mail_monthly"
)

type mailJob struct {
	app      core.App
	template string
	to       string
	toName   string
	subject  string
	vars     map[string]string
}

type mailer struct {
	key             string
	apiURL          string
	templateFine    string
	templateMonthly string
	client          *http.Client
	queue           chan mailJob
}

func newMailer() *mailer {
	env := func(k, def string) string {
		if v := strings.TrimSpace(os.Getenv(k)); v != "" {
			return v
		}
		return def
	}
	m := &mailer{
		key:             env("RESEND_API_KEY", ""),
		apiURL:          env("RESEND_API_URL", "https://api.resend.com/emails"),
		templateFine:    env("RESEND_TEMPLATE_FINE", "bk-ny-boede"),
		templateMonthly: env("RESEND_TEMPLATE_MONTHLY", "bk-saesonbidrag"),
		client:          &http.Client{Timeout: 20 * time.Second},
		queue:           make(chan mailJob, 500),
	}
	if m.enabled() {
		go m.worker()
	}
	return m
}

func (m *mailer) enabled() bool { return m != nil && m.key != "" }

func (m *mailer) worker() {
	for job := range m.queue {
		m.send(job)
		time.Sleep(600 * time.Millisecond)
	}
}

func (m *mailer) enqueue(job mailJob) {
	select {
	case m.queue <- job:
	default:
		job.app.Logger().Error("Resend: mailkøen er fuld – mail droppet", "template", job.template, "to", job.to)
	}
}

func (m *mailer) send(job mailJob) {
	meta := job.app.Settings().Meta
	payload := map[string]any{
		"to":       []string{fmt.Sprintf("%s <%s>", strings.NewReplacer("<", "", ">", "", `"`, "").Replace(job.toName), job.to)},
		"subject":  job.subject,
		"template": map[string]any{"id": job.template, "variables": job.vars},
	}
	if meta.SenderAddress != "" {
		if meta.SenderName != "" {
			payload["from"] = fmt.Sprintf("%s <%s>", meta.SenderName, meta.SenderAddress)
		} else {
			payload["from"] = meta.SenderAddress
		}
	}
	body, _ := json.Marshal(payload)

	for attempt := 1; attempt <= 3; attempt++ {
		req, _ := http.NewRequest(http.MethodPost, m.apiURL, bytes.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+m.key)
		req.Header.Set("Content-Type", "application/json")
		resp, err := m.client.Do(req)
		if err != nil {
			job.app.Logger().Error("Resend: mail kunne ikke sendes", "template", job.template, "to", job.to, "error", err.Error())
			return
		}
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		resp.Body.Close()
		if resp.StatusCode == http.StatusTooManyRequests && attempt < 3 {
			time.Sleep(time.Duration(attempt) * 1500 * time.Millisecond)
			continue
		}
		var res struct {
			ID      string `json:"id"`
			Message string `json:"message"`
		}
		_ = json.Unmarshal(raw, &res)
		if resp.StatusCode >= 300 {
			job.app.Logger().Error("Resend: mail kunne ikke sendes", "template", job.template, "to", job.to, "status", resp.StatusCode, "error", res.Message)
			return
		}
		job.app.Logger().Info("Resend: mail sendt", "template", job.template, "to", job.to, "id", res.ID)
		return
	}
}

func appURL(app core.App) string {
	u := strings.TrimRight(app.Settings().Meta.AppURL, "/")
	if u == "" {
		u = "https://xn--bdekasse-54a.com"
	}
	return u
}

// mailFine sætter en mail i kø om en ny bøde (eller sæsonbidrag, monthly=true)
func (m *mailer) mailFine(app core.App, fine *core.Record, label string, monthly bool, month string) {
	if !m.enabled() {
		return
	}
	user, err := app.FindRecordById("users", fine.GetString("player"))
	if err != nil || !user.GetBool("active") || user.Email() == "" {
		return
	}
	pref, template := prefMailFines, m.templateFine
	if monthly {
		pref, template = prefMailMonthly, m.templateMonthly
	}
	if !prefOn(user, pref) {
		return
	}
	// Spillere, der er oprettet uden invitation, får ingen mails endnu
	if user.GetDateTime("invited").IsZero() {
		app.Logger().Debug("Mail ikke sendt: spilleren er ikke inviteret endnu", "user", user.Id, "template", template)
		return
	}

	name := user.GetString("name")
	amount := fine.GetInt("amount")
	saldo, saldoLabel := "–", "Saldo"
	if bal, ok := balanceOf(app, user.Id); ok {
		switch {
		case bal < 0:
			saldo, saldoLabel = fmt.Sprintf("%d kr.", -bal), "Indbetalt på forskud"
		case bal > 0:
			saldo, saldoLabel = fmt.Sprintf("%d kr.", bal), "Du skylder nu i alt"
		default:
			saldo, saldoLabel = "0 kr.", "Du skylder"
		}
	}
	vars := map[string]string{
		"NAVN":        html.EscapeString(firstNonEmpty(name, "spiller")),
		"BELOEB":      fmt.Sprintf("%d kr.", amount),
		"SALDO":       html.EscapeString(saldo),
		"SALDO_LABEL": html.EscapeString(saldoLabel),
		"LINK":        html.EscapeString(loginLink(app, user.Id, "/profil")),
		"APP_HINT":    html.EscapeString(appHint(user)),
	}

	var subject string
	if monthly {
		vars["MAANED"] = html.EscapeString(month)
		subject = fmt.Sprintf("Sæsonbidrag for %s – %d kr.", month, amount)
	} else {
		vars["BOEDE"] = html.EscapeString(label)
		comment := strings.TrimSpace(fine.GetString("comment"))
		vars["KOMMENTAR"] = html.EscapeString(firstNonEmpty(comment, "–"))
		issuer := "bødekasse-administratoren"
		if by, err := app.FindRecordById("users", fine.GetString("issued_by")); err == nil && by.GetString("name") != "" {
			issuer = by.GetString("name")
		}
		vars["GIVET_AF"] = html.EscapeString(issuer)
		if d := fine.GetDateTime("date"); !d.IsZero() {
			t := d.Time().In(copenhagen())
			vars["DATO"] = fmt.Sprintf("%d. %s %d", t.Day(), danishMonths[t.Month()-1], t.Year())
		}
		subject = fmt.Sprintf("Ny bøde: %s – %d kr.", label, amount)
	}

	m.enqueue(mailJob{app: app, template: template, to: user.Email(), toName: name, subject: subject, vars: vars})
}

func firstNonEmpty(s ...string) string {
	for _, v := range s {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}
