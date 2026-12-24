import { prefersReducedMotion, subscribe } from '@ts/humans/helper';
import type { EntryAdded } from '@ts/traxx/types';

interface Piece {
    x: number;
    y: number;
    vx: number;
    vy: number;
    angle: number;
    spin: number;
    size: number;
    color: string;
}

/**
 * Confetti - Small burst when a child logs a task
 * Drawn on a temporary canvas, which is removed when the burst is over.
 * Skipped when the user prefers reduced motion.
 *
 * Events:
 * - listens to `entry.added` with `{ entry, task }`
 */
export default class Confetti {
    static #instance: Confetti;

    protected config = {
        pieces: 42,
        duration: 1400, // ms
        gravity: 0.32,
        drag: 0.985,
        tagColors: 3, // random tag colors next to the shades of the task
    };

    protected canvas: HTMLCanvasElement | null = null;

    protected constructor() {
        this.init();
    }

    public static getInstance(): Confetti {
        if (!Confetti.#instance) {
            Confetti.#instance = new Confetti();
        }
        return Confetti.#instance;
    }

    protected init(): void {
        subscribe<EntryAdded>('entry.added', (_, detail) => this.burst(detail));
    }

    protected burst({ entry, task }: EntryAdded): void {
        // Parents adding entries later get no party
        if (prefersReducedMotion() || this.canvas || entry.byAdmin || task.kind === 'media') return;

        // Burst from the task that was just logged, otherwise from the middle
        const target = document.querySelector<HTMLElement>(`.js-task[data-task="${task.id}"]`);
        const rect = target?.getBoundingClientRect();
        const originX = rect?.width ? rect.left + rect.width / 2 : window.innerWidth / 2;
        const originY = rect?.width ? rect.top + rect.height * 0.4 : window.innerHeight / 2;

        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) return;

        const ratio = window.devicePixelRatio || 1;
        canvas.className = 'confetti';
        canvas.width = window.innerWidth * ratio;
        canvas.height = window.innerHeight * ratio;
        canvas.setAttribute('aria-hidden', 'true');
        context.scale(ratio, ratio);
        document.body.append(canvas);
        this.canvas = canvas;

        const colors = this.colors(target);
        const pieces: Piece[] = Array.from({ length: this.config.pieces }, () => {
            const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.9;
            const speed = 6 + Math.random() * 7;
            return {
                x: originX,
                y: originY,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                angle: Math.random() * Math.PI,
                spin: (Math.random() - 0.5) * 0.4,
                size: 5 + Math.random() * 4,
                color: colors[Math.floor(Math.random() * colors.length)],
            };
        });

        const start = performance.now();
        const frame = (now: number): void => {
            const progress = (now - start) / this.config.duration;
            context.clearRect(0, 0, window.innerWidth, window.innerHeight);
            context.globalAlpha = Math.max(0, 1 - Math.max(0, progress - 0.6) / 0.4);

            for (const piece of pieces) {
                piece.vx *= this.config.drag;
                piece.vy = piece.vy * this.config.drag + this.config.gravity;
                piece.x += piece.vx;
                piece.y += piece.vy;
                piece.angle += piece.spin;

                context.save();
                context.translate(piece.x, piece.y);
                context.rotate(piece.angle);
                context.fillStyle = piece.color;
                context.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2);
                context.restore();
            }

            if (progress < 1) {
                requestAnimationFrame(frame);
            } else {
                canvas.remove();
                this.canvas = null;
            }
        };
        requestAnimationFrame(frame);
    }

    /** Shades of the task (custom properties of its button) plus a few bright tag colors */
    protected colors(target: HTMLElement | null): string[] {
        const root = getComputedStyle(document.documentElement);
        const own = target ? getComputedStyle(target) : root;
        const shades = ['flaeche', 'spur', 'kreis', 'stark'].map((name) =>
            own.getPropertyValue(`--tone-${name}`).trim(),
        );
        const tags = Array.from({ length: 8 }, (_, i) => i + 1)
            .sort(() => Math.random() - 0.5)
            .slice(0, this.config.tagColors)
            .map((n) => root.getPropertyValue(`--tag-${n}`).trim());

        return [...shades, ...tags].filter(Boolean);
    }
}
