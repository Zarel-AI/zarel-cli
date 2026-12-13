// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { thrownTextOf, ZarelAPIError, ZarelAuthError, ZarelTimeoutError } from '@zarel-ai/sdk';
import { printError } from './printers/stderr';

/**
 * Shared error handler for all CLI commands.
 * Sets process.exitCode and prints a user-friendly message.
 */
export function handleCommandError(err: unknown): void {
    if (err instanceof ZarelAuthError) {
        printError(`Authentication failed: ${thrownTextOf(err)}`);
        process.exitCode = 1;
        return;
    }
    if (err instanceof ZarelTimeoutError) {
        printError(`Request timed out after ${err.timeoutMs}ms`);
        process.exitCode = 1;
        return;
    }
    if (err instanceof ZarelAPIError) {
        printError(`[${err.code}] ${err.reason} (status: ${err.status})`);
        if (err.requestId) {
            console.error(`  Request ID: ${err.requestId}`);
        }
        if (err.confirmation) {
            for (const guard of err.confirmation.guards) console.error(`  ${guard.prompt}`);
            console.error(`  To proceed, re-send the identical data with --confirmation-token ${err.confirmation.token}`);
        }
        process.exitCode = 1;
        return;
    }
    printError(thrownTextOf(err));
    process.exitCode = 1;
}
