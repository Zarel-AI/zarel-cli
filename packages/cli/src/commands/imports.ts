// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import { snapshotImportRefusals, type SnapshotImportFile } from '@zarel-ai/sdk';
import { createClient } from '../client';
import { handleCommandError } from '../error-handler';
import { readJsonFile } from '../parsers/json-input';
import { parseOutputFormat } from '../parsers/output-format';
import { printOutput } from '../printers/output';

export function registerImportCommands(program: Command): void {
    const importsCmd = program
        .command('imports')
        .description('Tenant snapshot import operations');

    importsCmd
        .command('snapshot <file>')
        .description('Import a snapshot file (*.data.json) through the public API')
        .option('-m, --mode <mode>', 'Import mode: clean|restore', 'clean')
        .option('-v, --validation-mode <mode>', 'Validation mode: fail-fast|collect-errors', 'fail-fast')
        .option('-f, --format <format>', 'Output format', 'json')
        .action(async (file: string, opts: { mode: string; validationMode: string; format: string }) => {
            try {
                const client = createClient();
                const format = parseOutputFormat(opts.format);
                // A mistyped mode must not reach `clean`, which destroys the keys of every subject it deletes.
                if (opts.mode !== 'clean' && opts.mode !== 'restore') {
                    throw new Error(`--mode must be clean or restore, got '${opts.mode}'`);
                }
                const data = readJsonFile<SnapshotImportFile>(file, 'Snapshot import file');
                const started = await client.runtime.imports.snapshot({
                    data,
                    mode: opts.mode,
                    validation_mode: opts.validationMode === 'collect-errors' ? 'collect-errors' : 'fail-fast',
                });
                // The import is a job: wait for it to settle, so what is printed is how it ended.
                const job = await client.runtime.jobs.settle(started);
                printOutput(job, format);
                // A refused import is a settled job whose items say so: printed, and a failing exit, so a
                // script chained on this command stops.
                if (job.state !== 'succeeded' || snapshotImportRefusals(job).length > 0) process.exitCode = 1;
            } catch (err) {
                handleCommandError(err);
            }
        });
}
