// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
// `jobs get` reads a write carried out as a job (an entity's recompute and a bulk import answer one) as it stands.
import { Command } from 'commander';
import { createClient } from '../client';
import { handleCommandError } from '../error-handler';
import { parseOutputFormat } from '../parsers/output-format';
import { printOutput } from '../printers/output';

export function registerRuntimeJobsCommands(program: Command): void {
    const jobsCmd = program
        .command('jobs')
        .description('The jobs your writes are carried out as');

    jobsCmd
        .command('get <id>')
        .description('Show a job as it stands: its state, where it stands, and how it ended')
        .option('-f, --format <format>', 'Output format', 'json')
        .action(async (id: string, opts: { format: string }) => {
            try {
                const format = parseOutputFormat(opts.format);
                const client = createClient();
                printOutput(await client.runtime.jobs.get(id), format);
            } catch (err) {
                handleCommandError(err);
            }
        });
}
