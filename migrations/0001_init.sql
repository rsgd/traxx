-- TRÄXX: Grundschema

CREATE TABLE IF NOT EXISTS people (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  color      INTEGER NOT NULL DEFAULT 1,
  archived   INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Eine Aufgabe gehört zu genau einem Kind.
-- kind: tap (ein Tipp erfasst), choice (Auswahl im Sheet), timer (Start und Abschluss)
-- options: JSON-Liste der Antworten bei kind = choice, z. B. ["Klein","Groß"]
-- per_day: feste Anzahl pro Tag (Tablette 1, Zähne 2), 0 = beliebig oft
-- by_admin: tragen die Eltern ein, für das Kind unsichtbar (z. B. Windel)
CREATE TABLE IF NOT EXISTS tasks (
  id           TEXT PRIMARY KEY,
  person_id    TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  icon         TEXT NOT NULL DEFAULT 'check',
  color        TEXT NOT NULL DEFAULT 'cyan',
  kind         TEXT NOT NULL DEFAULT 'tap',
  options      TEXT NOT NULL DEFAULT '[]',
  per_day      INTEGER NOT NULL DEFAULT 0,
  cooldown_min INTEGER NOT NULL DEFAULT 0,
  timer_sec    INTEGER NOT NULL DEFAULT 120,
  by_admin     INTEGER NOT NULL DEFAULT 0,
  sort         INTEGER NOT NULL DEFAULT 0,
  archived     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS tasks_person ON tasks (person_id);

-- Ein Eintrag pro erfasster Aufgabe. Die id vergibt das Gerät,
-- damit ein wiederholt gesendeter Eintrag (offline) nicht doppelt landet.
-- day: Tag, zu dem der Eintrag zählt (Tageswechsel um 3 Uhr), at: Zeitpunkt in ms
CREATE TABLE IF NOT EXISTS entries (
  id         TEXT PRIMARY KEY,
  task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  person_id  TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  day        TEXT NOT NULL,
  at         INTEGER NOT NULL,
  value      TEXT NOT NULL DEFAULT '',
  by_admin   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS entries_day ON entries (day);
