import Store from '@ts/traxx/store';
import { addDays, dateLabel, dayName, timeLabel } from '@ts/traxx/day';
import { createIcon } from '@ts/traxx/icon';
import { countLabel, createLog, createSection } from '@ts/traxx/log';
import { cloneTemplate, fill, firstElement, publish, subscribe } from '@ts/humans/helper';
import type { MediaDay, Task, TaskStatus } from '@ts/traxx/types';

/**
 * Child - The child's day: day switcher, one big button per task and the log
 *
 * One tap logs a task. Tasks with answers open a sheet first, timer tasks open the timer.
 * A task that was just logged is locked for its cooldown, shown as a ring that fills up.
 * Past days only show the log: nothing can be added there.
 *
 * Events:
 * - listens to `store.updated`
 * - publishes `sheet.requested` and `timer.requested`
 *
 * DOM Hooks:
 * - `.js-child` - the whole view
 * - `.js-day-nav` - day switcher with `[data-step]`
 * - `.js-tasks`, `.js-log`
 * - `.js-task` - one task button
 */
export default class Child {
    static #instance: Child;

    protected ui = {
        view: '.js-child',
        nav: '.js-day-nav',
        tasks: '.js-tasks',
        log: '.js-log',
        task: '.js-task',
    };

    protected store = Store.getInstance();
    protected view: HTMLElement | null = null;
    protected nav: HTMLElement | null = null;
    protected tasks: HTMLElement | null = null;
    protected log: HTMLElement | null = null;

    protected constructor() {
        this.init();
    }

    public static getInstance(): Child {
        if (!Child.#instance) {
            Child.#instance = new Child();
        }
        return Child.#instance;
    }

    protected init(): void {
        this.view = document.querySelector(this.ui.view);
        this.nav = document.querySelector(this.ui.nav);
        this.tasks = document.querySelector(this.ui.tasks);
        this.log = document.querySelector(this.ui.log);

        this.nav?.addEventListener('click', (event) => {
            const button = (event.target as HTMLElement).closest<HTMLElement>('[data-step]');
            if (button) this.store.setDay(addDays(this.store.day, Number(button.dataset.step)));
        });

        this.tasks?.addEventListener('click', (event) => {
            const button = (event.target as HTMLElement).closest<HTMLElement>(this.ui.task);
            const task = this.store.task(button?.dataset.task);
            if (task) this.handleTask(task);
        });

        subscribe('store.updated', () => this.render());
        this.render();
    }

    protected handleTask(task: Task): void {
        if (task.kind === 'media') {
            const media = this.store.media(task, this.store.day);
            if (media.left > 0) {
                publish('timer.requested', { taskId: task.id });
                return;
            }
            const message = media.off
                ? `Heute gibt es keine ${task.title}.`
                : `${task.title}: für heute aufgebraucht.`;
            publish('toast.show', { message });
            return;
        }

        const status = this.store.status(task, this.store.day);

        if (status.state === 'done') {
            publish('toast.show', { message: `${task.title}: für heute geschafft.` });
            return;
        }
        if (status.state === 'locked') {
            publish('toast.show', {
                message: `${task.title} geht wieder in ${this.minutes(status)}.`,
            });
            return;
        }

        if (task.kind === 'choice') {
            publish('sheet.requested', { name: 'choice', context: { taskId: task.id } });
        } else if (task.kind === 'timer') {
            publish('timer.requested', { taskId: task.id });
        } else {
            this.store.addEntry(task);
        }
    }

    /* Rendering */

    protected render(): void {
        const me = this.store.me;
        if (this.view) this.view.hidden = !me;
        if (!me) return;

        this.renderNav();
        this.renderTasks();
        this.renderLog();
    }

    protected renderNav(): void {
        const nav = this.nav;
        if (!nav) return;

        const { day, isToday, firstDay } = this.store;
        fill(nav, 'name', dayName(day));
        fill(nav, 'date', dateLabel(day));
        this.step(nav, -1).disabled = day <= firstDay;
        this.step(nav, 1).disabled = isToday;
    }

    protected step(nav: HTMLElement, step: number): HTMLButtonElement {
        return nav.querySelector(`[data-step="${step}"]`) as HTMLButtonElement;
    }

    protected renderTasks(): void {
        const container = this.tasks;
        if (!container) return;

        // Past days: only what was logged
        container.hidden = !this.store.isToday;
        if (container.hidden) return;

        const tasks = this.store.tasksOf(this.store.me?.id);
        if (!tasks.length) {
            container.replaceChildren(cloneTemplate('tpl-tasks-empty'));
            return;
        }

        // Media time comes first, as a strip over the whole width
        const strips = tasks.filter((task) => task.kind === 'media');
        const tiles = tasks
            .filter((task) => task.kind !== 'media')
            .map((task) => this.createTask(task));
        // A single last tile takes the whole row
        if (tiles.length % 2) tiles[tiles.length - 1].classList.add('task--wide');

        container.replaceChildren(...strips.map((task) => this.createMedia(task)), ...tiles);
    }

    protected createTask(task: Task): HTMLElement {
        if (task.kind === 'media') return this.createMedia(task);

        const status = this.store.status(task, this.store.day);
        const button = firstElement(cloneTemplate('tpl-task'));

        button.dataset.task = task.id;
        button.dataset.tone = task.color;
        button.classList.add(`is-${status.state}`);
        button.style.setProperty('--_progress', String(Math.round(status.progress * 100)));
        fill(button, 'icon', createIcon(status.state === 'done' ? 'check' : task.icon));
        fill(button, 'label', task.title);
        fill(button, 'info', this.info(task, status));

        return button;
    }

    /**
     * Media time: a strip with the minutes left today, the bar shows how much is used
     */
    protected createMedia(task: Task): HTMLElement {
        const media = this.store.media(task, this.store.day);
        const button = firstElement(cloneTemplate('tpl-task-strip'));
        const state = media.off ? 'locked' : media.left > 0 ? 'ready' : 'done';
        const used = media.budget ? Math.min(1, media.used / media.budget) : 0;

        button.dataset.task = task.id;
        button.dataset.tone = task.color;
        button.classList.add(`is-${state}`);
        button.style.setProperty('--_progress', String(Math.round(used * 100)));
        fill(button, 'icon', createIcon(task.icon));
        fill(button, 'label', task.title);
        fill(button, 'info', this.mediaInfo(media));

        if (!media.off) {
            const amount = firstElement(cloneTemplate('tpl-task-amount'));
            fill(amount, 'number', String(Math.ceil(media.left / 60)));
            fill(button, 'amount', amount);
        }

        return button;
    }

    /** What is still open today */
    protected mediaInfo(media: MediaDay): string {
        if (media.off) return 'Heute keine';
        const waiting = media.waiting ? `+${Math.round(media.waiting / 60)} Min. warten noch` : '';
        if (media.left <= 0) return waiting || 'Für heute aufgebraucht';
        return waiting || `Noch offen von ${Math.round(media.budget / 60)} Min.`;
    }

    /** Line below the task name: what counts today, or when it was logged last */
    protected info(task: Task, status: TaskStatus): string {
        if (status.state === 'done') return 'Geschafft';
        if (task.bonusMin) {
            const entries = this.store
                .entriesOn(task.personId, this.store.day)
                .filter((entry) => entry.taskId === task.id);
            if (entries.some((entry) => entry.ok === 0)) return 'Wartet auf die Eltern';
            if (!entries.length) return `+${task.bonusMin} Min. Medienzeit`;
        }
        if (task.perDay > 1 && status.count) return `${status.count} von ${task.perDay} geschafft`;
        if (status.last) return `Zuletzt ${timeLabel(status.last.at)}`;
        return task.perDay ? 'Heute noch offen' : '';
    }

    protected minutes(status: TaskStatus): string {
        return `${status.minutesLeft} Min.`;
    }

    protected renderLog(): void {
        const entries = this.store.entriesOn(this.store.me?.id, this.store.day);
        this.log?.replaceChildren(
            createSection('Protokoll', countLabel(entries.length)),
            createLog(entries),
        );
    }
}
