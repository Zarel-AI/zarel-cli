// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Zarel } from '@zarel-ai/sdk';
import { thrownTextOf } from '@zarel-ai/sdk';
import type { Interceptors, ZarelOptions } from '@zarel-ai/sdk';
import {
    resolveApplication,
    resolveContractApiKey,
    resolveRuntimeApiKey,
    resolveTenant,
} from './auth';
import { loadConfig } from './config';
import { warnRetiredCredentials } from './retired-credentials';
import { LoginSession, SignInRequiredError } from './token-providers';

/**
 * When `ZAREL_DEBUG` is set, log each HTTP attempt to stderr via the SDK's request
 * interceptors (stdout stays clean for command output). Returns undefined when
 * unset so the client carries no interceptors.
 */
export function debugInterceptors(): Interceptors | undefined {
    if (!process.env.ZAREL_DEBUG) return undefined;
    const write = (line: string): void => { process.stderr.write(`${line}\n`); };
    return {
        onRequest: (ctx): void => write(`→ ${ctx.method} ${ctx.url} (attempt ${ctx.attempt})`),
        onResponse: (ctx): void => write(`← ${ctx.status} ${ctx.url} (attempt ${ctx.attempt})`),
        onError: (ctx): void => write(
            `✗ ${ctx.method} ${ctx.url} (attempt ${ctx.attempt}): ${thrownTextOf(ctx.error)}`,
        ),
    };
}

/**
 * A token provider that refuses: no application is configured whose provider the CLI could ask.
 * Thrown when a request needs the credential, so a command that never calls a plane is unaffected.
 */
function unconfigured(): () => Promise<string> {
    return () => Promise.reject(new SignInRequiredError(
        'No application is configured to sign in to. Run `zarel config set tenant <application>` (or set ZAREL_BASE_URL), then `zarel login`.',
    ));
}

/**
 * Compose the SDK client options from the resolved CLI config + env.
 *
 * Each plane's credential is, in order: that plane's API key from the environment, which the SDK
 * exchanges itself; else a token PROVIDER over the stored login (`zarel login`), which refreshes
 * from the refresh token and holds access tokens in memory only. The MCP server is a resource of
 * its own, so `runtime.mcp` gets a provider for it — an API key's token never reaches it.
 * Nothing is read until a request asks: the providers read the credentials file on first use.
 */
export function buildClientOptions(): ZarelOptions {
    warnRetiredCredentials(loadConfig());
    const tenant = resolveTenant();
    const application = resolveApplication();
    const runtimeApiKey = resolveRuntimeApiKey();
    const contractApiKey = resolveContractApiKey();
    const interceptors = debugInterceptors();
    const apiVersion = process.env.ZAREL_API_VERSION;

    const login = application.issuer === undefined
        ? undefined
        : new LoginSession(application.issuer, application.runtimeResource);
    const provider = (resource: string): (() => Promise<string>) =>
        (login === undefined ? unconfigured() : login.provider(resource));

    return {
        ...(tenant !== undefined ? { tenant } : {}),
        runtimeBaseUrl: application.runtimeBaseUrl,
        contractBaseUrl: application.contractBaseUrl,
        ...(runtimeApiKey !== undefined ? { runtimeApiKey } : { runtimeToken: provider(application.runtimeResource) }),
        ...(contractApiKey !== undefined ? { contractApiKey } : { contractToken: provider(application.contractResource) }),
        mcpToken: provider(application.mcpResource),
        ...(interceptors !== undefined ? { interceptors } : {}),
        ...(apiVersion !== undefined && apiVersion !== '' ? { apiVersion } : {}),
    };
}

export function createClient(): Zarel {
    return new Zarel(buildClientOptions());
}

/**
 * The client a reader uses: the stored credential, or — with `anonymous` — the SDK's anonymous
 * client, which opens the tenant's anonymous session on the runtime host it resolves and renews it.
 */
export function readerClient(anonymous: boolean | undefined): Zarel {
    const options = buildClientOptions();
    if (!anonymous) return new Zarel(options);
    const {
        runtimeToken: _runtimeToken, contractToken: _contractToken,
        runtimeApiKey: _runtimeApiKey, contractApiKey: _contractApiKey, mcpToken: _mcpToken,
        ...rest
    } = options;
    return Zarel.anonymous(rest);
}
