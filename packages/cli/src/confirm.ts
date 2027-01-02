// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import * as readline from 'node:readline';

/** Where a confirmation is asked and read. The prompt goes to stderr, so stdout stays the command's output. */
export interface Terminal {
    readonly input: NodeJS.ReadableStream & { readonly isTTY?: boolean };
    readonly output: NodeJS.WritableStream;
}

/** Nobody is there to confirm: the input is not a terminal. */
export class ConfirmationUnavailableError extends Error {
    constructor(readonly reason: string) {
        super('A confirmation needs a terminal');
        this.name = 'ConfirmationUnavailableError';
    }
}

/**
 * Ask a person to confirm what cannot be undone by typing `expected` (the name of what it destroys).
 * Resolves whether they typed exactly that; an empty line, another word or a closed input is a no.
 *
 * Refused when the input is not a terminal: piped input confirms nothing a person read, so it is
 * never taken as an answer and no flag stands in for it.
 */
export async function confirmByTyping(
    expected: string,
    warning: string,
    terminal: Terminal = { input: process.stdin, output: process.stderr },
): Promise<boolean> {
    if (terminal.input.isTTY !== true) {
        throw new ConfirmationUnavailableError(`${warning} It asks for confirmation at a terminal, and this input is not one, so nothing was done.`);
    }
    terminal.output.write(`${warning}\n`);
    const rl = readline.createInterface({ input: terminal.input, output: terminal.output });
    try {
        return await new Promise<boolean>((resolve) => {
            rl.once('line', (line) => resolve(line.trim() === expected));
            rl.once('close', () => resolve(false));
            rl.setPrompt(`Type ${expected} to confirm: `);
            rl.prompt();
        });
    } finally {
        rl.close();
    }
}
