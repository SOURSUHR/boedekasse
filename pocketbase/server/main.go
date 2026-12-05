// Bødekassens PocketBase-build: PocketBase' standard-"base" (JS-hooks og
// migrationer) plus Web Push-notifikationer (push.go), som kræver kryptering,
// der ikke kan laves i JS-hooks.
package main

import (
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/plugins/jsvm"
	"github.com/pocketbase/pocketbase/plugins/migratecmd"
	"github.com/pocketbase/pocketbase/tools/hook"
	"github.com/pocketbase/pocketbase/tools/osutils"
)

func main() {
	// "pocketbase vapid": lav VAPID-nøgler til push uden at starte/åbne databasen
	if len(os.Args) > 1 && os.Args[1] == "vapid" {
		printVAPIDKeys()
		return
	}

	app := pocketbase.New()

	// ---------------------------------------------------------------
	// Optional plugin flags:
	// ---------------------------------------------------------------

	var hooksDir string
	app.RootCmd.PersistentFlags().StringVar(
		&hooksDir,
		"hooksDir",
		"",
		"the directory with the JS app hooks",
	)

	var hooksWatch bool
	app.RootCmd.PersistentFlags().BoolVar(
		&hooksWatch,
		"hooksWatch",
		true,
		"auto restart the app on pb_hooks file change; it has no effect on Windows",
	)

	var hooksPool int
	app.RootCmd.PersistentFlags().IntVar(
		&hooksPool,
		"hooksPool",
		15,
		"the total prewarm goja.Runtime instances for the JS app hooks execution",
	)

	var migrationsDir string
	app.RootCmd.PersistentFlags().StringVar(
		&migrationsDir,
		"migrationsDir",
		"",
		"the directory with the user defined migrations",
	)

	var automigrate bool
	app.RootCmd.PersistentFlags().BoolVar(
		&automigrate,
		"automigrate",
		true,
		"enable/disable auto migrations",
	)

	var publicDir string
	app.RootCmd.PersistentFlags().StringVar(
		&publicDir,
		"publicDir",
		defaultPublicDir(),
		"the directory to serve static files",
	)

	var indexFallback bool
	app.RootCmd.PersistentFlags().BoolVar(
		&indexFallback,
		"indexFallback",
		true,
		"fallback the request to index.html on missing static path, e.g. when pretty urls are used with SPA",
	)

	app.RootCmd.ParseFlags(os.Args[1:])

	// ---------------------------------------------------------------
	// Plugins and hooks:
	// ---------------------------------------------------------------

	// load jsvm (pb_hooks and pb_migrations)
	jsvm.MustRegister(app, jsvm.Config{
		MigrationsDir: migrationsDir,
		HooksDir:      hooksDir,
		HooksWatch:    hooksWatch,
		HooksPoolSize: hooksPool,
	})

	// migrate command (with js templates)
	migratecmd.MustRegister(app, app.RootCmd, migratecmd.Config{
		TemplateLang: migratecmd.TemplateLangJS,
		Automigrate:  automigrate,
		Dir:          migrationsDir,
	})

	// Web Push-notifikationer (bøder, indbetalinger, sæsonbidrag, påmindelser)
	registerPush(app)

	// Installeret app + login-links i mails
	registerAppLinks(app)

	// static route to serves files from the provided public dir
	// (if publicDir exists and the route path is not already defined)
	app.OnServe().Bind(&hook.Handler[*core.ServeEvent]{
		Func: func(e *core.ServeEvent) error {
			if !e.Router.HasRoute(http.MethodGet, "/{path...}") {
				static := apis.Static(os.DirFS(publicDir), indexFallback)
				e.Router.GET("/{path...}", func(re *core.RequestEvent) error {
					setStaticCacheHeaders(re.Response.Header(), re.Request.URL.Path)
					return static(re)
				})
			}

			return e.Next()
		},
		Priority: 999, // execute as latest as possible to allow users to provide their own route
	})

	if err := app.Start(); err != nil {
		log.Fatal(err)
	}
}

// the default pb_public dir location is relative to the executable
func defaultPublicDir() string {
	if osutils.IsProbablyGoRun() {
		return "./pb_public"
	}

	return filepath.Join(os.Args[0], "../pb_public")
}

// setStaticCacheHeaders styrer caching af appens filer – også i Cloudflare,
// som ellers gemmer .js-filer (bl.a. service-worker.js) i 4 timer, så
// telefonerne bliver ved med at få en gammel service worker efter en deploy.
func setStaticCacheHeaders(h http.Header, path string) {
	switch {
	case strings.HasPrefix(path, "/_app/immutable/"):
		// filnavne med hash – ændres aldrig
		h.Set("Cache-Control", "public, max-age=31536000, immutable")
	case path == "/service-worker.js", path == "/_app/version.json",
		path == "/manifest.webmanifest", strings.HasSuffix(path, ".html"),
		!strings.Contains(strings.TrimPrefix(path, "/"), "."):
		// service worker, app-skal og SPA-sider: altid frisk fra serveren
		h.Set("Cache-Control", "no-store")
	default:
		// ikoner o.l.
		h.Set("Cache-Control", "public, max-age=3600")
	}
}
