import Store from '@ts/traxx/store';
import { timeLabel } from '@ts/traxx/day';
import { config } from '@ts/traxx/config';
import { createIcon } from '@ts/traxx/icon';
import { cloneTemplate, fill, firstElement } from '@ts/humans/helper';
import type { Entry, Task } from '@ts/traxx/types';

/** "2 Min." for a timer, otherwise the chosen answer; plus where a confirmation stands */
export function detailOf(entry: Entry, task: Task | undefined): string {
    const parts = [
        task?.kind === 'timer' || task?.kind === 'media' ? duration(entry) : entry.value,
    ];
    if (entry.ok === 0) parts.push('wartet');
    if (entry.ok === 1 && task?.bonusMin) parts.push(`+${task.bonusMin} Min.`);
    return parts.filter(Boolean).join(' · ');
}

function duration(entry: Entry): string {
    const seconds = Number(entry.value);
    if (!seconds) return '';
    return seconds < 60 ? `${seconds} Sek.` : `${Math.round(seconds / 60)} Min.`;
}

/**
 * How much of a glass an answer stands for: read from its words ("Halbes Glas"),
 * otherwise from its place in the list, the last answer being a whole glass.
 */
function glasses(task: Task, value: string | null): number {
    const text = (value ?? '').toLowerCase();
    if (text.includes('schluck')) return 0.1;
    if (text.includes('viertel')) return 0.25;
    if (text.includes('halb')) return 0.5;
    if (text.includes('ganz') || text.includes('voll')) return 1;
    const index = task.options.indexOf(value ?? '');
    return index < 0 ? 0 : (index + 1) / task.options.length;
}

/** "ca. 1 ½ Gläser", rounded to half glasses */
function glassLabel(sum: number): string {
    const halves = Math.round(sum * 2);
    if (!halves) return '';
    const whole = Math.floor(halves / 2);
    const number = [whole || '', halves % 2 ? '½' : ''].filter(Boolean).join(' ');
    return `ca. ${number} ${halves > 2 ? 'Gläser' : 'Glas'}`;
}

/** What a task adds up to on a day: "3× · ca. 1 ½ Gläser", "1 von 2", "5 von 30 Min." */
export function sumOf(task: Task, entries: Entry[], day: string): string {
    if (task.kind === 'media') {
        const media = Store.getInstance().media(task, day);
        if (media.off && !media.used) return 'Heute keine';
        return `${Math.round(media.used / 60)} von ${Math.round(media.budget / 60)} Min.`;
    }

    const own = entries.filter((entry) => entry.taskId === task.id);
    if (task.perDay) return `${own.length} von ${task.perDay}`;
    if (!own.length) return '–';

    const parts = [`${own.length}×`];
    if (config.fillIcons.includes(task.icon)) {
        parts.push(glassLabel(own.reduce((sum, entry) => sum + glasses(task, entry.value), 0)));
    }
    if (task.bonusMin) {
        const confirmed = own.filter((entry) => entry.ok === 1).length;
        if (confirmed) parts.push(`+${confirmed * task.bonusMin} Min.`);
        if (confirmed < own.length) parts.push('wartet');
    }
    return parts.filter(Boolean).join(' · ');
}

/** One row per task with its sum of the day */
export function createSummary(tasks: Task[], entries: Entry[], day: string): HTMLElement {
    if (!tasks.length) return firstElement(cloneTemplate('tpl-log-empty'));

    const log = firstElement(cloneTemplate('tpl-log'));
    for (const task of tasks) {
        const row = firstElement(cloneTemplate('tpl-log-sum'));
        row.dataset.tone = task.color;
        fill(row, 'icon', createIcon(task.icon));
        fill(row, 'label', task.title);
        fill(row, 'detail', sumOf(task, entries, day));
        log.append(row);
    }

    return log;
}

/** "7 Einträge" */
export function countLabel(count: number): string {
    return count === 1 ? '1 Eintrag' : `${count} Einträge`;
}

/** Section headline with an info on the right, from #tpl-section */
export function createSection(label: string, info: string): HTMLElement {
    const section = firstElement(cloneTemplate('tpl-section'));
    fill(section, 'label', label);
    fill(section, 'info', info);

    return section;
}

/**
 * List of entries, newest first. For parents every entry is a button that opens its sheet.
 */
export function createLog(entries: Entry[], asButtons = false): HTMLElement {
    if (!entries.length) return firstElement(cloneTemplate('tpl-log-empty'));

    const store = Store.getInstance();
    const log = firstElement(cloneTemplate('tpl-log'));

    for (const entry of entries) {
        const task = store.task(entry.taskId);
        const row = firstElement(
            cloneTemplate(asButtons ? 'tpl-log-entry-button' : 'tpl-log-entry'),
        );
        row.dataset.entry = entry.id;
        row.dataset.tone = task?.color ?? 'cyan';
        fill(row, 'time', timeLabel(entry.at));
        fill(row, 'icon', createIcon(task?.icon ?? 'check'));
        fill(row, 'label', task?.title ?? 'Aufgabe');
        fill(row, 'detail', detailOf(entry, task));
        log.append(row);
    }

    return log;
}
