/**
 * Reminder worker for TRÄXX (Cloudflare Worker with a cron trigger)
 *
 * A task has times of day (`remind_at`, e.g. ["08:00","20:00"]). The first time expects one entry
 * of today, the second two, and so on. If entries are missing when a time has passed,
 * the devices of the child and/or the parents (`remind_who`) get a push message, once.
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

/** Sends one message; false = the device is gone and its subscription can be removed */
async function send(env: Env, sub: SubRow, title: string, body: string): Promise<boolean> {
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
    return response.status !== 404 && response.status !== 410;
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

            // Marked first: a failing push service must not lead to the same message every five minutes
            await env.DB.prepare(
                'INSERT OR IGNORE INTO reminders_sent (task_id, day, slot, sent_at) VALUES (?, ?, ?, ?)',
            )
                .bind(task.id, day, slot, now.getTime())
                .run();
            if ((countOf.get(task.id) ?? 0) > slot) continue;

            // What the parents fill in themselves never shows up on the child's device
            const who = task.by_admin ? 'parents' : task.remind_who;
            for (const device of devices) {
                const forChild = device.person_id === task.person_id && who !== 'parents';
                const forParents = device.person_id === null && who !== 'child';
                if (!forChild && !forParents) continue;

                const body = forChild
                    ? `${task.title}: Denk dran!`
                    : `${task.person}: ${task.title} fehlt noch.`;
                try {
                    if (!(await send(env, device, 'TRÄXX', body))) {
                        await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?')
                            .bind(device.endpoint)
                            .run();
                    }
                    log.push(`${forChild ? task.person : 'Eltern'}: ${body}`);
                } catch (error) {
                    log.push(`Fehler: ${String(error)}`);
                }
            }
        }
    }

    // Tidy up: marks of past days are not needed anymore
    await env.DB.prepare('DELETE FROM reminders_sent WHERE day < ?').bind(day).run();
    return log;
}

export default {
    async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
        ctx.waitUntil(remind(env).then((log) => log.forEach((line) => console.log(line))));
    },
};
