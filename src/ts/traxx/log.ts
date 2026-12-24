import Store from '@ts/traxx/store';
import { timeLabel } from '@ts/traxx/day';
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
