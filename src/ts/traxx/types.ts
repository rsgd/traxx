export interface Person {
    id: string;
    name: string;
    /** Tag color 1–24 */
    color: number;
    archived: boolean;
}

/**
 * tap = one tap logs, choice = answer in a sheet, timer = start and finish,
 * media = the day's media time, counted down in one or several runs
 */
export type TaskKind = 'tap' | 'choice' | 'timer' | 'media';

export type Tone = 'cyan' | 'violett' | 'mint' | 'magenta' | 'gelb';

export interface Task {
    id: string;
    personId: string;
    title: string;
    icon: string;
    color: Tone;
    kind: TaskKind;
    /** Answers of a choice task */
    options: string[];
    /** Fixed number per day (tablet 1, teeth 2), 0 = as often as it happens */
    perDay: number;
    cooldownMin: number;
    timerSec: number;
    /** Filled in by the parents, invisible for the child */
    byAdmin: boolean;
    /** Times of day ("08:00"): the first expects one entry by then, the second two, … */
    remindAt: string[];
    /** Who gets the reminder */
    remindWho: 'child' | 'parents' | 'both';
    /** Minutes of media time an entry adds for the day, once the parents have confirmed it */
    bonusMin: number;
    /** Media time: minutes per weekday, Monday first; 0 = none on that day */
    mediaBase: number[];
    /** Media time: most minutes the day can grow by */
    mediaMaxBonus: number;
    /** Timers: ticks while it runs */
    tick: boolean;
    /** Timers: sound at the end, see `config.sounds` */
    sound: string;
    /** Timers: who gets a push message at the end */
    endWho: 'none' | 'child' | 'parents' | 'both';
    sort: number;
    archived: boolean;
}

export interface Entry {
    id: string;
    taskId: string;
    personId: string;
    /** Day the entry counts for (the day changes at 3 o'clock) */
    day: string;
    /** Timestamp in ms */
    at: number;
    value: string;
    byAdmin: boolean;
    /** null = needs no confirmation, 0 = waits for the parents, 1 = confirmed */
    ok?: number | null;
}

export interface StateData {
    people: Person[];
    tasks: Task[];
    entries: Entry[];
    /** Logged in with the parent password */
    admin?: boolean;
    /** Logged in with a child's name: its id */
    me?: string | null;
    /** Public key for push messages, missing = no reminders on this server */
    pushKey?: string | null;
    /** Set on the test environment */
    stage?: string | null;
}

/** Last known state on this device */
export interface SavedState {
    savedAt: number;
    data: StateData;
}

/** A change that has not reached the server yet */
export type PendingChange = { type: 'add'; entry: Entry } | { type: 'remove'; id: string };

/** Media time of a day, in seconds */
export interface MediaDay {
    /** Base time plus confirmed extra time */
    budget: number;
    used: number;
    left: number;
    /** Extra time that waits for the parents (already cut to what still fits) */
    waiting: number;
    /** No media time on this weekday */
    off: boolean;
}

/** ok = up to date, offline = no connection, stale = the server answered with an error */
export type Connection = 'ok' | 'offline' | 'stale';

/** What a task tile shows */
export type TaskState = 'ready' | 'locked' | 'done';

export interface TaskStatus {
    state: TaskState;
    /** Entries of the day */
    count: number;
    /** Last entry of the day */
    last: Entry | undefined;
    /** Minutes until the task is free again */
    minutesLeft: number;
    /** 0–1: how much of the ring is filled */
    progress: number;
}

export type SheetName =
    'code' | 'who' | 'menu' | 'choice' | 'entry' | 'entry-add' | 'manage' | 'person' | 'task';

export interface SheetContext {
    taskId?: string;
    personId?: string;
    entryId?: string;
    day?: string;
    error?: string;
}

export interface SheetRequest {
    name: SheetName;
    context?: SheetContext;
}

/** Payload of `entry.added` */
export interface EntryAdded {
    entry: Entry;
    task: Task;
}
