// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import { resolveApplication, resolveContractApiKey, resolvePlatformApiKey, resolveRuntimeApiKey } from '../auth';
import { handleCommandError } from '../error-handler';
import { sessionFor } from '../credentials';
import { displayClaims } from '../oidc';
import { printStdout } from '../printers/stdout';
import { LoginSession } from '../token-providers';
import { noApplicationToSignInTo } from './login';

/**
 * `zarel whoami` — who this machine is signed in as, and to which application: read from the claims
 * of a FRESH access token, so a session the provider no longer honours says so instead of answering
 * from a local file. The claims are for display; the CLI trusts nothing it reads from them.
 */
export function registerWhoamiCommand(program: Command): void {
    program
        .command('whoami')
        .description('Show who you are signed in as, and to which application')
        .action(async () => {
            try {
                const application = resolveApplication();
                if (application.issuer === undefined) throw noApplicationToSignInTo();
                if (resolveRuntimeApiKey() !== undefined) printStdout('The runtime plane uses ZAREL_RUNTIME_API_KEY, which takes precedence over a sign-in.');
                if (resolveContractApiKey() !== undefined) printStdout('The contract plane uses ZAREL_CONTRACT_API_KEY, which takes precedence over a sign-in.');
                if (resolvePlatformApiKey() !== undefined) printStdout('The `zarel platform` commands use ZAREL_PLATFORM_API_KEY: a sign-in is not a credential for them.');
                const login = new LoginSession(application.issuer, application.runtimeResource);
                const claims = displayClaims(await login.accessToken(application.runtimeResource, { fresh: true }));
                // The name the sign-in stored: the token names the person only by a reference (ADR-0153 Amendment 15).
                const person = sessionFor(application.issuer)?.person ?? 'unknown';
                const tenant = typeof claims.tenant_name === 'string' ? claims.tenant_name : application.runtimeResource;
                printStdout(`Signed in to ${tenant} as ${person} (${application.issuer}).`);
            } catch (err) {
                handleCommandError(err);
            }
        });
}
