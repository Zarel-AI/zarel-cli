// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import * as fs from 'node:fs';
import { Command } from 'commander';
import { AUDIT_LOG_NAMES, isAuditLogName, type Zarel, type PublishedCheckpoints } from '@zarel-ai/sdk';
import { readerClient } from '../../client';
import { handleCommandError } from '../../error-handler';
import { printStdout } from '../../printers/stdout';
import { parseSeqOption } from '../../parsers/numeric-options';

/**
 * `zarel audit checkpoints <log>`.
 *
 * Downloads every page of a chain's published signed checkpoints, with what anchors each one, and
 * writes them as `{ log, pages }`. Keep the file: `zarel verify <bundle> --keys <trust-keys.json>
 * --checkpoints <file>` later fails any evidence bundle that diverges from a head in it.
 *
 * `--anonymous` opens the tenant's anonymous session (`GET /auth/anonymous` on the runtime host)
 * instead of using a stored token — how a reader with no account reads a tenant that grants
 * `read` on `audit/checkpoints` to `public`. Point it at the tenant with `ZAREL_TENANT` or `ZAREL_BASE_URL`.
 */
export interface PublishedCheckpointsFile {
    readonly log: string;
    readonly pages: ReadonlyArray<PublishedCheckpoints>;
}

/** The widest page the route answers: the fewest requests for a long history. */
const PAGE_LIMIT = 500;

/** Every page, following `next_cursor` to the end. */
export async function readAllPages(
    zarel: Zarel,
    log: (typeof AUDIT_LOG_NAMES)[number],
    range: { from?: number; to?: number },
): Promise<PublishedCheckpoints[]> {
    const pages: PublishedCheckpoints[] = [];
    let cursor: string | undefined;
    do {
        const page = await zarel.runtime.audit.checkpoints(log, { ...range, limit: PAGE_LIMIT, ...(cursor !== undefined ? { cursor } : {}) });
        pages.push(page);
        cursor = page.next_cursor ?? undefined;
    } while (cursor !== undefined);
    return pages;
}

export function registerAuditCheckpointsCommand(auditCmd: Command): void {
    auditCmd
        .command('checkpoints <log>')
        .description('Download a chain\'s published signed checkpoints and their anchors (no events)')
        .option('-o, --output <path>', 'Output file path; defaults to checkpoints-<log>.json')
        .option('--from <seq>', 'Inclusive lower seq bound (non-negative integer)')
        .option('--to <seq>', 'Inclusive upper seq bound (non-negative integer; must be >= --from)')
        .option('--anonymous', 'Open the tenant\'s anonymous session instead of using a stored token')
        .action(async (log: string, opts: { output?: string; from?: string; to?: string; anonymous?: boolean }) => {
            try {
                if (!isAuditLogName(log)) {
                    throw new Error(`Unknown log '${log}' — expected one of: ${AUDIT_LOG_NAMES.join(', ')}.`);
                }
                const from = parseSeqOption(opts.from, '--from');
                const to = parseSeqOption(opts.to, '--to');
                if (from !== undefined && to !== undefined && from > to) {
                    throw new Error('--from must be <= --to.');
                }
                const zarel = readerClient(opts.anonymous);
                const pages = await readAllPages(zarel, log, { ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}) });
                const file: PublishedCheckpointsFile = { log, pages };
                const outPath = opts.output ?? `checkpoints-${log}.json`;
                fs.writeFileSync(outPath, `${JSON.stringify(file, null, 2)}\n`);
                const count = pages.reduce((n, p) => n + p.checkpoints.length, 0);
                printStdout(`Wrote ${count} published checkpoint(s) of '${log}' to ${outPath}`);
                printStdout(`Check a bundle against them: zarel verify <bundle> --keys <trust-keys.json> --checkpoints ${outPath}`);
            } catch (err) {
                handleCommandError(err);
            }
        });
}
