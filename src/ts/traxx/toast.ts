import { subscribe } from '@ts/humans/helper';

interface ToastPayload {
    message: string;
    /** Label of the button on the right, e.g. "Rückgängig" */
    action?: string;
    onAction?: () => void;
}

/**
 * Toast - Short message at the top, optionally with one action ("Rückgängig")
 *
 * Events:
 * - listens to `toast.show` with `{ message, action?, onAction? }`
 * - listens to `store.unauthorized` to hide
 *
 * DOM Hooks:
 * - `.js-toast`, `.js-toast-text`, `.js-toast-action`
 */
export default class Toast {
    static #instance: Toast;

    protected ui = { toast: '.js-toast', text: '.js-toast-text', action: '.js-toast-action' };
    protected config = { visibleClass: 'is-visible', duration: 3200, actionDuration: 6000 };

    protected element: HTMLElement | null = null;
    protected text: HTMLElement | null = null;
    protected action: HTMLButtonElement | null = null;
    protected onAction: (() => void) | null = null;
    protected timer = 0;

    protected constructor() {
        this.init();
    }

    public static getInstance(): Toast {
        if (!Toast.#instance) {
            Toast.#instance = new Toast();
        }
        return Toast.#instance;
    }

    protected init(): void {
        this.element = document.querySelector(this.ui.toast);
        this.text = document.querySelector(this.ui.text);
        this.action = document.querySelector(this.ui.action);

        this.action?.addEventListener('click', () => {
            const run = this.onAction;
            this.hide();
            run?.();
        });

        subscribe<ToastPayload>('toast.show', (_, payload) => this.show(payload));
        // Signed out: "Rückgängig" belongs to the session before
        subscribe('store.unauthorized', () => this.hide());
    }

    public show({ message, action, onAction }: ToastPayload): void {
        if (!this.element || !this.text) return;

        this.text.textContent = message;
        this.onAction = onAction ?? null;
        if (this.action) {
            this.action.hidden = !action;
            this.action.textContent = action ?? '';
        }

        this.element.classList.add(this.config.visibleClass);
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(
            () => this.hide(),
            action ? this.config.actionDuration : this.config.duration,
        );
    }

    protected hide(): void {
        window.clearTimeout(this.timer);
        this.onAction = null;
        this.element?.classList.remove(this.config.visibleClass);
    }
}
