import Store from '@ts/traxx/store';
import { cWarn, fill, slot, subscribe } from '@ts/humans/helper';
import type { Task } from '@ts/traxx/types';

/**
 * Timer - Counts down a timer task (brushing teeth) on the whole screen, in the task's color
 *
 * Tapping the task starts the timer. "Fertig" unlocks when the time is over and logs the task.
 * The end is a fixed moment, so the timer stays right when the app was in the background.
 * The screen stays awake while it runs (Wake Lock), where the browser allows it.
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

    protected task: Task | null = null;
    protected endsAt = 0;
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

        this.done?.addEventListener('click', () => this.finish());
        document.querySelector(this.ui.cancel)?.addEventListener('click', () => this.close());
        this.element?.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') this.close();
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
            if (task) this.open(task);
        });
    }

    protected open(task: Task): void {
        const element = this.element;
        if (!element || this.task) return;

        this.task = task;
        this.endsAt = Date.now() + task.timerSec * 1000;
        this.opener = document.activeElement as HTMLElement | null;

        element.dataset.tone = task.color;
        fill(element, 'title', task.title);
        fill(element, 'length', this.lengthLabel(task.timerSec));
        element.hidden = false;
        document.body.classList.add(this.config.runningClass);
        element.focus();

        this.tick();
        this.interval = window.setInterval(() => this.tick(), 250);
        void this.keepAwake();
    }

    protected close(): void {
        window.clearInterval(this.interval);
        this.task = null;
        void this.wakeLock?.release().catch(() => {});
        this.wakeLock = null;

        if (this.element) this.element.hidden = true;
        document.body.classList.remove(this.config.runningClass);
        this.opener?.focus?.();
    }

    protected finish(): void {
        const task = this.task;
        if (!task || this.remaining() > 0) return;

        this.close();
        this.store.addEntry(task, String(task.timerSec));
    }

    protected remaining(): number {
        return Math.max(0, Math.ceil((this.endsAt - Date.now()) / 1000));
    }

    protected tick(): void {
        const { element, task } = this;
        if (!element || !task) return;

        const left = this.remaining();
        const finished = left === 0;
        const progress = 1 - (this.endsAt - Date.now()) / (task.timerSec * 1000);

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
        if (this.done) this.done.disabled = !finished;

        const hint = finished ? 'Geschafft! Tippe auf Fertig.' : `Noch ${this.leftLabel(left)}.`;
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
