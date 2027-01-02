// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel platform` under its key, down to the network edge (`globalThis.fetch`) and a temp HOME:
 * where the key and the two addresses come from, and that the key reaches ONE place — the body of
 * its exchange, on its tenant's identity host — and no output, no file and no other request.
 */
import fs from 'node:fs';
import path from 'node:path';
import { APP_ENV, ISSUER, filesUnder, installFetch, json, jwt, run, tempHome, withEnv, type Answer, type Recorded } from './_helpers/fake-provider';

const KEY = 'zrl_pk_marker-0123456789abcdef';
const PLATFORM_BASE = 'https://platform.zarel.test/v1';
const EXCHANGE = `${ISSUER}/auth/api-key`;
const TOKEN = jwt({ token_class: 'platform_client', tenant_name: 'acme' });

/* eslint-disable @typescript-eslint/no-require-imports */
const load = (): {
    platform: typeof import('../src/commands/platform');
    config: typeof import('../src/commands/config');
    whoami: typeof import('../src/commands/whoami');
    client: typeof import('../src/platform-client');
    store: typeof import('../src/config');
} => ({
    platform: require('../src/commands/platform') as typeof import('../src/commands/platform'),
    config: require('../src/commands/config') as typeof import('../src/commands/config'),
    whoami: require('../src/commands/whoami') as typeof import('../src/commands/whoami'),
    client: require('../src/platform-client') as typeof import('../src/platform-client'),
    store: require('../src/config') as typeof import('../src/config'),
});
/* eslint-enable @typescript-eslint/no-require-imports */

const refusal = (status: number, code: string, headers: Record<string, string> = {}): Response =>
    new Response(JSON.stringify({ error: { type: 'refused', code, message: `refused: ${code}` } }), { status, headers: { 'Content-Type': 'application/json', ...headers } });

/** The identity host exchanges the key; the tenant API answers `api`. */
const provider = (api: Answer): Answer => (r) => (r.url === EXCHANGE ? json({ access_token: TOKEN, token_type: 'Bearer', expires_in: 900 }) : api(r));

describe('zarel platform, under its key', () => {
    let home: ReturnType<typeof tempHome>;
    let restoreEnv: () => void;
    /** Everything written, on either stream; `out` is the command's own output alone. */
    let shown: string[];
    let out: string[];
    let stdinTty: PropertyDescriptor | undefined;

    beforeEach(() => {
        restoreEnv = withEnv({ ...APP_ENV, ZAREL_PLATFORM_API_KEY: KEY, ZAREL_PLATFORM_API_URL: PLATFORM_BASE });
        home = tempHome();
        shown = [];
        const keep = (...args: unknown[]): void => { shown.push(args.map(String).join(' ')); };
        out = [];
        jest.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { out.push(args.map(String).join(' ')); keep(...args); });
        jest.spyOn(console, 'error').mockImplementation(keep);
        jest.spyOn(process.stdout, 'write').mockImplementation((chunk) => { shown.push(String(chunk)); return true; });
        jest.spyOn(process.stderr, 'write').mockImplementation((chunk) => { shown.push(String(chunk)); return true; });
        stdinTty = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
        Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
        process.exitCode = undefined;
    });

    afterEach(() => {
        jest.restoreAllMocks();
        if (stdinTty === undefined) delete (process.stdin as { isTTY?: boolean }).isTTY;
        else Object.defineProperty(process.stdin, 'isTTY', stdinTty);
        home.cleanup();
        restoreEnv();
        process.exitCode = undefined;
    });

    const platform = async (...args: string[]): Promise<void> => { await run(load().platform.registerPlatformCommands, ['platform', ...args]); };
    const withKey = (calls: readonly Recorded[]): string[] => calls.filter((c) => JSON.stringify(c).includes(KEY)).map((c) => c.url);

    describe('where the key goes', () => {
        it('is exchanged on its tenant\'s identity host, and the tenant API is sent the token', async () => {
            const fake = installFetch(provider(() => json({ tenant_name: 'acme-shop' }, 201)));
            await platform('tenants', 'create', 'acme-shop', '--owner', 'ana', '--format', 'json');
            expect(fake.calls.map((c) => c.url)).toEqual([EXCHANGE, `${PLATFORM_BASE}/platform/tenants`]);
            expect(fake.calls[0]!.json).toEqual({ api_key: KEY });
            expect(fake.calls[1]!.headers.Authorization).toBe(`Bearer ${TOKEN}`);
            expect(fake.calls[1]!.json).toEqual({ tenant_name: 'acme-shop', owner_bounds: { webhooks_enabled: false }, owner_user_name: 'ana' });
            expect(withKey(fake.calls)).toEqual([EXCHANGE]);
            expect(JSON.parse(out.join('\n'))).toEqual({ tenant_name: 'acme-shop' });
            expect(process.exitCode).toBeUndefined();
        });

        it('carries the API version the environment asks for, as every other plane does', async () => {
            const restore = withEnv({ ZAREL_API_VERSION: '2026-12-01' });
            const fake = installFetch(provider(() => json({ tenant_name: 'acme-shop', available: true })));
            try {
                await platform('tenants', 'availability', 'acme-shop');
            } finally {
                restore();
            }
            expect(fake.calls[1]!.url).toBe(`${PLATFORM_BASE}/platform/tenants/acme-shop/availability`);
            expect(fake.calls[1]!.headers['X-Zarel-Api-Version']).toBe('2026-12-01');
        });

        it.each<[string, Answer, RegExp]>([
            ['a call that succeeds', provider(() => json({ tenant_name: 'acme-shop', status: 'active' })), /acme-shop/],
            ['a key the exchange refuses', (): Response => refusal(401, 'invalid_api_key'), /ZAREL_PLATFORM_API_KEY was refused/],
            ['an exchange that fails', (): Response => refusal(400, 'bad_request'), /api_key_exchange_error|bad_request/],
            ['a token the tenant API refuses', provider(() => refusal(401, 'unauthorized')), /ZAREL_PLATFORM_API_KEY was refused/],
            ['an operation the key is not for', provider(() => refusal(403, 'forbidden')), /\[forbidden\].*status: 403/],
            ['a tenant the key does not reach', provider(() => refusal(404, 'not_found')), /\[not_found\].*status: 404/],
            ['a spent usage limit', provider(() => refusal(429, 'api_call_limit', { 'Retry-After': '3600' })), /\[api_call_limit\].*status: 429/],
            ['a connection that fails', provider(() => { throw new TypeError(`fetch failed for ${TOKEN}`); }), /./],
        ])('is in nothing the CLI prints, with every request traced: %s', async (_name, answer, said) => {
            const restoreDebug = withEnv({ ZAREL_DEBUG: '1' });
            const fake = installFetch(answer);
            try {
                await platform('tenants', 'status', 'acme-shop', 'active');
            } finally {
                restoreDebug();
            }
            const printed = shown.join('\n');
            expect(printed).toMatch(said);
            expect(printed).not.toContain(KEY);
            expect(printed).not.toContain('zrl_pk_');
            expect(withKey(fake.calls).every((url) => url === EXCHANGE)).toBe(true);
            expect(fake.calls.length).toBeGreaterThan(0);
        });

        it('is on no file, and in no listing of the configuration', async () => {
            installFetch(provider(() => json({ tenant_name: 'acme-shop', status: 'active' })));
            const { config, whoami } = load();
            await run(config.registerConfigCommands, ['config', 'set', 'platformBaseUrl', PLATFORM_BASE]);
            await platform('tenants', 'status', 'acme-shop', 'active');
            await run(config.registerConfigCommands, ['config', 'list']);
            await run(whoami.registerWhoamiCommand, ['whoami']);
            expect(filesUnder(home.home)).toEqual(['.zarel/config.json']);
            expect(fs.readFileSync(path.join(home.zarelDir, 'config.json'), 'utf-8')).not.toContain('zrl_pk_');
            expect(shown.join('\n')).toContain('The `zarel platform` commands use ZAREL_PLATFORM_API_KEY');
            expect(shown.join('\n')).not.toContain('zrl_pk_');
        });

        it('is no key of the configuration: storing it is refused, and nothing is written', async () => {
            await run(load().config.registerConfigCommands, ['config', 'set', 'platformApiKey', KEY]);
            expect(process.exitCode).toBe(2);
            expect(shown.join('\n')).not.toContain('zrl_pk_');
            expect(filesUnder(home.home)).toEqual([]);
        });
    });

    describe('a delete with nobody to confirm it', () => {
        it('sends nothing, not even the exchange', async () => {
            const fake = installFetch(provider(() => new Response(null, { status: 204 })));
            await platform('tenants', 'delete', 'acme-shop');
            expect(fake.calls).toEqual([]);
            expect(shown.join('\n')).toContain('this input is not one, so nothing was done');
            expect(process.exitCode).toBe(1);
        });
    });

    describe('what is configured, and what wins', () => {
        it('the environment wins over the config, which wins over the application\'s own identity host', () => {
            const { client, store } = load();
            expect(client.resolvePlatformEndpoints()).toEqual({ platformBaseUrl: PLATFORM_BASE, platformIdentityOrigin: ISSUER });

            store.saveConfig({ platformBaseUrl: 'https://platform.config.test/v1/', platformIdentityOrigin: 'https://holder.id.config.test' });
            expect(client.resolvePlatformEndpoints()).toEqual({ platformBaseUrl: PLATFORM_BASE, platformIdentityOrigin: 'https://holder.id.config.test' });

            const restore = withEnv({ ZAREL_PLATFORM_API_URL: undefined, ZAREL_PLATFORM_IDENTITY_ORIGIN: 'https://holder.id.env.test/' });
            try {
                expect(client.resolvePlatformEndpoints()).toEqual({ platformBaseUrl: 'https://platform.config.test/v1', platformIdentityOrigin: 'https://holder.id.env.test' });
            } finally {
                restore();
            }
        });

        it('the identity host is derived from the tenant when no base URL is set', () => {
            const restore = withEnv({ ZAREL_BASE_URL: undefined, ZAREL_TENANT: 'acme' });
            try {
                expect(load().client.resolvePlatformEndpoints().platformIdentityOrigin).toBe('https://acme.id.zarel.ai');
            } finally {
                restore();
            }
        });

        it.each<[string, Record<string, string | undefined>, RegExp]>([
            ['no key', { ZAREL_PLATFORM_API_KEY: undefined }, /No platform API key is set\. Set ZAREL_PLATFORM_API_KEY/],
            ['an empty key', { ZAREL_PLATFORM_API_KEY: '' }, /No platform API key is set/],
            ['no base URL', { ZAREL_PLATFORM_API_URL: undefined }, /base URL is not configured.*platformBaseUrl.*ZAREL_PLATFORM_API_URL/],
            ['no application to derive the identity host from', { ZAREL_BASE_URL: undefined }, /No identity host is configured.*platformIdentityOrigin/],
            ['a base URL that is not https', { ZAREL_PLATFORM_API_URL: 'http://platform.zarel.test/v1' }, /base URL .* must be an https URL/],
            ['a base URL that is no URL', { ZAREL_PLATFORM_API_URL: 'platform.zarel.test' }, /base URL .* is not a URL/],
            ['a base URL with a query', { ZAREL_PLATFORM_API_URL: `${PLATFORM_BASE}?a=1` }, /no query and no fragment/],
            ['an identity origin that is not https', { ZAREL_PLATFORM_IDENTITY_ORIGIN: 'http://acme.id.zarel.test' }, /identity origin .* must be an https URL/],
            ['an identity origin with a path', { ZAREL_PLATFORM_IDENTITY_ORIGIN: `${ISSUER}/auth` }, /must be an origin/],
            ['credentials in a URL', { ZAREL_PLATFORM_API_URL: 'https://ana:hunter2-marker@platform.zarel.test/v1' }, /carries credentials in the URL/],
        ])('%s refuses before any request, and names what to set', async (_name, env, said) => {
            const restore = withEnv(env);
            const fake = installFetch(() => undefined);
            try {
                await platform('tenants', 'storage', 'acme-shop');
            } finally {
                restore();
            }
            expect(fake.calls).toEqual([]);
            expect(shown.join('\n')).toMatch(said);
            expect(shown.join('\n')).not.toContain('hunter2-marker');
            expect(shown.join('\n')).not.toContain('zrl_pk_');
            expect(process.exitCode).toBe(1);
        });

        it('plain http is taken for this machine alone', () => {
            const restore = withEnv({ ZAREL_PLATFORM_API_URL: 'http://localhost:3003/v1', ZAREL_PLATFORM_IDENTITY_ORIGIN: 'http://127.0.0.1:3007' });
            try {
                expect(load().client.resolvePlatformEndpoints()).toEqual({ platformBaseUrl: 'http://localhost:3003/v1', platformIdentityOrigin: 'http://127.0.0.1:3007' });
            } finally {
                restore();
            }
        });
    });
});
