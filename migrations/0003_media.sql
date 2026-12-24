-- Media time: a task of kind "media" has minutes per weekday (media_base, Monday first).
-- Other tasks can add minutes for the day (bonus_min) once the parents have confirmed the entry.
ALTER TABLE tasks ADD COLUMN bonus_min INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN media_base TEXT NOT NULL DEFAULT '[]';
ALTER TABLE tasks ADD COLUMN media_max_bonus INTEGER NOT NULL DEFAULT 20;

-- Timers: ticking while they run, the sound at the end and who gets a push message then
ALTER TABLE tasks ADD COLUMN tick INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN sound TEXT NOT NULL DEFAULT 'glocke';
ALTER TABLE tasks ADD COLUMN end_who TEXT NOT NULL DEFAULT 'none';

-- ok: NULL = needs no confirmation, 0 = waits for the parents, 1 = confirmed
ALTER TABLE entries ADD COLUMN ok INTEGER;

-- Timers that are running right now, so the worker can tell when one is over
CREATE TABLE IF NOT EXISTS timers (
    task_id TEXT PRIMARY KEY,
    ends_at INTEGER NOT NULL
);

-- One row per push message that went out for an event (e.g. "ok:<entry id>"), so it is sent once
CREATE TABLE IF NOT EXISTS pushed (
    key TEXT PRIMARY KEY,
    sent_at INTEGER NOT NULL
);
