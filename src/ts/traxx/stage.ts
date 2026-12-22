import Store from '@ts/traxx/store';
import { subscribe } from '@ts/humans/helper';

/**
 * Stage - Banner on the test environment, so nobody mistakes it for the real data
 *
 * The API sends `stage: "test"` only on the preview deployments (own database).
 *
 * Events:
 * - listens to `store.updated`
 *
 * DOM Hooks:
 * - `.js-stage`
 */
export default class Stage {
    static #instance: Stage;

    protected ui = { stage: '.js-stage' };

    protected store = Store.getInstance();
    protected element: HTMLElement | null = null;
    protected title = document.title;

    protected constructor() {
        this.init();
    }

    public static getInstance(): Stage {
        if (!Stage.#instance) {
            Stage.#instance = new Stage();
        }
        return Stage.#instance;
    }

    protected init(): void {
        this.element = document.querySelector(this.ui.stage);
        subscribe('store.updated', () => this.render());
    }

    protected render(): void {
        const test = Boolean(this.store.stage);
        if (this.element) this.element.hidden = !test;
        document.title = test ? `Test · ${this.title}` : this.title;
    }
}
