// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import { PLATFORM_RESOURCE_KINDS, type PlatformResourceKind, type SetResourceLimitRequest } from '@zarel-ai/sdk';
import { parseIntegerOption } from '../../parsers/numeric-options';
import { parseOutputFormat } from '../../parsers/output-format';
import { printOutput } from '../../printers/output';
import { answering } from './answering';

type PeriodSource = NonNullable<SetResourceLimitRequest['period_source']>;
const PERIOD_SOURCES: readonly PeriodSource[] = ['baseline', 'override', 'release'];

function parseResourceKind(value: string): PlatformResourceKind {
    const kind = PLATFORM_RESOURCE_KINDS.find((candidate) => candidate === value);
    if (kind === undefined) throw new Error(`Invalid resource kind '${value}' — expected one of: ${PLATFORM_RESOURCE_KINDS.join(', ')}.`);
    return kind;
}

function parsePeriodSource(value: string): PeriodSource {
    const source = PERIOD_SOURCES.find((candidate) => candidate === value);
    if (source === undefined) throw new Error(`Invalid --period-source '${value}' — expected one of: ${PERIOD_SOURCES.join(', ')}.`);
    return source;
}

/** A limit's value: a non-negative integer, or `none` for the wire's `null` (no limit, or no retention window). */
function parseLimitValue(value: string, optionName: string): number | null {
    return value === 'none' ? null : parseIntegerOption(value, optionName);
}

/** `zarel platform resource-limits ...` — a tenant's limits, by resource kind (`client.platform.resourceLimits`). */
export function registerPlatformResourceLimitsCommands(platformGroup: Command): void {
    const resourceLimits = platformGroup
        .command('resource-limits')
        .description('Set what a tenant may hold or use of a resource');

    resourceLimits
        .command('set <tenant-name> <resource-kind>')
        .description('Set a tenant\'s limit for one resource kind; an option left out is left as it is. The answer is the limit in force')
        .option('--max-count <n>', 'How many: a non-negative integer (0 disables the feature), or `none` for unlimited')
        .option('--retention-days <days>', 'Days a deleted row is kept before it is removed for good, or `none` to keep it indefinitely')
        .option('--period-source <source>', 'On audit_trail only: baseline | override | release (ends the override in force; takes no --retention-days)')
        .option('--subject <llm-service>', 'On an LLM service token limit only, with --model: the tenant\'s LLM service the limit is for')
        .option('--model <model>', 'The model the limit is set for; given with --subject')
        .option('-f, --format <format>', 'Output format (table, json, yaml)', 'table')
        .action(async (
            tenantName: string,
            resourceKind: string,
            opts: { maxCount?: string; retentionDays?: string; periodSource?: string; subject?: string; model?: string; format: string },
        ) => {
            await answering(async (platform) => {
                const format = parseOutputFormat(opts.format);
                const limit: SetResourceLimitRequest = {
                    ...(opts.maxCount !== undefined ? { max_count: parseLimitValue(opts.maxCount, '--max-count') } : {}),
                    ...(opts.retentionDays !== undefined ? { retention_days: parseLimitValue(opts.retentionDays, '--retention-days') } : {}),
                    ...(opts.periodSource !== undefined ? { period_source: parsePeriodSource(opts.periodSource) } : {}),
                    ...(opts.subject !== undefined ? { subject: opts.subject } : {}),
                    ...(opts.model !== undefined ? { model: opts.model } : {}),
                };
                printOutput(await platform.resourceLimits.set(tenantName, parseResourceKind(resourceKind), limit), format);
            });
        });
}
