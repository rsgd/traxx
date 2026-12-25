# TRÄXX

Eine kleine App für die Familie: Kinder erfassen ihre täglichen Aufgaben (Trinken, Toilette, Zähne putzen, Tablette), die Eltern sehen die Woche im Überblick. Es gibt keine Accounts: Jedes Kind meldet sich mit seinem Vornamen an, die Eltern mit ihrem Passwort.

Die App läuft im Browser und lässt sich auf iPhone und iPad zum Home-Bildschirm hinzufügen.

## Was die App kann

**Für Kinder**

- **Ein Tipp erfasst:** Jede Aufgabe ist ein großer runder Button in ihrer Farbe. Konfetti bestätigt den Eintrag, „Rückgängig“ nimmt ihn zurück.
- **Auswahl:** Aufgaben mit Antworten (Trinkmenge, Toilette klein/groß) öffnen ein Sheet. Dort lässt sich auch „vor 5, 15 oder 30 Minuten“ wählen.
- **Timer:** Zähneputzen startet einen Timer über den ganzen Bildschirm. Der Bildschirm bleibt dabei an.
- **Sperrzeit:** Nach einem Eintrag ist die Aufgabe für eine einstellbare Zeit gesperrt. Der Ring am Button zeigt, wann sie wieder frei ist.
- **Logbuch:** Die zweite Ansicht der Kinder (Umschalter unten) zeigt pro Tag eine Übersicht je Aufgabe und den Verlauf. Die letzten sieben Tage lassen sich ansehen.
- **Offline:** Einträge funktionieren ohne Netz und werden gesendet, sobald es wieder Verbindung gibt.

**Für Eltern** (mit dem Eltern-Passwort)

- **Wochenraster** pro Kind: Aufgaben als Zeilen, Tage als Spalten.
- **Tagesprotokoll:** Einträge nachtragen und löschen.
- **Eigene Aufgaben:** Aufgaben, die die Eltern eintragen (z. B. Windel trocken/nass), sieht das Kind nicht.
- **Erinnerungen:** Pro Aufgabe lassen sich Uhrzeiten festlegen. Fehlt bis dahin der Eintrag, bekommt das Gerät des Kindes, der Eltern oder beide eine Mitteilung. Dafür muss die App auf dem Home-Bildschirm liegen und „Erinnerungen einschalten“ im Menü (···) angetippt sein.
- **Medienzeit:** Eine Aufgabe der Art „Medienzeit“ hat Minuten pro Wochentag und läuft als Timer, der gestoppt und später fortgesetzt werden kann. Andere Aufgaben (z. B. Haushalt) können Minuten dazugeben, sobald die Eltern den Eintrag bestätigt haben, bis zu einer Obergrenze pro Tag.
- **Timer-Töne:** Ticken und ein Ton am Ende, pro Aufgabe einstellbar. Töne gibt es nur, solange die App offen ist; bei gesperrtem Gerät bleibt die Mitteilung am Ende.
- **Kinder & Aufgaben:** Kinder anlegen, Aufgaben mit Symbol, Farbe, Art, Antworten, Anzahl pro Tag, Sperrzeit und Timer-Dauer einrichten. Archivieren statt löschen.

Der Tag wechselt um 3 Uhr nachts.

## Lokal ausprobieren

Voraussetzung: [Node.js](https://nodejs.org) ab Version 22.

```sh
npm install
cp .dev.vars.example .dev.vars   # Passwort für lokal: eltern (Eltern), Kinder: ihr Vorname
npm run db:migrate:local
npm run db:seed:local            # Beispieldaten: Hans und Gerda
npm run dev                      # http://localhost:5174
```

## Veröffentlichen

Die App läuft auf Cloudflare Pages mit einer D1-Datenbank.

```sh
npx wrangler d1 create traxx     # die ausgegebene database_id in wrangler.toml eintragen
npm run db:migrate               # Tabellen anlegen
npx wrangler pages secret put ADMIN_PASSWORD --project-name traxx
```

Für Erinnerungen braucht es ein Schlüsselpaar (`npx web-push generate-vapid-keys`) und den Worker in `cron/`:

```sh
npx wrangler pages secret put VAPID_PUBLIC_KEY --project-name traxx
npx wrangler secret put VAPID_PUBLIC_KEY --config cron/wrangler.toml
npx wrangler secret put VAPID_PRIVATE_KEY --config cron/wrangler.toml
npm run deploy:cron
```

Das Pages-Projekt ist mit dem Git-Repository verbunden: Ein Push auf `main` baut (`npm run build`, Ausgabe `dist`) und veröffentlicht. Datenbank-Änderungen (`migrations/`) werden von Hand mit `npm run db:migrate` eingespielt.

## Technik

Vite, TypeScript und SCSS (ITCSS, BEM) im Frontend, Cloudflare Pages Functions und D1 im Backend. Icons: [Phosphor](https://phosphoricons.com) (MIT). Schrift: Inter (OFL).
