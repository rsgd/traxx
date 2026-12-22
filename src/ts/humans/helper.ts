import PubSub from 'pubsub-js';

/**
 * Invokes the callback once the DOM is ready
 * Callback is invoked immediately if the DOM is already ready
 */
export function onReady(callback: () => void): void {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', callback, { once: true });
        return;
    }

    callback();
}

/**
 * Checks the reduced motion setting
 */
export function prefersReducedMotion(): boolean {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/*------------------------------------*\
  #PUBSUB
\*------------------------------------*/

export function publish(topic: string, payload?: unknown): boolean {
    return PubSub.publishSync(topic, payload);
}

export function publishAsync(topic: string, payload?: unknown): boolean {
    return PubSub.publish(topic, payload);
}

export function subscribe<T = unknown>(
    topic: string,
    callback: (topic: string, payload: T) => void,
): string {
    return PubSub.subscribe(topic, (message, data) => callback(String(message), data as T));
}

/*------------------------------------*\
  #LOGGING
  Only in DEV mode
\*------------------------------------*/

export function cInfo(...args: unknown[]): void {
    if (import.meta.env.DEV) console.info(...args);
}

export function cLog(...args: unknown[]): void {
    if (import.meta.env.DEV) console.log(...args);
}

export function cWarn(...args: unknown[]): void {
    if (import.meta.env.DEV) console.warn(...args);
}

export function cError(...args: unknown[]): void {
    if (import.meta.env.DEV) console.error(...args);
}

/*------------------------------------*\
  #TEMPLATES
  Markup lives in <template> elements in index.html
\*------------------------------------*/

/**
 * Clones the content of a <template> by id
 */
export function cloneTemplate(id: string): DocumentFragment {
    const template = document.getElementById(id);
    if (!(template instanceof HTMLTemplateElement)) {
        throw new Error(`Template #${id} not found`);
    }

    return template.content.cloneNode(true) as DocumentFragment;
}

/**
 * Returns the first element of a fragment
 */
export function firstElement<T extends Element = HTMLElement>(fragment: DocumentFragment): T {
    const element = fragment.firstElementChild;
    if (!element) throw new Error('Template is empty');

    return element as T;
}

/**
 * Finds a [data-slot] element within a root
 */
export function slot<T extends HTMLElement = HTMLElement>(
    root: ParentNode,
    name: string,
): T | null {
    return root.querySelector<T>(`[data-slot="${name}"]`);
}

/**
 * Fills a [data-slot] with text or nodes
 * `null` hides the slot via the hidden attribute
 */
export function fill(root: ParentNode, name: string, value: string | Node | null): void {
    const element = slot(root, name);
    if (!element) return;

    if (value === null) {
        element.hidden = true;
        return;
    }

    element.hidden = false;
    if (typeof value === 'string') {
        element.textContent = value;
    } else {
        element.replaceChildren(value);
    }
}
