/**
 * API for TRÄXX (Cloudflare Pages Functions + D1)
 *
 * Bindings / variables:
 * - DB              D1 database
 * - ADMIN_PASSWORD  Parent password (secret): leads to the parent view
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
    'check',
];
const COLORS = ['cyan', 'violett', 'mint', 'magenta', 'gelb'];
const KINDS = ['tap', 'choice', 'timer'];
const TAG_COLORS = 24;
const DAYS_BACK = 42; // entries the app gets: six weeks
const UNDO_MINUTES = 15; // children may remove their own entry this long

let stage: string | null = null;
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
                        e.by_admin AS byAdmin, t.by_admin AS hidden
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
                    sort: task.sort,
                    archived: Boolean(task.archived),
                })),
            entries: visibleEntries.map(({ hidden: _hidden, ...entry }) => ({
                ...entry,
                byAdmin: Boolean(entry.byAdmin),
            })),
            admin: isAdmin,
            me: personId,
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
            `INSERT OR IGNORE INTO entries (id, task_id, person_id, day, at, value, by_admin, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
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
        )
        .run();

    return state(ctx, 201);
}

/** DELETE /api/entries/:id - children only shortly after the entry ("Rückgängig") */
async function deleteEntry(ctx: Ctx, id: string): Promise<Response> {
    const entry = await ctx.db
        .prepare(
            `SELECT e.created_at AS createdAt, e.person_id AS personId, t.by_admin AS hidden
             FROM entries e JOIN tasks t ON t.id = e.task_id WHERE e.id = ?`,
        )
        .bind(id)
        .first<{ createdAt: number; personId: string; hidden: number }>();

    // Already gone: fine, the state tells the rest
    if (!entry) return state(ctx);

    if (!ctx.isAdmin) {
        const tooOld = Date.now() - entry.createdAt > UNDO_MINUTES * 60_000;
        if (entry.hidden || tooOld || entry.personId !== ctx.personId)
            return fail(403, 'Das können nur die Eltern ändern.');
    }

    await ctx.db.prepare('DELETE FROM entries WHERE id = ?').bind(id).run();
    return state(ctx);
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
    };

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
    });
    if (typeof task === 'string') return fail(400, task);

    const last = await ctx.db
        .prepare('SELECT MAX(sort) AS sort FROM tasks WHERE person_id = ?')
        .bind(person.id)
        .first<{ sort: number | null }>();

    await ctx.db
        .prepare(
            `INSERT INTO tasks (id, person_id, title, icon, color, kind, options, per_day,
                                cooldown_min, timer_sec, by_admin, sort)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    });
    if (typeof task === 'string') return fail(400, task);

    await ctx.db
        .prepare(
            `UPDATE tasks SET title = ?, icon = ?, color = ?, kind = ?, options = ?, per_day = ?,
                              cooldown_min = ?, timer_sec = ?, by_admin = ?, archived = ?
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
            id,
        )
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
    const ctx: Ctx = { db: env.DB, isAdmin, personId, adminPassword: env.ADMIN_PASSWORD };

    try {
        // GET /api/state
        if (resource === 'state' && method === 'GET') return await state(ctx);

        // POST /api/entries  |  DELETE /api/entries/:id
        if (resource === 'entries' && !a && method === 'POST') return await postEntry(ctx, request);
        if (resource === 'entries' && a && method === 'DELETE') return await deleteEntry(ctx, a);

        // Everything below: parents only
        if (!isAdmin) return fail(403, 'Das können nur die Eltern.');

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
