-- Reminders: times of day at which a task should have entries, and who gets the push message
ALTER TABLE tasks ADD COLUMN remind_at TEXT NOT NULL DEFAULT '[]';
ALTER TABLE tasks ADD COLUMN remind_who TEXT NOT NULL DEFAULT 'child';

-- Devices that want push messages. person_id NULL = a device of the parents
CREATE TABLE IF NOT EXISTS push_subs (
    endpoint TEXT PRIMARY KEY,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    person_id TEXT,
    created_at INTEGER NOT NULL
);

-- One row per reminder that went out, so it is sent once
CREATE TABLE IF NOT EXISTS reminders_sent (
    task_id TEXT NOT NULL,
    day TEXT NOT NULL,
    slot INTEGER NOT NULL,
    sent_at INTEGER NOT NULL,
    PRIMARY KEY (task_id, day, slot)
);
