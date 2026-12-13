// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import { thrownTextOf } from '@zarel-ai/sdk';
import { resolveApplication } from '../auth';
import { readCredentials, removeSession } from '../credentials';
import { handleCommandError } from '../error-handler';
import { revokeRefreshToken } from '../oidc';
import { printError } from '../printers/stderr';
import { printStdout } from '../printers/stdout';
import { noApplicationToSignInTo } from './login';

/**
 * `zarel logout [--all]` — revoke the stored refresh token at its provider, then remove it from the
 * credentials file: the configured application's session, or with `--all` every stored one.
 *
 * REVOKED FIRST, REMOVED SECOND. A session the provider could not be told about stays stored, so
 * the person can run `zarel logout` again — removing it first would leave a live refresh token at
 * the provider and nothing on this machine that could still end it.
 */
export function registerLogoutCommand(program: Command): void {
    program
        .command('logout')
        .description('Sign out: revoke the stored session at the provider and remove it from this machine')
        .option('--all', 'Sign out of every application this machine is signed in to')
        .action(async (opts: { all?: boolean }) => {
            try {
                const { sessions } = readCredentials();
                let issuers: string[];
                if (opts.all === true) {
                    issuers = Object.keys(sessions);
                    if (issuers.length === 0) printStdout('Not signed in to any application.');
                } else {
                    const { issuer } = resolveApplication();
                    if (issuer === undefined) throw noApplicationToSignInTo();
                    issuers = [issuer];
                }
                for (const issuer of issuers) {
                    const session = (Object.prototype.hasOwnProperty.call(sessions, issuer) ? sessions[issuer] : undefined);
                    if (session === undefined) {
                        printStdout(`Not signed in to ${issuer}.`);
                        continue;
                    }
                    try {
                        await revokeRefreshToken(issuer, session.refresh_token);
                    } catch (err) {
                        printError(`Could not sign ${session.person} out of ${issuer} (${thrownTextOf(err)}). The session is kept: run \`zarel logout\` again.`);
                        process.exitCode = 1;
                        continue;
                    }
                    removeSession(issuer);
                    printStdout(`Signed ${session.person} out of ${issuer}.`);
                }
            } catch (err) {
                handleCommandError(err);
            }
        });
}
