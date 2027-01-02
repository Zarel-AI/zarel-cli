// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { adminHostOf, identityHostOf, runtimeBaseUrlOf } from '@zarel-ai/sdk';
import { loadConfig } from './config';

/**
 * The runtime API key (`zrl_sk_…`) a pipeline sets, which the SDK exchanges for a runtime token
 * itself. When set it wins over a stored login for the runtime plane. Environment only: a key is a
 * pipeline's secret, never written to the CLI's files.
 */
export function resolveRuntimeApiKey(): string | undefined {
    return process.env.ZAREL_RUNTIME_API_KEY || undefined;
}

/** The contract API key (`zrl_ck_…`), as `resolveRuntimeApiKey` for the contract plane. */
export function resolveContractApiKey(): string | undefined {
    return process.env.ZAREL_CONTRACT_API_KEY || undefined;
}

/**
 * The platform API key (`zrl_pk_…`) of a client of the tenant API, which the SDK exchanges on its
 * tenant's identity host. The only credential `zarel platform` takes, and as the other keys:
 * environment only, never an argument, never written to the CLI's files.
 */
export function resolvePlatformApiKey(): string | undefined {
    return process.env.ZAREL_PLATFORM_API_KEY || undefined;
}

/**
 * Resolve the tenant name.
 * Priority: ZAREL_TENANT env var → config file → undefined.
 */
export function resolveTenant(): string | undefined {
    return process.env.ZAREL_TENANT ?? loadConfig().tenant;
}

/**
 * Resolve the base URL.
 * Priority: ZAREL_BASE_URL env var → config file → undefined (SDK default).
 */
export function resolveBaseUrl(): string | undefined {
    return process.env.ZAREL_BASE_URL ?? loadConfig().baseUrl;
}

/**
 * Resolve the contract-plane API base URL.
 *
 * Priority:
 *   1. ZAREL_CONTRACT_API_URL env var
 *   2. config file `contractBaseUrl` key
 *   3. auto-derive from the runtime base URL by inserting `.admin.`
 *   4. undefined — SDK throws `ZarelAuthError` at call time
 */
export function resolveContractBaseUrl(): string | undefined {
    const envValue = process.env.ZAREL_CONTRACT_API_URL;
    if (envValue) return envValue;
    const config = loadConfig();
    if (config.contractBaseUrl) return config.contractBaseUrl;

    const runtimeBaseUrl = resolveBaseUrl();
    if (!runtimeBaseUrl) return undefined;
    return deriveAdminHost(runtimeBaseUrl);
}

/**
 * Resolve the tenant API's base URL (`https://platform.<zone>/v1`).
 * Priority: ZAREL_PLATFORM_API_URL env var → config file `platformBaseUrl` key → undefined: the
 * tenant API is the installation's, not a tenant's, so nothing derives it.
 */
export function resolvePlatformBaseUrl(): string | undefined {
    return process.env.ZAREL_PLATFORM_API_URL || loadConfig().platformBaseUrl || undefined;
}

/**
 * Resolve the origin of the identity host a platform API key is exchanged on: its tenant's.
 *
 * Priority:
 *   1. ZAREL_PLATFORM_IDENTITY_ORIGIN env var
 *   2. config file `platformIdentityOrigin` key
 *   3. the configured application's identity provider (`resolveApplication().issuer`)
 *   4. undefined — no application is configured
 */
export function resolvePlatformIdentityOrigin(): string | undefined {
    return process.env.ZAREL_PLATFORM_IDENTITY_ORIGIN || loadConfig().platformIdentityOrigin || resolveApplication().issuer;
}

/**
 * Where the configured application is: both planes' base URLs as the SDK will call them, the
 * resources a signed-in CLI asks its provider tokens for, and that provider — the application's
 * identity provider, `https://{tenant}.id.<zone>`, derived from the runtime host through the SDK's
 * one derivation (`identityHostOf`). `issuer` is `undefined` when the runtime host names no
 * application (`http://localhost:3001/v1`, or no tenant and no base URL configured).
 */
export interface Application {
    readonly runtimeBaseUrl: string;
    readonly contractBaseUrl: string;
    /** The runtime plane's resource: its origin. */
    readonly runtimeResource: string;
    /** The contract plane's resource: the admin host's origin. */
    readonly contractResource: string;
    /** The MCP server's resource, a protected resource of its own on the runtime host. */
    readonly mcpResource: string;
    readonly issuer: string | undefined;
}

export function resolveApplication(): Application {
    const configuredBaseUrl = resolveBaseUrl();
    const tenant = resolveTenant();
    const runtimeBaseUrl = runtimeBaseUrlOf({
        ...(configuredBaseUrl !== undefined ? { runtimeBaseUrl: configuredBaseUrl } : {}),
        ...(tenant !== undefined ? { tenant } : {}),
    });
    const contractBaseUrl = resolveContractBaseUrl() ?? deriveAdminHost(runtimeBaseUrl) ?? runtimeBaseUrl;
    const runtime = new URL(runtimeBaseUrl);
    // Neither a base URL nor an application: the SDK's alias host serves no application's sign-in.
    const identityHost = configuredBaseUrl === undefined && tenant === undefined ? null : identityHostOf(runtime.host);
    return {
        runtimeBaseUrl,
        contractBaseUrl,
        runtimeResource: runtime.origin,
        contractResource: new URL(contractBaseUrl).origin,
        // The URL `runtime.mcp` posts to IS the resource (RFC 8707): `https://{tenant}.<zone>/v1/runtime/mcp`.
        mcpResource: `${runtimeBaseUrl.replace(/\/+$/, '')}/runtime/mcp`,
        issuer: identityHost === null ? undefined : `https://${identityHost}`,
    };
}

/**
 * The same tenant's admin host for a runtime base URL (`{tenant}.<zone>` → `{tenant}.admin.<zone>`).
 * Returns undefined when the URL is unparseable or its host's first label names no tenant.
 *
 * Preserves scheme, port, and path exactly as given — string-based
 * insertion avoids the trailing-slash quirks of `URL.toString()`.
 *
 * Exported for unit-test access; not part of the public CLI surface.
 */
export function deriveAdminHost(baseUrl: string): string | undefined {
    // Match scheme://hostname(:port)?(rest)?  — capture each piece.
    const m = baseUrl.match(/^([a-z][a-z0-9+\-.]*:\/\/)([^/:]+)(.*)$/i);
    if (!m) return undefined;
    const [, scheme, host, rest] = m;
    if (host === undefined || scheme === undefined) return undefined;
    // The same tenant's admin host (`adminHostOf`: a host whose first label names no
    // tenant has none — and no label carrying `_` is a tenant's).
    const adminHost = adminHostOf(host);
    if (adminHost === null) return undefined;
    return `${scheme}${adminHost}${rest ?? ''}`;
}

/**
 * Resolve the locale.
 *
 * Priority:
 *   1. per-command --locale flag
 *   2. ZAREL_LOCALE env var
 *   3. config file `locale` key
 *   4. undefined — server applies its own resolution
 */
export function resolveLocale(flagValue?: string): string | undefined {
    if (flagValue) return flagValue;
    const env = process.env.ZAREL_LOCALE;
    if (env) return env;
    const config = loadConfig();
    return config.locale;
}
