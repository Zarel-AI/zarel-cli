// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import { resolveApplication } from '../auth';
import { deviceLogin } from '../device-login';
import { handleCommandError } from '../error-handler';
import { printStdout } from '../printers/stdout';

/** The refusal when no application is configured: there is no provider to sign in to. */
export function noApplicationToSignInTo(): Error {
    return new Error(
        'No application is configured to sign in to. Run `zarel config set tenant <application>` (or set ZAREL_BASE_URL) first.',
    );
}

/**
 * `zarel login [--no-browser]` — sign in to the configured application through its identity
 * provider, by device code: the CLI prints an address and a code, the person confirms on the
 * provider's own page, and the CLI keeps only the refresh token.
 */
export function registerLoginCommand(program: Command): void {
    program
        .command('login')
        .description('Sign in to the configured application through its identity provider (device code)')
        .option('--no-browser', 'Print the address to open instead of opening a browser')
        .action(async (opts: { browser: boolean }) => {
            try {
                const application = resolveApplication();
                if (application.issuer === undefined) throw noApplicationToSignInTo();
                const signedIn = await deviceLogin(application.issuer, {
                    runtime: application.runtimeResource,
                    contract: application.contractResource,
                    mcp: application.mcpResource,
                }, { browser: opts.browser });
                printStdout(`Signed in to ${signedIn.application} as ${signedIn.person}.`);
            } catch (err) {
                handleCommandError(err);
            }
        });
}
