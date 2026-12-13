// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel contract labels ...` — one label row of one element in one locale.
 *
 * Thin wrappers over `client.contract.labels.*` (GET/PUT /contract/labels/...). A `set` is an edit of the caller's
 * draft like any granular write: it goes live when the draft is published, and what it is charged is decided by the
 * label diff it makes, so a translator holding `labels: update` writes copy and is refused a text a decision reads.
 */

import { Command } from 'commander';
import { createClient } from '../../client';
import { handleCommandError } from '../../error-handler';
import { parseOutputFormat } from '../../parsers/output-format';
import { printOutput } from '../../printers/output';

interface KeyArgs {
    readonly locale: string;
    readonly elementType: string;
    readonly elementName: string;
    readonly subName?: string;
}

const keyOf = (locale: string, elementType: string, elementName: string, subName: string | undefined): KeyArgs =>
    ({ locale, elementType, elementName, ...(subName === undefined ? {} : { subName }) });

export function registerLabelsCommands(program: Command): void {
    const labels = program
        .command('labels')
        .description('Labels: the words of one element in one locale (get, set)');

    labels
        .command('get <locale> <element-type> <element-name> [sub-name]')
        .description('Read one label row (GET /contract/labels/...)')
        .option('-f, --format <format>', 'Output format', 'json')
        .action(async (locale: string, elementType: string, elementName: string, subName: string | undefined, opts: { format: string }) => {
            try {
                const format = parseOutputFormat(opts.format);
                printOutput(await createClient().contract.labels.get(keyOf(locale, elementType, elementName, subName)), format);
            } catch (err) {
                handleCommandError(err);
            }
        });

    labels
        .command('set <locale> <element-type> <element-name> [sub-name]')
        .description('Set one label row whole, as an edit of your draft (PUT /contract/labels/...): a member you leave out is cleared')
        .option('--label <text>', 'The label')
        .option('--description <text>', 'The description')
        .option('--control-message <text>', 'The sentence the platform delivers in place of acting (a refusal or a reply)')
        .option('--alias <name...>', 'What the model is told an entity is also called (an entity\'s own row only)')
        .option('-f, --format <format>', 'Output format', 'json')
        .action(async (locale: string, elementType: string, elementName: string, subName: string | undefined, opts: { label?: string; description?: string; controlMessage?: string; alias?: string[]; format: string }) => {
            try {
                const format = parseOutputFormat(opts.format);
                const body = {
                    ...(opts.label !== undefined ? { label: opts.label } : {}),
                    ...(opts.description !== undefined ? { description: opts.description } : {}),
                    ...(opts.controlMessage !== undefined ? { control_message: opts.controlMessage } : {}),
                    ...(opts.alias !== undefined ? { aliases: opts.alias } : {}),
                };
                printOutput(await createClient().contract.labels.set(keyOf(locale, elementType, elementName, subName), body), format);
            } catch (err) {
                handleCommandError(err);
            }
        });
}
