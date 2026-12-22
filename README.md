# TRÄXX

Eine kleine App für die Familie: Kinder erfassen ihre täglichen Aufgaben (Trinken, Toilette, Zähne putzen, Tablette), die Eltern sehen die Woche im Überblick. Es gibt keine Accounts: Die Familie teilt sich ein Passwort, die Eltern haben ein eigenes.

Die App läuft im Browser und lässt sich auf iPhone und iPad zum Home-Bildschirm hinzufügen.

## Was die App kann

**Für Kinder**

- **Ein Tipp erfasst:** Jede Aufgabe ist ein großer runder Button in ihrer Farbe. Konfetti bestätigt den Eintrag, „Rückgängig“ nimmt ihn zurück.
- **Auswahl:** Aufgaben mit Antworten (Trinkmenge, Toilette klein/groß) öffnen ein Sheet. Dort lässt sich auch „vor 5, 15 oder 30 Minuten“ wählen.
- **Timer:** Zähneputzen startet einen Timer über den ganzen Bildschirm. Der Bildschirm bleibt dabei an.
- **Sperrzeit:** Nach einem Eintrag ist die Aufgabe für eine einstellbare Zeit gesperrt. Der Ring am Button zeigt, wann sie wieder frei ist.
- **Protokoll:** Unter den Aufgaben steht, was heute erfasst wurde. Die letzten sieben Tage lassen sich ansehen.
- **Offline:** Einträge funktionieren ohne Netz und werden gesendet, sobald es wieder Verbindung gibt.

**Für Eltern** (mit dem Eltern-Passwort)

- **Wochenraster** pro Kind: Aufgaben als Zeilen, Tage als Spalten.
- **Tagesprotokoll:** Einträge nachtragen und löschen.
- **Eigene Aufgaben:** Aufgaben, die die Eltern eintragen (z. B. Windel trocken/nass), sieht das Kind nicht.
- **Kinder & Aufgaben:** Kinder anlegen, Aufgaben mit Symbol, Farbe, Art, Antworten, Anzahl pro Tag, Sperrzeit und Timer-Dauer einrichten. Archivieren statt löschen.

Der Tag wechselt um 3 Uhr nachts.

## Lokal ausprobieren

Voraussetzung: [Node.js](https://nodejs.org) ab Version 22.

```sh
npm install
cp .dev.vars.example .dev.vars   # Passwörter für lokal: 1234 (Familie), eltern (Eltern)
npm run db:migrate:local
npm run db:seed:local            # Beispieldaten: Hans und Gerda
npm run dev                      # http://localhost:5174
```

## Veröffentlichen

Die App läuft auf Cloudflare Pages mit einer D1-Datenbank.

```sh
npx wrangler d1 create traxx     # die ausgegebene database_id in wrangler.toml eintragen
npm run db:migrate               # Tabellen anlegen
npx wrangler pages secret put ACCESS_CODE --project-name traxx
npx wrangler pages secret put ADMIN_PASSWORD --project-name traxx
```

Das Pages-Projekt ist mit dem Git-Repository verbunden: Ein Push auf `main` baut (`npm run build`, Ausgabe `dist`) und veröffentlicht. Datenbank-Änderungen (`migrations/`) werden von Hand mit `npm run db:migrate` eingespielt.

## Technik

Vite, TypeScript und SCSS (ITCSS, BEM) im Frontend, Cloudflare Pages Functions und D1 im Backend. Icons: [Phosphor](https://phosphoricons.com) (MIT). Schrift: Inter (OFL).
