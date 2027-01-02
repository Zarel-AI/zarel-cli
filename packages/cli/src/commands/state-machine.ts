// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import type { StateMachineEvent, StateMachineEventListParams, WorkflowStateMachineConfig } from '@zarel-ai/sdk';
import { createClient } from '../client';
import { resolveLocale } from '../auth';
import { handleCommandError } from '../error-handler';
import { parseIntegerOption } from '../parsers/numeric-options';
import { instantWindow } from '../parsers/instant-window';
import { parseJsonObject } from '../parsers/json-input';
import { parseOutputFormat } from '../parsers/output-format';
import { printOutput } from '../printers/output';

const LOCALE_HELP = 'Locale for labels/descriptions (en|es). Falls back to ZAREL_LOCALE → config → server default.';

/**
 * `zarel runtime state-machine ...` — state-machine events and replay.
 *
 * Pending approvals are `zarel runtime approval-requests`.
 */
export function registerStateMachineCommands(program: Command): void {
    const sm = program
        .command('state-machine')
        .description('Inspect state-machine events and replay an instance');

    sm
        .command('events')
        .description('List state-machine events for an entity or instance, newest first, a page at a time')
        .option('-e, --entity <name>', 'Entity name')
        .option('-i, --instance <id>', 'State-machine instance ID')
        .option('--record <id>', 'Only changes of this record (with --entity)')
        .option('--field <name>', 'Only changes of this state field')
        .option('--actor <name>', 'Only changes made by this person')
        .option('--from <instant>', 'Lower bound (inclusive; an instant in UTC ending in Z, or a bare day: its start) on when the change was made')
        .option('--to <instant>', 'Upper bound (inclusive; an instant in UTC ending in Z, or a bare day: its last millisecond) on when the change was made')
        .option('--limit <n>', 'Max results per page (1–500, default 50)')
        .option('--cursor <opaque>', 'Continuation cursor from a previous page')
        .option('--all', 'Fetch every page (auto-paginate across cursors); --limit becomes the page size')
        .option('--locale <code>', LOCALE_HELP)
        .option('-f, --format <format>', 'Output format', 'table')
        .action(async (opts: {
            entity?: string; instance?: string; record?: string; field?: string; actor?: string;
            from?: string; to?: string; limit?: string; cursor?: string; all?: boolean; locale?: string; format: string;
        }) => {
            try {
                if ((opts.entity === undefined && opts.instance === undefined)
                    || (opts.entity !== undefined && opts.instance !== undefined)) {
                    console.error('Error: provide exactly one of --entity or --instance');
                    process.exitCode = 2;
                    return;
                }
                const format = parseOutputFormat(opts.format);
                const client = createClient();
                const locale = resolveLocale(opts.locale);
                const params: StateMachineEventListParams = {
                    ...(opts.entity !== undefined ? { entity_name: opts.entity } : {}),
                    ...(opts.instance !== undefined ? { instance_id: opts.instance } : {}),
                    ...(opts.record !== undefined ? { record_id: parseIntegerOption(opts.record, '--record') } : {}),
                    ...(opts.field !== undefined ? { field_name: opts.field } : {}),
                    ...(opts.actor !== undefined ? { actor: opts.actor } : {}),
                    ...instantWindow(opts),
                    ...(opts.limit !== undefined ? { limit: parseIntegerOption(opts.limit, '--limit') } : {}),
                    ...(opts.cursor !== undefined ? { cursor: opts.cursor } : {}),
                };
                const pages = locale
                    ? client.runtime.stateMachine.events.list(params, { locale })
                    : client.runtime.stateMachine.events.list(params);
                if (opts.all) {
                    // Auto-paginate over every page via the SDK PagePromise.
                    const events: StateMachineEvent[] = [];
                    for await (const event of pages) events.push(event);
                    printOutput({ count: events.length, events, next_cursor: null }, format);
                } else {
                    printOutput(await pages, format);
                }
            } catch (err) {
                handleCommandError(err);
            }
        });

    sm
        .command('replay')
        .description('Replay a state-machine instance with a new configuration (reads JSON from --config)')
        .requiredOption('-i, --instance <id>', 'State-machine instance ID')
        .requiredOption('-c, --config <json>', 'New state-machine config as JSON')
        .option('-f, --format <format>', 'Output format', 'json')
        .action(async (opts: { instance: string; config: string; format: string }) => {
            try {
                const format = parseOutputFormat(opts.format);
                const newConfig = parseJsonObject<WorkflowStateMachineConfig>(opts.config, 'Workflow config');
                const client = createClient();
                const response = await client.runtime.stateMachine.replay({
                    instance_id: opts.instance,
                    new_config: newConfig,
                });
                printOutput(response, format);
            } catch (err) {
                handleCommandError(err);
            }
        });
}
