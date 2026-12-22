/**
 * Safe wrapper around localStorage
 * Falls back silently when storage is unavailable (private mode, blocked cookies)
 */
export const storage = {
    get(key: string): string | null {
        try {
            return window.localStorage.getItem(key);
        } catch {
            return null;
        }
    },

    set(key: string, value: string | null): void {
        try {
            if (value === null) {
                window.localStorage.removeItem(key);
            } else {
                window.localStorage.setItem(key, value);
            }
        } catch {
            // Storage unavailable
        }
    },
};
