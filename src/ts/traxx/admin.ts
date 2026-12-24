import Store from '@ts/traxx/store';
import { WEEKDAYS } from '@ts/traxx/config';
import {
    addDays,
    dateLabel,
    dayName,
    fromIso,
    timeLabel,
    today,
    weekLabel,
    weekStart,
} from '@ts/traxx/day';
import { createIcon } from '@ts/traxx/icon';
import { countLabel, createLog, createSection } from '@ts/traxx/log';
import { cloneTemplate, fill, firstElement, publish, slot, subscribe } from '@ts/humans/helper';
import type { Entry, Person, Task } from '@ts/traxx/types';

/**
 * Admin - The parents' view: one week of one child as a grid, below it the entries of a day
 *
 * Rows are the tasks, columns the days. A cell shows how often a task was logged;
 * tasks that happen once a day show a check (or the first letter of another answer).
 * Tapping a day shows its entries. Tasks the parents fill in themselves (diaper)
 * are listed as "Noch offen" until they are answered.
 * The floating bar at the bottom switches between the children.
 *
 * Events:
 * - listens to `store.updated`
 * - publishes `sheet.requested`
 *
 * DOM Hooks:
 * - `.js-admin` - the whole view
 * - `.js-week-nav` - week switcher with `[data-step]`
 * - `.js-week`, `.js-admin-day`, `.js-nav`
 * - `.js-week-day` - day in the grid, `.js-entry`, `.js-open-task`, `.js-entry-add`
 */
export default class Admin {
    static #instance: Admin;

    protected ui = {
        view: '.js-admin',
        confirm: '.js-confirm',
        weekNav: '.js-week-nav',
        week: '.js-week',
        day: '.js-admin-day',
        nav: '.js-nav',
        weekDay: '.js-week-day',
        entry: '.js-entry',
        openTask: '.js-open-task',
        entryAdd: '.js-entry-add',
    };

    protected store = Store.getInstance();
    protected view: HTMLElement | null = null;
    protected weekNav: HTMLElement | null = null;
    protected confirm: HTMLElement | null = null;
    protected week: HTMLElement | null = null;
    protected day: HTMLElement | null = null;
    protected nav: HTMLElement | null = null;

    protected constructor() {
        this.init();
    }

    public static getInstance(): Admin {
        if (!Admin.#instance) {
            Admin.#instance = new Admin();
        }
        return Admin.#instance;
    }

    protected init(): void {
        this.view = document.querySelector(this.ui.view);
        this.weekNav = document.querySelector(this.ui.weekNav);
        this.confirm = document.querySelector(this.ui.confirm);
        this.week = document.querySelector(this.ui.week);
        this.day = document.querySelector(this.ui.day);
        this.nav = document.querySelector(this.ui.nav);

        this.registerDOMEvents();
        subscribe('store.updated', () => this.render());
        this.render();
    }

    protected registerDOMEvents(): void {
        this.weekNav?.addEventListener('click', (event) => {
            const button = (event.target as HTMLElement).closest<HTMLElement>('[data-step]');
            if (button)
                this.store.setWeek(addDays(this.store.week, 7 * Number(button.dataset.step)));
        });

        // "Zu bestätigen": yes makes the entry count, no removes it
        this.confirm?.addEventListener('click', (event) => {
            const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-ok]');
            const id = button?.closest<HTMLElement>('[data-entry]')?.dataset.entry;
            if (!button || !id) return;

            button.disabled = true;
            if (button.dataset.ok === '1') void this.store.confirm(id);
            else this.store.removeEntry(id);
        });

        this.week?.addEventListener('click', (event) => {
            const day = (event.target as HTMLElement).closest<HTMLElement>(this.ui.weekDay);
            if (day?.dataset.day) this.store.setAdminDay(day.dataset.day);
        });

        this.day?.addEventListener('click', (event) => {
            const target = event.target as HTMLElement;
            const context = { personId: this.store.child?.id, day: this.store.adminDay };

            const entry = target.closest<HTMLElement>(this.ui.entry);
            if (entry) {
                publish('sheet.requested', {
                    name: 'entry',
                    context: { entryId: entry.dataset.entry },
                });
                return;
            }

            const open = target.closest<HTMLElement>(this.ui.openTask);
            if (open || target.closest(this.ui.entryAdd)) {
                publish('sheet.requested', {
                    name: 'entry-add',
                    context: { ...context, taskId: open?.dataset.task },
                });
            }
        });

        this.nav?.addEventListener('click', (event) => {
            const button = (event.target as HTMLElement).closest<HTMLElement>('[data-person]');
            if (button?.dataset.person) this.store.setChild(button.dataset.person);
        });
    }

    /* Rendering */

    protected render(): void {
        const active = this.store.isAdmin && this.store.isLoaded;
        if (this.view) this.view.hidden = !active;
        if (this.nav) this.nav.hidden = !active || this.store.people.length < 2;
        if (!active) return;

        const child = this.store.child;
        this.renderConfirm();
        this.renderWeekNav();
        this.renderNav(child);

        if (!child) {
            this.week?.replaceChildren(cloneTemplate('tpl-week-empty'));
            this.day?.replaceChildren();
            return;
        }

        const tasks = this.store.tasksOf(child.id);
        this.renderWeek(tasks);
        this.renderDay(child, tasks);
    }

    /** Entries of all children that wait for a yes */
    protected renderConfirm(): void {
        const container = this.confirm;
        if (!container) return;

        const entries = this.store.waitingEntries;
        container.hidden = !entries.length;
        if (!entries.length) {
            container.replaceChildren();
            return;
        }

        container.replaceChildren(
            createSection('Zu bestätigen', String(entries.length)),
            ...entries.map((entry) => {
                const task = this.store.task(entry.taskId);
                const row = firstElement(cloneTemplate('tpl-confirm'));
                row.dataset.entry = entry.id;
                row.dataset.tone = task?.color ?? 'cyan';
                fill(row, 'label', entry.value || task?.title || 'Aufgabe');
                fill(
                    row,
                    'detail',
                    [
                        this.store.person(entry.personId)?.name,
                        entry.day === today()
                            ? timeLabel(entry.at)
                            : `${dateLabel(entry.day)}, ${timeLabel(entry.at)}`,
                        task?.bonusMin ? `+${task.bonusMin} Min.` : '',
                    ]
                        .filter(Boolean)
                        .join(' · '),
                );
                return row;
            }),
        );
    }

    protected renderWeekNav(): void {
        const nav = this.weekNav;
        if (!nav) return;

        const { week, firstWeek } = this.store;
        const current = weekStart(today());
        const name =
            week === current
                ? 'Diese Woche'
                : week === addDays(current, -7)
                  ? 'Letzte Woche'
                  : 'Woche';
        fill(nav, 'name', name);
        fill(nav, 'date', weekLabel(week));
        (nav.querySelector('[data-step="-1"]') as HTMLButtonElement).disabled = week <= firstWeek;
        (nav.querySelector('[data-step="1"]') as HTMLButtonElement).disabled = week >= current;
    }

    protected renderNav(child: Person | undefined): void {
        this.nav?.replaceChildren(
            ...this.store.people.map((person) => {
                const button = firstElement(cloneTemplate('tpl-nav-item'));
                button.textContent = person.name;
                button.dataset.person = person.id;
                button.setAttribute('aria-pressed', String(person.id === child?.id));
                return button;
            }),
        );
    }

    protected renderWeek(tasks: Task[]): void {
        const grid = firstElement(cloneTemplate('tpl-week'));
        const days = Array.from({ length: 7 }, (_, i) => addDays(this.store.week, i));
        const now = today();
        const picked = this.store.adminDay;
        const entries = this.store.entries;

        const head = slot(grid, 'head');
        for (const day of days) {
            const button = firstElement<HTMLButtonElement>(cloneTemplate('tpl-week-day'));
            button.textContent = WEEKDAYS[fromIso(day).getDay()];
            button.dataset.day = day;
            button.disabled = day > now;
            button.setAttribute('aria-pressed', String(day === picked));
            button.setAttribute('aria-label', dateLabel(day));
            head?.append(button);
        }

        for (const task of tasks) {
            const row = firstElement(cloneTemplate('tpl-week-row'));
            row.dataset.tone = task.color;
            fill(row, 'label', task.title);

            for (const day of days) {
                const found = entries.filter((e) => e.taskId === task.id && e.day === day);
                row.append(this.createCell(task, day, found, day > now));
            }
            grid.append(row);
        }

        this.week?.replaceChildren(grid);
    }

    protected createCell(task: Task, day: string, entries: Entry[], future: boolean): HTMLElement {
        const cell = firstElement<HTMLButtonElement>(cloneTemplate('tpl-week-cell'));
        cell.dataset.day = day;
        cell.disabled = future;
        cell.classList.toggle('is-empty', !entries.length);
        cell.classList.toggle('is-picked', day === this.store.adminDay);
        cell.setAttribute('aria-label', `${task.title}, ${dateLabel(day)}: ${entries.length}`);
        if (!entries.length) return cell;

        if (task.kind === 'media') {
            // Minutes used on that day
            const seconds = entries.reduce((sum, entry) => sum + (Number(entry.value) || 0), 0);
            cell.textContent = String(Math.round(seconds / 60));
            return cell;
        }

        const once = task.perDay === 1;
        const answer = entries[0].value;
        if (once && task.kind === 'choice' && answer !== task.options[0]) {
            // Another answer than the first, expected one: "N" for "Nass"
            cell.textContent = answer.slice(0, 1).toUpperCase();
            cell.classList.add('is-other');
        } else if (once) {
            cell.append(createIcon('check'));
        } else {
            cell.textContent = String(entries.length);
        }

        return cell;
    }

    protected renderDay(child: Person, tasks: Task[]): void {
        const day = this.store.adminDay;
        const entries = this.store.entriesOn(child.id, day);
        const block = firstElement(cloneTemplate('tpl-admin-day'));

        const name = dayName(day);
        const label =
            name === 'Heute' || name === 'Gestern' ? `${name} · ${dateLabel(day)}` : dateLabel(day);
        fill(block, 'section', createSection(label, countLabel(entries.length)));
        fill(block, 'log', createLog(entries, true));

        // The parents' own tasks that have no answer for this day yet
        const open = tasks.filter(
            (task) => task.byAdmin && !entries.some((entry) => entry.taskId === task.id),
        );
        slot(block, 'open')?.replaceChildren(
            ...open.map((task) => {
                const button = firstElement(cloneTemplate('tpl-open-task'));
                button.dataset.task = task.id;
                fill(button, 'label', task.title);
                return button;
            }),
        );

        this.day?.replaceChildren(block);
    }
}
