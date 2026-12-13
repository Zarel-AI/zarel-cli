// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel login`: the device authorization grant (RFC 8628) against the application's identity
 * provider. The person confirms in a browser — on the provider's own page, which names the CLI and
 * the application — and the CLI keeps ONLY the refresh token it is issued. The access token that
 * comes with it is read for display (who signed in, to which application) and dropped.
 *
 * Like `zarel verify`, this runs several steps locally by design: a sign-in is a conversation
 * between the CLI and the provider, not one API call.
 */
import { spawn } from 'node:child_process';
import { storeSession } from './credentials';
import {
    ProviderError,
    displayClaims,
    pollDeviceToken,
    requestDeviceAuthorization,
    type DeviceAuthorization,
    type TokenSet,
} from './oidc';

/** RFC 8628 §3.5: the interval when the provider names none, and what `slow_down` adds. */
const DEFAULT_INTERVAL_S = 5;
const SLOW_DOWN_S = 5;

export interface DeviceLoginDeps {
    /** Where the instructions go (stderr, so stdout stays the command's answer). */
    readonly tell: (line: string) => void;
    readonly sleep: (ms: number) => Promise<void>;
    /** Open `url` in the person's browser; a failure only prints. */
    readonly openBrowser: (url: string) => Promise<boolean>;
    readonly now: () => number;
}

export interface DeviceLoginResult {
    readonly person: string;
    readonly application: string;
}

/**
 * Open `url` with the platform's own opener, through `spawn` and no dependency. Resolves `false`
 * when there is none (a headless box) — the person still has the address printed above.
 */
export function openInBrowser(url: string): Promise<boolean> {
    const [command, args] = process.platform === 'darwin'
        ? ['open', [url]]
        : process.platform === 'win32'
            // `start` is a shell builtin; its first quoted argument is a window title.
            ? ['cmd', ['/c', 'start', '""', url]]
            : ['xdg-open', [url]];
    return new Promise((resolve) => {
        try {
            const child = spawn(command, args, { stdio: 'ignore', detached: true });
            child.once('error', () => resolve(false));
            child.once('spawn', () => {
                child.unref();
                resolve(true);
            });
        } catch {
            resolve(false);
        }
    });
}

export const defaultDeviceLoginDeps: DeviceLoginDeps = {
    tell: (line) => { process.stderr.write(`${line}\n`); },
    sleep: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
    openBrowser: openInBrowser,
    now: () => Date.now(),
};

/** Poll until the person confirms, refuses, or the code expires (RFC 8628 §3.4–3.5). */
async function awaitConfirmation(issuer: string, authorization: DeviceAuthorization, resource: string, deps: DeviceLoginDeps): Promise<TokenSet> {
    let intervalS = authorization.interval ?? DEFAULT_INTERVAL_S;
    const deadline = deps.now() + authorization.expires_in * 1000;
    for (;;) {
        await deps.sleep(intervalS * 1000);
        try {
            return await pollDeviceToken(issuer, authorization.device_code, resource);
        } catch (error) {
            if (!(error instanceof ProviderError)) throw error;
            if (error.code === 'authorization_pending') {
                if (deps.now() >= deadline) throw expired();
                continue;
            }
            if (error.code === 'slow_down') {
                intervalS += SLOW_DOWN_S;
                continue;
            }
            if (error.code === 'expired_token') throw expired();
            if (error.code === 'access_denied') {
                throw new Error('The sign-in was cancelled in the browser. Nothing was stored.');
            }
            throw new Error(`The provider refused the sign-in (${error.code}). Nothing was stored.`);
        }
    }
}

function expired(): Error {
    return new Error('The code expired before it was confirmed. Run `zarel login` again to get a new one.');
}

/** The resources a sign-in names: every one the CLI may renew into. The poll asks for the runtime one. */
export interface SignInResources {
    readonly runtime: string;
    readonly contract: string;
    readonly mcp: string;
}

/**
 * Sign the CLI in to `issuer` for the application's three resources and store the refresh token.
 * Answers who signed in and to which application, read from the runtime access token's claims for
 * display only.
 */
export async function deviceLogin(
    issuer: string,
    resources: SignInResources,
    options: { readonly browser: boolean },
    deps: DeviceLoginDeps = defaultDeviceLoginDeps,
): Promise<DeviceLoginResult> {
    const runtimeResource = resources.runtime;
    const authorization = await requestDeviceAuthorization(issuer, [resources.runtime, resources.contract, resources.mcp]);
    const address = authorization.verification_uri_complete ?? authorization.verification_uri;
    deps.tell(`To sign in, open ${address}`);
    deps.tell(`and check that it shows the code ${authorization.user_code}.`);
    if (options.browser && !(await deps.openBrowser(address))) {
        deps.tell('Could not open a browser here: open the address above on any device.');
    }
    deps.tell('Waiting for you to confirm in the browser…');

    const tokens = await awaitConfirmation(issuer, authorization, runtimeResource, deps);
    if (tokens.refresh_token === undefined) {
        throw new Error('The provider signed you in but issued no refresh token, so there is nothing to keep. Nothing was stored.');
    }
    const claims = displayClaims(tokens.access_token);
    // An access token names the person by a reference; the ID token by the name they know themselves by (ADR-0153 Amendment 15).
    const named = tokens.id_token === undefined ? undefined : displayClaims(tokens.id_token).preferred_username;
    const person = typeof named === 'string' ? named : 'unknown';
    const application = typeof claims.tenant_name === 'string' ? claims.tenant_name : runtimeResource;
    storeSession(issuer, { refresh_token: tokens.refresh_token, person, obtained_at: new Date(deps.now()).toISOString() });
    return { person, application };
}
