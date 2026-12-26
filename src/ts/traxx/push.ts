import Store from '@ts/traxx/store';
import Api from '@ts/traxx/api';
import { config } from '@ts/traxx/config';
import { storage } from '@ts/humans/storage';
import { cWarn, publish } from '@ts/humans/helper';

/**
 * Push - Reminders on this device ("Zähne putzen: Denk dran!")
 *
 * The device subscribes at the browser's push service and hands the address to the API.
 * A child's device gets the reminders of that child, a parent device those meant for parents.
 * On iPhone and iPad this only exists once the app is on the home screen.
 *
 * Events:
 * - publishes `toast.show`
 */
export default class Push {
    static #instance: Push;

    protected store = Store.getInstance();
    protected api = Api.getInstance();

    protected constructor() {}

    public static getInstance(): Push {
        if (!Push.#instance) {
            Push.#instance = new Push();
        }
        return Push.#instance;
    }

    protected get supported(): boolean {
        return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    }

    public get isOn(): boolean {
        return (
            this.supported &&
            Notification.permission === 'granted' &&
            Boolean(storage.get(config.storageKeys.push))
        );
    }

    /** The button in the menu makes sense */
    public get canEnable(): boolean {
        return (
            Boolean(this.store.pushKey) &&
            this.supported &&
            !this.isOn &&
            Notification.permission !== 'denied'
        );
    }

    /** Text below the button: why there is none, or that reminders are on */
    public get hint(): string | null {
        if (!this.store.pushKey) return null;
        if (this.isOn) return 'Erinnerungen sind auf diesem Gerät eingeschaltet.';
        if (!this.supported) {
            return 'Für Erinnerungen: TRÄXX über „Teilen“ zum Home-Bildschirm hinzufügen und dort öffnen.';
        }
        if (Notification.permission === 'denied') {
            return 'Mitteilungen sind für TRÄXX ausgeschaltet. Das lässt sich in den Einstellungen des Geräts ändern.';
        }
        return null;
    }

    /** Has to start from a tap: the device asks for permission */
    public async enable(): Promise<void> {
        const key = this.store.pushKey;
        if (!key || !this.supported) return;

        try {
            if ((await Notification.requestPermission()) !== 'granted') {
                publish('toast.show', { message: 'Ohne Erlaubnis gibt es keine Erinnerungen.' });
                return;
            }

            const registration = await navigator.serviceWorker.ready;
            const subscription =
                (await registration.pushManager.getSubscription()) ??
                (await registration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: this.toBytes(key),
                }));

            await this.api.request('POST', 'push', subscription.toJSON());
            storage.set(config.storageKeys.push, subscription.endpoint);
            publish('toast.show', { message: 'Erinnerungen sind eingeschaltet.' });
        } catch (error) {
            cWarn('Push:', error);
            publish('toast.show', { message: 'Erinnerungen ließen sich nicht einschalten.' });
        }
    }

    /**
     * On every start: hands the subscription to the API again, so a device the server has
     * forgotten (or that now belongs to someone else) gets its messages. If the browser has
     * dropped the subscription, the button in the menu comes back.
     */
    public async sync(): Promise<void> {
        if (!this.isOn || !this.store.hasCode) return;

        try {
            const registration = await navigator.serviceWorker.ready;
            const subscription = await registration.pushManager.getSubscription();
            if (!subscription) {
                storage.set(config.storageKeys.push, null);
                return;
            }
            await this.api.request('POST', 'push', subscription.toJSON());
            storage.set(config.storageKeys.push, subscription.endpoint);
        } catch (error) {
            cWarn('Push:', error);
        }
    }

    /** The key comes as base64url text, older browsers only take bytes */
    protected toBytes(key: string): Uint8Array<ArrayBuffer> {
        const text = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
        const bytes = new Uint8Array(new ArrayBuffer(text.length));
        for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
        return bytes;
    }

    /** Signing out: the next person on this device must not get these reminders */
    public async disable(): Promise<void> {
        const endpoint = storage.get(config.storageKeys.push);
        if (!endpoint) return;

        storage.set(config.storageKeys.push, null);
        try {
            await this.api.request('DELETE', 'push', { endpoint });
            const registration = await navigator.serviceWorker.getRegistration();
            await (await registration?.pushManager.getSubscription())?.unsubscribe();
        } catch (error) {
            cWarn('Push:', error);
        }
    }
}
