// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Zarel, type PlatformApi } from '@zarel-ai/sdk';
import { resolvePlatformApiKey, resolvePlatformBaseUrl, resolvePlatformIdentityOrigin } from './auth';
import { debugInterceptors } from './client';
import { parseCredentialUrl } from './parsers/credential-url';

/** What `zarel platform` needs and was not given, and how to give it: for the terminal. */
export class PlatformNotConfiguredError extends Error {
    constructor(readonly reason: string) {
        super('The tenant API is not configured');
        this.name = 'PlatformNotConfiguredError';
    }
}

/** Where the tenant API is and where its key is exchanged, as configured and validated. */
export interface PlatformEndpoints {
    readonly platformBaseUrl: string;
    readonly platformIdentityOrigin: string;
}

/**
 * The two addresses `zarel platform` talks to. Both are refused unless they are safe to send a
 * credential to (`parseCredentialUrl`), wherever they were set.
 */
export function resolvePlatformEndpoints(): PlatformEndpoints {
    const baseUrl = resolvePlatformBaseUrl();
    if (baseUrl === undefined) {
        throw new PlatformNotConfiguredError(
            'The tenant API\'s base URL is not configured. Run `zarel config set platformBaseUrl https://platform.<zone>/v1` (or set ZAREL_PLATFORM_API_URL).',
        );
    }
    const identityOrigin = resolvePlatformIdentityOrigin();
    if (identityOrigin === undefined) {
        throw new PlatformNotConfiguredError(
            'No identity host is configured to exchange the platform API key on. Run `zarel config set tenant <the tenant that holds the key>`, '
            + 'or `zarel config set platformIdentityOrigin https://<tenant>.id.<zone>` (or set ZAREL_PLATFORM_IDENTITY_ORIGIN).',
        );
    }
    return {
        platformBaseUrl: parseCredentialUrl(baseUrl, 'The tenant API\'s base URL (platformBaseUrl / ZAREL_PLATFORM_API_URL)', 'base-url'),
        platformIdentityOrigin: parseCredentialUrl(identityOrigin, 'The platform key\'s identity origin (platformIdentityOrigin / ZAREL_PLATFORM_IDENTITY_ORIGIN)', 'origin'),
    };
}

/**
 * `client.platform` of the SDK under a platform API key: the tenant API on platform-api's public
 * listener, as any other client of it. The key is read from the environment and handed to the SDK,
 * which exchanges it on its tenant's identity host and renews the token; nothing else is a
 * credential here. Every refusal is raised before any request, and none names the key's value.
 */
export function createPlatformClient(): PlatformApi {
    const platformApiKey = resolvePlatformApiKey();
    if (platformApiKey === undefined) {
        throw new PlatformNotConfiguredError(
            'No platform API key is set. Set ZAREL_PLATFORM_API_KEY in the environment (never as an argument): '
            + 'the installation\'s administrator issues it, to a tenant that creates tenants.',
        );
    }
    const interceptors = debugInterceptors();
    const apiVersion = process.env.ZAREL_API_VERSION;
    return new Zarel({
        ...resolvePlatformEndpoints(),
        platformApiKey,
        ...(interceptors !== undefined ? { interceptors } : {}),
        ...(apiVersion !== undefined && apiVersion !== '' ? { apiVersion } : {}),
    }).platform;
}
