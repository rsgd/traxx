/**
 * Reminder worker for TRÄXX (Cloudflare Worker with a cron trigger)
 *
 * A task has times of day (`remind_at`, e.g. ["08:00","20:00"]). The first time expects one entry
 * of today, the second two, and so on. If entries are missing when a time has passed,
 * the devices of the child and/or the parents (`remind_who`) get a push message, once.
 *
 * It runs every minute and also tells when a running timer is over (`timers`, to whom `end_who` says)
 * and asks the parents to confirm what a child logged for more media time (`entries.ok = 0`).
 *
 * Bindings / variables:
 * - DB                 D1 database (the same as the app)
 * - TIME_ZONE          Where the family lives: times of day are meant in this zone
 * - VAPID_SUBJECT      Contact for the push services
 * - VAPID_PUBLIC_KEY   The same key the app subscribes with (secret)
 * - VAPID_PRIVATE_KEY  (secret)
 */
import { buildPushPayload, type PushSubscription } from '@block65/webcrypto-web-push';

interface Env {
    DB: D1Database;
    TIME_ZONE?: string;
    VAPID_SUBJECT?: string;
    VAPID_PUBLIC_KEY?: string;
    VAPID_PRIVATE_KEY?: string;
}

interface TaskRow {
    id: string;
    title: string;
    person_id: string;
    person: string;
    by_admin: number;
    remind_at: string;
    remind_who: string;
}

interface SubRow {
    endpoint: string;
    p256dh: string;
    auth: string;
    person_id: string | null;
}

const DAY_STARTS_AT = 3; // keep in sync with config.dayStartsAt in the app
const TIMER_LATE = 10 * 60_000; // ms: a timer that ended longer ago is not announced anymore
const OK_LATE = 60 * 60_000; // ms: the same for entries that wait for the parents
const LATE_MINUTES = 60; // a reminder that is later than this is dropped (e.g. after an outage)

const iso = (date: Date): string => date.toISOString().slice(0, 10);

/** The logical day (it changes at 3 o'clock) and the minutes since midnight in the family's zone */
export function clock(now: Date, timeZone: string): { day: string; minutes: number } {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(now);
    const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value);

    const date = new Date(Date.UTC(get('year'), get('month') - 1, get('day')));
    const minutes = get('hour') * 60 + get('minute');
    if (get('hour') < DAY_STARTS_AT) date.setUTCDate(date.getUTCDate() - 1);
    return { day: iso(date), minutes };
}

function parseTimes(text: string): number[] {
    try {
        const list: unknown = JSON.parse(text);
        if (!Array.isArray(list)) return [];
        return list
            .filter((t): t is string => typeof t === 'string' && /^\d{2}:\d{2}$/.test(t))
            .map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)))
            .sort((a, b) => a - b);
    } catch {
        return [];
    }
}

/** What the push service answered: `gone` = the subscription can be removed */
interface Sent {
    ok: boolean;
    gone: boolean;
    status: number;
    reason: string;
}

async function send(env: Env, sub: SubRow, title: string, body: string): Promise<Sent> {
    const subscription: PushSubscription = {
        endpoint: sub.endpoint,
        expirationTime: null,
        keys: { p256dh: sub.p256dh, auth: sub.auth },
    };
    const payload = await buildPushPayload(
        { data: { title, body }, options: { ttl: 3600, urgency: 'high' } },
        subscription,
        {
            subject: env.VAPID_SUBJECT,
            publicKey: env.VAPID_PUBLIC_KEY,
            privateKey: env.VAPID_PRIVATE_KEY,
        },
    );
    const response = await fetch(sub.endpoint, payload);
    return {
        ok: response.ok,
        gone: response.status === 404 || response.status === 410,
        status: response.status,
        reason: response.ok ? '' : (await response.text().catch(() => '')).slice(0, 200),
    };
}

/** Sends to every device `text` has a message for and forgets devices that are gone */
async function deliver(
    env: Env,
    devices: SubRow[],
    log: string[],
    person: string,
    text: (device: SubRow) => string | null,
): Promise<void> {
    for (const device of devices) {
        const body = text(device);
        if (!body) continue;

        try {
            const to = device.person_id ? person : 'Eltern';
            const sent = await send(env, device, 'TRÄXX', body);
            if (sent.gone) {
                await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?')
                    .bind(device.endpoint)
                    .run();
            }
            // A refusal must not look like a sent message
            log.push(
                sent.ok
                    ? `${to}: ${body}`
                    : `Abgelehnt (${sent.status}${sent.gone ? ', Gerät entfernt' : ''}) für ${to}: ${sent.reason}`,
            );
        } catch (error) {
            log.push(`Fehler: ${String(error)}`);
        }
    }
}

/**
 * Timers that are over, and entries that wait for the parents
 */
export async function announce(env: Env, now = new Date()): Promise<string[]> {
    const log: string[] = [];
    const time = now.getTime();

    const [timers, waiting, subs] = await env.DB.batch([
        env.DB.prepare(
            `SELECT x.task_id AS id, x.ends_at, t.title, t.person_id, p.name AS person, t.end_who
             FROM timers x JOIN tasks t ON t.id = x.task_id JOIN people p ON p.id = t.person_id
             WHERE x.ends_at <= ?`,
        ).bind(time),
        env.DB.prepare(
            `SELECT e.id, t.title, e.value, p.name AS person
             FROM entries e JOIN tasks t ON t.id = e.task_id JOIN people p ON p.id = e.person_id
             WHERE e.ok = 0 AND e.created_at > ?
               AND NOT EXISTS (SELECT 1 FROM pushed WHERE key = 'ok:' || e.id)`,
        ).bind(time - OK_LATE),
        env.DB.prepare('SELECT endpoint, p256dh, auth, person_id FROM push_subs'),
    ]);
    const devices = subs.results as unknown as SubRow[];

    for (const timer of timers.results as unknown as (TaskRow & {
        ends_at: number;
        end_who: string;
    })[]) {
        // Removed first: a failing push service must not lead to the same message every minute
        await env.DB.prepare('DELETE FROM timers WHERE task_id = ?').bind(timer.id).run();
        if (time - timer.ends_at > TIMER_LATE) continue;

        await deliver(env, devices, log, timer.person, (device) => {
            const who = timer.end_who;
            if (device.person_id === timer.person_id && (who === 'child' || who === 'both')) {
                return `${timer.title}: Die Zeit ist um.`;
            }
            if (device.person_id === null && (who === 'parents' || who === 'both')) {
                return `${timer.person}: ${timer.title} ist um.`;
            }
            return null;
        });
    }

    for (const entry of waiting.results as unknown as {
        id: string;
        title: string;
        value: string;
        person: string;
    }[]) {
        await env.DB.prepare('INSERT OR IGNORE INTO pushed (key, sent_at) VALUES (?, ?)')
            .bind(`ok:${entry.id}`, time)
            .run();
        const what = entry.value ? `${entry.title} (${entry.value})` : entry.title;
        await deliver(env, devices, log, entry.person, (device) =>
            device.person_id === null ? `${entry.person}: ${what} – bitte bestätigen.` : null,
        );
    }

    await env.DB.prepare('DELETE FROM pushed WHERE sent_at < ?')
        .bind(time - 2 * 86_400_000)
        .run();
    return log;
}

export async function remind(env: Env, now = new Date()): Promise<string[]> {
    const log: string[] = [];
    const { day, minutes } = clock(now, env.TIME_ZONE ?? 'Europe/Berlin');
    // Between midnight and the day change nobody is reminded
    if (minutes < DAY_STARTS_AT * 60) return log;

    const [tasks, counts, sent, subs] = await env.DB.batch([
        env.DB.prepare(
            `SELECT t.id, t.title, t.person_id, p.name AS person, t.by_admin, t.remind_at, t.remind_who
             FROM tasks t JOIN people p ON p.id = t.person_id
             WHERE t.archived = 0 AND p.archived = 0 AND t.remind_at != '[]'`,
        ),
        env.DB.prepare(
            'SELECT task_id AS id, COUNT(*) AS n FROM entries WHERE day = ? GROUP BY task_id',
        ).bind(day),
        env.DB.prepare('SELECT task_id AS id, slot FROM reminders_sent WHERE day = ?').bind(day),
        env.DB.prepare('SELECT endpoint, p256dh, auth, person_id FROM push_subs'),
    ]);

    const countOf = new Map(
        (counts.results as unknown as { id: string; n: number }[]).map((row) => [row.id, row.n]),
    );
    const done = new Set(
        (sent.results as unknown as { id: string; slot: number }[]).map(
            (row) => `${row.id}:${row.slot}`,
        ),
    );
    const devices = subs.results as unknown as SubRow[];

    for (const task of tasks.results as unknown as TaskRow[]) {
        const times = parseTimes(task.remind_at);
        for (const [slot, time] of times.entries()) {
            const due = minutes >= time && minutes < time + LATE_MINUTES;
            if (!due || done.has(`${task.id}:${slot}`)) continue;

            // Marked first: a failing push service must not lead to the same message every minute
            await env.DB.prepare(
                'INSERT OR IGNORE INTO reminders_sent (task_id, day, slot, sent_at) VALUES (?, ?, ?, ?)',
            )
                .bind(task.id, day, slot, now.getTime())
                .run();
            if ((countOf.get(task.id) ?? 0) > slot) continue;

            // What the parents fill in themselves never shows up on the child's device
            const who = task.by_admin ? 'parents' : task.remind_who;
            await deliver(env, devices, log, task.person, (device) => {
                if (device.person_id === task.person_id && who !== 'parents') {
                    return `${task.title}: Denk dran!`;
                }
                if (device.person_id === null && who !== 'child') {
                    return `${task.person}: ${task.title} fehlt noch.`;
                }
                return null;
            });
        }
    }

    // Tidy up: marks of past days are not needed anymore
    await env.DB.prepare('DELETE FROM reminders_sent WHERE day < ?').bind(day).run();
    return log;
}

export default {
    async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
        const print = (log: string[]): void => log.forEach((line) => console.log(line));
        ctx.waitUntil(announce(env).then(print));
        ctx.waitUntil(remind(env).then(print));
    },
};
