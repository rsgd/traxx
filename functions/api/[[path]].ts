/**
 * API for TRÄXX (Cloudflare Pages Functions + D1)
 *
 * Bindings / variables:
 * - DB              D1 database
 * - ADMIN_PASSWORD  Parent password (secret): leads to the parent view
 * - VAPID_PUBLIC_KEY  Public key for push messages; the reminder worker (cron/) holds the private one
 * - STAGE           Set on the preview ("test"): the app shows a test banner
 *
 * Every request needs the header `X-Access-Code` (URI-encoded): the parent password, or the
 * first name of a child in any case ("pekka"). A child only gets and changes its own data.
 * Children never see tasks the parents fill in (`by_admin`, e.g. the diaper) nor their entries.
 * Every answer is the full state, so the app always shows what the database holds.
 */

interface Env {
    DB?: D1Database;
    ADMIN_PASSWORD?: string;
    STAGE?: string;
    VAPID_PUBLIC_KEY?: string;
}

type Body = Record<string, unknown>;

interface Ctx {
    db: D1Database;
    /** Logged in with the parent password */
    isAdmin: boolean;
    /** Logged in with a child's name: that child */
    personId: string | null;
    adminPassword: string;
}

interface PersonRow {
    id: string;
    name: string;
}

interface TaskRow {
    id: string;
    person_id: string;
    title: string;
    icon: string;
    color: string;
    kind: string;
    options: string;
    per_day: number;
    cooldown_min: number;
    timer_sec: number;
    by_admin: number;
    sort: number;
    archived: number;
    // Missing until migration 0002 has run
    remind_at?: string;
    remind_who?: string;
    // Missing until migration 0003 has run
    bonus_min?: number;
    media_base?: string;
    media_max_bonus?: number;
    tick?: number;
    sound?: string;
    end_who?: string;
}

// Keep in sync with config.ts in the frontend
const ICONS = [
    'drop',
    'glas',
    'toilette',
    'zahn',
    'pille',
    'mond',
    'sonne',
    'baby',
    'glocke',
    'pfote',
    'bildschirm',
    'gamepad',
    'haus',
    'check',
];
const COLORS = ['cyan', 'violett', 'mint', 'magenta', 'gelb'];
const KINDS = ['tap', 'choice', 'timer', 'media'];
const SOUNDS = ['none', 'glocke', 'gong', 'piep', 'melodie'];
const END_WHO = ['none', 'child', 'parents', 'both'];
const REMIND_WHO = ['child', 'parents', 'both'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const TAG_COLORS = 24;
const DAYS_BACK = 42; // entries the app gets: six weeks
const UNDO_MINUTES = 15; // children may remove their own entry this long

let stage: string | null = null;
let pushKey: string | null = null;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-zA-Z0-9-]{1,64}$/;

const json = (data: unknown, status = 200): Response =>
    new Response(JSON.stringify(data), {
        status,
        headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
        },
    });

const fail = (status: number, error: string): Response => json({ error }, status);

/**
 * Constant-time comparison, so passwords can't be guessed via response times
 */
async function same(a: string, b: string): Promise<boolean> {
    const encoder = new TextEncoder();
    const [x, y] = await Promise.all(
        [a, b].map((s) => crypto.subtle.digest('SHA-256', encoder.encode(s))),
    );
    const u = new Uint8Array(x);
    const v = new Uint8Array(y);
    let diff = 0;
    for (let i = 0; i < u.length; i++) diff |= u[i] ^ v[i];
    return diff === 0;
}

async function readBody(request: Request): Promise<Body> {
    try {
        const body = await request.json();
        return body && typeof body === 'object' ? (body as Body) : {};
    } catch {
        return {};
    }
}

/* Cleaning input */

const cleanText = (text: unknown, max = 40): string =>
    typeof text === 'string' ? text.trim().replace(/\s+/g, ' ').slice(0, max) : '';

const cleanInt = (value: unknown, min: number, max: number): number | null =>
    typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
        ? value
        : null;

const cleanOneOf = (value: unknown, list: string[]): string | null =>
    typeof value === 'string' && list.includes(value) ? value : null;

const cleanOptions = (value: unknown): string[] | null =>
    Array.isArray(value)
        ? value
              .map((option) => cleanText(option, 24))
              .filter(Boolean)
              .slice(0, 6)
        : null;

/** Times of day ("08:00"), sorted: the first expects one entry, the second two, … */
const cleanTimes = (value: unknown): string[] | null =>
    Array.isArray(value)
        ? [...new Set(value.filter((t): t is string => typeof t === 'string' && TIME.test(t)))]
              .sort()
              .slice(0, 4)
        : null;

/** Minutes of media time per weekday, Monday first */
const cleanBase = (value: unknown): number[] | null =>
    Array.isArray(value) && value.length === 7
        ? value.map((minutes) => cleanInt(minutes, 0, 600) ?? 0)
        : null;

function parseBase(text: string | undefined): number[] {
    try {
        return cleanBase(JSON.parse(text ?? '[]')) ?? [0, 0, 0, 0, 0, 0, 0];
    } catch {
        return [0, 0, 0, 0, 0, 0, 0];
    }
}

const isoDay = (date: Date): string => date.toISOString().slice(0, 10);

/**
 * Everything the app shows: children, their tasks and the entries of the last weeks
 */
async function state(ctx: Ctx, status = 200): Promise<Response> {
    const { db, isAdmin, personId } = ctx;
    const mine = (id: unknown): boolean => isAdmin || id === personId;
    const from = new Date();
    from.setUTCDate(from.getUTCDate() - DAYS_BACK);

    const [people, tasks, entries] = await db.batch([
        db.prepare('SELECT id, name, color, archived FROM people ORDER BY created_at, name'),
        db.prepare('SELECT * FROM tasks ORDER BY sort, created_at'),
        db
            .prepare(
                `SELECT e.id, e.task_id AS taskId, e.person_id AS personId, e.day, e.at, e.value,
                        e.by_admin AS byAdmin, e.ok, t.by_admin AS hidden
                 FROM entries e JOIN tasks t ON t.id = e.task_id
                 WHERE e.day >= ? ORDER BY e.at DESC`,
            )
            .bind(isoDay(from)),
    ]);

    const visibleTasks = (tasks.results as unknown as TaskRow[]).filter(
        (task) => mine(task.person_id) && (isAdmin || !task.by_admin),
    );
    const visibleEntries = (
        entries.results as unknown as (Record<string, unknown> & { hidden: number })[]
    ).filter((entry) => mine(entry.personId) && (isAdmin || !entry.hidden));

    return json(
        {
            people: (people.results as unknown as Record<string, unknown>[])
                .filter((person) => mine(person.id) && (isAdmin || !person.archived))
                .map((person) => ({ ...person, archived: Boolean(person.archived) })),
            tasks: visibleTasks
                .filter((task) => isAdmin || !task.archived)
                .map((task) => ({
                    id: task.id,
                    personId: task.person_id,
                    title: task.title,
                    icon: task.icon,
                    color: task.color,
                    kind: task.kind,
                    options: parseOptions(task.options),
                    perDay: task.per_day,
                    cooldownMin: task.cooldown_min,
                    timerSec: task.timer_sec,
                    byAdmin: Boolean(task.by_admin),
                    remindAt: parseOptions(task.remind_at ?? '[]'),
                    remindWho: task.remind_who ?? 'child',
                    bonusMin: task.bonus_min ?? 0,
                    mediaBase: parseBase(task.media_base),
                    mediaMaxBonus: task.media_max_bonus ?? 0,
                    tick: Boolean(task.tick),
                    sound: task.sound ?? 'none',
                    endWho: task.end_who ?? 'none',
                    sort: task.sort,
                    archived: Boolean(task.archived),
                })),
            entries: visibleEntries.map(({ hidden: _hidden, ...entry }) => ({
                ...entry,
                byAdmin: Boolean(entry.byAdmin),
            })),
            admin: isAdmin,
            me: personId,
            pushKey,
            stage,
        },
        status,
    );
}

function parseOptions(text: string): string[] {
    try {
        const list = JSON.parse(text);
        return Array.isArray(list) ? list.filter((item) => typeof item === 'string') : [];
    } catch {
        return [];
    }
}

/* Entries */

/** POST /api/entries { id, taskId, day, at, value } */
async function postEntry(ctx: Ctx, request: Request): Promise<Response> {
    const body = await readBody(request);
    const id = typeof body.id === 'string' && ID.test(body.id) ? body.id : null;
    const day = typeof body.day === 'string' && DATE.test(body.day) ? body.day : null;
    const at = cleanInt(body.at, 0, Date.now() + 86_400_000);
    if (!id || !day || at === null) return fail(400, 'Ungültiger Eintrag.');

    const task = await ctx.db
        .prepare('SELECT * FROM tasks WHERE id = ?')
        .bind(typeof body.taskId === 'string' ? body.taskId : '')
        .first<TaskRow>();
    if (!task || task.archived) return fail(404, 'Diese Aufgabe gibt es nicht mehr.');
    if (!ctx.isAdmin && task.person_id !== ctx.personId) {
        return fail(403, 'Das ist nicht deine Aufgabe.');
    }
    if (task.by_admin && !ctx.isAdmin) return fail(403, 'Das tragen die Eltern ein.');

    // The same id again (sent twice while offline) changes nothing
    await ctx.db
        .prepare(
            `INSERT OR IGNORE INTO entries (id, task_id, person_id, day, at, value, by_admin, created_at, ok)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
            id,
            task.id,
            task.person_id,
            day,
            at,
            cleanText(body.value, 40),
            ctx.isAdmin ? 1 : 0,
            Date.now(),
            // Tasks that earn media time count once the parents have said yes
            task.bonus_min ? (ctx.isAdmin ? 1 : 0) : null,
        )
        .run();

    return state(ctx, 201);
}

/** DELETE /api/entries/:id - children only shortly after the entry ("Rückgängig") */
async function deleteEntry(ctx: Ctx, id: string): Promise<Response> {
    const entry = await ctx.db
        .prepare(
            `SELECT e.created_at AS createdAt, e.person_id AS personId, t.by_admin AS hidden, t.kind
             FROM entries e JOIN tasks t ON t.id = e.task_id WHERE e.id = ?`,
        )
        .bind(id)
        .first<{ createdAt: number; personId: string; hidden: number; kind: string }>();

    // Already gone: fine, the state tells the rest
    if (!entry) return state(ctx);

    if (!ctx.isAdmin) {
        const tooOld = Date.now() - entry.createdAt > UNDO_MINUTES * 60_000;
        // Used media time cannot be taken back
        const used = entry.kind === 'media';
        if (entry.hidden || tooOld || used || entry.personId !== ctx.personId)
            return fail(403, 'Das können nur die Eltern ändern.');
    }

    await ctx.db.prepare('DELETE FROM entries WHERE id = ?').bind(id).run();
    return state(ctx);
}

/** PATCH /api/entries/:id { ok: true } - the parents confirm what the child logged */
async function patchEntry(ctx: Ctx, request: Request, id: string): Promise<Response> {
    const body = await readBody(request);
    if (body.ok === true) {
        await ctx.db.prepare('UPDATE entries SET ok = 1 WHERE id = ? AND ok = 0').bind(id).run();
    }
    return state(ctx);
}

/* Timers */

/** PUT /api/timers/:taskId { endsAt } - a timer runs; the worker sends the message at its end */
async function putTimer(ctx: Ctx, request: Request, taskId: string): Promise<Response> {
    const body = await readBody(request);
    const endsAt = cleanInt(body.endsAt, Date.now(), Date.now() + 86_400_000);
    const task = await ctx.db
        .prepare('SELECT person_id FROM tasks WHERE id = ?')
        .bind(taskId)
        .first<{ person_id: string }>();
    if (!task || endsAt === null) return fail(400, 'Ungültiger Timer.');
    if (!ctx.isAdmin && task.person_id !== ctx.personId) {
        return fail(403, 'Das ist nicht deine Aufgabe.');
    }

    await ctx.db
        .prepare(
            `INSERT INTO timers (task_id, ends_at) VALUES (?, ?)
             ON CONFLICT (task_id) DO UPDATE SET ends_at = excluded.ends_at`,
        )
        .bind(taskId, endsAt)
        .run();
    return json({ ok: true });
}

/** DELETE /api/timers/:taskId - stopped before the end */
async function deleteTimer(ctx: Ctx, taskId: string): Promise<Response> {
    const own = ctx.isAdmin ? '' : ' AND task_id IN (SELECT id FROM tasks WHERE person_id = ?)';
    const query = ctx.db.prepare(`DELETE FROM timers WHERE task_id = ?${own}`);
    await (ctx.isAdmin ? query.bind(taskId) : query.bind(taskId, ctx.personId)).run();
    return json({ ok: true });
}

/* People (parents only) */

const lower = (text: string): string => text.trim().toLocaleLowerCase('de');

/** The name is the child's password: it has to be unique and must not open the parent view */
async function nameError(ctx: Ctx, name: string, ownId = ''): Promise<string | null> {
    if (!name) return 'Bitte gib einen Namen ein.';
    if (lower(name) === lower(ctx.adminPassword)) return 'Dieser Name geht leider nicht.';
    const people = await ctx.db.prepare('SELECT id, name FROM people').all<PersonRow>();
    const taken = people.results.some((p) => p.id !== ownId && lower(p.name) === lower(name));
    return taken ? 'Diesen Namen gibt es schon.' : null;
}

/** POST /api/people { name, color } */
async function postPerson(ctx: Ctx, request: Request): Promise<Response> {
    const body = await readBody(request);
    const name = cleanText(body.name);
    const error = await nameError(ctx, name);
    if (error) return fail(400, error);

    await ctx.db
        .prepare('INSERT INTO people (id, name, color) VALUES (?, ?, ?)')
        .bind(crypto.randomUUID(), name, cleanInt(body.color, 1, TAG_COLORS) ?? 1)
        .run();

    return state(ctx, 201);
}

/** PATCH /api/people/:id { name?, color?, archived? } */
async function patchPerson(ctx: Ctx, request: Request, id: string): Promise<Response> {
    const body = await readBody(request);
    const person = await ctx.db.prepare('SELECT * FROM people WHERE id = ?').bind(id).first<{
        name: string;
        color: number;
        archived: number;
    }>();
    if (!person) return fail(404, 'Dieses Kind gibt es nicht mehr.');

    const name = body.name === undefined ? person.name : cleanText(body.name);
    const error = name === person.name ? null : await nameError(ctx, name, id);
    if (error) return fail(400, error);

    await ctx.db
        .prepare('UPDATE people SET name = ?, color = ?, archived = ? WHERE id = ?')
        .bind(
            name,
            cleanInt(body.color, 1, TAG_COLORS) ?? person.color,
            typeof body.archived === 'boolean' ? Number(body.archived) : person.archived,
            id,
        )
        .run();

    return state(ctx);
}

/* Tasks (parents only) */

interface TaskInput {
    title: string;
    icon: string;
    color: string;
    kind: string;
    options: string[];
    perDay: number;
    cooldownMin: number;
    timerSec: number;
    byAdmin: boolean;
    archived: boolean;
    remindAt: string[];
    remindWho: string;
    bonusMin: number;
    mediaBase: number[];
    mediaMaxBonus: number;
    tick: boolean;
    sound: string;
    endWho: string;
}

/** Fields of a task from the request; missing ones fall back to `base` */
function readTask(body: Body, base: TaskInput): TaskInput | string {
    const task: TaskInput = {
        title: body.title === undefined ? base.title : cleanText(body.title),
        icon: cleanOneOf(body.icon, ICONS) ?? base.icon,
        color: cleanOneOf(body.color, COLORS) ?? base.color,
        kind: cleanOneOf(body.kind, KINDS) ?? base.kind,
        options: cleanOptions(body.options) ?? base.options,
        perDay: cleanInt(body.perDay, 0, 20) ?? base.perDay,
        cooldownMin: cleanInt(body.cooldownMin, 0, 1440) ?? base.cooldownMin,
        timerSec: cleanInt(body.timerSec, 10, 3600) ?? base.timerSec,
        byAdmin: typeof body.byAdmin === 'boolean' ? body.byAdmin : base.byAdmin,
        archived: typeof body.archived === 'boolean' ? body.archived : base.archived,
        remindAt: cleanTimes(body.remindAt) ?? base.remindAt,
        remindWho: cleanOneOf(body.remindWho, REMIND_WHO) ?? base.remindWho,
        bonusMin: cleanInt(body.bonusMin, 0, 120) ?? base.bonusMin,
        mediaBase: cleanBase(body.mediaBase) ?? base.mediaBase,
        mediaMaxBonus: cleanInt(body.mediaMaxBonus, 0, 600) ?? base.mediaMaxBonus,
        tick: typeof body.tick === 'boolean' ? body.tick : base.tick,
        sound: cleanOneOf(body.sound, SOUNDS) ?? base.sound,
        endWho: cleanOneOf(body.endWho, END_WHO) ?? base.endWho,
    };

    // Media time is the child's own button and earns nothing itself
    if (task.kind === 'media') {
        task.byAdmin = false;
        task.bonusMin = 0;
        task.remindAt = [];
    }

    if (!task.title) return 'Bitte gib der Aufgabe einen Namen.';
    if (task.kind === 'choice' && task.options.length < 2) {
        return 'Eine Auswahl braucht mindestens zwei Antworten.';
    }
    return task;
}

/** POST /api/tasks { personId, title, … } */
async function postTask(ctx: Ctx, request: Request): Promise<Response> {
    const body = await readBody(request);
    const person = await ctx.db
        .prepare('SELECT id FROM people WHERE id = ?')
        .bind(typeof body.personId === 'string' ? body.personId : '')
        .first<{ id: string }>();
    if (!person) return fail(404, 'Dieses Kind gibt es nicht mehr.');

    const task = readTask(body, {
        title: '',
        icon: 'check',
        color: 'cyan',
        kind: 'tap',
        options: [],
        perDay: 0,
        cooldownMin: 0,
        timerSec: 120,
        byAdmin: false,
        archived: false,
        remindAt: [],
        remindWho: 'child',
        bonusMin: 0,
        mediaBase: [0, 0, 0, 0, 0, 0, 0],
        mediaMaxBonus: 20,
        tick: false,
        sound: 'glocke',
        endWho: 'none',
    });
    if (typeof task === 'string') return fail(400, task);

    const last = await ctx.db
        .prepare('SELECT MAX(sort) AS sort FROM tasks WHERE person_id = ?')
        .bind(person.id)
        .first<{ sort: number | null }>();

    await ctx.db
        .prepare(
            `INSERT INTO tasks (id, person_id, title, icon, color, kind, options, per_day,
                                cooldown_min, timer_sec, by_admin, sort, remind_at, remind_who,
                                bonus_min, media_base, media_max_bonus, tick, sound, end_who)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
            crypto.randomUUID(),
            person.id,
            task.title,
            task.icon,
            task.color,
            task.kind,
            JSON.stringify(task.options),
            task.perDay,
            task.cooldownMin,
            task.timerSec,
            Number(task.byAdmin),
            (last?.sort ?? 0) + 1,
            JSON.stringify(task.remindAt),
            task.remindWho,
            task.bonusMin,
            JSON.stringify(task.mediaBase),
            task.mediaMaxBonus,
            Number(task.tick),
            task.sound,
            task.endWho,
        )
        .run();

    return state(ctx, 201);
}

/** PATCH /api/tasks/:id - tasks are archived, never deleted: their entries stay */
async function patchTask(ctx: Ctx, request: Request, id: string): Promise<Response> {
    const row = await ctx.db.prepare('SELECT * FROM tasks WHERE id = ?').bind(id).first<TaskRow>();
    if (!row) return fail(404, 'Diese Aufgabe gibt es nicht mehr.');

    const task = readTask(await readBody(request), {
        title: row.title,
        icon: row.icon,
        color: row.color,
        kind: row.kind,
        options: parseOptions(row.options),
        perDay: row.per_day,
        cooldownMin: row.cooldown_min,
        timerSec: row.timer_sec,
        byAdmin: Boolean(row.by_admin),
        archived: Boolean(row.archived),
        remindAt: parseOptions(row.remind_at ?? '[]'),
        remindWho: row.remind_who ?? 'child',
        bonusMin: row.bonus_min ?? 0,
        mediaBase: parseBase(row.media_base),
        mediaMaxBonus: row.media_max_bonus ?? 20,
        tick: Boolean(row.tick),
        sound: row.sound ?? 'glocke',
        endWho: row.end_who ?? 'none',
    });
    if (typeof task === 'string') return fail(400, task);

    await ctx.db
        .prepare(
            `UPDATE tasks SET title = ?, icon = ?, color = ?, kind = ?, options = ?, per_day = ?,
                              cooldown_min = ?, timer_sec = ?, by_admin = ?, archived = ?,
                              remind_at = ?, remind_who = ?, bonus_min = ?, media_base = ?,
                              media_max_bonus = ?, tick = ?, sound = ?, end_who = ?
             WHERE id = ?`,
        )
        .bind(
            task.title,
            task.icon,
            task.color,
            task.kind,
            JSON.stringify(task.options),
            task.perDay,
            task.cooldownMin,
            task.timerSec,
            Number(task.byAdmin),
            Number(task.archived),
            JSON.stringify(task.remindAt),
            task.remindWho,
            task.bonusMin,
            JSON.stringify(task.mediaBase),
            task.mediaMaxBonus,
            Number(task.tick),
            task.sound,
            task.endWho,
            id,
        )
        .run();

    return state(ctx);
}

/* Push messages */

/** POST /api/push { endpoint, keys: { p256dh, auth } } - this device wants reminders */
async function postPush(ctx: Ctx, request: Request): Promise<Response> {
    const body = await readBody(request);
    const keys = (body.keys && typeof body.keys === 'object' ? body.keys : {}) as Body;
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint : '';
    const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh : '';
    const auth = typeof keys.auth === 'string' ? keys.auth : '';
    if (!/^https:\/\/.{1,1000}$/.test(endpoint) || !p256dh || !auth || p256dh.length > 200) {
        return fail(400, 'Ungültige Anmeldung für Erinnerungen.');
    }

    // The device belongs to whoever is logged in now: a child, or the parents (NULL)
    await ctx.db
        .prepare(
            `INSERT INTO push_subs (endpoint, p256dh, auth, person_id, created_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth,
                                                  person_id = excluded.person_id`,
        )
        .bind(endpoint, p256dh, auth.slice(0, 100), ctx.personId, Date.now())
        .run();

    return state(ctx, 201);
}

/** DELETE /api/push { endpoint } */
async function deletePush(ctx: Ctx, request: Request): Promise<Response> {
    const body = await readBody(request);
    await ctx.db
        .prepare('DELETE FROM push_subs WHERE endpoint = ?')
        .bind(typeof body.endpoint === 'string' ? body.endpoint : '')
        .run();
    return state(ctx);
}

export const onRequest: PagesFunction<Env, 'path'> = async ({ request, env, params }) => {
    const path = Array.isArray(params.path) ? params.path : params.path ? [params.path] : [];
    const [resource, a = ''] = path;
    const method = request.method;

    if (!env.DB) return fail(500, 'Datenbank ist nicht verbunden.');
    if (!env.ADMIN_PASSWORD) return fail(500, 'Passwort ist nicht eingerichtet.');

    let code = request.headers.get('x-access-code') ?? '';
    try {
        code = decodeURIComponent(code);
    } catch {
        // Not encoded: taken as it is
    }

    const isAdmin = await same(code, env.ADMIN_PASSWORD);
    let personId: string | null = null;
    if (!isAdmin) {
        const people = await env.DB.prepare(
            'SELECT id, name FROM people WHERE archived = 0',
        ).all<PersonRow>();
        const name = lower(code);
        personId = (name && people.results.find((p) => lower(p.name) === name)?.id) || null;
        if (!personId) return fail(401, 'Falsches Passwort.');
    }

    stage = env.STAGE ?? null;
    pushKey = env.VAPID_PUBLIC_KEY ?? null;
    const ctx: Ctx = { db: env.DB, isAdmin, personId, adminPassword: env.ADMIN_PASSWORD };

    try {
        // GET /api/state
        if (resource === 'state' && method === 'GET') return await state(ctx);

        // POST /api/entries  |  DELETE /api/entries/:id
        if (resource === 'entries' && !a && method === 'POST') return await postEntry(ctx, request);
        if (resource === 'entries' && a && method === 'DELETE') return await deleteEntry(ctx, a);

        // POST /api/push  |  DELETE /api/push
        if (resource === 'push' && method === 'POST') return await postPush(ctx, request);
        if (resource === 'push' && method === 'DELETE') return await deletePush(ctx, request);

        // PUT /api/timers/:taskId  |  DELETE /api/timers/:taskId
        if (resource === 'timers' && a && method === 'PUT') return await putTimer(ctx, request, a);
        if (resource === 'timers' && a && method === 'DELETE') return await deleteTimer(ctx, a);

        // Everything below: parents only
        if (!isAdmin) return fail(403, 'Das können nur die Eltern.');

        if (resource === 'entries' && a && method === 'PATCH') {
            return await patchEntry(ctx, request, a);
        }

        if (resource === 'people' && !a && method === 'POST') return await postPerson(ctx, request);
        if (resource === 'people' && a && method === 'PATCH') {
            return await patchPerson(ctx, request, a);
        }

        if (resource === 'tasks' && !a && method === 'POST') return await postTask(ctx, request);
        if (resource === 'tasks' && a && method === 'PATCH')
            return await patchTask(ctx, request, a);

        return fail(404, 'Unbekannte Anfrage.');
    } catch {
        return fail(500, 'Serverfehler.');
    }
};
