// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Maps event names to the argument tuple their listeners receive, e.g.
 * `interface MyEvents { saved: [path: string]; reset: [] }`.
 */
export type EventMap<E> = { [K in keyof E]: unknown[] };

export type Listener<A extends unknown[]> = (...args: A) => void;

export type ListenerErrorHandler<E> = (error: unknown, event: keyof E) => void;

export interface EmitterOptions<E> {
    /** Called when a listener throws. Other listeners still run. Defaults to console.error. */
    onListenerError?: ListenerErrorHandler<E>;
}

/**
 * Typed event emitter. A listener that throws never stops the remaining listeners or the
 * emitter, which is what lets plugins subscribe to shared events without affecting each other.
 */
export class TypedEmitter<E extends EventMap<E>> {
    readonly #listeners = new Map<keyof E, Set<Listener<E[keyof E]>>>();
    readonly #onListenerError: ListenerErrorHandler<E>;

    constructor(options: EmitterOptions<E> = {}) {
        this.#onListenerError =
            options.onListenerError ??
            ((error, event) => console.error(`[Vantacord] Listener for "${String(event)}" threw:`, error));
    }

    /** Subscribes and returns a function that unsubscribes. */
    on<K extends keyof E>(event: K, listener: Listener<E[K]>): () => void {
        let set = this.#listeners.get(event);
        if (!set) {
            set = new Set();
            this.#listeners.set(event, set);
        }
        set.add(listener as Listener<E[keyof E]>);
        return () => this.off(event, listener);
    }

    once<K extends keyof E>(event: K, listener: Listener<E[K]>): () => void {
        const off = this.on(event, ((...args: E[K]) => {
            off();
            listener(...args);
        }) as Listener<E[K]>);
        return off;
    }

    off<K extends keyof E>(event: K, listener: Listener<E[K]>): void {
        const set = this.#listeners.get(event);
        if (!set) return;
        set.delete(listener as Listener<E[keyof E]>);
        if (set.size === 0) this.#listeners.delete(event);
    }

    emit<K extends keyof E>(event: K, ...args: E[K]): void {
        const set = this.#listeners.get(event);
        if (!set) return;
        // Copy so listeners that unsubscribe during emit (e.g. `once`) don't disturb iteration.
        for (const listener of [...set]) {
            try {
                (listener as Listener<E[K]>)(...args);
            } catch (error) {
                try {
                    this.#onListenerError(error, event);
                } catch {
                    // The error handler itself failed; nothing safe is left to report to.
                }
            }
        }
    }

    listenerCount(event: keyof E): number {
        return this.#listeners.get(event)?.size ?? 0;
    }

    /** Removes every listener for one event, or for all events when called without arguments. */
    clear(event?: keyof E): void {
        if (event === undefined) this.#listeners.clear();
        else this.#listeners.delete(event);
    }
}
