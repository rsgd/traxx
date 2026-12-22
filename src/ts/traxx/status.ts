import Store from '@ts/traxx/store';
import { subscribe } from '@ts/humans/helper';

/**
 * Status - Tells when the state on screen is not up to date ("Offline · Stand 14:32")
 * and when changes are still waiting for a connection
 *
 * Events:
 * - listens to `store.updated`
 *
 * DOM Hooks:
 * - `.js-status`
 */
export default class Status {
    static #instance: Status;

    protected ui = { status: '.js-status' };

    protected store = Store.getInstance();
    protected element: HTMLElement | null = null;

    protected constructor() {
        this.init();
    }

    public static getInstance(): Status {
        if (!Status.#instance) {
            Status.#instance = new Status();
        }
        return Status.#instance;
    }

    protected init(): void {
        this.element = document.querySelector(this.ui.status);
        subscribe('store.updated', () => this.render());
        this.render();
    }

    protected render(): void {
        if (!this.element) return;

        const text = this.text();
        // Screen readers announce every change, so only touch the text when it differs
        if (this.element.textContent !== text) this.element.textContent = text;
    }

    protected text(): string {
        const { connection, savedAt, waiting } = this.store;
        if (connection === 'ok' || !savedAt) return '';

        if (waiting) {
            const entries = waiting === 1 ? '1 Änderung wird' : `${waiting} Änderungen werden`;
            return `Offline · ${entries} gesendet, sobald es wieder Netz gibt`;
        }

        const label = connection === 'offline' ? 'Offline' : 'Nicht aktuell';
        return `${label} · Stand ${this.formatTime(new Date(savedAt))}`;
    }

    /** "14:32" today, "12.12., 14:32" on other days */
    protected formatTime(date: Date): string {
        const time = date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
        if (date.toDateString() === new Date().toDateString()) return time;

        const day = date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
        return `${day}, ${time}`;
    }
}
