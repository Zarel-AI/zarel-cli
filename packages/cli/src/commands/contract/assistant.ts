// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel contract assistant ...` — conversational contract authoring.
 *
 * Thin wrappers over `client.contract.assistant.*` (the contract-plane
 * conversational authoring surface). Reads/stages via conversation, and `changeset label`
 * rewrites a staged rule's label in the changeset; the SOLE
 * contract-mutation path is `changeset apply`, which REQUIRES `--base-hash`
 * (deliberate out-of-band consent over a known base).
 */

import { Command } from 'commander';
import { createClient } from '../../client';
import { handleCommandError } from '../../error-handler';
import { parseOutputFormat } from '../../parsers/output-format';
import { printOutput } from '../../printers/output';

export function registerAssistantCommands(program: Command): void {
    const assistant = program
        .command('assistant')
        .description('Conversational contract authoring (conversation + staged changesets)');

    // ── session ──────────────────────────────────────────────────────────
    const session = assistant.command('session').description('Assistant conversation sessions');
    session
        .command('create')
        .description('Open a contract-assistant conversation')
        .option('--llm-service <name>', 'Pin a usable contract-scope LLM service')
        .option('--locale <locale>', 'Conversation locale')
        .option('-f, --format <format>', 'Output format', 'table')
        .action(async (opts: { llmService?: string; locale?: string; format: string }) => {
            try {
                const format = parseOutputFormat(opts.format);
                const client = createClient();
                const res = await client.contract.assistant.createSession({
                    ...(opts.llmService !== undefined ? { llm_service: opts.llmService } : {}),
                    ...(opts.locale !== undefined ? { locale: opts.locale } : {}),
                });
                printOutput(res, format);
            } catch (err) {
                handleCommandError(err);
            }
        });

    // ── conversation ─────────────────────────────────────────────────────────────
    const conversation = assistant.command('conversation').description('Converse with the assistant');
    conversation
        .command('send')
        .description('Send one conversational turn and wait for it to settle (stages; never applies)')
        .requiredOption('--session <key>', 'Session key from `assistant session create`')
        .requiredOption('--message <text>', 'The message to send')
        .option('--llm-service <name>', 'Per-turn LLM service override')
        .option('--locale <locale>', 'Turn locale')
        .option('-f, --format <format>', 'Output format', 'table')
        .action(async (opts: { session: string; message: string; llmService?: string; locale?: string; format: string }) => {
            try {
                const format = parseOutputFormat(opts.format);
                const client = createClient();
                // The turn is answered `202` once kept and worked after: `ask` is the SDK's one wait for it to settle.
                const { turn } = await client.contract.assistant.ask({
                    session_key: opts.session,
                    message: opts.message,
                    ...(opts.llmService !== undefined ? { llm_service: opts.llmService } : {}),
                    ...(opts.locale !== undefined ? { locale: opts.locale } : {}),
                });
                printOutput(turn, format);
                // A turn refused or interrupted after it was kept settles `failed`: the exit says so, as the runtime's does.
                if (turn.state === 'failed') process.exitCode = 1;
            } catch (err) {
                handleCommandError(err);
            }
        });

    // ── changeset ──────────────────────────────────────────────────────────
    const changeset = assistant.command('changeset').description('Inspect / apply / discard the staged changeset');
    changeset
        .command('get <id>')
        .description('Preview the staged changeset (status, base, diff, YAML)')
        .option('-f, --format <format>', 'Output format', 'table')
        .action(async (id: string, opts: { format: string }) => {
            try {
                const format = parseOutputFormat(opts.format);
                const client = createClient();
                printOutput(await client.contract.assistant.getChangeset(id), format);
            } catch (err) {
                handleCommandError(err);
            }
        });

    changeset
        .command('apply <id>')
        .description('Apply the changeset — the sole contract-mutation path (one version bump)')
        .requiredOption('--base <base>', 'The base the changeset was staged on, as `changeset get` answers it (consent over a known base)')
        .option('--force', 'Apply even if plan-ceiling grants would be stripped')
        .option('-f, --format <format>', 'Output format', 'table')
        .action(async (id: string, opts: { base: string; force?: boolean; format: string }) => {
            try {
                const format = parseOutputFormat(opts.format);
                const client = createClient();
                const res = await client.contract.assistant.applyChangeset(id, {
                    base: opts.base,
                    ...(opts.force ? { force: true } : {}),
                });
                printOutput(res, format);
            } catch (err) {
                handleCommandError(err);
            }
        });

    // The person's words for a staged rule's label: its name, and the text for the person the
    // rule refuses or holds, in every language. `changeset get` shows the platform's.
    changeset
        .command('label <id> <entity> <check>')
        .description('Write what a staged rule tells the people it stops, in English and Spanish')
        .requiredOption('--en-label <text>', 'The rule\'s name, in English')
        .requiredOption('--en-text <text>', 'The text for the person the rule refuses or holds, in English')
        .requiredOption('--es-label <text>', 'The rule\'s name, in Spanish')
        .requiredOption('--es-text <text>', 'The text for the person the rule refuses or holds, in Spanish')
        .option('-f, --format <format>', 'Output format', 'table')
        .action(async (id: string, entity: string, check: string, opts: { enLabel: string; enText: string; esLabel: string; esText: string; format: string }) => {
            try {
                const format = parseOutputFormat(opts.format);
                const client = createClient();
                const res = await client.contract.assistant.putCheckLabels(id, entity, check, {
                    en: { label: opts.enLabel, description: opts.enText },
                    es: { label: opts.esLabel, description: opts.esText },
                });
                printOutput(res, format);
            } catch (err) {
                handleCommandError(err);
            }
        });

    changeset
        .command('discard <id>')
        .description('Discard a pending/stale changeset')
        .action(async (id: string) => {
            try {
                const client = createClient();
                await client.contract.assistant.discardChangeset(id);
                console.log(`Discarded changeset ${id}.`);
            } catch (err) {
                handleCommandError(err);
            }
        });
}
