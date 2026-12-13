// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import type { WorkflowStateMachineConfig } from '@zarel-ai/sdk';
import { createClient } from '../client';
import { resolveLocale } from '../auth';
import { handleCommandError } from '../error-handler';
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
        .description('List state-machine events for an entity or instance')
        .option('-e, --entity <name>', 'Entity name')
        .option('-i, --instance <id>', 'State-machine instance ID')
        .option('--locale <code>', LOCALE_HELP)
        .option('-f, --format <format>', 'Output format', 'table')
        .action(async (opts: { entity?: string; instance?: string; locale?: string; format: string }) => {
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
                const params = {
                    ...(opts.entity !== undefined ? { entity_name: opts.entity } : {}),
                    ...(opts.instance !== undefined ? { instance_id: opts.instance } : {}),
                };
                const response = locale
                    ? await client.runtime.stateMachine.events.list(params, { locale })
                    : await client.runtime.stateMachine.events.list(params);
                printOutput(response, format);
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
