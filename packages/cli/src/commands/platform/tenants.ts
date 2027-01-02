// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import type { OwnerBounds, TenantStatus } from '@zarel-ai/sdk';
import { confirmByTyping } from '../../confirm';
import { parseIntegerOption } from '../../parsers/numeric-options';
import { parseOutputFormat } from '../../parsers/output-format';
import { printOutput } from '../../printers/output';
import { printStdout } from '../../printers/stdout';
import { answering } from './answering';

const FORMAT = ['-f, --format <format>', 'Output format (table, json, yaml)', 'table'] as const;

function parseTenantStatus(value: string): TenantStatus {
    if (value === 'active' || value === 'inactive') return value;
    throw new Error(`Invalid status '${value}' — expected one of: active, inactive.`);
}

/** A provider bound as the wire takes it: the providers named, or none of them for the `--no-…` form. */
const providersOf = (option: string[] | false): string[] => (option === false ? [] : option);

/** The tenant was not deleted because the name typed was not its own. */
class NotConfirmedError extends Error {
    constructor(readonly reason: string) {
        super('The deletion was not confirmed');
        this.name = 'NotConfirmedError';
    }
}

/** `zarel platform tenants ...` — the tenants the key's tenant created (`client.platform.tenants`). */
export function registerPlatformTenantsCommands(platformGroup: Command): void {
    const tenants = platformGroup
        .command('tenants')
        .description('Create a tenant, read and change its state, invite its owner, delete it');

    tenants
        .command('availability <tenant-name>')
        .description('Whether the name can be created. Advisory: `create` stays the authority')
        .option(...FORMAT)
        .action(async (tenantName: string, opts: { format: string }) => {
            await answering(async (platform) => {
                const format = parseOutputFormat(opts.format);
                printOutput(await platform.tenants.availability(tenantName), format);
            });
        });

    tenants
        .command('create <tenant-name>')
        .description('Create a tenant (inactive until its status is set), with the owner and what bounds the owner\'s rights')
        .requiredOption('--owner <user-name>', 'The tenant\'s owner: the user the owner roles are assigned to')
        .option('--llm-provider <provider...>', 'The LLM providers the owner may set a credential for (every provider when absent)')
        .option('--no-llm-provider', 'The owner may set no LLM credential')
        .option('--embedding-provider <provider...>', 'The embedding providers the owner may set a credential for (every provider when absent)')
        .option('--no-embedding-provider', 'The owner may set no embedding credential')
        .option('--webhooks', 'The owner may manage event subscriptions (webhooks)')
        .option(...FORMAT)
        .action(async (tenantName: string, opts: { owner: string; llmProvider?: string[] | false; embeddingProvider?: string[] | false; webhooks?: boolean; format: string }) => {
            await answering(async (platform) => {
                const format = parseOutputFormat(opts.format);
                const ownerBounds: OwnerBounds = {
                    ...(opts.llmProvider !== undefined ? { llm_providers: providersOf(opts.llmProvider) } : {}),
                    ...(opts.embeddingProvider !== undefined ? { embedding_providers: providersOf(opts.embeddingProvider) } : {}),
                    webhooks_enabled: opts.webhooks === true,
                };
                printOutput(await platform.tenants.create({ tenant_name: tenantName, owner_bounds: ownerBounds, owner_user_name: opts.owner }), format);
            });
        });

    tenants
        .command('show <tenant-name>')
        .description('The tenant and its lifecycle state: active, or suspended while its status is inactive. A deleted tenant is not found')
        .option(...FORMAT)
        .action(async (tenantName: string, opts: { format: string }) => {
            await answering(async (platform) => {
                const format = parseOutputFormat(opts.format);
                printOutput(await platform.tenants.get(tenantName), format);
            });
        });

    tenants
        .command('status <tenant-name> <status>')
        .description('Set the tenant\'s status (active | inactive); the answer is the status in force')
        .option(...FORMAT)
        .action(async (tenantName: string, status: string, opts: { format: string }) => {
            await answering(async (platform) => {
                const format = parseOutputFormat(opts.format);
                printOutput(await platform.tenants.setStatus(tenantName, parseTenantStatus(status)), format);
            });
        });

    tenants
        .command('owner-invariant <tenant-name>')
        .description('Whether the tenant\'s owner can still administer it: the owner roles, their grants, and that someone holds them')
        .option(...FORMAT)
        .action(async (tenantName: string, opts: { format: string }) => {
            await answering(async (platform) => {
                const format = parseOutputFormat(opts.format);
                printOutput(await platform.tenants.ownerInvariant(tenantName), format);
            });
        });

    tenants
        .command('owner-invitation <tenant-name>')
        .description('Issue the owner\'s credential code: an invitation, or a reset when the owner already has a password. The code is delivered to the owner, never printed')
        .requiredOption('--owner <owner-name>', 'The tenant\'s owner. Anyone else is refused')
        .option('--ttl-seconds <seconds>', 'Shorten the code\'s lifetime (at least 60; it never lengthens it)')
        .option(...FORMAT)
        .action(async (tenantName: string, opts: { owner: string; ttlSeconds?: string; format: string }) => {
            await answering(async (platform) => {
                const format = parseOutputFormat(opts.format);
                const options = opts.ttlSeconds === undefined ? undefined : { ttlSeconds: parseIntegerOption(opts.ttlSeconds, '--ttl-seconds') };
                printOutput(await platform.tenants.issueOwnerInvitation(tenantName, opts.owner, options), format);
            });
        });

    tenants
        .command('api-calls <tenant-name>')
        .description('What the tenant used of the API calls its limits allow, in the day and the month open now')
        .option(...FORMAT)
        .action(async (tenantName: string, opts: { format: string }) => {
            await answering(async (platform) => {
                const format = parseOutputFormat(opts.format);
                printOutput(await platform.tenants.apiCallUsage(tenantName), format);
            });
        });

    tenants
        .command('evidence-exports <tenant-name>')
        .description('What the tenant exported of the evidence bundles its limit allows, in the month open now')
        .option(...FORMAT)
        .action(async (tenantName: string, opts: { format: string }) => {
            await answering(async (platform) => {
                const format = parseOutputFormat(opts.format);
                printOutput(await platform.tenants.evidenceExportUsage(tenantName), format);
            });
        });

    tenants
        .command('storage <tenant-name>')
        .description('What the tenant\'s records and files weigh, beside what its limit allows')
        .option(...FORMAT)
        .action(async (tenantName: string, opts: { format: string }) => {
            await answering(async (platform) => {
                const format = parseOutputFormat(opts.format);
                printOutput(await platform.tenants.storageUsage(tenantName), format);
            });
        });

    tenants
        .command('delete <tenant-name>')
        .description('Delete a tenant, after you confirm by typing its name at a terminal. It cannot be undone, and the name cannot be created again')
        .action(async (tenantName: string) => {
            await answering(async (platform) => {
                const confirmed = await confirmByTyping(
                    tenantName,
                    `This deletes the tenant '${tenantName}': its credentials stop being accepted, and no tenant can be created under its name again.`,
                );
                if (!confirmed) throw new NotConfirmedError(`The name typed is not '${tenantName}': nothing was deleted.`);
                await platform.tenants.delete(tenantName);
                printStdout(`Tenant '${tenantName}' deleted.`);
            });
        });
}
