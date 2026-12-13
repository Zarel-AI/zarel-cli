// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * The CLI as a public OpenID Connect client (`client_id=cli`) of its application's identity
 * provider: the device authorization grant (RFC 8628), refresh, and revocation (RFC 7009).
 *
 * Every call is the SDK's identity client's. The provider's errors are read by their `error` code
 * (RFC 6749 §5.2), never by text. Nothing here logs or returns a token in an error.
 */
import { IdentityClient, IdentityRefusal, type DeviceAuthorization, type TokenSet } from '@zarel-ai/sdk';


/** The public client the provider declares for the CLI. */
export const CLI_CLIENT_ID = 'cli';

export { DEVICE_CODE_GRANT, type DeviceAuthorization, type TokenSet } from '@zarel-ai/sdk';

/** A provider's refusal, by its RFC 6749 `error` code. */
export class ProviderError extends Error {
    /** `code: description`, for the terminal. */
    readonly reason: string;

    constructor(readonly code: string, readonly description: string | undefined, readonly status: number) {
        super('The identity provider refused');
        this.name = 'ProviderError';
        this.reason = description === undefined ? code : `${code}: ${description}`;
    }
}

/**
 * The provider's protocol is `@zarel-ai/sdk`'s identity client; this is the CLI's one door to it.
 * A refusal is re-thrown as the CLI's {@link ProviderError}, which every command already reads by
 * `code`; a provider that could not be reached is the SDK's `IdentityUnreachable`, whose `reason` carries the
 * transport's own code (`ECONNREFUSED`, a certificate error's), read through `thrownTextOf`.
 */
async function asCli<T>(call: (client: IdentityClient) => Promise<T>, issuer: string): Promise<T> {
    try {
        return await call(new IdentityClient({ issuer, clientId: CLI_CLIENT_ID }));
    } catch (e) {
        if (e instanceof IdentityRefusal) throw new ProviderError(e.code, e.description, e.status);
        throw e;
    }
}

/**
 * RFC 8628 §3.1: start a device authorization naming EVERY resource the CLI may later renew into —
 * a refresh can only ask for a resource the authorization named (RFC 8707 §2.2).
 */
export function requestDeviceAuthorization(issuer: string, resources: readonly string[]): Promise<DeviceAuthorization> {
    return asCli((client) => client.requestDeviceAuthorization(resources), issuer);
}

/**
 * RFC 8628 §3.4: one poll of the token endpoint, for the access token of `resource` (one of those
 * the authorization named). Answers the tokens, or throws the provider's refusal —
 * `authorization_pending` and `slow_down` included, which the caller keeps polling on.
 */
export function pollDeviceToken(issuer: string, deviceCode: string, resource: string): Promise<TokenSet> {
    return asCli((client) => client.pollDeviceToken(deviceCode, resource), issuer);
}

/** Renew an access token for `resource` with the stored refresh token (which the provider rotates). */
export function refreshAccessToken(issuer: string, refreshToken: string, resource: string): Promise<TokenSet> {
    return asCli((client) => client.refresh(refreshToken, resource), issuer);
}

/** RFC 7009: revoke the refresh token, and with it the grant it belongs to. */
export function revokeRefreshToken(issuer: string, refreshToken: string): Promise<void> {
    return asCli((client) => client.revoke(refreshToken), issuer);
}

/**
 * The claims of a JWT's payload, for DISPLAY only (who is signed in, to which application). The
 * CLI trusts nothing it reads here: every plane verifies the token itself.
 */
export function displayClaims(jwt: string): Record<string, unknown> {
    const payload = jwt.split('.')[1];
    if (payload === undefined) return {};
    try {
        const parsed: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
        return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : {};
    } catch {
        return {};
    }
}
