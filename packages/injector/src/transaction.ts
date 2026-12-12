// SPDX-License-Identifier: GPL-3.0-or-later

import type { Logger } from "@vantacord/shared";

type Undo = () => Promise<void> | void;

export class TransactionError extends Error {
    readonly step: string;
    readonly rolledBack: boolean;
    readonly rollbackErrors: unknown[];

    constructor(step: string, cause: unknown, rolledBack: boolean, rollbackErrors: unknown[]) {
        const reason = cause instanceof Error ? cause.message : String(cause);
        super(
            rolledBack
                ? `${step} failed: ${reason}. All changes were rolled back.`
                : `${step} failed: ${reason}. Rollback was incomplete; run Repair or restore a backup.`,
            { cause },
        );
        this.name = "TransactionError";
        this.step = step;
        this.rolledBack = rolledBack;
        this.rollbackErrors = rollbackErrors;
    }
}

/**
 * Records each completed step with its undo action. If a later step throws, every completed
 * step is undone in reverse order, so an operation either finishes or leaves things as they were.
 */
export class Transaction {
    readonly completed: string[] = [];
    readonly #undos: { name: string; undo: Undo }[] = [];
    readonly #log: Logger;
    readonly #onStep: ((name: string) => void) | undefined;

    constructor(log: Logger, onStep?: (name: string) => void) {
        this.#log = log;
        this.#onStep = onStep;
    }

    async step<T>(name: string, run: () => Promise<T> | T, undo?: (result: T) => Promise<void> | void): Promise<T> {
        this.#onStep?.(name);
        this.#log.debug(`Step: ${name}`);
        let result: T;
        try {
            result = await run();
        } catch (error) {
            throw await this.#fail(name, error);
        }
        this.completed.push(name);
        if (undo) this.#undos.push({ name, undo: () => undo(result) });
        return result;
    }

    async #fail(step: string, error: unknown): Promise<TransactionError> {
        this.#log.error(`Step "${step}" failed; rolling back ${this.#undos.length} step(s)`, error);
        const rollbackErrors: unknown[] = [];
        for (const { name, undo } of [...this.#undos].reverse()) {
            try {
                await undo();
                this.#log.info(`Rolled back: ${name}`);
            } catch (rollbackError) {
                rollbackErrors.push(rollbackError);
                this.#log.error(`Rollback of "${name}" failed`, rollbackError);
            }
        }
        this.#undos.length = 0;
        return new TransactionError(step, error, rollbackErrors.length === 0, rollbackErrors);
    }
}
