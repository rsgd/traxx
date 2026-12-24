import type { TaskKind, Tone } from '@ts/traxx/types';

/**
 * Project configuration
 */
export const config = {
    title: 'TRÄXX',

    // The day changes at 3 o'clock: brushing teeth at 0:30 still counts for the evening before
    dayStartsAt: 3,

    // Children see the last days, parents browse the weeks the API sends (keep below DAYS_BACK there)
    childDaysBack: 7,
    weeksBack: 5,

    // "Wann war das?" in the choice sheet, in minutes
    agoSteps: [0, 5, 15, 30],

    // Keep in sync with ICONS and COLORS in the API. Symbols live in index.html (#icon-*)
    icons: [
        'drop',
        'glas',
        'toilette',
        'zahn',
        'pille',
        'mond',
        'sonne',
        'baby',
        'glocke',
        'pfote',
        'bildschirm',
        'gamepad',
        'haus',
        'check',
    ],
    // Tasks with these icons ask for an amount: their answers fill up like a glass
    fillIcons: ['drop', 'glas'] as string[],
    // Reminder times per task, same limit as in the API
    maxReminders: 4,
    tones: ['cyan', 'violett', 'mint', 'magenta', 'gelb'] as Tone[],
    kinds: [
        { key: 'tap', label: 'Antippen' },
        { key: 'choice', label: 'Mit Auswahl' },
        { key: 'timer', label: 'Timer' },
        { key: 'media', label: 'Medienzeit' },
    ] as { key: TaskKind; label: string }[],
    perDaySteps: [0, 1, 2, 3],
    cooldownSteps: [0, 5, 15, 30, 60],
    timerSteps: [60, 120, 180, 300],

    // Media time: minutes a task can earn, and the most a day can grow by
    bonusSteps: [0, 5, 10, 15, 20, 30],
    maxBonusSteps: [0, 10, 20, 30, 45, 60],
    // A media time shorter than this was started by mistake and does not count (seconds)
    mediaMinSeconds: 10,
    // How often the sound at the end of a timer plays
    soundRepeats: 3,
    // Sounds at the end of a timer, keep in sync with SOUNDS in the API (made in sound.ts)
    sounds: [
        { key: 'none', label: 'Kein Ton' },
        { key: 'glocke', label: 'Glocke' },
        { key: 'gong', label: 'Gong' },
        { key: 'piep', label: 'Piepen' },
        { key: 'melodie', label: 'Melodie' },
    ],

    // Colors for the children's tags, in picker order (by hue)
    personColors: [8, 4, 5, 1, 6, 2, 7, 3],

    refreshEvery: 30_000, // ms: cooldown rings and "Zuletzt" move on

    greetings: ['Hallo', 'Hey', 'Moin', 'Servus', 'Salut', 'Ciao', 'Hola', 'Hej', 'Hoi', 'Ahoj'],

    storageKeys: {
        code: 'traxx-code',
        me: 'traxx-me',
        state: 'traxx-state', // last known state, for offline use
        pending: 'traxx-pending', // changes that have not reached the server yet
        greeting: 'traxx-greeting',
        push: 'traxx-push', // endpoint this device gets reminders on
        timer: 'traxx-timer', // media time that is running, survives closing the app
    },
} as const;

export const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
