// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel auth-llm-service ...` commands.
 *
 * Manages each role's `use` grant on `llm/services/<name>`, with the plane
 * (`runtime` or `contract`) carried as the grant's `scope` qualifier.
 * `set` adds a scope and `unset` removes one; both are idempotent. Each states its intent over the
 * grant as it stands, so a scope another operator set in between is kept (`authorization.edit`).
 */

import { Command } from 'commander';
import { grantQualifiers, type AuthorizationGrant } from '@zarel-ai/sdk';
import { createClient } from '../client';
import { handleCommandError } from '../error-handler';
import { parseOutputFormat } from '../parsers/output-format';
import { printOutput } from '../printers/output';

const VALID_ACTIONS = new Set(['use']);

type Scope = 'contract' | 'runtime';

/** The scopes a grant's `use` holds; one that writes no `scope` is the runtime plane. None for no grant. */
function heldScopes(grant: AuthorizationGrant | null): Set<Scope> {
    const statement = grant?.statements[0];
    return new Set<Scope>(statement === undefined ? [] : grantQualifiers(statement).scope ?? ['runtime']);
}

const useOver = (scopes: ReadonlySet<Scope>): { actions: ['use']; scope: Scope[] } => ({ actions: ['use'], scope: [...scopes].sort() });

export function registerAuthLlmServiceCommands(program: Command): void {
    const cmd = program
        .command('auth-llm-service')
        .description('Manage per-LLM-service authorization policies');

    cmd
        .command('list')
        .description('List policies for an LLM service in a given scope')
        .requiredOption('--scope <scope>', '"runtime" or "contract"')
        .requiredOption('--service <name>', 'LLM service name')
        .option('-f, --format <format>', 'Output format', 'table')
        .action(async (opts: { scope: string; service: string; format: string }) => {
            try {
                if (opts.scope !== 'runtime' && opts.scope !== 'contract') {
                    throw new Error('--scope must be "runtime" or "contract"');
                }
                const format = parseOutputFormat(opts.format);
                const client = createClient();
                // `scope` is a QUALIFIER on the grant, not a separate
                // surface: one on-path, `llm/services/<name>`, addressed per role.
                const onPath = `llm/services/${opts.service}`;
                const { roles } = await client.contract.authorization.listAll();
                const rows = [];
                for (const role of roles) {
                    const grant = role.grants.find((g) => g.on === onPath);
                    if (!grant) continue;
                    for (const statement of grant.statements) {
                        const scopes = grantQualifiers(statement).scope ?? ['runtime'];
                        if (scopes.includes(opts.scope as 'contract' | 'runtime')) {
                            rows.push({ role: role.role, action: 'use', scope: opts.scope });
                        }
                    }
                }
                printOutput(rows, format);
            } catch (err) {
                handleCommandError(err);
            }
        });

    cmd
        .command('set')
        .description('Grant a (role, action) policy on an LLM service')
        .requiredOption('--scope <scope>', '"runtime" or "contract"')
        .requiredOption('--service <name>', 'LLM service name')
        .requiredOption('--role <role>', 'Role granted by the policy')
        .requiredOption('--action <action>', '"use"')
        .action(async (opts: { scope: string; service: string; role: string; action: string }) => {
            try {
                if (opts.scope !== 'runtime' && opts.scope !== 'contract') {
                    throw new Error('--scope must be "runtime" or "contract"');
                }
                if (!VALID_ACTIONS.has(opts.action)) {
                    throw new Error('--action must be "use"');
                }
                const client = createClient();
                // Merge the requested scope into any existing `use` grant so a
                // contract-plane grant never silently drops the runtime one.
                const onPath = `llm/services/${opts.service}`;
                const scope = opts.scope;
                await client.contract.authorization.edit(opts.role, onPath, (current) => {
                    const scopes = heldScopes(current);
                    if (scopes.has(scope)) return null;
                    scopes.add(scope);
                    const statements = [useOver(scopes)];
                    return current === null ? { kind: 'create', grant: { on: onPath, statements } } : { kind: 'patch', statements };
                });
                console.log(`Granted ${opts.role}:${opts.action} on ${opts.scope}/${opts.service}.`);
            } catch (err) {
                handleCommandError(err);
            }
        });

    cmd
        .command('unset')
        .description('Revoke a (role, action) policy on an LLM service')
        .requiredOption('--scope <scope>', '"runtime" or "contract"')
        .requiredOption('--service <name>', 'LLM service name')
        .requiredOption('--role <role>', 'Role whose policy is being revoked')
        .requiredOption('--action <action>', '"use"')
        .action(async (opts: { scope: string; service: string; role: string; action: string }) => {
            try {
                if (opts.scope !== 'runtime' && opts.scope !== 'contract') {
                    throw new Error('--scope must be "runtime" or "contract"');
                }
                if (!VALID_ACTIONS.has(opts.action)) {
                    throw new Error('--action must be "use"');
                }
                const client = createClient();
                // Remove only the requested scope; the grant survives if the
                // other plane still holds it.
                const onPath = `llm/services/${opts.service}`;
                const scope = opts.scope;
                await client.contract.authorization.edit(opts.role, onPath, (current) => {
                    const scopes = heldScopes(current);
                    if (!scopes.delete(scope)) return null;
                    return scopes.size === 0
                        ? { kind: 'delete' }
                        : { kind: 'patch', statements: [useOver(scopes)] };
                });
                console.log(`Revoked ${opts.role}:${opts.action} on ${opts.scope}/${opts.service}.`);
            } catch (err) {
                handleCommandError(err);
            }
        });
}
