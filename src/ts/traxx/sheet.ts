import Store from '@ts/traxx/store';
import { ApiError } from '@ts/traxx/api';
import { config } from '@ts/traxx/config';
import Push from '@ts/traxx/push';
import Sound from '@ts/traxx/sound';
import { dateLabel, momentOn, timeLabel, today } from '@ts/traxx/day';
import { createIcon, createTag } from '@ts/traxx/icon';
import { detailOf } from '@ts/traxx/log';
import {
    cError,
    cInfo,
    cloneTemplate,
    fill,
    firstElement,
    prefersReducedMotion,
    slot,
    subscribe,
} from '@ts/humans/helper';
import type { Person, SheetContext, SheetName, SheetRequest, Task } from '@ts/traxx/types';

interface Choice {
    value: string;
    label: string;
}

/**
 * Sheet - Bottom sheet built on the native <dialog> element
 *
 * Every sheet is a <template id="tpl-sheet-*"> in index.html.
 * Buttons trigger actions via `[data-action]`, forms via `[data-form]`.
 * Choices (one of several buttons pressed) live in a `[data-group]`; the picked value
 * is kept in `form` under the group's name.
 * The password sheet and "Wer bist du?" (while nobody is chosen) are locked: they can't be dismissed.
 *
 * Sign in: password → "Wer bist du?". The parent password leads straight to the parent view.
 *
 * Events:
 * - listens to `sheet.requested` with `{ name, context }`
 * - listens to `store.unauthorized` to ask for the password
 *
 * DOM Hooks:
 * - `.js-sheet` - the dialog
 */
export default class Sheet {
    static #instance: Sheet;

    protected ui = {
        dialog: '.js-sheet',
    };

    protected config = {
        closingClass: 'is-closing',
    };

    protected store = Store.getInstance();
    protected dialog: HTMLDialogElement | null = null;

    protected current: SheetName | null = null;
    protected context: SheetContext = {};
    protected locked = false;
    /** Picked values of the choice groups of the open sheet */
    protected form: Record<string, string> = {};

    protected constructor() {
        this.init();
    }

    public static getInstance(): Sheet {
        if (!Sheet.#instance) {
            Sheet.#instance = new Sheet();
        }
        return Sheet.#instance;
    }

    protected init(): void {
        this.dialog = document.querySelector(this.ui.dialog);
        this.registerDOMEvents();
        this.registerPubSubEvents();
    }

    protected registerDOMEvents(): void {
        const dialog = this.dialog;
        if (!dialog) return;

        // Escape key
        dialog.addEventListener('cancel', (event) => {
            event.preventDefault();
            this.close();
        });

        dialog.addEventListener('click', (event) => {
            // A click on the dialog itself is a click on the backdrop
            if (event.target === dialog) {
                this.close();
                return;
            }

            const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
                '[data-action]',
            );
            if (!button) return;

            if (button.dataset.action === 'set') {
                this.handleSet(button);
            } else {
                this.runBusy(button, () => this.handleAction(button));
            }
        });

        dialog.addEventListener('submit', (event) => {
            event.preventDefault();
            const form = event.target as HTMLFormElement;
            const submit = form.querySelector<HTMLButtonElement>('[type="submit"]');
            this.runBusy(submit, () => this.handleSubmit(form));
        });

        // iOS keeps fixed elements on the layout viewport when the keyboard opens,
        // so the sheet would float above a gap. Follow the visual viewport instead.
        const viewport = window.visualViewport;
        if (viewport) {
            const follow = (): void => this.followViewport(viewport);
            viewport.addEventListener('resize', follow);
            viewport.addEventListener('scroll', follow);
        }
    }

    protected followViewport(viewport: VisualViewport): void {
        const dialog = this.dialog;
        if (!dialog) return;

        // Layout viewport height: fixed elements are positioned against it
        const layout = document.documentElement.clientHeight;
        const keyboard = Math.max(0, layout - viewport.height - viewport.offsetTop);
        if (keyboard < 1) {
            dialog.style.removeProperty('--sheet-keyboard');
            dialog.style.removeProperty('--sheet-viewport');
            return;
        }
        dialog.style.setProperty('--sheet-keyboard', `${keyboard}px`);
        dialog.style.setProperty('--sheet-viewport', `${viewport.height}px`);
    }

    protected registerPubSubEvents(): void {
        subscribe<SheetRequest>('sheet.requested', (_, request) => {
            this.open(request.name, request.context);
        });

        subscribe<{ error?: string } | undefined>('store.unauthorized', (_, payload) => {
            this.open('code', { error: payload?.error });
        });
    }

    /* Open / close */

    public open(name: SheetName, context: SheetContext = {}): void {
        const dialog = this.dialog;
        if (!dialog) return;

        this.current = name;
        this.context = context;
        this.form = {};
        this.locked = name === 'code' || (name === 'who' && !this.store.me);

        dialog.classList.remove(this.config.closingClass);
        dialog.replaceChildren(this.build(name));
        if (!dialog.open) dialog.showModal();

        // Focus the dialog itself: no keyboard popping up for inputs, no focus ring on the first chip
        dialog.focus();
        cInfo('Sheet opened:', name);
    }

    public close(force = false): void {
        const dialog = this.dialog;
        if (!dialog?.open || (this.locked && !force)) return;

        this.locked = false;
        this.current = null;

        if (prefersReducedMotion()) {
            dialog.close();
            return;
        }

        dialog.classList.add(this.config.closingClass);
        dialog.addEventListener(
            'animationend',
            () => {
                // A sheet may have been opened again in the meantime
                if (!dialog.classList.contains(this.config.closingClass)) return;
                dialog.classList.remove(this.config.closingClass);
                dialog.close();
            },
            { once: true },
        );
    }

    /**
     * Disables a button while an async action runs
     */
    protected async runBusy(
        button: HTMLButtonElement | null,
        action: () => Promise<void> | void,
    ): Promise<void> {
        if (button) button.disabled = true;
        try {
            await action();
        } finally {
            if (button) button.disabled = false;
        }
    }

    /* Building */

    protected build(name: SheetName): DocumentFragment {
        switch (name) {
            case 'code':
                return this.buildCode();
            case 'who':
                return this.buildWho();
            case 'menu':
                return this.buildMenu();
            case 'choice':
                return this.buildChoice();
            case 'entry':
                return this.buildEntry();
            case 'entry-add':
                return this.buildEntryAdd();
            case 'manage':
                return this.buildManage();
            case 'person':
                return this.buildPerson();
            case 'task':
                return this.buildTask();
        }
    }

    protected buildCode(): DocumentFragment {
        const fragment = cloneTemplate('tpl-sheet-code');
        fill(fragment, 'error', this.context.error ?? null);
        return fragment;
    }

    protected buildWho(): DocumentFragment {
        const fragment = cloneTemplate('tpl-sheet-who');
        const people = this.store.people;

        slot(fragment, 'chips')?.replaceChildren(
            ...people.map((person) => {
                const chip = createTag(person, true);
                chip.dataset.action = 'choose';
                chip.dataset.person = person.id;
                return chip;
            }),
        );
        const empty = slot(fragment, 'empty');
        if (empty) empty.hidden = people.length > 0;

        return fragment;
    }

    protected buildMenu(): DocumentFragment {
        const fragment = cloneTemplate('tpl-sheet-menu');
        const { me, isAdmin } = this.store;

        fill(fragment, 'title', isAdmin ? 'Eltern' : 'Du bist');
        fill(fragment, 'badge', me ? createTag(me) : null);
        this.toggle(fragment, 'who', !isAdmin && this.store.people.length > 1);
        this.toggle(fragment, 'manage', isAdmin);

        const push = Push.getInstance();
        this.toggle(fragment, 'push', push.canEnable);
        fill(fragment, 'push-hint', push.hint);

        return fragment;
    }

    /** Answers of a choice task as big buttons, below: when it happened */
    protected buildChoice(): DocumentFragment {
        const fragment = cloneTemplate('tpl-sheet-choice');
        const task = this.store.task(this.context.taskId);
        if (!task) return fragment;

        firstElement(fragment).dataset.tone = task.color;
        fill(fragment, 'title', task.title);
        slot(fragment, 'options')?.replaceChildren(
            ...task.options.map((option, index) => {
                const button = firstElement(cloneTemplate('tpl-option'));
                button.dataset.value = option;
                // Amounts: each answer is filled a bit more than the one before
                if (config.fillIcons.includes(task.icon)) {
                    button.classList.add('option--fill');
                    button.style.setProperty(
                        '--fill',
                        `${Math.round(((index + 1) / task.options.length) * 100)}%`,
                    );
                }
                fill(button, 'icon', createIcon(task.icon));
                fill(button, 'label', option);
                return button;
            }),
        );

        this.fillGroup(
            fragment,
            'ago',
            config.agoSteps.map((minutes) => ({
                value: String(minutes),
                label: minutes ? `vor ${minutes} Min.` : 'Jetzt',
            })),
            '0',
        );

        return fragment;
    }

    protected buildEntry(): DocumentFragment {
        const fragment = cloneTemplate('tpl-sheet-entry');
        const entry = this.store.entry(this.context.entryId);
        if (!entry) return fragment;

        const task = this.store.task(entry.taskId);
        const parts = [dateLabel(entry.day), detailOf(entry, task)];
        if (entry.byAdmin) parts.push('von den Eltern eingetragen');

        fill(fragment, 'title', task?.title ?? 'Eintrag');
        fill(fragment, 'time', timeLabel(entry.at));
        fill(fragment, 'text', parts.filter(Boolean).join(' · '));

        return fragment;
    }

    protected buildEntryAdd(): DocumentFragment {
        const fragment = cloneTemplate('tpl-sheet-entry-add');
        const day = this.context.day ?? today();
        // Media time is counted by its timer, not added by hand
        const tasks = this.store
            .tasksOf(this.context.personId)
            .filter((task) => task.kind !== 'media');
        const person = this.store.person(this.context.personId);

        fill(fragment, 'day', `${person?.name ?? ''} · ${dateLabel(day)}`);
        this.fillGroup(
            fragment,
            'taskId',
            tasks.map((task) => ({ value: task.id, label: task.title })),
            this.context.taskId ?? tasks[0]?.id ?? '',
        );

        const time = fragment.querySelector<HTMLInputElement>('[name="time"]');
        if (time) time.value = day === today() ? timeLabel(Date.now()) : '12:00';

        this.fillValues(fragment);
        return fragment;
    }

    /** Answers of the picked task in "Eintrag nachtragen" */
    protected fillValues(root: ParentNode): void {
        const task = this.store.task(this.form.taskId);
        const options = task?.kind === 'choice' ? task.options : [];

        this.toggle(root, 'value-label', options.length > 0);
        this.toggle(root, 'values', options.length > 0);
        this.fillGroup(
            root,
            'value',
            options.map((option) => ({ value: option, label: option })),
            options[0] ?? '',
        );
    }

    protected buildManage(): DocumentFragment {
        const fragment = cloneTemplate('tpl-sheet-manage');

        slot(fragment, 'list')?.replaceChildren(
            ...this.store.allPeople.map((person) => this.createManagePerson(person)),
        );

        return fragment;
    }

    protected createManagePerson(person: Person): HTMLElement {
        const section = firstElement(cloneTemplate('tpl-manage-person'));
        section.dataset.person = person.id;
        section.classList.toggle('is-archived', person.archived);
        fill(section, 'tag', createTag(person));
        this.toggle(section, 'role', person.archived);

        slot(section, 'tasks')?.replaceChildren(
            ...this.store.tasksOf(person.id, true).map((task) => {
                const row = firstElement(cloneTemplate('tpl-manage-task'));
                row.dataset.task = task.id;
                row.dataset.tone = task.color;
                row.classList.toggle('is-archived', task.archived);
                fill(row, 'icon', createIcon(task.icon));
                fill(row, 'label', task.title);
                fill(row, 'info', this.taskInfo(task));
                this.toggle(row, 'bell', !task.archived && task.remindAt.length > 0);
                return row;
            }),
        );

        return section;
    }

    /** "Mit Auswahl · Eltern" */
    protected taskInfo(task: Task): string {
        if (task.archived) return 'Archiviert';

        const parts = [config.kinds.find((kind) => kind.key === task.kind)?.label ?? ''];
        if (task.perDay) parts.push(`${task.perDay}× am Tag`);
        if (task.bonusMin) parts.push(`+${task.bonusMin} Min.`);
        if (task.byAdmin) parts.push('Eltern');
        return parts.join(' · ');
    }

    protected buildPerson(): DocumentFragment {
        const fragment = cloneTemplate('tpl-sheet-person');
        const person = this.store.person(this.context.personId);

        fill(fragment, 'title', person ? 'Kind bearbeiten' : 'Kind hinzufügen');
        const name = fragment.querySelector<HTMLInputElement>('[name="name"]');
        if (name) name.value = person?.name ?? '';

        // First color nobody has yet
        const used = this.store.allPeople.map((p) => p.color);
        const free = config.personColors.find((color) => !used.includes(color));
        this.form.color = String(person?.color ?? free ?? config.personColors[0]);

        slot(fragment, 'swatches')?.replaceChildren(
            ...config.personColors.map((color) => {
                const swatch = firstElement(cloneTemplate('tpl-swatch'));
                swatch.dataset.value = String(color);
                swatch.style.setProperty('--_tag-color', `var(--tag-${color})`);
                swatch.setAttribute('aria-label', `Farbe ${color}`);
                swatch.setAttribute('aria-pressed', String(String(color) === this.form.color));
                return swatch;
            }),
        );

        fill(
            fragment,
            'archive',
            person ? (person.archived ? 'Wieder aktivieren' : 'Archivieren') : null,
        );
        fill(fragment, 'error', this.context.error ?? null);

        return fragment;
    }

    protected buildTask(): DocumentFragment {
        const fragment = cloneTemplate('tpl-sheet-task');
        const task = this.store.task(this.context.taskId);
        const person = this.store.person(task?.personId ?? this.context.personId);

        fill(fragment, 'title', task ? 'Aufgabe bearbeiten' : 'Neue Aufgabe');
        fill(fragment, 'badge', person ? createTag(person) : null);

        const title = fragment.querySelector<HTMLInputElement>('[name="title"]');
        if (title) title.value = task?.title ?? '';
        const options = fragment.querySelector<HTMLInputElement>('[name="options"]');
        if (options) options.value = task?.options.join(', ') ?? '';
        for (const time of task?.remindAt ?? []) this.addTime(fragment, time);

        this.form = {
            icon: task?.icon ?? config.icons[0],
            color: task?.color ?? config.tones[0],
            kind: task?.kind ?? 'tap',
        };

        slot(fragment, 'icons')?.replaceChildren(
            ...config.icons.map((icon) => {
                const button = firstElement(cloneTemplate('tpl-icon-pick'));
                button.dataset.value = icon;
                button.setAttribute('aria-label', `Symbol ${icon}`);
                button.setAttribute('aria-pressed', String(icon === this.form.icon));
                button.append(createIcon(icon));
                return button;
            }),
        );

        slot(fragment, 'tones')?.replaceChildren(
            ...config.tones.map((tone) => {
                const swatch = firstElement(cloneTemplate('tpl-swatch'));
                swatch.dataset.value = tone;
                swatch.dataset.tone = tone;
                swatch.setAttribute('aria-label', `Farbe ${tone}`);
                swatch.setAttribute('aria-pressed', String(tone === this.form.color));
                return swatch;
            }),
        );

        this.fillGroup(
            fragment,
            'kind',
            config.kinds.map((kind) => ({ value: kind.key, label: kind.label })),
            this.form.kind,
        );
        this.fillGroup(
            fragment,
            'timerSec',
            config.timerSteps.map((seconds) => ({
                value: String(seconds),
                label: `${seconds / 60} Min.`,
            })),
            String(task?.timerSec ?? 120),
        );
        this.fillGroup(
            fragment,
            'perDay',
            config.perDaySteps.map((count) => ({
                value: String(count),
                label: count ? `${count}×` : 'Beliebig oft',
            })),
            String(task?.perDay ?? 0),
        );
        this.fillGroup(
            fragment,
            'cooldownMin',
            config.cooldownSteps.map((minutes) => ({
                value: String(minutes),
                label: minutes ? `${minutes} Min.` : 'Keine',
            })),
            String(task?.cooldownMin ?? 0),
        );
        this.fillGroup(
            fragment,
            'bonusMin',
            config.bonusSteps.map((minutes) => ({
                value: String(minutes),
                label: minutes ? `+${minutes} Min.` : 'Nein',
            })),
            String(task?.bonusMin ?? 0),
        );
        this.fillGroup(
            fragment,
            'mediaMaxBonus',
            config.maxBonusSteps.map((minutes) => ({
                value: String(minutes),
                label: minutes ? `${minutes} Min.` : 'Nichts',
            })),
            String(task?.mediaMaxBonus ?? 20),
        );
        this.fillGroup(
            fragment,
            'tick',
            [
                { value: '0', label: 'Aus' },
                { value: '1', label: 'An' },
            ],
            task?.tick ? '1' : '0',
        );
        this.fillGroup(
            fragment,
            'sound',
            config.sounds.map((sound) => ({ value: sound.key, label: sound.label })),
            task?.sound ?? 'glocke',
        );
        this.fillGroup(
            fragment,
            'endWho',
            [
                { value: 'none', label: 'Keine' },
                { value: 'child', label: 'Kind' },
                { value: 'parents', label: 'Eltern' },
                { value: 'both', label: 'Beide' },
            ],
            task?.endWho ?? 'none',
        );

        // Minutes of media time, Monday first
        slot(fragment, 'media-base')?.replaceChildren(
            ...['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((label, index) => {
                const day = firstElement(cloneTemplate('tpl-weekday'));
                fill(day, 'label', label);
                const input = day.querySelector('input');
                if (input) input.value = String(task?.mediaBase[index] ?? 0);
                return day;
            }),
        );

        this.fillGroup(
            fragment,
            'remindWho',
            [
                { value: 'child', label: 'Kind' },
                { value: 'parents', label: 'Eltern' },
                { value: 'both', label: 'Beide' },
            ],
            task?.remindWho ?? 'child',
        );
        this.fillGroup(
            fragment,
            'byAdmin',
            [
                { value: '0', label: 'Kind' },
                { value: '1', label: 'Eltern' },
            ],
            task?.byAdmin ? '1' : '0',
        );

        fill(
            fragment,
            'archive',
            task ? (task.archived ? 'Wieder aktivieren' : 'Aufgabe archivieren') : null,
        );
        fill(fragment, 'error', this.context.error ?? null);
        this.updateTaskForm(fragment);

        return fragment;
    }

    /** One more time field for the reminders, up to `config.maxReminders` */
    protected addTime(root: ParentNode, time = ''): HTMLInputElement | null {
        const list = slot(root, 'remind-times');
        if (!list || list.children.length >= config.maxReminders) return null;

        const row = firstElement(cloneTemplate('tpl-remind-time'));
        const input = row.querySelector<HTMLInputElement>('input');
        if (input) input.value = time;
        list.append(row);
        this.toggle(root, 'add-time', list.children.length < config.maxReminders);
        return input;
    }

    /** Shows only the fields that matter for the picked kind */
    protected updateTaskForm(root: ParentNode): void {
        const media = this.form.kind === 'media';
        this.toggle(root, 'options-block', this.form.kind === 'choice');
        this.toggle(root, 'timer-block', this.form.kind === 'timer');
        this.toggle(root, 'media-block', media);
        this.toggle(root, 'sound-block', media || this.form.kind === 'timer');
        this.toggle(root, 'common-block', !media);
        this.toggle(root, 'bonus-hint', this.form.bonusMin !== '0');
        this.toggle(root, 'who-hint', this.form.byAdmin === '1');
        // What the parents fill in never reminds the child
        this.toggle(root, 'remind-who', this.form.byAdmin !== '1');
    }

    /* Choice groups */

    /**
     * Fills a `[data-group]` with one button per choice and remembers the picked value.
     * A value that is not among the choices (set by hand in the database) falls back to the first.
     */
    protected fillGroup(root: ParentNode, group: string, choices: Choice[], picked: string): void {
        const container = root.querySelector<HTMLElement>(`[data-group="${group}"]`);
        const value = choices.some((choice) => choice.value === picked)
            ? picked
            : choices[0]?.value;
        this.form[group] = value ?? '';

        container?.replaceChildren(
            ...choices.map((choice) => {
                const button = firstElement(cloneTemplate('tpl-choice'));
                button.textContent = choice.label;
                button.dataset.value = choice.value;
                button.setAttribute('aria-pressed', String(choice.value === value));
                return button;
            }),
        );
    }

    protected handleSet(button: HTMLButtonElement): void {
        const container = button.closest<HTMLElement>('[data-group]');
        const group = container?.dataset.group;
        if (!container || !group) return;

        this.form[group] = button.dataset.value ?? '';
        for (const other of container.querySelectorAll('[data-action="set"]')) {
            other.setAttribute('aria-pressed', String(other === button));
        }

        const dialog = this.dialog;
        if (!dialog) return;
        if (this.current === 'task') this.updateTaskForm(dialog);
        // Picking a sound plays it (the tap allows it)
        if (group === 'sound') Sound.getInstance().play(this.form.sound);
        if (group === 'tick' && this.form.tick === '1') Sound.getInstance().tick();
        if (this.current === 'entry-add' && group === 'taskId') this.fillValues(dialog);
    }

    protected toggle(root: ParentNode, name: string, visible: boolean): void {
        const element = slot(root, name);
        if (element) element.hidden = !visible;
    }

    /* Actions */

    protected async handleAction(button: HTMLButtonElement): Promise<void> {
        const personId = button.closest<HTMLElement>('[data-person]')?.dataset.person;
        const taskId = button.closest<HTMLElement>('[data-task]')?.dataset.task;

        switch (button.dataset.action) {
            case 'close':
                this.close();
                break;
            case 'logout':
                this.close(true);
                await Push.getInstance().disable();
                this.store.logout();
                break;
            case 'push':
                this.close();
                await Push.getInstance().enable();
                break;
            case 'choose':
                this.store.setMe(personId ?? null);
                this.close(true);
                break;
            case 'who':
                this.open('who');
                break;
            case 'pick':
                this.pick(button.dataset.value ?? '');
                break;
            case 'remove-entry':
                if (this.context.entryId) this.store.removeEntry(this.context.entryId);
                this.close();
                break;
            case 'manage':
                this.open('manage');
                break;
            case 'add-person':
                this.open('person');
                break;
            case 'edit-person':
                this.open('person', { personId });
                break;
            case 'add-task':
                this.open('task', { personId });
                break;
            case 'edit-task':
                this.open('task', { taskId });
                break;
            case 'add-time':
                if (this.dialog) this.addTime(this.dialog)?.focus();
                break;
            case 'remove-time':
                button.closest('.times__row')?.remove();
                if (this.dialog) this.toggle(this.dialog, 'add-time', true);
                break;
            case 'archive-person':
                await this.archive(
                    'people',
                    this.context.personId,
                    this.store.person(this.context.personId)?.archived,
                );
                break;
            case 'archive-task':
                await this.archive(
                    'tasks',
                    this.context.taskId,
                    this.store.task(this.context.taskId)?.archived,
                );
                break;
        }
    }

    /** An answer in the choice sheet logs the task */
    protected pick(value: string): void {
        const task = this.store.task(this.context.taskId);
        if (!task) return;

        const ago = Number(this.form.ago) || 0;
        this.close();
        this.store.addEntry(task, value, Date.now() - ago * 60_000);
    }

    protected async archive(
        resource: string,
        id: string | undefined,
        archived = false,
    ): Promise<void> {
        if (!id) return;
        await this.save(() =>
            this.store.write('PATCH', `${resource}/${id}`, { archived: !archived }),
        );
    }

    protected async handleSubmit(form: HTMLFormElement): Promise<void> {
        const data = new FormData(form);
        const text = (name: string): string => String(data.get(name) ?? '').trim();

        switch (form.dataset.form) {
            case 'code':
                await this.submitCode(text('code'));
                break;
            case 'entry':
                this.submitEntry(text('time'));
                break;
            case 'person': {
                const payload = { name: text('name'), color: Number(this.form.color) };
                const id = this.context.personId;
                await this.save(() =>
                    id
                        ? this.store.write('PATCH', `people/${id}`, payload)
                        : this.store.write('POST', 'people', payload),
                );
                break;
            }
            case 'task':
                await this.submitTask(
                    text('title'),
                    text('options'),
                    data.getAll('remindAt').map(String),
                    data.getAll('mediaBase').map((minutes) => Math.round(Number(minutes)) || 0),
                );
                break;
        }
    }

    protected async submitCode(code: string): Promise<void> {
        try {
            await this.store.login(code);
        } catch (error) {
            this.showError(error);
            return;
        }

        if (this.store.isAdmin || this.store.me) {
            this.close(true);
        } else {
            this.open('who');
        }
    }

    protected submitEntry(time: string): void {
        const task = this.store.task(this.form.taskId);
        const day = this.context.day ?? today();
        if (!task) return;

        const at = momentOn(day, time);
        if (at > Date.now()) {
            this.showError(new ApiError(400, 'Diese Uhrzeit liegt in der Zukunft.'));
            return;
        }

        const value =
            task.kind === 'choice'
                ? this.form.value
                : task.kind === 'timer'
                  ? String(task.timerSec)
                  : '';
        this.close();
        this.store.addEntry(task, value, at, day);
    }

    protected async submitTask(
        title: string,
        options: string,
        times: string[],
        mediaBase: number[],
    ): Promise<void> {
        // Empty fields do not count; sorted, each time once
        const remindAt = [...new Set(times.filter(Boolean))].sort();

        const payload = {
            personId: this.context.personId,
            title,
            icon: this.form.icon,
            color: this.form.color,
            kind: this.form.kind,
            options: options
                .split(',')
                .map((option) => option.trim())
                .filter(Boolean),
            perDay: Number(this.form.perDay),
            cooldownMin: Number(this.form.cooldownMin),
            timerSec: Number(this.form.timerSec),
            byAdmin: this.form.byAdmin === '1',
            remindAt,
            remindWho: this.form.byAdmin === '1' ? 'parents' : this.form.remindWho,
            bonusMin: Number(this.form.bonusMin),
            mediaBase: mediaBase.map((minutes) => Math.min(600, Math.max(0, minutes))),
            mediaMaxBonus: Number(this.form.mediaMaxBonus),
            tick: this.form.tick === '1',
            sound: this.form.sound,
            endWho: this.form.endWho,
        };

        const id = this.context.taskId;
        await this.save(() =>
            id
                ? this.store.write('PATCH', `tasks/${id}`, payload)
                : this.store.write('POST', 'tasks', payload),
        );
    }

    /** Children and tasks: save, then back to the list; errors stay in the sheet */
    protected async save(write: () => Promise<void>): Promise<void> {
        try {
            await write();
            this.open('manage');
        } catch (error) {
            this.showError(error);
        }
    }

    protected showError(error: unknown): void {
        if (!(error instanceof ApiError)) cError('Sheet:', error);
        const message = error instanceof ApiError ? error.message : 'Das hat nicht geklappt.';
        if (this.dialog) fill(this.dialog, 'error', message);
    }
}
