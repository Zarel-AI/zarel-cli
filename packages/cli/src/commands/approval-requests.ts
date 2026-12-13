// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import { createClient } from '../client';
import { resolveLocale } from '../auth';
import { handleCommandError } from '../error-handler';
import { parseOutputFormat } from '../parsers/output-format';
import { printOutput } from '../printers/output';

const LOCALE_HELP = 'Locale for labels/descriptions (en|es). Falls back to ZAREL_LOCALE → config → server default.';

/**
 * `zarel approval-requests ...` — the one store of pending approvals: a state transition, or a
 * write a run could not take without a human.
 */
export function registerApprovalRequestCommands(program: Command): void {
    const requests = program
        .command('approval-requests')
        .description('List and decide pending approval requests');

    requests
        .command('pending')
        .description('List pending approval requests (filter by role[s])')
        .option(
            '-r, --role <role>',
            'Filter by role; may be repeated to match any of multiple roles',
            (value: string, prev: string[]) => prev.concat(value),
            [] as string[],
        )
        .option('--locale <code>', LOCALE_HELP)
        .option('-f, --format <format>', 'Output format', 'table')
        .action(async (opts: { role: string[]; locale?: string; format: string }) => {
            try {
                const format = parseOutputFormat(opts.format);
                const client = createClient();
                const locale = resolveLocale(opts.locale);
                const params = opts.role.length > 0 ? { roles: opts.role } : undefined;
                const response = locale
                    ? await client.runtime.approvalRequests.listPending(params, { locale })
                    : await client.runtime.approvalRequests.listPending(params);
                printOutput(response, format);
            } catch (err) {
                handleCommandError(err);
            }
        });

    // `approve` and `reject` are ONE command with one word changed, so they are built from one
    // table: written twice, a change made to one and not the other would be invisible.
    //
    // The body carries `status`, not `decision`. The resolve call reads `status` and
    // `decision_notes` and nothing else, and only `status` resolves the request: a body with
    // `decision_notes` alone annotates it and leaves it `pending`.
    const RESOLUTIONS = [
        { verb: 'approve', status: 'approved', label: 'Approve' },
        { verb: 'reject', status: 'rejected', label: 'Reject' },
    ] as const;
    for (const { verb, status, label } of RESOLUTIONS) {
        requests
            .command(`${verb} <id>`)
            .description(`${label} a pending approval request`)
            .option('-n, --notes <notes>', 'Decision notes')
            .option('-f, --format <format>', 'Output format', 'json')
            .action(async (id: string, opts: { notes?: string; format: string }) => {
                try {
                    const format = parseOutputFormat(opts.format);
                    const client = createClient();
                    const response = await client.runtime.approvalRequests.resolve(id, {
                        status,
                        ...(opts.notes !== undefined ? { decision_notes: opts.notes } : {}),
                    });
                    printOutput(response, format);
                } catch (err) {
                    handleCommandError(err);
                }
            });
    }
}
