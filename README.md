# Bødekassen – Køge Håndbold Herresenior

Mobil-app til holdets bødekasse. Spillerne logger ind og kan se deres egne bøder og saldo, ranglisten og den officielle prisliste. Bødekasse-administratoren giver bøder, registrerer indbetalinger og administrerer spillere og takster.

Appen er en installérbar web-app (PWA): den lægges på hjemmeskærmen på iPhone og Android, åbner i fuld skærm med eget ikon og bundmenu, og kræver ingen App Store.

**Teknologi:** [PocketBase](https://pocketbase.io) (database, login, API) + [SvelteKit](https://svelte.dev) (Svelte 5, bygget som SPA og serveret af PocketBase).

## Funktioner

**Alle spillere**
- Login med e-mail og adgangskode (uden forskel på store/små bogstaver)
- "Glemt adgangskode?" sender et link til at vælge en ny
- Oversigt: egen saldo, bødekassens total, udestående beløb
- Rangliste på point eller beløb – denne måned, sæson eller alle tider
- **Sæsoner og Hall of Fame**: rangliste, titler og statistik følger den aktuelle sæson. Tidligere sæsoner kan vælges under Bøder, Statistik og Wrapped, og *Hall of Fame* viser hver sæsons podie, titler og tal
- Seneste bøder og skyldnerliste
- Alle bøder med filtre (spiller, periode)
- Officiel prisliste (bødetakster)
- **Betal med MobilePay**: knap der åbner MobilePay direkte på holdets MobilePay Box med det skyldige beløb vist (QR-kode på computer)
- Profil: ret navn, skift adgangskode, se egne indbetalinger
- **E-mail** ved nye bøder og sæsonbidrag (kan slås fra)
- **Push-notifikationer** ved nye bøder, indbetalinger, sæsonbidrag, kommentarer og bødeforslag samt ugentlig påmindelse – hver type kan slås til og fra
- **Bødeforslag**: alle kan foreslå en bøde til en holdkammerat (med en kommentar om, hvad der skete). Administratoren får en notifikation og godkender (så oprettes bøden) eller afviser med én knap. Forslagsstilleren kan trække sit forslag tilbage, så længe det venter
- **Reaktioner og kommentarer** på bøder (😂🍺🤡🔥😇👏) – spilleren får en notifikation, når nogen kommenterer en af spillerens bøder
- **Badges og titler** på ranglisten, fx 🏆 Bødekongen, 👑 Månedens bødekonge, ⏰ Altid for sent, 🟥 Brokkehovedet, 🎩 Hattrick (3 bøder på én dag), 😇 Englen (ingen bøder i 30 dage), 💸 Storsponsoren og 🧾 Gældskongen. Sæsonbidraget tæller ikke med
- **Statistik** for hver spiller: placering, bøder pr. måned, yndlingsbøde, dyreste bøde, værste måned, sammenligning med holdets gennemsnit og holdets titler
- **Sæson-Wrapped**: din sæson fortalt som stories, du tapper dig igennem – og kan dele i holdets chat

**Bødekasse-administrator**
- Giv bøde til én eller flere spillere på én gang (med antal for takster "pr. gang", "pr. påbegyndt 5 min", "pr. udvisning")
- Registrér indbetalinger (MobilePay, kontant m.m.) – "Betal"-knap udfylder skyldigt beløb
- Opret, redigér og deaktivér spillere; tildel admin-rolle; nulstil adgangskode
- **Velkomstmail** til nye spillere med link, hvor de selv vælger adgangskode (✉️ sender den igen)
- Redigér bødetakster (ændringer påvirker ikke allerede givne bøder)
- Indstillinger: link, navn og kode for MobilePay Box (seedet med *Bødekassen Talentholdet*, 5819RD) og ugentlig påmindelse (til/fra og beløbsgrænse)
- **Facebook-opslag**: lav en tekst med status, rangliste, periodens bøder, skyldnerliste og MobilePay-link, ret den og kopiér den ind i holdets Facebook-gruppe
- Månedens kåringer: forslag til **F03 Månedens duks** (færrest bøder i beløb sidste måned)
- **Afslut sæson** (Administration): rangliste, titler og statistik starter forfra, og den gamle sæson gemmes i Hall of Fame. Saldoen (gæld og forudbetaling) følger med over i den nye sæson. Ved første opstart dannes sæsoner bagud (1. aug–31. jul) fra den første bøde
- **S01 Sæsonbidrag** tildeles automatisk alle aktive spillere den 1. i hver måned (kan også køres manuelt; ingen får det to gange)

## Installér appen på mobilen

Åbn appens adresse i telefonens browser og log ind:

- **iPhone (Safari):** Tryk på **Del**-knappen → **Føj til hjemmeskærm**.
- **Android (Chrome):** Tryk **Installer** i banneret øverst i appen (eller menuen ⋮ → **Installer app**).

Herefter ligger *Bødekassen* som et ikon på hjemmeskærmen. Appen husker login og henter nye data, når den åbnes igen.

> Installation kræver at appen serveres over **HTTPS** (fx bag Caddy/Nginx eller en hosting med automatisk certifikat). Lokalt virker `localhost`.

## MobilePay

Betalingsknappen bruger linket fra MobilePay Box'ens QR-kode (`https://qr.mobilepay.dk/box/<id>/pay-in`). På en telefon med MobilePay åbner det appen direkte på Box'en.

- **Beløbet udfyldes ikke automatisk.** MobilePay Box-links kan ikke have et forudfyldt beløb. Appen viser derfor det skyldige beløb (tryk for at kopiere) og beder spilleren skrive sit navn i beskeden.
- **Indbetalinger registreres manuelt eller via udtræk.** MobilePay Box har ingen API. Administratoren registrerer indbetalingerne under *Administration → Indbetalinger*, eller giver Claude et udtræk fra Box'en (CSV, Excel, PDF eller skærmbillede) via MCP-værktøjet `import_mobilepay` (se nedenfor).
- **Mobilnummer på spillerne.** Udtrækket matches på betalerens mobilnummer, så giv spillerne et nummer under *Administration → Spillere* (eller med `update_user`). Numrene kan kun ses af administratorer. Matcher en betaling i stedet på navn, gemmes nummeret automatisk til næste gang.

## E-mails

Appen sender to slags mails: **velkomstmail** når administratoren opretter en spiller (med et link, hvor spilleren selv vælger adgangskode), og **"Glemt adgangskode?"** fra login-siden. Linkene peger på `/adgangskode/<token>` og udløber efter 3 døgn (kan ændres i PocketBase-dashboardet under *users → Options → Tokens*); administratoren kan altid sende en ny velkomstmail med ✉️-knappen.

### Resend-API (anbefalet)

Sæt `RESEND_API_KEY`, så sendes alle mails over Resends HTTP-API (port 443) i stedet for SMTP. Det virker også på servere, hvor udgående SMTP-porte er blokeret. Mailene bruger skabeloner, der ligger i Resend, så tekst og design rettes i Resend-dashboardet under *Templates* uden ny deploy:

| Mail | Skabelon (alias) | Variabler |
|---|---|---|
| Velkomstmail | `bk-velkomst` | `NAVN`, `INTRO`, `LINK`, `LOGIN_EMAIL` |
| Glemt adgangskode | `bk-nulstil-adgangskode` | `NAVN`, `LINK` |
| Ny bøde | `bk-ny-boede` | `NAVN`, `BOEDE`, `BELOEB`, `KOMMENTAR`, `GIVET_AF`, `DATO`, `SALDO`, `LINK` |
| Sæsonbidrag (S01) | `bk-saesonbidrag` | `NAVN`, `MAANED`, `BELOEB`, `SALDO`, `LINK` |

Skabelonerne skal være **publiceret** i Resend. Variablerne bruges med `{{{NAVN}}}` osv. og escapes af appen, før de sendes. Afsender er `MAIL_SENDER_ADDRESS`/`MAIL_SENDER_NAME`, hvis de er sat, ellers skabelonens egen afsender.

| Variabel | Eksempel | Beskrivelse |
|---|---|---|
| `RESEND_API_KEY` | `re_…` | API-nøgle med *Sending access* |
| `RESEND_TEMPLATE_INVITE` | `bk-velkomst` | Valgfri – anden skabelon til velkomstmailen |
| `RESEND_TEMPLATE_RESET` | `bk-nulstil-adgangskode` | Valgfri – anden skabelon til "glemt adgangskode" |
| `RESEND_TEMPLATE_FINE` | `bk-ny-boede` | Valgfri – anden skabelon til mail om ny bøde |
| `RESEND_TEMPLATE_MONTHLY` | `bk-saesonbidrag` | Valgfri – anden skabelon til mail om sæsonbidrag |
| `MAIL_SENDER_ADDRESS` | `boeder@xn--bdekasse-54a.com` | Afsenderadresse (domænet skal være verificeret hos udbyderen) |
| `MAIL_SENDER_NAME` | `Bødekassen` | Afsendernavn |
| `APP_URL` | `https://xn--bdekasse-54a.com` | Appens adresse, bruges i linkene |

Mails om nye bøder og sæsonbidrag sendes kun via Resend-API'et (ikke SMTP). De sendes fra en kø med ca. 0,6 sek. imellem, så Resends grænse på 2 kald i sekundet overholdes, når sæsonbidraget tildeles hele holdet. Spillerne kan slå dem fra under **Min profil → E-mails** (gemmes i `users.push_prefs` som `mail_fines`/`mail_monthly`).

**Login-link og app:** Knappen i bøde- og sæsonbidragsmailene er et engangs-login-link (`/link?to=%2Fprofil#t=…`). Det gælder i 24 timer, kan kun bruges én gang og bruges til at logge ind, fx i Safari på iPhone, hvor man ikke deler login med den installerede app. Tokenet står efter `#`, så det kommer aldrig med i server- eller Cloudflare-logs, og det gemmes kun som en hash i `login_links`. Når appen åbnes fra hjemmeskærmen, gemmer den platformen i `users.app_platform` (iPhone/Android/computer). Mailen tilpasser `APP_HINT` efter platformen, og spillerlisten under Admin viser et 📱-mærke. På Android åbner links til siden den installerede app (`handle_links` i manifestet). Det kan iPhone ikke.

**Kassen (`/kasse`):** Siden viser kassens saldo, som er alle indbetalinger minus alle udgifter, samlet indbetalt og udgifterne fordelt på kategori. Alle spillere kan se den. Administratorer registrerer og sletter udgifter på siden, og en udgift kan have en kvittering vedhæftet (billede eller PDF, beskyttet fil). Udgifterne ligger i `expenses`. Via MCP: `add_expense`, `list_expenses` og `delete_expense`. `app_status` viser også `expenses_total_kr` og `cash_balance_kr`.

**Opret uden invitation:** Fjern fluebenet "Send velkomstmail", når du opretter spillere. Så kan du oprette hele truppen og give bøder, uden at nogen får besked. Spillere uden `users.invited` får ingen bøde- eller sæsonbidragsmails. Mails, der springes over, sendes heller ikke senere. Spillerlisten viser "Ikke inviteret" og en knap "Invitér alle". Den sender velkomstmails én ad gangen og sætter `invited`. Logger en spiller ind med en adgangskode fra en administrator, regnes spilleren også som inviteret. Via MCP: `create_user` med `send_invite: false` og `invite_pending` (kør først med `dry_run`). Spillere uden e-mail oprettes med en pladsholder som `navn@ingen-mail.invalid`. De vises som "Mangler e-mail" og springes over, når der inviteres, indtil e-mailen er rettet.

Hver afsendt eller fejlet mail logges (`Resend: mail sendt` / `Resend: mail kunne ikke sendes`) og kan ses i PocketBase-loggen eller med MCP-værktøjet `read_logs`.

### SMTP (alternativ)

Uden `RESEND_API_KEY` bruges SMTP (alle udbydere virker: Resend, Brevo, Postmark, Gmail med app-adgangskode m.fl.) med appens indbyggede HTML:

| Variabel | Eksempel | Beskrivelse |
|---|---|---|
| `SMTP_HOST` | `smtp.resend.com` | SMTP-server |
| `SMTP_PORT` | `587` | 465 (TLS) eller 587 (STARTTLS). Resend tilbyder også 2465 (TLS) og 2587 (STARTTLS) |
| `SMTP_USERNAME` | `resend` | Brugernavn |
| `SMTP_PASSWORD` | `re_…` | Adgangskode / API-nøgle |
| `SMTP_TLS` | `true` | Valgfri – standard er `true` på port 465 |

Mange hostingudbydere (fx Hetzner) blokerer udgående port 25 og 465. Får du `dial tcp …:465: connect: connection timed out` i loggen, så brug Resend-API'et eller skift `SMTP_PORT` til `587` (eller `2587`).

Uden hverken Resend-API eller SMTP opretter administratoren spillerne med en startadgangskode som før.

## Push-notifikationer

Spillerne slår notifikationer til under **Min profil → Notifikationer** og vælger, hvad de vil have besked om:

| Notifikation | Hvornår | Åbner |
|---|---|---|
| 🧾 Ny bøde | Når spilleren får en bøde (med kommentar og ny saldo) | Bøder |
| ✅ Indbetaling registreret | Når en indbetaling registreres | Min profil |
| 📅 Sæsonbidrag | Når S01 tilføjes den 1. i måneden | Min profil |
| ⏰ Ugentlig påmindelse | Søndag kl. 18, hvis saldoen er mindst grænsen under *Administration → Indstillinger* (standard 100 kr.) | Min profil (MobilePay) |

- **Android (Chrome):** virker både i browseren og i den installerede app.
- **iPhone:** kræver iOS 16.4+ og at appen er lagt på hjemmeskærmen (Del → Føj til hjemmeskærm). Appen forklarer det, hvis den åbnes i Safari.

Web Push kræver kryptering, som JS-hooks ikke kan, så PocketBase bygges med en lille Go-udvidelse i `pocketbase/server` (`push.go`). Den kræver et VAPID-nøglepar:

```bash
docker compose run --rm boedekasse /pb/pocketbase vapid   # eller: cd pocketbase/server && go run . vapid
```

| Variabel | Beskrivelse |
|---|---|
| `VAPID_PUBLIC_KEY` | Offentlig nøgle (sendes til browseren) |
| `VAPID_PRIVATE_KEY` | Privat nøgle – hemmelig |
| `VAPID_SUBJECT` | Valgfri kontakt (`mailto:…` eller `https://…`), standard er `APP_URL` |

Uden nøglerne er push slået fra, og appen viser "ikke sat op". Skifter man nøglerne, skal alle slå notifikationer til igen. Afsendte og fejlede notifikationer logges (`Push sendt` / `Push kunne ikke sendes`), og udløbne abonnementer slettes automatisk.

## MCP-server (Claude)

Appen har en indbygget [MCP-server](https://modelcontextprotocol.io) på `/mcp`, så bødekassen kan administreres fra Claude og andre MCP-klienter: læse logs, oprette spillere, give bøder osv.

Der er to måder at give adgang på. Er ingen af dem slået til, svarer `/mcp` med 404.

### 1) Connector i claude.ai (OAuth)

1. Sæt `MCP_ENABLED=true`, og sørg for at `APP_URL` er appens offentlige HTTPS-adresse (fx `https://xn--bdekasse-54a.com`). Deploy.
2. I claude.ai: *Settings → Connectors → Add custom connector*. Navn `Bødekassen`, URL `https://xn--bdekasse-54a.com/mcp`. Lad *OAuth Client ID/Secret* stå tomme.
3. Tryk *Connect*. Bødekassens login-side åbner. Log ind med din administrator-bruger fra appen, og tryk **Giv adgang**.

Det virker på samme måde i Claude Desktop, Claude Code (`claude mcp add --transport http boedekasse https://xn--bdekasse-54a.com/mcp`) og andre klienter, der understøtter MCP-OAuth.

- Kun **aktive brugere med rollen admin** kan give adgang. Det tjekkes ved hvert kald, så adgangen stopper med det samme, hvis brugeren deaktiveres eller mister admin-rollen.
- Bøder og indbetalinger oprettet via MCP registreres i den indloggede administrators navn.
- Access tokens gælder 1 time og fornyes automatisk (refresh tokens gælder 30 dage og skiftes ved hver fornyelse). Kun hashes af tokens gemmes.
- Login-forsøg begrænses til 10 fejl pr. IP pr. kvarter.
- **Tilbagekald adgang:** slet rækkerne i `mcp_oauth_tokens` (og evt. `mcp_oauth_clients`) i PocketBase-dashboardet. Eller fjern admin-rollen fra brugeren.

Endpoints: `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `/oauth/register` (dynamisk klientregistrering), `/oauth/authorize` og `/oauth/token` (authorization code + PKCE S256).

### 2) Fast token

Sæt `MCP_TOKEN` til en lang, tilfældig værdi (mindst 32 tegn), fx fra `openssl rand -hex 32`, og send den som header:

```bash
claude mcp add --transport http boedekasse https://xn--bdekasse-54a.com/mcp \
  --header "Authorization: Bearer <MCP_TOKEN>"
```

Tokenet giver fuld administratoradgang, så behandl det som en adgangskode. Skift det ved at ændre `MCP_TOKEN` og genstarte. Ændringer via tokenet registreres uden "givet af".

### Værktøjer

| Værktøj | Gør |
|---|---|
| `app_status` | Overblik: spillere, bøder, indbetalinger, udestående, mailopsætning, fejl seneste døgn |
| `read_logs` | Læser PocketBase-loggen (API-kald, fejl, cron, mails) med filter på niveau, tidsrum og tekst |
| `list_activity` | Aktivitetsloggen: hvem har gjort hvad (filtrér på spiller, tidsrum, kilde, handling, collection, tekst). Med `include_requests` også spillerens API-kald |
| `list_users` | Spillere med rolle, aktiv-status, trøjenummer, mobilnummer og saldo (`without_phone` viser dem uden nummer) |
| `create_user` | Opretter spiller/admin og sender velkomstmail |
| `update_user` | Ret navn, e-mail, rolle, trøjenummer, mobilnummer; deaktivér med `active=false` |
| `send_invite` | Sender velkomstmailen igen |
| `list_fine_types` | Bødetaksterne |
| `list_fines` | Bøder, filtreret på spiller og periode |
| `give_fine` | Giv bøde til én eller flere spillere (beløb/point beregnes fra taksten) |
| `register_payment` | Registrér indbetaling |
| `import_mobilepay` | Registrér indbetalinger og udgifter fra et MobilePay Box-udtræk (se nedenfor) |
| `import_fines` | Importér historiske bøder (fx fra det gamle regneark) med oprindelig dato – uden mail/push, dubletter springes over |
| `list_expenses` / `add_expense` / `delete_expense` | Kassens udgifter og kassebeholdning |

Spillere kan angives med id, fulde navn, trøjenummer (`#7`) eller mobilnummer – fx *"Giv #7 og Peter Madsen en Ø05"*.

### Udtræk fra MobilePay Box

Giv Claude udtrækket (fil eller skærmbillede) og bed om at registrere indbetalingerne. Claude læser transaktionerne ud og kalder `import_mobilepay`, først som prøvekørsel (`dry_run`) og derefter for alvor. Hver betaling matches til en spiller på:

1. mobilnummer,
2. betalerens navn (= spillerens fulde navn),
3. spillerens fulde navn i beskeden (fx *"for Ole Jensen"*).

Betalinger der ikke kan matches, vises som *ukendt betaler*, så Claude kan spørge, hvem de er fra. Samme transaktion registreres aldrig to gange, og en betaling der ligner en allerede manuelt registreret indbetaling (samme spiller, beløb og dag) springes over, medmindre man beder om det. Udbetalinger og gebyrer (negative beløb) registreres **1:1 som udgifter** i kassen – én udgift pr. transaktion, aldrig lagt sammen. Teksten fra udtrækket bliver udgiftens beskrivelse, modtageren gemmes som *betalt til*, og kategorien gættes (*Gebyr*, *Øl og mad*, ellers *Andet*) men kan angives. Også udgifter importeres kun én gang, og en udgift der ligner en allerede manuelt registreret udgift (samme beløb og dag) springes over, medmindre man beder om det.

Der kan ikke slettes noget via MCP; spillere deaktiveres i stedet. Alle ændringer logges som `MCP: <værktøj>` med hvem der gjorde det, både i PocketBase-loggen (`read_logs`, dashboardet under *Logs*) og i aktivitetsloggen (`list_activity`).

### Aktivitetslog

Alt hvad spillere og administratorer gør, gemmes i collectionen `activity_log` (kun synlig for superusers og via MCP):

- **Oprettelser, rettelser og sletninger** fra appen og PocketBase-dashboardet: bøder, indbetalinger, udgifter, bødeforslag (også godkendt/afvist), reaktioner, kommentarer, profiler, takster, sæsoner, indstillinger m.m. Rettelser gemmes med feltændringer (før/efter). Adgangskoder gemmes aldrig, der står kun at den er ændret.
- **Logins** (adgangskode, login-link fra mail) med IP og browser. Fornyelse af en eksisterende session logges ikke her.
- **Admin-handlinger:** invitationer, sæsonafslutning, sæsonbidrag (også det automatiske den 1. i måneden).
- **Skrivende MCP-kald** med argumenter og resultat.

Samtidig er bruger-id og IP slået til i PocketBase' request-log, og den gemmes i 90 dage. Så kan man også se, hvilke sider og data en spiller har hentet (`list_activity` med `user` og `include_requests=true`). Aktivitetsloggen ryddes for linjer ældre end to år. Spørg fx Claude: *"Hvad har Jonas lavet i dag?"* eller *"Hvem har slettet bøder den seneste måned?"*.

Fortæl holdet at appen logger, hvem der gør hvad.

## Bødetakster

Seedes automatisk ved første opstart (fra den officielle prisliste):

| Kode | Kategori | Bøde | Beløb | Point | Bemærkning |
|---|---|---|---|---|---|
| Ø01 | Øl | For sent til træning (>5 min) | 10 kr | 1 | Pr. påbegyndt 5 min |
| Ø02 | Øl | For sent til kamp (>5 min) | 20 kr | 2 | Pr. påbegyndt 5 min |
| Ø03 | Øl | Glemt udstyr (skiftetøj/sko) | 25 kr | 1 | |
| Ø04 | Øl | Udeblivelse uden afbud (træning) | 100 kr | 2 | |
| Ø05 | Øl | Rødt kort | 100 kr | 4 | |
| Ø06 | Øl | 2-minutters udvisning for brok | 50 kr | 2 | Pr. udvisning |
| Ø07 | Øl | Brændt straffe | 20 kr | 2 | |
| Ø08 | Øl | For lille håndklæde (skal nå rundt om kroppen) | 50 kr | 2 | |
| Ø09 | Øl | Ølsjusk | 25 kr | 1 | |
| Ø10 | Øl | Bold i loft | 10 kr | 1 | Pr. gang |
| Ø11 | Øl | Tabt fodboldkamp | 20 kr | 2 | |
| Ø12 | Øl | Afbud efter kl 12 på træningsdag | 50 kr | 3 | |
| Ø13 | Øl | Udeblivelse uden afbud (Kamp) | 500 kr | 5 | + en ramme øl |
| Ø14 | Øl | Afbud på kampdag | 100 kr | 3 | |
| Ø15 | Øl | Træde på kamptøj | 50 kr | 2 | |
| Ø16 | Øl | Kongestuds, ankelstrømper, grebet ud | 50 kr | 3 | |
| F01 | Fest | Nik og Jay bøde | 100 kr | 4 | F.eks. Kasket til træning m.v. |
| F02 | Fest | Månedens Legende | 75 kr | 3 | |
| F03 | Fest | Månedens duks | 75 kr | 2 | Færreste bøder på en måned i beløb |
| S01 | Sæson | Sæsonbidrag øl | 100 kr | 0 | Månedligt automatisk |

Ved takster med antal ganges både beløb og point med antallet (fx Ø01 × 3 = 30 kr / 3 point). Point kan være negative, fx en takst *Stikker en bøde* med 0 kr og -1 point. Så trækker bøden point fra på ranglisten. Minuspoint tæller ikke med i *Hattrick* og *Englen*.

## Projektstruktur

```
pocketbase/
  pb_migrations/   # datamodel, adgangsregler og seed af takster
  pb_hooks/        # beregning af beløb/point, månedlig S01, admin-endpoints, mails, MCP-server (/mcp)
  server/          # PocketBase-build (Go) med Web Push og mails om bøder/sæsonbidrag
web/               # SvelteKit-frontend (SPA)
Dockerfile         # samlet image: PocketBase + bygget frontend
```

### Datamodel

| Collection | Indhold |
|---|---|
| `users` | Spillere (auth). Ekstra felter: `role` (`player`/`admin`), `active`, `number`, `app_platform`/`app_seen` (installeret app) |
| `player_phones` | Spillernes mobilnumre (kun administratorer kan se dem) |
| `fine_types` | Bødetakster |
| `fines` | Givne bøder. `amount`/`points` beregnes på serveren og gemmes som snapshot |
| `payments` | Indbetalinger. `external_id` er MobilePay-transaktionen ved import (forhindrer dobbeltregistrering) |
| `balances` | View: bøder, point, indbetalt og saldo pr. spiller |
| `settings` | Én post med MobilePay Box-link, -navn og -kode, påmindelse (`push_reminder_enabled`, `push_reminder_min`) og `facebook_group_url` |
| `login_links` | Engangs-login-links fra mails (hash, udløb, brugt). Kun serveren har adgang |
| `expenses` | Udgifter betalt af kassen (dato, beløb, beskrivelse, kategori, udbetalt til, kvittering). Alle kan se dem, kun administratorer kan ændre |
| `push_subscriptions` | Push-abonnementer, ét pr. enhed (kun serveren har adgang). Spillerens valg ligger i `users.push_prefs` |
| `mcp_oauth_*` | OAuth-klienter, -koder og -tokens til MCP-serveren (kun serveren har adgang) |

### Adgangsregler

- Alle indloggede kan se spillere, takster, bøder og saldi (gennemsigtighed er en del af det sjove).
- Indbetalinger kan kun ses af administratoren og spilleren selv.
- Kun brugere med `role = admin` kan oprette/ændre/slette bøder, indbetalinger, takster og spillere.
- En spiller kan selv ændre navn og adgangskode, men ikke sin rolle eller aktiv-status.

## Kom i gang lokalt

Kræver Node 20+ og Go. Byg PocketBase med push-udvidelsen: `cd pocketbase/server && go build -o ../pocketbase .` (en almindelig PocketBase v0.40-binær virker også, men uden push).

```bash
# 1) Start PocketBase – første opstart opretter datamodel, takster og første admin
cd pocketbase
BK_ADMIN_EMAIL=kasserer@example.dk BK_ADMIN_PASSWORD='skift-mig-123' BK_ADMIN_NAME='Kasserer' \
  ./pocketbase serve

# 2) Start frontenden (i et andet terminalvindue) – API kaldes via Vite-proxy
cd web
npm install
npm run dev
```

Åbn http://localhost:5173 og log ind med admin-brugeren. Opret derefter spillerne under **Administration → Spillere**.

> Admin-variablerne bruges kun første gang (når migrationen køres). Man kan også oprette en bruger i PocketBase-dashboardet (http://127.0.0.1:8090/_/) og sætte `role` til `admin`.

## Deploy på Dokploy

Repoet indeholder en `Dockerfile` (PocketBase + bygget frontend i ét image på ca. 60 MB, amd64 og arm64) og en `docker-compose.yml`. Den nemmeste vej er en **Application** i Dokploy:

1. **Opret applikationen:** *Projects → (dit projekt) → Create Service → Application*, fx med navnet `boedekasse`.
2. **Kilde:** Vælg GitHub-repoet `soursuhr/boedekasse` og den branch, der skal deployes.
3. **Build Type:** `Dockerfile`, med Dockerfile Path `Dockerfile`.
4. **Environment:** Sæt variablerne til første opstart:
   ```
   BK_ADMIN_EMAIL=kasserer@eksempel.dk
   BK_ADMIN_PASSWORD=<stærk adgangskode>
   BK_ADMIN_NAME=Kasserer
   PB_SUPERUSER_EMAIL=it@eksempel.dk
   PB_SUPERUSER_PASSWORD=<anden stærk adgangskode>
   PB_TRUSTED_PROXY_HEADERS=X-Forwarded-For
   VAPID_PUBLIC_KEY=<se Push-notifikationer>
   VAPID_PRIVATE_KEY=<se Push-notifikationer>
   ```
   `BK_ADMIN_*` opretter bødekasse-administratoren (login i appen) og bruges kun ved allerførste opstart. `PB_TRUSTED_PROXY_HEADERS` får PocketBase til at se brugernes rigtige IP bag Dokploys proxy (bruges til logs og begrænsning af login-forsøg).

   **Adgang til PocketBase-dashboardet (`/_/`):** `PB_SUPERUSER_EMAIL` og `PB_SUPERUSER_PASSWORD` opretter superuseren ved opstart, eller giver den den nye adgangskode, hvis den findes (som `pocketbase superuser upsert`, men uden at skulle ind i containeren). Adgangskoden skal være mindst 10 tegn. Har du glemt den, så sæt en ny i variablen og genstart. Variablerne kan fjernes igen bagefter.
5. **Advanced → Volumes:** Tilføj et *Volume Mount* med navnet `boedekasse-data` og Mount Path `/pb/pb_data`.
   **Vigtigt:** Uden det mistes alle bøder ved næste deploy.
6. **Domains:** Tilføj jeres domæne (fx `boeder.koge-hb.dk`) med Container Port `8080`, HTTPS slået til og certifikat `Let's Encrypt`. Peg domænets DNS (A-record) på Dokploy-serverens IP.
   **HTTPS er påkrævet**, for at appen kan installeres på mobilen.
7. Tryk **Deploy**. Dokploy venter på containerens healthcheck (`/api/health`).
8. Åbn domænet, log ind som administrator og opret spillerne under *Administration → Spillere*.

**Opdateringer:** Slå *Auto Deploy* til, så Dokploy deployer automatisk ved push. Databasemigrationer køres automatisk, når containeren starter.

**Backup:** Tag backup af volumen `/pb/pb_data`. Det kan gøres i PocketBase-dashboardet under *Settings → Backups*, eventuelt til S3. Alternativt med Dokploys volume-backups, hvis jeres version har dem.

**Docker Compose i stedet:** Man kan også vælge *Create Service → Compose* og bruge `docker-compose.yml`. Sæt de samme miljøvariabler, og tilføj domænet på servicen `boedekasse` med port `8080`.

## Produktion

Frontenden bygges til statiske filer, som PocketBase serverer – så der kun er én proces at drifte:

```bash
cd web && npm run build:pb     # bygger og kopierer til pocketbase/pb_public
cd ../pocketbase && ./pocketbase serve --http=0.0.0.0:8090
```

Eller med Docker:

```bash
docker build -t boedekasse .
docker run -p 8080:8080 -v boedekasse_data:/pb/pb_data \
  -e BK_ADMIN_EMAIL=kasserer@example.dk -e BK_ADMIN_PASSWORD='skift-mig-123' boedekasse
# eller
docker compose up -d --build
```

Husk at tage backup af `pb_data` (kan også sættes op i PocketBase-dashboardet). Frontenden kan alternativt hostes separat – sæt da `PUBLIC_PB_URL` til PocketBase-adressen ved build.
