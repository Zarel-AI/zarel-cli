// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import type { AuditCoverage } from '@zarel-ai/sdk';
import { handleCommandError } from '../../error-handler';
import { parseOutputFormat } from '../../parsers/output-format';
import { printOutput } from '../../printers/output';
import { readerClient } from '../../client';

/**
 * `zarel audit coverage --from <instant> --to <instant>`.
 *
 * The coverage ratio over a window of at most 31 days: per mirrored table, the writes it recorded
 * and how many a hash-chain event of the same transaction attests, with the chains meant to attest
 * it or why it is unchained, then the totals. `--anonymous` reads it as a reader with no account,
 * for a tenant that grants `read` on `audit/coverage` to `public`.
 */
export function coverageRows(coverage: AuditCoverage): Array<Record<string, string | number>> {
    return [
        ...coverage.tables.map((t) => ({
            table: t.table,
            attested: t.attested_rows,
            writes: t.mirror_rows,
            attested_by: t.attested_by.length > 0 ? t.attested_by.join(', ') : 'unchained',
        })),
        { table: 'TOTAL', attested: coverage.totals.attested_rows, writes: coverage.totals.mirror_rows, attested_by: '' },
    ];
}

export function registerAuditCoverageCommand(auditCmd: Command): void {
    auditCmd
        .command('coverage')
        .description('How many of the tenant\'s recorded writes a hash chain attests, per table, over a window')
        .requiredOption('--from <instant>', 'Start of the window, inclusive (ISO 8601)')
        .requiredOption('--to <instant>', 'End of the window, exclusive (ISO 8601; at most 31 days after --from)')
        .option('--anonymous', 'Open the tenant\'s anonymous session instead of using a stored token')
        .option('-f, --format <format>', 'Output format', 'table')
        .action(async (opts: { from: string; to: string; anonymous?: boolean; format: string }) => {
            try {
                const format = parseOutputFormat(opts.format);
                const zarel = readerClient(opts.anonymous);
                const coverage = await zarel.runtime.audit.coverage({ from: opts.from, to: opts.to });
                printOutput(format === 'table' ? coverageRows(coverage) : coverage, format);
            } catch (err) {
                handleCommandError(err);
            }
        });
}
