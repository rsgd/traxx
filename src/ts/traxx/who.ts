import Store from '@ts/traxx/store';
import { config } from '@ts/traxx/config';
import { storage } from '@ts/humans/storage';
import { publish, subscribe } from '@ts/humans/helper';

/**
 * Who - Header: greeting ("Moin Hans ···") or "Eltern ···". Opens the menu.
 *
 * DOM Hooks:
 * - `.js-who` - trigger button
 * - `.js-who-label` - greeting text
 */
export default class Who {
    static #instance: Who;

    protected ui = {
        trigger: '.js-who',
        label: '.js-who-label',
    };

    protected store = Store.getInstance();
    protected label: HTMLElement | null = null;
    protected greeting = this.pickGreeting();

    protected constructor() {
        this.init();
    }

    public static getInstance(): Who {
        if (!Who.#instance) {
            Who.#instance = new Who();
        }
        return Who.#instance;
    }

    protected init(): void {
        this.label = document.querySelector(this.ui.label);

        document.querySelector(this.ui.trigger)?.addEventListener('click', () => {
            if (!this.store.isLoaded) return;
            const name = this.store.isAdmin || this.store.me ? 'menu' : 'who';
            publish('sheet.requested', { name });
        });

        subscribe('store.updated', () => this.render());
        this.render();
    }

    /** Random greeting, never the same twice in a row */
    protected pickGreeting(): string {
        const last = storage.get(config.storageKeys.greeting);
        const options = config.greetings.filter((greeting) => greeting !== last);
        const greeting = options[Math.floor(Math.random() * options.length)] ?? config.greetings[0];
        storage.set(config.storageKeys.greeting, greeting);
        return greeting;
    }

    protected render(): void {
        if (!this.label) return;

        const { me, isAdmin, isLoaded } = this.store;
        this.label.textContent = !isLoaded
            ? ''
            : isAdmin
              ? 'Eltern'
              : me
                ? `${this.greeting} ${me.name}`
                : '';
    }
}
