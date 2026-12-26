import Api from '@ts/traxx/api';
import Store from '@ts/traxx/store';
import Sound from '@ts/traxx/sound';
import { config } from '@ts/traxx/config';
import { today } from '@ts/traxx/day';
import { storage } from '@ts/humans/storage';
import { cWarn, fill, slot, subscribe } from '@ts/humans/helper';
import type { Task } from '@ts/traxx/types';

/** A media time that is running, kept on the device */
interface SavedTimer {
    taskId: string;
    startedAt: number;
    endsAt: number;
}

/**
 * Timer - Counts down a timer task (brushing teeth) on the whole screen, in the task's color
 *
 * Tapping the task starts the timer. "Fertig" unlocks when the time is over and logs the task.
 * The end is a fixed moment, so the timer stays right when the app was in the background.
 * The screen stays awake while it runs (Wake Lock), where the browser allows it.
 *
 * Media time runs the same way, for what is left of the day. "Stopp" logs the time used so far,
 * the rest stays for later. It is kept on the device: closing the app does not give time back.
 *
 * A timer can tick and plays a sound at its end (sound.ts). The server is told when it ends,
 * so the worker can send a push message then (`endWho`).
 *
 * Events:
 * - listens to `timer.requested` with `{ taskId }`
 *
 * DOM Hooks:
 * - `.js-timer` - the overlay
 * - `.js-timer-done`, `.js-timer-cancel`
 */
export default class Timer {
    static #instance: Timer;

    protected ui = {
        timer: '.js-timer',
        done: '.js-timer-done',
        cancel: '.js-timer-cancel',
    };

    protected config = { runningClass: 'is-running', finishedClass: 'is-finished' };

    protected store = Store.getInstance();
    protected element: HTMLElement | null = null;
    protected done: HTMLButtonElement | null = null;
    protected cancel: HTMLButtonElement | null = null;

    protected task: Task | null = null;
    protected startedAt = 0;
    protected endsAt = 0;
    protected finished = false;
    protected lastSecond = -1;
    protected restored = false;
    protected sound = Sound.getInstance();
    protected interval = 0;
    protected wakeLock: WakeLockSentinel | null = null;
    protected opener: HTMLElement | null = null;

    protected constructor() {
        this.init();
    }

    public static getInstance(): Timer {
        if (!Timer.#instance) {
            Timer.#instance = new Timer();
        }
        return Timer.#instance;
    }

    protected init(): void {
        this.element = document.querySelector(this.ui.timer);
        this.done = document.querySelector(this.ui.done);

        this.cancel = document.querySelector(this.ui.cancel);

        this.done?.addEventListener('click', () => this.finish());
        this.cancel?.addEventListener('click', () => this.close());
        this.element?.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.task?.kind !== 'media') this.close();
        });

        // The wake lock is released when the app goes to the background
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && this.task) {
                this.tick();
                void this.keepAwake();
            }
        });

        subscribe<{ taskId: string }>('timer.requested', (_, { taskId }) => {
            const task = this.store.task(taskId);
            if (!task) return;
            // Sound needs a tap to start: this is it
            this.sound.hold();
            const seconds =
                task.kind === 'media' ? this.store.media(task, today()).left : task.timerSec;
            if (seconds > 0) this.open(task, Date.now(), Date.now() + seconds * 1000);
        });

        subscribe('store.updated', () => this.restore());
        this.restore();
    }

    /** A media time that was running when the app was closed goes on, or is logged if it is over */
    protected restore(): void {
        if (this.restored || !this.store.isLoaded) return;
        this.restored = true;

        let saved: SavedTimer | null = null;
        try {
            saved = JSON.parse(storage.get(config.storageKeys.timer) ?? 'null');
        } catch {
            // Unreadable: nothing was running
        }
        const task = this.store.task(saved?.taskId);
        if (!saved || !task || task.kind !== 'media') {
            storage.set(config.storageKeys.timer, null);
            return;
        }

        if (saved.endsAt <= Date.now()) {
            storage.set(config.storageKeys.timer, null);
            this.log(task, (saved.endsAt - saved.startedAt) / 1000, saved.endsAt);
        } else {
            this.open(task, saved.startedAt, saved.endsAt, true);
        }
    }

    protected open(task: Task, startedAt: number, endsAt: number, resumed = false): void {
        const element = this.element;
        if (!element || this.task) return;

        const media = task.kind === 'media';
        this.task = task;
        this.startedAt = startedAt;
        this.endsAt = endsAt;
        this.finished = false;
        this.lastSecond = -1;
        this.opener = document.activeElement as HTMLElement | null;

        if (media) {
            const saved: SavedTimer = { taskId: task.id, startedAt, endsAt };
            storage.set(config.storageKeys.timer, JSON.stringify(saved));
        }
        if (!resumed && task.endWho !== 'none') this.tell('PUT', task, { endsAt });

        element.dataset.tone = task.color;
        fill(element, 'title', task.title);
        fill(element, 'length', this.lengthLabel(this.total()));
        if (this.cancel) this.cancel.hidden = media;
        element.hidden = false;
        document.body.classList.add(this.config.runningClass);
        element.focus();

        this.tick();
        this.interval = window.setInterval(() => this.tick(), 250);
        void this.keepAwake();
    }

    protected close(): void {
        const task = this.task;
        window.clearInterval(this.interval);
        this.sound.release();
        storage.set(config.storageKeys.timer, null);
        if (task && !this.finished && task.endWho !== 'none') this.tell('DELETE', task);
        this.task = null;
        void this.wakeLock?.release().catch(() => {});
        this.wakeLock = null;

        if (this.element) this.element.hidden = true;
        document.body.classList.remove(this.config.runningClass);
        this.opener?.focus?.();
    }

    /** "Fertig" of a timer, "Stopp" (and "Fertig" after the end) of a media time */
    protected finish(): void {
        const task = this.task;
        if (!task) return;

        if (task.kind === 'media') {
            const used = (Date.now() - this.startedAt) / 1000;
            const running = !this.finished;
            this.close();
            if (running) this.log(task, used);
            return;
        }
        if (this.remaining() > 0) return;

        this.close();
        this.store.addEntry(task, String(task.timerSec));
    }

    /** Logs used media time; a start by mistake (a few seconds) does not count */
    protected log(task: Task, seconds: number, at = Date.now()): void {
        const used = Math.round(seconds);
        if (used >= config.mediaMinSeconds) this.store.addEntry(task, String(used), at);
    }

    /** The server sends the push message at the end; without a connection there is none */
    protected tell(method: string, task: Task, payload?: unknown): void {
        void Api.getInstance()
            .request(method, `timers/${task.id}`, payload)
            .catch(() => {});
    }

    /** Length of the run in seconds */
    protected total(): number {
        return Math.round((this.endsAt - this.startedAt) / 1000);
    }

    /** Once, when the time is over */
    protected handleEnd(task: Task): void {
        this.finished = true;
        this.sound.play(task.sound, config.soundRepeats);
        if (task.kind === 'media') {
            storage.set(config.storageKeys.timer, null);
            this.log(task, this.total(), this.endsAt);
        }
    }

    protected remaining(): number {
        return Math.max(0, Math.ceil((this.endsAt - Date.now()) / 1000));
    }

    protected tick(): void {
        const { element, task } = this;
        if (!element || !task) return;

        const left = this.remaining();
        const finished = left === 0;
        const media = task.kind === 'media';
        const progress = 1 - (this.endsAt - Date.now()) / (this.total() * 1000);

        if (finished && !this.finished) this.handleEnd(task);
        if (!finished && task.tick && left !== this.lastSecond && this.lastSecond !== -1) {
            this.sound.tick();
        }
        this.lastSecond = left;

        element.classList.toggle(this.config.finishedClass, finished);
        element.style.setProperty(
            '--_progress',
            String(Math.min(100, Math.max(0, progress * 100))),
        );
        fill(
            element,
            'time',
            finished ? null : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`,
        );
        const check = slot(element, 'check');
        if (check) check.toggleAttribute('hidden', !finished);
        if (this.done) {
            this.done.disabled = !finished && !media;
            const label = media && !finished ? 'Stopp' : 'Fertig';
            if (this.done.textContent !== label) this.done.textContent = label;
        }

        const over = media ? 'Die Zeit ist um.' : 'Geschafft! Tippe auf Fertig.';
        const hint = finished ? over : `Noch ${this.leftLabel(left)}.`;
        const hintElement = slot(element, 'hint');
        if (hintElement && hintElement.textContent !== hint) hintElement.textContent = hint;

        if (finished) window.clearInterval(this.interval);
    }

    protected leftLabel(seconds: number): string {
        if (seconds < 60) return `${seconds} Sekunden`;
        const minutes = Math.ceil(seconds / 60);
        return minutes === 1 ? '1 Minute' : `${minutes} Minuten`;
    }

    protected lengthLabel(seconds: number): string {
        if (seconds < 60) return `${seconds} Sekunden`;
        const minutes = Math.round(seconds / 60);
        return minutes === 1 ? '1 Minute' : `${minutes} Minuten`;
    }

    protected async keepAwake(): Promise<void> {
        if (!('wakeLock' in navigator) || this.wakeLock) return;

        try {
            const lock = await navigator.wakeLock.request('screen');
            lock.addEventListener('release', () => {
                if (this.wakeLock === lock) this.wakeLock = null;
            });
            // The timer may have been closed while the request was pending
            if (this.task) this.wakeLock = lock;
            else void lock.release();
        } catch (error) {
            cWarn('Timer: no wake lock', error);
        }
    }
}
