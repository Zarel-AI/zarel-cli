// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import type { RefusedWriteExpectation } from '@zarel-ai/sdk';
import { createClient } from '../client';
import { handleCommandError } from '../error-handler';
import { parseOutputFormat } from '../parsers/output-format';
import { printOutput } from '../printers/output';
import { instantWindow } from '../parsers/instant-window';

/** What `--expect` spells, as the API names it. */
const EXPECTATIONS: ReadonlyMap<string, RefusedWriteExpectation> = new Map([['should-pass', 'should_pass'], ['rightly-refused', 'rightly_refused']]);

function parseExpectation(value: string): RefusedWriteExpectation {
    const expected = EXPECTATIONS.get(value);
    if (expected === undefined) throw new Error(`Invalid --expect value '${value}' — expected one of: ${[...EXPECTATIONS.keys()].join(', ')}.`);
    return expected;
}

async function answering(work: () => Promise<void>): Promise<void> {
    try {
        await work();
    } catch (err) {
        handleCommandError(err);
    }
}

/** `zarel refusals` — what the tenant's contract refused, and the refused writes marked as cases of its later changes. */
export function registerRefusalsCommands(program: Command): void {
    const refusals = program
        .command('refusals')
        .description('What the contract refused and what the agent could not do, and the refused writes marked as cases');

    refusals
        .command('list')
        .description('What was refused, grouped by cause, the most frequent first (needs read on audit/traces)')
        .option('--from <instant>', 'Lower bound (inclusive; an instant in UTC ending in Z, or a bare day: its start); 30 days before --to when absent')
        .option('--to <instant>', 'Upper bound (inclusive; an instant in UTC ending in Z, or a bare day: its last millisecond); now when absent. The window is 90 days at most')
        .option('-f, --format <format>', 'Output format', 'table')
        .action(async (opts: { from?: string; to?: string; format: string }) => {
            await answering(async () => {
                const format = parseOutputFormat(opts.format);
                printOutput(await createClient().runtime.refusals.list({
                    ...instantWindow(opts),
                }), format);
            });
        });

    refusals
        .command('cases')
        .description('The refused writes marked as cases (needs read on audit/traces)')
        .option('-f, --format <format>', 'Output format', 'table')
        .action(async (opts: { format: string }) => {
            await answering(async () => {
                const format = parseOutputFormat(opts.format);
                printOutput(await createClient().runtime.refusals.cases(), format);
            });
        });

    refusals
        .command('mark <verdict-id>')
        .description('Mark a refused write as a case every later proposal of the contract is run against (needs update on audit/refusals)')
        .requiredOption('--expect <expectation>', 'What is expected of it (should-pass | rightly-refused)')
        .option('-f, --format <format>', 'Output format', 'table')
        .action(async (verdictId: string, opts: { expect: string; format: string }) => {
            await answering(async () => {
                const format = parseOutputFormat(opts.format);
                printOutput(await createClient().runtime.refusals.mark(verdictId, parseExpectation(opts.expect)), format);
            });
        });

    refusals
        .command('unmark <verdict-id>')
        .description('Take a mark back (needs update on audit/refusals)')
        .action(async (verdictId: string) => {
            await answering(async () => { await createClient().runtime.refusals.unmark(verdictId); });
        });
}
