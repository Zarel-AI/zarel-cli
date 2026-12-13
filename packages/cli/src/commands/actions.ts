// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import { createClient } from '../client';
import { handleCommandError } from '../error-handler';
import { parseJsonObject } from '../parsers/json-input';
import { parseIntegerOption } from '../parsers/numeric-options';
import { parseOutputFormat } from '../parsers/output-format';
import { printOutput } from '../printers/output';

/**
 * `zarel actions ...` — canonical runtime action surface.
 *
 * Wraps `client.runtime.actions.dispatch()`. The server resolves the named YAML
 * action and dispatches it as an entity intent, under the same authorization,
 * validation and state-machine checks as any other intent.
 * The response carries `resolved_via_action: <name>` for telemetry attribution.
 */
export function registerActionsCommands(program: Command): void {
    const actionsCmd = program
        .command('actions')
        .description('Dispatch YAML-declared actions');

    actionsCmd
        .command('dispatch <name>')
        .description('Dispatch the action whose YAML name is <name>')
        .option('-r, --record-id <id>', 'Record id (required for read/update/delete verbs)')
        .option('-p, --payload <json>', 'Payload as JSON object (forwarded to the entity intent)')
        .option('-k, --idempotency-key <key>', 'Idempotency key, 64 lowercase hex characters: a write dispatched again under it is carried out once')
        .option('-f, --format <format>', 'Output format', 'json')
        .action(async (name: string, opts: {
            recordId?: string;
            payload?: string;
            idempotencyKey?: string;
            format: string;
        }) => {
            try {
                const format = parseOutputFormat(opts.format);
                const payload = opts.payload !== undefined
                    ? parseJsonObject<Record<string, unknown>>(opts.payload, 'Action payload')
                    : undefined;
                const recordIdParsed = opts.recordId !== undefined
                    ? parseIntegerOption(opts.recordId, '--record-id')
                    : undefined;

                const client = createClient();
                const response = await client.runtime.actions.dispatch(name, {
                    ...(recordIdParsed !== undefined ? { record_id: recordIdParsed } : {}),
                    ...(payload !== undefined ? { payload } : {}),
                }, opts.idempotencyKey !== undefined ? { idempotencyKey: opts.idempotencyKey } : undefined);
                printOutput(response, format);
            } catch (err) {
                handleCommandError(err);
            }
        });
}
