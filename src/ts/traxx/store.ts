import Api, { ApiError } from '@ts/traxx/api';
import { config } from '@ts/traxx/config';
import { addDays, dayOf, fromIso, today, weekStart } from '@ts/traxx/day';
import { storage } from '@ts/humans/storage';
import { cError, publish } from '@ts/humans/helper';
import type {
    Connection,
    Entry,
    MediaDay,
    PendingChange,
    Person,
    SavedState,
    StateData,
    Task,
    TaskStatus,
} from '@ts/traxx/types';

/**
 * Store - Single source of truth
 *
 * Holds the server data, who uses this device ("me") and what is on screen (day, week, child).
 * Entries are written to the device first and sent to the server afterwards: tapping a task
 * works without a connection, the change is sent as soon as there is one.
 *
 * Events:
 * - `store.updated` - after any state change
 * - `store.unauthorized` - password missing or rejected
 * - `entry.added` - a task was logged on this device, with `{ entry, task }`
 * - `toast.show` - with an error message
 */
export default class Store {
    static #instance: Store;

    protected api = Api.getInstance();

    protected data: StateData = { people: [], tasks: [], entries: [] };
    protected loaded = false;
    protected state: Connection = 'ok';
    protected syncedAt: number | null = null;
    protected pending: PendingChange[] = [];
    protected flushing = false;

    protected meId: string | null = storage.get(config.storageKeys.me);
    /** Child view: the day on screen, null = today (moves on at the day change) */
    protected shownDay: string | null = null;
    /** Parent view: child, Monday of the week and the day below the grid */
    protected shownChild: string | null = null;
    protected shownWeek: string | null = null;
    protected pickedDay: string | null = null;

    protected constructor() {
        this.restore();
    }

    public static getInstance(): Store {
        if (!Store.#instance) {
            Store.#instance = new Store();
        }
        return Store.#instance;
    }

    /* Getters */

    public get isLoaded(): boolean {
        return this.loaded;
    }

    public get connection(): Connection {
        return this.state;
    }

    /** When the state on screen came from the server */
    public get savedAt(): number | null {
        return this.syncedAt;
    }

    /** Changes waiting for a connection */
    public get waiting(): number {
        return this.pending.length;
    }

    /** Logged in with the parent password */
    public get isAdmin(): boolean {
        return Boolean(this.data.admin);
    }

    /** "test" on the test environment, otherwise null */
    public get stage(): string | null {
        return this.data.stage ?? null;
    }

    /** Public key for push messages, null = this server sends no reminders */
    public get pushKey(): string | null {
        return this.data.pushKey ?? null;
    }

    public get hasCode(): boolean {
        return Boolean(storage.get(config.storageKeys.code));
    }

    /** Children that can be chosen */
    public get people(): Person[] {
        return this.data.people.filter((p) => !p.archived);
    }

    /** All children, archived ones included (parents only) */
    public get allPeople(): Person[] {
        return this.data.people;
    }

    public get me(): Person | undefined {
        return this.isAdmin ? undefined : this.people.find((p) => p.id === this.meId);
    }

    public person(id: string | null | undefined): Person | undefined {
        return id ? this.data.people.find((p) => p.id === id) : undefined;
    }

    public task(id: string | null | undefined): Task | undefined {
        return id ? this.data.tasks.find((t) => t.id === id) : undefined;
    }

    /** Server entries plus what was changed on this device and not sent yet, newest first */
    public get entries(): Entry[] {
        let entries = this.data.entries;
        for (const change of this.pending) {
            if (change.type === 'add') {
                if (!entries.some((e) => e.id === change.entry.id)) {
                    entries = [...entries, change.entry];
                }
            } else {
                entries = entries.filter((e) => e.id !== change.id);
            }
        }
        return [...entries].sort((a, b) => b.at - a.at);
    }

    public entry(id: string | null | undefined): Entry | undefined {
        return id ? this.entries.find((e) => e.id === id) : undefined;
    }

    /** Active tasks of a child, for parents including the ones they fill in themselves */
    public tasksOf(personId: string | undefined, all = false): Task[] {
        return this.data.tasks.filter(
            (t) => t.personId === personId && (all || !t.archived) && (this.isAdmin || !t.byAdmin),
        );
    }

    /** Entries of a child on a day, newest first */
    public entriesOn(personId: string | undefined, day: string): Entry[] {
        return this.entries.filter((e) => e.personId === personId && e.day === day);
    }

    /* Child view */

    public get day(): string {
        return this.shownDay ?? today();
    }

    public get isToday(): boolean {
        return this.day === today();
    }

    public get firstDay(): string {
        return addDays(today(), -config.childDaysBack);
    }

    public setDay(day: string): void {
        const now = today();
        const clamped = day > now ? now : day < this.firstDay ? this.firstDay : day;
        this.shownDay = clamped === now ? null : clamped;
        publish('store.updated');
    }

    /**
     * What the tile of a task shows on a day
     */
    public status(task: Task, day: string): TaskStatus {
        const entries = this.entries.filter((e) => e.taskId === task.id && e.day === day);
        const count = entries.length;
        const last = entries[0];

        if (task.perDay > 0 && count >= task.perDay) {
            return { state: 'done', count, last, minutesLeft: 0, progress: 1 };
        }

        const cooldown = task.cooldownMin * 60_000;
        const since = last ? Date.now() - last.at : Infinity;
        if (day === today() && cooldown > 0 && since >= 0 && since < cooldown) {
            return {
                state: 'locked',
                count,
                last,
                minutesLeft: Math.ceil((cooldown - since) / 60_000),
                progress: since / cooldown,
            };
        }

        const progress = task.perDay > 1 ? count / task.perDay : 0;
        return { state: 'ready', count, last, minutesLeft: 0, progress };
    }

    /**
     * Media time of a day: the weekday's minutes plus what confirmed tasks added, minus what was used
     */
    public media(task: Task, day: string): MediaDay {
        const base = (task.mediaBase[(fromIso(day).getDay() + 6) % 7] ?? 0) * 60;
        let earned = 0;
        let waiting = 0;
        let used = 0;

        for (const entry of this.entries) {
            if (entry.personId !== task.personId || entry.day !== day) continue;
            if (entry.taskId === task.id) {
                used += Number(entry.value) || 0;
                continue;
            }
            const bonus = (this.task(entry.taskId)?.bonusMin ?? 0) * 60;
            if (entry.ok === 1) earned += bonus;
            else if (entry.ok === 0) waiting += bonus;
        }

        const off = base === 0;
        const max = task.mediaMaxBonus * 60;
        earned = Math.min(earned, max);
        const budget = off ? 0 : base + earned;
        return {
            budget,
            used,
            left: Math.max(0, budget - used),
            waiting: off ? 0 : Math.min(waiting, max - earned),
            off,
        };
    }

    /** Entries that wait for the parents' yes, oldest first */
    public get waitingEntries(): Entry[] {
        return this.entries.filter((entry) => entry.ok === 0).reverse();
    }

    /** The parents confirm an entry: it counts for the media time now */
    public async confirm(id: string): Promise<void> {
        try {
            await this.write('PATCH', `entries/${id}`, { ok: true });
        } catch (error) {
            const message = error instanceof ApiError ? error.message : 'Das hat nicht geklappt.';
            publish('toast.show', { message });
        }
    }

    /* Parent view */

    public get child(): Person | undefined {
        return this.people.find((p) => p.id === this.shownChild) ?? this.people[0];
    }

    public setChild(id: string): void {
        this.shownChild = id;
        publish('store.updated');
    }

    /** Monday of the week on screen */
    public get week(): string {
        return this.shownWeek ?? weekStart(today());
    }

    public get firstWeek(): string {
        return addDays(weekStart(today()), -7 * config.weeksBack);
    }

    public setWeek(monday: string): void {
        const current = weekStart(today());
        const clamped =
            monday > current ? current : monday < this.firstWeek ? this.firstWeek : monday;
        this.shownWeek = clamped === current ? null : clamped;
        this.pickedDay = null;
        publish('store.updated');
    }

    /** Day shown below the grid: picked, otherwise today or the last day of a past week */
    public get adminDay(): string {
        const now = today();
        if (this.pickedDay) return this.pickedDay;
        return this.week === weekStart(now) ? now : addDays(this.week, 6);
    }

    public setAdminDay(day: string): void {
        if (day > today()) return;
        this.pickedDay = day;
        publish('store.updated');
    }

    /* Local state */

    public setMe(id: string | null): void {
        this.meId = id;
        this.shownDay = null;
        storage.set(config.storageKeys.me, id);
        publish('store.updated');
    }

    /** Removes password, person and data from this device, then asks for the password */
    public logout(): void {
        for (const key of ['code', 'me', 'state', 'pending'] as const) {
            storage.set(config.storageKeys[key], null);
        }
        this.data = { people: [], tasks: [], entries: [] };
        this.pending = [];
        this.meId = null;
        this.loaded = false;
        this.syncedAt = null;
        this.shownChild = this.shownWeek = this.pickedDay = this.shownDay = null;
        publish('store.updated');
        publish('store.unauthorized');
    }

    /** Last known state and unsent changes, so the app opens without a connection */
    protected restore(): void {
        try {
            const saved = JSON.parse(
                storage.get(config.storageKeys.state) ?? 'null',
            ) as SavedState | null;
            if (saved?.data?.people) {
                this.data = saved.data;
                this.syncedAt = saved.savedAt;
                this.loaded = true;
            }
            const pending = JSON.parse(storage.get(config.storageKeys.pending) ?? '[]');
            if (Array.isArray(pending)) this.pending = pending;
        } catch (error) {
            cError('Store: saved state unreadable', error);
        }
    }

    protected apply(data: StateData): void {
        this.data = data;
        // The password says who it is: a child's name or the parents
        const me = data.admin ? null : (data.me ?? null);
        if (me !== this.meId) {
            this.meId = me;
            this.shownDay = null;
            storage.set(config.storageKeys.me, me);
        }
        this.loaded = true;
        this.state = 'ok';
        this.syncedAt = Date.now();
        storage.set(
            config.storageKeys.state,
            JSON.stringify({ savedAt: this.syncedAt, data } satisfies SavedState),
        );
    }

    protected savePending(): void {
        storage.set(config.storageKeys.pending, JSON.stringify(this.pending));
    }

    /* Server */

    /**
     * Loads the current state. Returns false when the password is missing or wrong.
     */
    public async load(): Promise<boolean> {
        if (!this.hasCode) {
            publish('store.unauthorized');
            return false;
        }

        // Unsent changes first, their answer is the current state already
        if (this.pending.length) {
            await this.flush();
            if (!this.pending.length && this.state === 'ok') return true;
        }

        try {
            this.apply(await this.api.request('GET', 'state'));
            publish('store.updated');
            return true;
        } catch (error) {
            return this.handleLoadError(error);
        }
    }

    protected handleLoadError(error: unknown): boolean {
        if (error instanceof ApiError && error.status === 401) {
            // No message when there simply was no password yet
            const message = this.hasCode ? error.message : undefined;
            storage.set(config.storageKeys.code, null);
            this.loaded = false;
            publish('store.updated');
            publish('store.unauthorized', { error: message });
            return false;
        }

        this.state = error instanceof ApiError && error.status === 0 ? 'offline' : 'stale';
        publish('store.updated');
        // The saved state is still good enough to work with
        return this.loaded;
    }

    /**
     * Checks a password and loads the state with it
     */
    public async login(code: string): Promise<void> {
        const data = await this.api.request('GET', 'state', undefined, {
            'x-access-code': encodeURIComponent(code),
        });
        storage.set(config.storageKeys.code, code);
        this.apply(data);
        publish('store.updated');
    }

    /* Entries: device first, server afterwards */

    public addEntry(task: Task, value = '', at = Date.now(), day = dayOf(at)): Entry {
        const entry: Entry = {
            id: crypto.randomUUID(),
            taskId: task.id,
            personId: task.personId,
            day,
            at,
            value,
            byAdmin: this.isAdmin,
            // Tasks that earn media time count once the parents have said yes
            ok: task.bonusMin ? (this.isAdmin ? 1 : 0) : null,
        };

        this.pending.push({ type: 'add', entry });
        this.savePending();
        publish('store.updated');
        publish('entry.added', { entry, task });
        void this.flush();

        return entry;
    }

    public removeEntry(id: string): void {
        const unsent = this.pending.findIndex((c) => c.type === 'add' && c.entry.id === id);
        if (unsent >= 0 && !this.flushing) {
            // Never reached the server: nothing to take back there
            this.pending.splice(unsent, 1);
        } else {
            this.pending.push({ type: 'remove', id });
        }
        this.savePending();
        publish('store.updated');
        void this.flush();
    }

    /**
     * Sends the waiting changes in order. Stops without a connection and keeps them for later.
     * A change the server refuses is dropped: the answer says why.
     */
    public async flush(): Promise<void> {
        if (this.flushing || !this.pending.length) return;
        this.flushing = true;

        try {
            while (this.pending.length) {
                const change = this.pending[0];
                try {
                    const data =
                        change.type === 'add'
                            ? await this.api.request('POST', 'entries', change.entry)
                            : await this.api.request('DELETE', `entries/${change.id}`);
                    this.pending.shift();
                    this.savePending();
                    this.apply(data);
                } catch (error) {
                    if (!(error instanceof ApiError) || error.status === 0) {
                        this.state = 'offline';
                        break;
                    }
                    if (error.status === 401) {
                        this.handleLoadError(error);
                        break;
                    }
                    this.pending.shift();
                    this.savePending();
                    publish('toast.show', { message: error.message });
                }
            }
        } finally {
            this.flushing = false;
            publish('store.updated');
        }
    }

    /* Children and tasks (parents only): straight to the server, errors go to the sheet */

    public async write(method: string, path: string, payload?: unknown): Promise<void> {
        this.apply(await this.api.request(method, path, payload));
        publish('store.updated');
    }
}
