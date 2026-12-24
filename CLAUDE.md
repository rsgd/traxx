# CLAUDE.md

TRÄXX: Kinder erfassen ihre täglichen Aufgaben, Eltern sehen die Woche. Vite + TypeScript + SCSS im Frontend, Cloudflare Pages Functions + D1 im Backend. Details stehen in der README.

## Befehle

```bash
npm run dev              # Vite (5174) + API über Wrangler (8789)
npm run build            # tsc (Frontend + Functions) und vite build nach dist/
npm run preview          # Build lokal mit Wrangler auf 8789
npm run db:migrate:local # Tabellen in der lokalen D1 anlegen
npm run db:seed:local    # Beispieldaten (Hans, Gerda) in die lokale D1
npm run dev:cron         # Erinnerungs-Worker lokal (8790), auslösen: curl "localhost:8790/__scheduled?cron=*"
npm run deploy:cron      # Erinnerungs-Worker veröffentlichen (nicht Teil des Pages-Deploys)
```

## Konventionen

Gleiche Konventionen wie slz-gymro und studio-voile:

- SCSS nach ITCSS unter `src/styles/`, BEM, Zustände `is-*`, keine Styles auf `.js-*`
- Werte nur über Tokens aus `settings/_settings.tokens.scss` (= Figma-Variablen „TRÄXX“, nur Dark Mode)
- Farbe pro Aufgabe über `[data-tone]` (`attributes/_attributes.tone.scss`): setzt `--tone-hauch|flaeche|spur|kreis|stark|text`
- `rem`, logische Properties, Animationen im `animate()`-Mixin
- Markup in `index.html` als `<template>`, nicht in JS-Strings; Slots über `[data-slot]`; Icons als `<symbol id="icon-*">` im Sprite
- TS-Module als Singletons mit `static #instance` und `getInstance()`, Kommunikation über PubSub (`component.action`)
- 4 Leerzeichen, Prettier

## Fachliche Regeln

- Aufgaben mit `by_admin` (z. B. Windel) tragen nur die Eltern ein. Die API liefert sie und ihre Einträge nie an Kinder aus: Das Kind soll die App ohne Scham zeigen können.
- Anmeldung: Das Eltern-Passwort (`ADMIN_PASSWORD`) führt in die Elternansicht. Ein Kind meldet sich mit seinem Vornamen an (Groß-/Kleinschreibung egal) und bekommt nur die eigenen Daten. Namen sind deshalb eindeutig. Wird ein Kind umbenannt, muss es sich neu anmelden.
- Kinder dürfen nur eintragen und kurz danach zurücknehmen (`UNDO_MINUTES` in der API). Alles andere nur mit dem Eltern-Passwort.
- Der Tag wechselt um 3 Uhr (`config.dayStartsAt`). Den Tag eines Eintrags bestimmt das Gerät (`day.ts`).
- Einträge gehen zuerst aufs Gerät und dann an den Server (`store.ts`, Warteschlange `pending`). Die ID vergibt das Gerät, doppelt gesendete Einträge sind harmlos.
- Erinnerungen: `remind_at` einer Aufgabe sind Uhrzeiten; die erste erwartet bis dahin einen Eintrag des Tages, die zweite zwei usw. Der Worker in `cron/` prüft jede Minute (Zeitzone `TIME_ZONE`) und schickt Web Push an die Geräte des Kindes und/oder der Eltern (`remind_who`, `push_subs.person_id` NULL = Eltern). Eltern-Aufgaben (`by_admin`) erinnern nie das Kind. `DAY_STARTS_AT` in `cron/index.ts` mit `config.dayStartsAt` synchron halten.
- Medienzeit (`kind = media`): `media_base` sind Minuten pro Wochentag (Montag zuerst, 0 = keine). Dazu kommen die `bonus_min` der Einträge des Tages, die die Eltern bestätigt haben (`entries.ok = 1`), höchstens `media_max_bonus`. Einträge der Medienzeit-Aufgabe selbst sind verbrauchte Sekunden; das Kind kann sie nicht zurücknehmen. Gerechnet wird im Gerät (`store.media()`).
- Einträge von Aufgaben mit `bonus_min` warten auf die Eltern (`ok = 0`). „Nein“ löscht den Eintrag.
- Timer: Ticken und Endton macht `sound.ts` (Web Audio, nur bei offener App). Für die Mitteilung am Ende (`end_who`) meldet das Gerät den laufenden Timer an `/api/timers`, der Worker verschickt sie.
- Aufgaben und Kinder werden archiviert, nie gelöscht.
- Listen in `config.ts` (Icons, Farben, Arten) mit `ICONS`, `COLORS`, `KINDS` in `functions/api/[[path]].ts` synchron halten.

## Live-Betrieb

- In der D1 `traxx` stehen Gesundheitsdaten von Kindern. Kein `wrangler d1 execute --remote` und kein `npm run db:migrate` ohne ausdrückliches OK im Chat.
- Migrationen nur abwärtskompatibel (ergänzen, nichts umbenennen oder löschen).
- Cloudflare Pages baut per Git-Integration: Push auf `main` → Produktion (traxx.raffaelstueken.de, technisch traxx-en8.pages.dev). Vorschau-Deployments für andere Branches sind abgeschaltet, weil es keine eigene Test-Datenbank gibt.
