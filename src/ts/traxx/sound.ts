import { cWarn } from '@ts/humans/helper';

/** One note: frequency in Hz, start and length in seconds */
type Note = [frequency: number, start: number, length: number];

interface Pattern {
    wave: OscillatorType;
    notes: Note[];
    /** Seconds until the pattern starts again */
    every: number;
}

const PATTERNS: Record<string, Pattern> = {
    glocke: {
        wave: 'sine',
        notes: [
            [1318.5, 0, 1.4],
            [2637, 0, 0.6],
            [1046.5, 0.5, 1.6],
        ],
        every: 2.4,
    },
    gong: {
        wave: 'sine',
        notes: [
            [196, 0, 3],
            [293.7, 0, 2.2],
            [392, 0, 1.4],
        ],
        every: 3.2,
    },
    piep: {
        wave: 'square',
        notes: [
            [1760, 0, 0.12],
            [1760, 0.22, 0.12],
            [1760, 0.44, 0.12],
        ],
        every: 1.4,
    },
    melodie: {
        wave: 'triangle',
        notes: [
            [523.3, 0, 0.3],
            [659.3, 0.2, 0.3],
            [784, 0.4, 0.3],
            [1046.5, 0.6, 0.8],
        ],
        every: 2.2,
    },
};

/**
 * Sound - Ticking and the sound at the end of a timer, made with Web Audio (no files)
 *
 * Browsers only play sound after a tap: `unlock()` has to be called from one (starting the timer).
 * Sound stops when the app goes to the background or the phone is locked; iOS allows nothing else.
 */
export default class Sound {
    static #instance: Sound;

    protected context: AudioContext | null = null;
    /** Everything of the sound that plays now hangs on this, so it can be cut off */
    protected output: GainNode | null = null;

    public static getInstance(): Sound {
        if (!Sound.#instance) {
            Sound.#instance = new Sound();
        }
        return Sound.#instance;
    }

    public unlock(): AudioContext | null {
        try {
            this.context ??= new AudioContext();
            if (this.context.state !== 'running') void this.context.resume();
            // iOS: play although the ringer switch is set to silent (where the browser knows this)
            const session = (navigator as Navigator & { audioSession?: { type: string } })
                .audioSession;
            if (session) session.type = 'playback';
        } catch (error) {
            cWarn('Sound: no audio', error);
        }
        return this.context;
    }

    /** A short click, like the hand of a clock */
    public tick(): void {
        const context = this.unlock();
        if (!context) return;

        const now = context.currentTime;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'square';
        oscillator.frequency.value = 1100;
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(now);
        oscillator.stop(now + 0.04);
    }

    /** Plays a sound from `config.sounds`, `times` in a row */
    public play(name: string, times = 1): void {
        const pattern = PATTERNS[name];
        const context = pattern ? this.unlock() : null;
        this.stop();
        if (!pattern || !context) return;

        const output = context.createGain();
        output.connect(context.destination);
        this.output = output;

        for (let round = 0; round < times; round++) {
            for (const [frequency, start, length] of pattern.notes) {
                const from = context.currentTime + 0.05 + round * pattern.every + start;
                const oscillator = context.createOscillator();
                const gain = context.createGain();
                oscillator.type = pattern.wave;
                oscillator.frequency.value = frequency;
                gain.gain.setValueAtTime(0.0001, from);
                gain.gain.exponentialRampToValueAtTime(
                    pattern.wave === 'square' ? 0.15 : 0.4,
                    from + 0.01,
                );
                gain.gain.exponentialRampToValueAtTime(0.0001, from + length);
                oscillator.connect(gain).connect(output);
                oscillator.start(from);
                oscillator.stop(from + length + 0.05);
            }
        }
    }

    public stop(): void {
        this.output?.disconnect();
        this.output = null;
    }
}
