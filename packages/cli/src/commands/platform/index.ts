// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import { registerPlatformResourceLimitsCommands } from './resource-limits';
import { registerPlatformTenantsCommands } from './tenants';

/**
 * `zarel platform ...` — the tenant API (`client.platform.*`), as a client of it: under a platform
 * API key (`ZAREL_PLATFORM_API_KEY`), on the tenants the key's tenant created.
 *
 * It holds what such a key may do and a person needs at a terminal. An operation only the
 * installation's own credential or an operator reaches (the tenant directory, issuing a platform
 * key, replaying a job) has no command here: it would be refused.
 */
export function registerPlatformCommands(program: Command): void {
    const platformGroup = program
        .command('platform')
        .description('Tenant API commands, under a platform API key (tenants, resource limits)');

    registerPlatformTenantsCommands(platformGroup);
    registerPlatformResourceLimitsCommands(platformGroup);
}
