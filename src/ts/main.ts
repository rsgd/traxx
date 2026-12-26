import '@styles/main.scss';

import { cWarn, onReady, publish } from '@ts/humans/helper';
import { config } from '@ts/traxx/config';
import Store from '@ts/traxx/store';
import Sheet from '@ts/traxx/sheet';
import Who from '@ts/traxx/who';
import Child from '@ts/traxx/child';
import Admin from '@ts/traxx/admin';
import Timer from '@ts/traxx/timer';
import Status from '@ts/traxx/status';
import Toast from '@ts/traxx/toast';
import Feedback from '@ts/traxx/feedback';
import Confetti from '@ts/traxx/confetti';
import Stage from '@ts/traxx/stage';
import Push from '@ts/traxx/push';

onReady(() => {
    const store = Store.getInstance();

    // UI components subscribe to store events, so they initialize first
    Toast.getInstance();
    Sheet.getInstance();
    Who.getInstance();
    Child.getInstance();
    Admin.getInstance();
    Timer.getInstance();
    Status.getInstance();
    Feedback.getInstance();
    Confetti.getInstance();
    Stage.getInstance();

    const askWho = (): void => {
        if (store.isLoaded && !store.isAdmin && !store.me) Sheet.getInstance().open('who');
    };

    // The saved state shows right away, the server state follows
    askWho();
    store.load().then((loaded) => {
        if (!loaded) return;
        askWho();
        // A device with reminders on tells the server again that it is there
        void Push.getInstance().sync();
    });

    // Back in the app or back online: send what is waiting and fetch what others logged
    const refresh = (): void => {
        if (!document.hidden && store.hasCode) void store.load();
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);

    // Cooldown rings and the day change move on without a reload
    window.setInterval(() => {
        if (!document.hidden) publish('store.updated');
    }, config.refreshEvery);
});

// Installable app (PWA): offline shell, never caches the API
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch((error) => cWarn('SW', error));
    });
}
