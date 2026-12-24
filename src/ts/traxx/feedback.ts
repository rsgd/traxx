import Store from '@ts/traxx/store';
import { detailOf } from '@ts/traxx/log';
import { publish, subscribe } from '@ts/humans/helper';
import type { EntryAdded } from '@ts/traxx/types';

/**
 * Feedback - Confirms a logged task: toast with "Rückgängig"
 * (the confetti listens to the same event, see confetti.ts)
 *
 * Events:
 * - listens to `entry.added` with `{ entry, task }`
 * - publishes `toast.show`
 */
export default class Feedback {
    static #instance: Feedback;

    protected store = Store.getInstance();

    protected constructor() {
        this.init();
    }

    public static getInstance(): Feedback {
        if (!Feedback.#instance) {
            Feedback.#instance = new Feedback();
        }
        return Feedback.#instance;
    }

    protected init(): void {
        subscribe<EntryAdded>('entry.added', (_, { entry, task }) => {
            const detail = detailOf(entry, task);
            // Used media time cannot be taken back
            if (task.kind === 'media') {
                publish('toast.show', { message: `${task.title}: ${detail} verbraucht` });
                return;
            }
            publish('toast.show', {
                message: `${task.title} erfasst${detail ? ` · ${detail}` : ''}`,
                action: 'Rückgängig',
                onAction: () => this.store.removeEntry(entry.id),
            });
        });
    }
}
