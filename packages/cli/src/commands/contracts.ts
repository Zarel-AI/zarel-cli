// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Command } from 'commander';
import { stringify as yamlStringify } from 'yaml';
// `contracts` is a contract-plane command: it calls `client.contract.*`.
import type {
    SpecAdds,
    SpecReplaces,
    SpecReplaceableRoot,
    PublicationDiff,
    SpecDryRunJob,
    SpecDryRunReplayWindow,
    SpecDryRunSubmitRequest,
} from '@zarel-ai/sdk';
import { SPEC_REPLACEABLE_ROOTS } from '@zarel-ai/sdk';
import { createClient } from '../client';
import { resolveLocale } from '../auth';
import { handleCommandError } from '../error-handler';

/**
 * Read a structural contract YAML plus any sibling
 * `<base>.i18n.<locale>.yaml` files from the same directory. Returns the
 * two-plane `{structural, semanticByLocale?}` payload for
 * `client.contract.spec.publish` / `.apply` / `.diff`.
 */
function readContractFiles(filePath: string): { structural: string; semanticByLocale?: Record<string, string> } {
    const structural = fs.readFileSync(filePath, 'utf-8');
    const dir = path.dirname(filePath);
    const base = path.basename(filePath).replace(/\.yaml$/, '');
    const semanticByLocale: Record<string, string> = {};
    let entries: string[] = [];
    try {
        entries = fs.readdirSync(dir);
    } catch {
        // dir not readable — fall back to structural-only.
        return { structural };
    }
    for (const f of entries) {
        if (!f.startsWith(`${base}.i18n.`) || !f.endsWith('.yaml')) continue;
        const m = f.match(/\.i18n\.([^.]+)\.yaml$/);
        if (!m || m[1] === undefined) continue;
        const locale = m[1];
        semanticByLocale[locale] = fs.readFileSync(path.resolve(dir, f), 'utf-8');
    }
    return Object.keys(semanticByLocale).length > 0
        ? { structural, semanticByLocale }
        : { structural };
}

const LOCALE_HELP = 'Locale for labels/descriptions (en|es). Falls back to ZAREL_LOCALE → config → server default.';
import { parseOutputFormat } from '../parsers/output-format';
import { parseIntegerOption } from '../parsers/numeric-options';
import { printOutput } from '../printers/output';
import { printStdout, printStderr } from '../printers/stdout';
import { dryRunMessages } from '../lib/copy-modules/dry-run-messages';

/**
 * `zarel contract spec ...` — contract spec management.
 *
 * Subcommands:
 *   - apply <file>     — POST /contract/spec/publish
 *   - diff <file>      — POST /contract/spec/diff (markdown default; exit 1 on differences)
 *   - snapshot         — GET  /contract/spec/snapshot
 *   - dry-run <file>   — POST /contract/spec/dry-run
 */
export function registerContractSpecCommands(parent: Command): void {
    const contractsCmd = parent
        .command('spec')
        .description('Manage the YAML spec');

    // ──────────────────────────────────────────────────────────────────
    // apply
    // ──────────────────────────────────────────────────────────────────
    contractsCmd
        .command('apply <file>')
        .description('Publish a YAML spec (POST /contract/spec/publish); see what it would change first with `diff`')
        .requiredOption('-r, --replaces <roots>', 'What the file replaces: "all", a comma list of root sections (a listed section the file leaves out becomes empty; one not listed is kept), or "none"')
        .option(...ADDS)
        .option('-e, --expected-base <base>', 'Optimistic concurrency: reject if the deployed base (version, labels and every row a document declares) differs from the one `diff --base-only` printed')
        .option('--force', 'Proceed even when plan-as-ceiling enforcement would strip more than the server threshold of over-budget grants')
        .option('-f, --format <format>', 'Output format', 'json')
        .action(async (file: string, opts: {
            replaces: string;
            adds?: string;
            expectedBase?: string;
            force?: boolean;
            format: string;
        }) => {
            try {
                const scope = parseScope(opts);
                const format = parseOutputFormat(opts.format);
                const files = readContractFiles(file);
                const client = createClient();

                const response = await client.contract.spec.publish({
                    files,
                    ...scope,
                    ...(opts.expectedBase !== undefined ? { expected_base: opts.expectedBase } : {}),
                    ...(opts.force ? { force: true } : {}),
                });
                printOutput(response, format);
            } catch (err) {
                handleCommandError(err);
            }
        });

    // ──────────────────────────────────────────────────────────────────
    // publish-labels
    // ──────────────────────────────────────────────────────────────────
    contractsCmd
        .command('publish-labels <file>')
        .description('Publish the semantic plane alone (POST /contract/spec/publish, no structural file): the sibling <name>.i18n.<locale>.yaml sidecars of <file>, over the version in force')
        .requiredOption('-e, --expected-base <base>', 'The base the sidecars were made over (`diff --base-only` prints it): a change over the version in force names it')
        .option('-l, --locale <locale...>', 'Only these locales (default: every sidecar found)')
        .option('-f, --format <format>', 'Output format', 'json')
        .action(async (file: string, opts: { expectedBase: string; locale?: string[]; format: string }) => {
            try {
                const format = parseOutputFormat(opts.format);
                const found = readContractFiles(file).semanticByLocale ?? {};
                const wanted = opts.locale === undefined ? Object.keys(found) : opts.locale;
                const sidecarOf = (locale: string): string | undefined => (Object.prototype.hasOwnProperty.call(found, locale) ? found[locale] : undefined);
                const missing = wanted.filter((locale) => sidecarOf(locale) === undefined);
                if (missing.length > 0 || wanted.length === 0) {
                    printStderr(wanted.length === 0
                        ? `No ${path.basename(file).replace(/\.yaml$/, '')}.i18n.<locale>.yaml sidecar sits beside ${file}.`
                        : `No sidecar for locale ${missing.join(', ')} beside ${file}.`);
                    process.exitCode = 2;
                    return;
                }
                const semanticByLocale = Object.fromEntries(wanted.map((locale) => [locale, sidecarOf(locale) as string]));
                const client = createClient();
                printOutput(await client.contract.spec.publishSemantics({ files: { semanticByLocale }, expected_base: opts.expectedBase }), format);
            } catch (err) {
                handleCommandError(err);
            }
        });

    // ──────────────────────────────────────────────────────────────────
    // diff
    // ──────────────────────────────────────────────────────────────────
    contractsCmd
        .command('diff <file>')
        .description('Diff a local YAML spec against the deployed one (POST /contract/spec/diff)')
        .option('-f, --format <format>', 'Output format: markdown | json', 'markdown')
        .requiredOption('-r, --replaces <roots>', 'What the file would replace: "all", a comma list of root sections, or "none"')
        .option(...ADDS)
        .option('--force', 'Diff the publish that --force would make, past the strip threshold of over-budget grants')
        .option('--base-only', 'Print only the base this preview of the file was made over (what apply --expected-base names) and exit')
        .action(async (file: string, opts: { format: string; replaces: string; adds?: string; force?: boolean; baseOnly?: boolean }) => {
            try {
                const client = createClient();

                const { structural, semanticByLocale } = readContractFiles(file);
                const diff = await client.contract.spec.diff({
                    proposed_spec: structural,
                    ...parseScope(opts),
                    ...(semanticByLocale ? { semantic_by_locale: semanticByLocale } : {}),
                    ...(opts.force ? { force: true } : {}),
                });

                if (opts.baseOnly) {
                    // The server's base, never one derived here: the one THIS preview was made over, so
                    // an apply naming it is refused if anything moved since what was previewed.
                    printStdout(diff.base);
                    return;
                }

                if (opts.format === 'json') {
                    printOutput(diff, 'json');
                } else {
                    printStdout(renderDiffMarkdown(diff));
                }

                // Git-diff convention: exit 1 on differences, 0 on no changes. A change hidden from the
                // caller is a difference too: a script must not read it as none.
                if (diff.changes.length > 0 || diff.hidden_sections.length > 0) {
                    process.exitCode = 1;
                }
            } catch (err) {
                handleCommandError(err);
            }
        });

    // ──────────────────────────────────────────────────────────────────
    // snapshot
    // ──────────────────────────────────────────────────────────────────
    contractsCmd
        .command('snapshot')
        .description('Print the deployed spec snapshot (GET /contract/spec/snapshot)')
        .option('-f, --format <format>', 'Output format', 'json')
        .option('-o, --output <file>', 'Write to file instead of stdout')
        .option('--locale <code>', LOCALE_HELP)
        .action(async (opts: { format: string; output?: string; locale?: string }) => {
            try {
                const format = parseOutputFormat(opts.format);
                const client = createClient();
                const locale = resolveLocale(opts.locale);
                const snapshot = locale
                    ? await client.contract.spec.snapshot.get({ locale })
                    : await client.contract.spec.snapshot.get();
                if (opts.output) {
                    const text = format === 'yaml'
                        ? yamlStringify(snapshot)
                        : JSON.stringify(snapshot, null, 2);
                    fs.writeFileSync(opts.output, text, 'utf-8');
                    printStdout(`Wrote snapshot to ${opts.output}`);
                } else {
                    printOutput(snapshot, format);
                }
            } catch (err) {
                handleCommandError(err);
            }
        });

    // ──────────────────────────────────────────────────────────────────
    // dry-run
    // ──────────────────────────────────────────────────────────────────
    contractsCmd
        .command('dry-run <file>')
        .description('Quantify operational impact of a proposed spec against historical traces')
        .option('--replay-window <window>', 'Window to replay (e.g. "30d", "7d"). Max 90 days.', '30d')
        .option('--from <iso>', 'Replay window start (ISO-8601). Overrides --replay-window when given with --to.')
        .option('--to <iso>', 'Replay window end (ISO-8601). Overrides --replay-window when given with --from.')
        .option('--filter-flow <flow>', 'Restrict replay to traces in a specific flow')
        .option('--filter-user <user>', 'Restrict replay to traces owned by a specific user')
        .requiredOption('-r, --replaces <roots>', 'What the file would replace: "all", a comma list of root sections, or "none"')
        .option(...ADDS)
        .option('--force', 'Dry-run the publish that --force would make, past the strip threshold of over-budget grants')
        .option('-f, --format <format>', 'Output format (when not watching): json | markdown', 'markdown')
        .option('--watch', 'Poll the report status until completion (default: print report id and exit)', false)
        .option('--poll-interval <seconds>', 'Polling interval when --watch is set', '5')
        .action(async (file: string, opts: {
            replayWindow: string;
            from?: string;
            to?: string;
            filterFlow?: string;
            filterUser?: string;
            replaces: string;
            adds?: string;
            force?: boolean;
            format: string;
            watch?: boolean;
            pollInterval: string;
        }) => {
            try {
                // Sent as a publish sends it: the report says what that publication would change.
                const { structural, semanticByLocale } = readContractFiles(file);
                const window = resolveReplayWindow(opts.replayWindow, opts.from, opts.to);

                const request: SpecDryRunSubmitRequest = {
                    proposed_spec: structural,
                    ...parseScope(opts),
                    ...(semanticByLocale ? { semantic_by_locale: semanticByLocale } : {}),
                    ...(opts.force ? { force: true } : {}),
                    replay_window: window,
                    ...(opts.filterFlow !== undefined || opts.filterUser !== undefined
                        ? {
                            filter: {
                                ...(opts.filterFlow !== undefined ? { flow: opts.filterFlow } : {}),
                                ...(opts.filterUser !== undefined ? { user: opts.filterUser } : {}),
                            },
                        }
                        : {}),
                };

                const client = createClient();
                const submitResp = await client.contract.spec.dryRun.submit(request);

                if (!opts.watch) {
                    printStdout(JSON.stringify({ report_id: submitResp.report_id, status: submitResp.status }, null, 2));
                    return;
                }

                const intervalMs = parseIntegerOption(opts.pollInterval, '--poll-interval') * 1000;
                const final = await pollUntilTerminal(client, submitResp.report_id, intervalMs);
                renderDryRunResult(final, opts.format === 'json' ? 'json' : 'markdown');
                if (final.status === 'failed') process.exitCode = 1;
            } catch (err) {
                handleCommandError(err);
            }
        });

    contractsCmd
        .command('dry-run-report <report_id>')
        .description('One-shot poll of a dry-run report')
        .option('-f, --format <format>', 'Output format: json | markdown', 'markdown')
        .action(async (reportId: string, opts: { format: string }) => {
            try {
                const client = createClient();
                const report = await client.contract.spec.dryRun.get(reportId);
                renderDryRunResult(report, opts.format === 'json' ? 'json' : 'markdown');
            } catch (err) {
                handleCommandError(err);
            }
        });

    contractsCmd
        .command('dry-run-cancel <report_id>')
        .description('Cancel a queued or running dry-run job')
        .action(async (reportId: string) => {
            try {
                const client = createClient();
                await client.contract.spec.dryRun.cancel(reportId);
                printStdout(`[zarel] Cancelled dry-run ${reportId}.`);
            } catch (err) {
                handleCommandError(err);
            }
        });
}

/** What the file adds to: a fragment's sections, written into what is deployed with nothing removed. */
const ADDS = ['-a, --adds <roots>', 'What the file adds to, removing nothing: "all", or a comma list of root sections (a fragment goes with `--replaces none` and the sections it carries here)'] as const;

/** The request's two selectors, as its flags state them. */
function parseScope(opts: { readonly replaces: string; readonly adds?: string }): { readonly replaces: SpecReplaces; readonly adds?: SpecAdds } {
    return { replaces: parseRoots('--replaces', opts.replaces), ...(opts.adds !== undefined ? { adds: parseRoots('--adds', opts.adds) } : {}) };
}

function parseRoots(flag: string, raw: string): SpecReplaces {
    if (raw === 'all' || raw === 'none') return { kind: raw };
    const roots = raw.split(',').map((root) => root.trim()).filter((root) => root !== '');
    const unknown = roots.filter((root) => !(SPEC_REPLACEABLE_ROOTS as readonly string[]).includes(root));
    if (roots.length === 0 || unknown.length > 0) {
        throw new Error(`Unknown ${flag} value: ${unknown.length > 0 ? unknown.join(', ') : raw}. Expected 'all', 'none' or a comma list of: ${SPEC_REPLACEABLE_ROOTS.join(', ')}.`);
    }
    return { kind: 'only', only: roots as SpecReplaceableRoot[] };
}

/**
 * Markdown rendering of what publishing the file would change: the version in force against the
 * version the publication would record, change by change, grouped by the section whose approvers a
 * change waits for — the diff an open proposal of it would answer.
 */
export function renderDiffMarkdown(diff: PublicationDiff): string {
    const lines: string[] = [];
    lines.push('# Spec diff');
    lines.push('');
    lines.push(diff.base_hash === null
        ? 'Current deployed: none (this would be the first version)'
        : `Current deployed: ${diff.base_hash.slice(0, 12)}...`);
    lines.push(`Local file: ${diff.proposed_hash.slice(0, 12)}...`);
    lines.push('');

    // The server cuts the sections the caller may not read, and names each one it cut.
    const hidden = diff.hidden_sections.length > 0 ? `Hidden: it also changes sections you may not read: ${diff.hidden_sections.join(', ')}.` : undefined;
    if (diff.changes.length === 0) {
        lines.push(hidden ?? 'No changes in the sections you may read.');
        return lines.join('\n');
    }
    if (diff.base_hash === diff.proposed_hash) {
        lines.push('The contract version does not move: these change what the version does not name, such as a model or a template.');
        lines.push('');
    }

    const bySection = new Map<string, PublicationDiff['changes']>();
    for (const c of diff.changes) {
        bySection.set(c.section, [...(bySection.get(c.section) ?? []), c]);
    }

    for (const [section, changes] of bySection) {
        lines.push(`## ${section.charAt(0).toUpperCase() + section.slice(1)}`);
        for (const c of changes) {
            const kindMark = c.kind === 'added' ? '+' : c.kind === 'removed' ? '-' : '~';
            lines.push(`- ${kindMark} \`${c.path}\` — ${c.human_summary.en}${c.versioned ? '' : dryRunMessages.outsideTheVersion}`);
        }
        lines.push('');
    }
    if (hidden !== undefined) lines.push(hidden);

    return lines.join('\n').trimEnd();
}

// ============================================================================
// Dry-run helpers
// ============================================================================

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MAX_DRY_RUN_DAYS = 90;

function resolveReplayWindow(window: string, from?: string, to?: string): SpecDryRunReplayWindow {
    if (from && to) {
        const fromDate = new Date(from);
        const toDate = new Date(to);
        if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
            throw new Error('--from / --to must be valid ISO-8601 timestamps.');
        }
        if (toDate <= fromDate) {
            throw new Error('--to must be strictly greater than --from.');
        }
        return { from: fromDate.toISOString(), to: toDate.toISOString() };
    }
    const days = parseDurationDays(window);
    if (days > MAX_DRY_RUN_DAYS) {
        throw new Error(dryRunMessages.errors.windowTooLarge);
    }
    const toDate = new Date();
    const fromDate = new Date(toDate.getTime() - days * MS_PER_DAY);
    return { from: fromDate.toISOString(), to: toDate.toISOString() };
}

function parseDurationDays(input: string): number {
    const match = /^(\d+)d$/.exec(input.trim());
    if (!match) {
        throw new Error(`--replay-window must be of the form "<n>d" (e.g. "30d"). Got: ${input}.`);
    }
    return parseInt(match[1] as string, 10);
}

async function pollUntilTerminal(
    client: ReturnType<typeof createClient>,
    reportId: string,
    intervalMs: number,
): Promise<SpecDryRunJob> {
    const terminal = new Set(['completed', 'failed', 'cancelled']);
    let last: SpecDryRunJob | null = null;
    while (true) {
        const job = await client.contract.spec.dryRun.get(reportId);
        if (job.status !== last?.status || job.progress?.traces_processed !== last?.progress?.traces_processed) {
            const summary = renderProgressLine(job);
            printStderr(summary);
        }
        if (terminal.has(job.status)) return job;
        last = job;
        await sleep(intervalMs);
    }
}

function renderProgressLine(job: SpecDryRunJob): string {
    if (job.status === 'queued') return `[${job.report_id}] ${dryRunMessages.progress.queued}`;
    if (job.status === 'running') {
        return `[${job.report_id}] ${dryRunMessages.progress.running(
            job.progress?.traces_processed ?? 0,
            job.progress?.traces_total ?? null,
        )}`;
    }
    if (job.status === 'completed') return `[${job.report_id}] ${dryRunMessages.progress.completed}`;
    if (job.status === 'failed') {
        return `[${job.report_id}] ${dryRunMessages.progress.failed(job.failure?.message ?? job.failure?.code ?? 'unknown')}`;
    }
    return `[${job.report_id}] ${dryRunMessages.progress.cancelled}`;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function renderDryRunResult(job: SpecDryRunJob, format: 'json' | 'markdown'): void {
    if (format === 'json') {
        printStdout(JSON.stringify(job, null, 2));
        return;
    }
    if (job.status !== 'completed' || !job.result) {
        // No report yet — print the job envelope.
        printStdout(JSON.stringify(job, null, 2));
        return;
    }

    const r = job.result;
    const lines: string[] = [];
    const fromDate = new Date(r.replay_window.from);
    const toDate = new Date(r.replay_window.to);
    const windowDays = Math.max(1, Math.ceil((toDate.getTime() - fromDate.getTime()) / MS_PER_DAY));

    lines.push(`# ${dryRunMessages.headerLine(r.tenant, windowDays)}`);
    lines.push('');
    lines.push(dryRunMessages.summaryHeading);
    lines.push('');
    const total = r.sessions_evaluated;
    const pct = (n: number): number => total === 0 ? 0 : (n / total) * 100;
    lines.push(`- Sessions evaluated: ${r.sessions_evaluated}`);
    lines.push(`- ${dryRunMessages.rulesUnchanged(r.rules_unchanged, pct(r.rules_unchanged))}`);
    lines.push(`- ${dryRunMessages.outcomesUnchanged(r.outcomes_unchanged, pct(r.outcomes_unchanged))}`);
    lines.push(`- ${dryRunMessages.outcomesChanged(r.outcomes_changed, pct(r.outcomes_changed))}`);
    if (r.writes_not_replayed > 0) lines.push(`- ${dryRunMessages.writesNotReplayed(r.writes_not_replayed)}`);
    lines.push('');

    lines.push(dryRunMessages.breakdownHeading);
    if (r.change_breakdown.length === 0) {
        lines.push('_(none)_');
    } else {
        lines.push('| from | to | count | cause | example trace ids |');
        lines.push('|---|---|---|---|---|');
        for (const c of r.change_breakdown) {
            lines.push(`| ${c.from_outcome} | ${c.to_outcome} | ${c.count} | ${[c.cause, ...c.rules].join('; ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|')} | ${c.example_trace_ids.join(', ')} |`);
        }
    }
    lines.push('');

    lines.push(dryRunMessages.affectedUsersHeading);
    if (r.affected_users.length === 0) {
        lines.push('_(none)_');
    } else {
        lines.push('| user | sessions affected |');
        lines.push('|---|---|');
        for (const u of r.affected_users) {
            lines.push(`| ${u.user_name} | ${u.sessions_affected} |`);
        }
    }
    lines.push('');

    if (r.unknowns.length > 0) {
        const unknownsTotal = r.unknowns.reduce((s, u) => s + u.count, 0);
        lines.push(dryRunMessages.unknownsHeading);
        lines.push(dryRunMessages.unknownsExplain(unknownsTotal));
        lines.push('');
        lines.push('| cause | count | example trace ids |');
        lines.push('|---|---|---|');
        for (const u of r.unknowns) {
            lines.push(`| ${u.cause} | ${u.count} | ${u.example_trace_ids.join(', ')} |`);
        }
        lines.push('');
    }

    lines.push(dryRunMessages.operationalImplicationsHeading);
    lines.push(dryRunMessages.hitlPerMonth(r.operational_implications.estimated_additional_hitl_per_month));
    lines.push(dryRunMessages.requiredRoles(r.operational_implications.required_roles));
    lines.push('');

    // What publishing the proposal would change, cut by the server to what this poller may read.
    lines.push(dryRunMessages.publicationChangesHeading);
    if (r.diff.changes.length === 0 && r.diff.hidden_sections.length === 0) {
        lines.push(dryRunMessages.noReadableChanges);
    } else {
        for (const c of r.diff.changes) {
            const kindMark = c.kind === 'added' ? '+' : c.kind === 'removed' ? '-' : '~';
            lines.push(`- ${kindMark} \`${c.section}\` \`${c.path}\` — ${c.human_summary.en}${c.versioned ? '' : dryRunMessages.outsideTheVersion}`);
        }
        if (r.diff.hidden_sections.length > 0) lines.push(dryRunMessages.hiddenSections(r.diff.hidden_sections));
    }

    printStdout(lines.join('\n'));
}
