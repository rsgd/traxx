import { config } from '@ts/traxx/config';
import { storage } from '@ts/humans/storage';
import type { StateData } from '@ts/traxx/types';

export class ApiError extends Error {
    public readonly status: number;

    public constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

/**
 * Api - Thin client for the Pages Functions API under /api
 *
 * Every request carries the password stored on the device.
 * Every answer is the full state.
 * Failures are thrown as ApiError with a German message; status 0 = no connection.
 */
export default class Api {
    static #instance: Api;

    protected config = {
        base: '/api/',
        timeout: 10000, // a dead connection counts as offline
        fallbackError: 'Das hat nicht geklappt.',
        networkError: 'Keine Verbindung.',
    };

    protected constructor() {}

    public static getInstance(): Api {
        if (!Api.#instance) {
            Api.#instance = new Api();
        }
        return Api.#instance;
    }

    public async request(
        method: string,
        path: string,
        payload?: unknown,
        headers: Record<string, string> = {},
    ): Promise<StateData> {
        const response = await this.send(path, {
            method,
            headers: {
                'x-access-code': encodeURIComponent(storage.get(config.storageKeys.code) ?? ''),
                ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
                ...headers,
            },
            body: payload === undefined ? undefined : JSON.stringify(payload),
        });

        let body: { error?: string } & Partial<StateData> = {};
        try {
            body = await response.json();
        } catch {
            // Empty response
        }

        if (!response.ok) {
            // A gateway error is not an answer of our API: the change may be sent again
            const status = body.error ? response.status : 0;
            throw new ApiError(status, body.error ?? this.config.networkError);
        }

        // Not our API, e.g. the login page of a public wifi
        if (!body.people) throw new ApiError(0, this.config.networkError);

        return body as StateData;
    }

    /**
     * The browser's own network errors are technical and in English.
     * Writes may time out too: entries carry their own id, so sending one twice is harmless.
     */
    protected async send(path: string, init: RequestInit): Promise<Response> {
        try {
            const signal = AbortSignal.timeout?.(this.config.timeout);
            return await fetch(this.config.base + path, { ...init, signal });
        } catch {
            throw new ApiError(0, this.config.networkError);
        }
    }
}
