// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel login`, `zarel logout`, `zarel whoami` and the token providers behind every command,
 * against a fake identity provider at the network edge (`globalThis.fetch`) and a real credentials
 * file under a temp HOME.
 */
import fs from 'node:fs';
import { thrownTextOf } from '@zarel-ai/sdk';
import {
    APP_ENV, CONTRACT_RESOURCE, ISSUER, MCP_RESOURCE, RUNTIME_BASE, RUNTIME_RESOURCE,
    filesUnder, installFetch, json, jwt, run, tempHome, withEnv,
    type Answer, type Recorded,
} from './_helpers/fake-provider';

/* eslint-disable @typescript-eslint/no-require-imports */
const load = (): {
    device: typeof import('../src/device-login');
    login: typeof import('../src/commands/login');
    logout: typeof import('../src/commands/logout');
    whoami: typeof import('../src/commands/whoami');
    credentials: typeof import('../src/credentials');
    client: typeof import('../src/client');
} => ({
    device: require('../src/device-login') as typeof import('../src/device-login'),
    login: require('../src/commands/login') as typeof import('../src/commands/login'),
    logout: require('../src/commands/logout') as typeof import('../src/commands/logout'),
    whoami: require('../src/commands/whoami') as typeof import('../src/commands/whoami'),
    credentials: require('../src/credentials') as typeof import('../src/credentials'),
    client: require('../src/client') as typeof import('../src/client'),
});
/* eslint-enable @typescript-eslint/no-require-imports */

const RESOURCES = { runtime: RUNTIME_RESOURCE, contract: CONTRACT_RESOURCE, mcp: MCP_RESOURCE };
const ACCESS = jwt({ user_name: 'person.abcdefghijklmnopqrstuv', tenant_name: 'acme', aud: 'runtime-api' });
const ID_TOKEN = jwt({ preferred_username: 'ana' });
const DEVICE = { device_code: 'dev-1', user_code: 'WDJB-MJHT', verification_uri: `${ISSUER}/device`, verification_uri_complete: `${ISSUER}/device?user_code=WDJB-MJHT`, expires_in: 600, interval: 5 };
const pathOf = (r: Recorded): string => new URL(r.url).pathname;
const modeOf = (p: string): string => (fs.statSync(p).mode & 0o777).toString(8);

/** A provider whose device poll answers `polls` in order, then tokens. */
function deviceProvider(polls: Array<Record<string, string>>): Answer {
    const queue = [...polls];
    return (r) => {
        if (pathOf(r) === '/oidc/device/auth') return json(DEVICE);
        if (pathOf(r) === '/oidc/token' && r.form.grant_type === 'urn:ietf:params:oauth:grant-type:device_code') {
            const next = queue.shift();
            return next === undefined
                ? json({ access_token: ACCESS, id_token: ID_TOKEN, token_type: 'Bearer', expires_in: 3600, refresh_token: 'rt-1' })
                : json(next, 400);
        }
        return undefined;
    };
}

function deps(sleeps: number[], opened: string[] = [], openWorks = true): import('../src/device-login').DeviceLoginDeps {
    let clock = Date.parse('2026-10-15T10:00:00.000Z');
    return {
        tell: () => undefined,
        sleep: (ms): Promise<void> => { sleeps.push(ms); clock += ms; return Promise.resolve(); },
        openBrowser: (url): Promise<boolean> => { opened.push(url); return Promise.resolve(openWorks); },
        now: () => clock,
    };
}

let home: ReturnType<typeof tempHome>;
let restoreEnv: () => void;
let out: string[];
let err: string[];

beforeEach(() => {
    restoreEnv = withEnv(APP_ENV);
    home = tempHome();
    out = [];
    err = [];
    jest.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { out.push(a.map(String).join(' ')); });
    jest.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { err.push(a.map(String).join(' ')); });
    jest.spyOn(process.stderr, 'write').mockImplementation((chunk) => { err.push(String(chunk)); return true; });
    process.exitCode = undefined;
});

afterEach(() => {
    jest.restoreAllMocks();
    home.cleanup();
    restoreEnv();
    process.exitCode = undefined;
});

describe('zarel login — the device authorization grant', () => {
    it('asks for a code for the runtime resource, opens the address, polls, and keeps ONLY the refresh token', async () => {
        const { device } = load();
        const fake = installFetch(deviceProvider([{ error: 'authorization_pending' }]));
        const sleeps: number[] = [];
        const opened: string[] = [];

        const result = await device.deviceLogin(ISSUER, RESOURCES, { browser: true }, deps(sleeps, opened));

        expect(result).toEqual({ person: 'ana', application: 'acme' });
        // The authorization names every resource the CLI may renew into, the resource repeated.
        expect(fake.calls[0]!.url).toBe(`${ISSUER}/oidc/device/auth`);
        expect(fake.calls[0]!.raw.getAll('resource')).toEqual([RUNTIME_RESOURCE, CONTRACT_RESOURCE, MCP_RESOURCE]);
        expect(fake.calls[0]!.raw.get('client_id')).toBe('cli');
        expect(fake.calls[0]!.raw.get('scope')).toBe('openid profile');
        expect(fake.calls.slice(1).map((c) => c.form)).toEqual([
            { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: 'dev-1', client_id: 'cli', resource: RUNTIME_RESOURCE },
            { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: 'dev-1', client_id: 'cli', resource: RUNTIME_RESOURCE },
        ]);
        expect(opened).toEqual([DEVICE.verification_uri_complete]);
        expect(sleeps).toEqual([5000, 5000]);

        const stored = JSON.parse(fs.readFileSync(home.credentialsPath, 'utf-8')) as unknown;
        expect(stored).toEqual({ version: 1, sessions: { [ISSUER]: { refresh_token: 'rt-1', person: 'ana', obtained_at: expect.any(String) } } });
        expect(fs.readFileSync(home.credentialsPath, 'utf-8')).not.toContain(ACCESS);
        expect([modeOf(home.zarelDir), modeOf(home.credentialsPath)]).toEqual(['700', '600']);
        expect(filesUnder(home.home)).toEqual(['.zarel/credentials.json']);
    });

    it('slow_down adds five seconds to every poll after it', async () => {
        const { device } = load();
        installFetch(deviceProvider([{ error: 'slow_down' }, { error: 'authorization_pending' }]));
        const sleeps: number[] = [];
        await device.deviceLogin(ISSUER, RESOURCES, { browser: false }, deps(sleeps));
        expect(sleeps).toEqual([5000, 10000, 10000]);
    });

    it('an expired code stores nothing and says how to start again', async () => {
        const { device } = load();
        installFetch(deviceProvider([{ error: 'authorization_pending' }, { error: 'expired_token' }]));
        await expect(device.deviceLogin(ISSUER, RESOURCES, { browser: false }, deps([]))).rejects.toThrow(/expired.*zarel login/);
        expect(fs.existsSync(home.credentialsPath)).toBe(false);
    });

    it('stops polling at the code\'s own expiry even if the provider keeps saying pending', async () => {
        const { device } = load();
        installFetch(deviceProvider(Array.from({ length: 500 }, () => ({ error: 'authorization_pending' }))));
        const sleeps: number[] = [];
        await expect(device.deviceLogin(ISSUER, RESOURCES, { browser: false }, deps(sleeps))).rejects.toThrow(/expired/);
        expect(sleeps).toHaveLength(600 / 5);
    });

    it('a denial in the browser stores nothing', async () => {
        const { device } = load();
        installFetch(deviceProvider([{ error: 'access_denied' }]));
        await expect(device.deviceLogin(ISSUER, RESOURCES, { browser: false }, deps([]))).rejects.toThrow(/cancelled/);
        expect(fs.existsSync(home.credentialsPath)).toBe(false);
    });

    it('--no-browser opens nothing; a browser that cannot open only prints', async () => {
        const { device } = load();
        installFetch(deviceProvider([]));
        const opened: string[] = [];
        await device.deviceLogin(ISSUER, RESOURCES, { browser: false }, deps([], opened));
        expect(opened).toEqual([]);
        await expect(device.deviceLogin(ISSUER, RESOURCES, { browser: true }, deps([], opened, false))).resolves.toBeDefined();
    });

    it('the command derives the issuer from the runtime host through the SDK and keeps a second application apart', async () => {
        const { login, credentials } = load();
        credentials.storeSession('https://other.id.zarel.test', { refresh_token: 'rt-other', person: 'bo', obtained_at: '2026-10-01T00:00:00.000Z' });
        const fake = installFetch(deviceProvider([]));
        jest.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => { fn(); return 0; }) as unknown as typeof setTimeout);
        await run(login.registerLoginCommand, ['login', '--no-browser']);

        expect(process.exitCode).toBeUndefined();
        expect(fake.calls[0]!.url).toBe(`${ISSUER}/oidc/device/auth`);
        expect(out.join('\n')).toContain('Signed in to acme as ana.');
        expect(Object.keys(credentials.readCredentials().sessions).sort()).toEqual([ISSUER, 'https://other.id.zarel.test']);
    });

    it('with no application configured, refuses before asking anything', async () => {
        restoreEnv();
        restoreEnv = withEnv({ ...APP_ENV, ZAREL_BASE_URL: undefined });
        const { login } = load();
        const fake = installFetch(() => undefined);
        await run(login.registerLoginCommand, ['login']);
        expect(process.exitCode).toBe(1);
        expect(err.join('\n')).toMatch(/No application is configured/);
        expect(fake.calls).toEqual([]);
    });
});

describe('zarel logout', () => {
    it('revokes the refresh token at the provider, then removes it — and only that application\'s', async () => {
        const { logout, credentials } = load();
        credentials.storeSession(ISSUER, { refresh_token: 'rt-1', person: 'ana', obtained_at: '2026-10-15T10:00:00.000Z' });
        credentials.storeSession('https://other.id.zarel.test', { refresh_token: 'rt-other', person: 'bo', obtained_at: '2026-10-15T10:00:00.000Z' });
        const fake = installFetch((r) => (pathOf(r) === '/oidc/token/revocation' ? new Response('', { status: 200 }) : undefined));

        await run(logout.registerLogoutCommand, ['logout']);

        expect(fake.calls).toEqual([expect.objectContaining({
            url: `${ISSUER}/oidc/token/revocation`,
            form: { client_id: 'cli', token: 'rt-1', token_type_hint: 'refresh_token' },
        })]);
        expect(Object.keys(credentials.readCredentials().sessions)).toEqual(['https://other.id.zarel.test']);
        expect(out.join('\n')).toContain(`Signed ana out of ${ISSUER}.`);
    });

    it('--all revokes every stored session', async () => {
        const { logout, credentials } = load();
        credentials.storeSession(ISSUER, { refresh_token: 'rt-1', person: 'ana', obtained_at: 'x' });
        credentials.storeSession('https://other.id.zarel.test', { refresh_token: 'rt-other', person: 'bo', obtained_at: 'x' });
        const fake = installFetch(() => new Response('', { status: 200 }));
        await run(logout.registerLogoutCommand, ['logout', '--all']);
        expect(fake.calls.map((c) => c.form.token).sort()).toEqual(['rt-1', 'rt-other']);
        expect(credentials.readCredentials().sessions).toEqual({});
    });

    it('a revocation that fails keeps the session, so it can still be ended', async () => {
        const { logout, credentials } = load();
        credentials.storeSession(ISSUER, { refresh_token: 'rt-1', person: 'ana', obtained_at: 'x' });
        installFetch(() => json({ error: 'temporarily_unavailable' }, 503));
        await run(logout.registerLogoutCommand, ['logout']);
        expect(process.exitCode).toBe(1);
        expect(credentials.sessionFor(ISSUER)?.refresh_token).toBe('rt-1');
        expect(err.join('\n')).toMatch(/session is kept/);
    });
});

describe('the credentials file', () => {
    it('is refused, with how to fix it, when others can read it', async () => {
        const { credentials, client } = load();
        credentials.storeSession(ISSUER, { refresh_token: 'rt-1', person: 'ana', obtained_at: 'x' });
        fs.chmodSync(home.credentialsPath, 0o644);
        const fake = installFetch(() => undefined);

        expect(() => credentials.readCredentials()).toThrow(expect.objectContaining({ reason: expect.stringMatching(new RegExp(`readable by other users.*chmod 600 ${home.credentialsPath}`)) }));
        await expect(client.createClient().runtime.tools.list()).rejects.toMatchObject({ reason: expect.stringMatching(/readable by other users/) });
        expect(fake.calls).toEqual([]);
    });
});

describe('the token providers', () => {
    /** A provider that rotates: refresh token `rt-n` answers `rt-(n+1)` and an access token naming the resource. */
    function rotatingProvider(refused: Set<string> = new Set()): Answer {
        let n = 1;
        return (r) => {
            if (pathOf(r) !== '/oidc/token') return undefined;
            if (r.form.refresh_token !== `rt-${n}`) return json({ error: 'invalid_grant' }, 400);
            if (refused.has(r.form.resource!)) return json({ error: 'invalid_target' }, 400);
            n += 1;
            return json({ access_token: `at-${n}-for-${r.form.resource}`, token_type: 'Bearer', expires_in: 3600, refresh_token: `rt-${n}` });
        };
    }

    it('refresh for each resource, ONE AT A TIME, writing every rotated refresh token back', async () => {
        const { credentials, client } = load();
        credentials.storeSession(ISSUER, { refresh_token: 'rt-1', person: 'ana', obtained_at: 'x' });
        const fake = installFetch(rotatingProvider());
        const zarel = client.createClient();

        await Promise.all([zarel.runtime.tools.list(), zarel.contract.entities.list(), zarel.runtime.tools.list()]);

        const refreshes = fake.calls.filter((c) => pathOf(c) === '/oidc/token');
        expect(refreshes.map((c) => [c.form.grant_type, c.form.client_id, c.form.refresh_token, c.form.resource])).toEqual([
            ['refresh_token', 'cli', 'rt-1', RUNTIME_RESOURCE],
            ['refresh_token', 'cli', 'rt-2', CONTRACT_RESOURCE],
        ]);
        expect(credentials.sessionFor(ISSUER)?.refresh_token).toBe('rt-3');
        const planeAuth = fake.calls.filter((c) => pathOf(c) !== '/oidc/token').map((c) => c.headers.Authorization);
        expect(planeAuth.sort()).toEqual([
            `Bearer at-2-for-${RUNTIME_RESOURCE}`, `Bearer at-2-for-${RUNTIME_RESOURCE}`, `Bearer at-3-for-${CONTRACT_RESOURCE}`,
        ].sort());
    });

    it('runtime.mcp gets a token for the MCP resource, never the runtime one', async () => {
        const { credentials, client } = load();
        credentials.storeSession(ISSUER, { refresh_token: 'rt-1', person: 'ana', obtained_at: 'x' });
        const fake = installFetch((r) => (pathOf(r) === '/v1/runtime/mcp'
            ? json({ jsonrpc: '2.0', id: 1, result: {} })
            : rotatingProvider()(r)));
        await client.createClient().runtime.mcp.call({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
        expect(fake.calls[0]!.form.resource).toBe(MCP_RESOURCE);
        expect(fake.calls[1]!.headers.Authorization).toBe(`Bearer at-2-for-${MCP_RESOURCE}`);
    });

    it('holds a token in memory until 60 s before it expires, then refreshes', async () => {
        jest.useFakeTimers({ now: new Date('2026-10-15T10:00:00.000Z'), doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
        try {
            const { credentials, client } = load();
            credentials.storeSession(ISSUER, { refresh_token: 'rt-1', person: 'ana', obtained_at: 'x' });
            const fake = installFetch(rotatingProvider());
            const zarel = client.createClient();
            await zarel.runtime.tools.list();
            jest.setSystemTime(new Date('2026-10-15T10:58:59.000Z'));
            await zarel.runtime.tools.list();
            expect(fake.calls.filter((c) => pathOf(c) === '/oidc/token')).toHaveLength(1);
            jest.setSystemTime(new Date('2026-10-15T10:59:01.000Z'));
            await zarel.runtime.tools.list();
            expect(fake.calls.filter((c) => pathOf(c) === '/oidc/token')).toHaveLength(2);
        } finally {
            jest.useRealTimers();
        }
    });

    it('a refused refresh says "sign in again" and falls back to nothing', async () => {
        const { credentials, client } = load();
        credentials.storeSession(ISSUER, { refresh_token: 'rt-revoked', person: 'ana', obtained_at: 'x' });
        const fake = installFetch(rotatingProvider());
        await expect(client.createClient().runtime.tools.list()).rejects.toMatchObject({ reason: expect.stringMatching(/refused by its provider \(invalid_grant\)\. Sign in again with `zarel login`/) });
        expect(fake.calls.map(pathOf)).toEqual(['/oidc/token']);
    });

    it('a person the contract plane does not admit is told they have no access, not to sign in again, and stays signed in', async () => {
        const { credentials, client } = load();
        credentials.storeSession(ISSUER, { refresh_token: 'rt-1', person: 'ana', obtained_at: 'x' });
        installFetch(rotatingProvider(new Set([CONTRACT_RESOURCE])));
        const error = await client.createClient().contract.entities.list().catch((e: unknown) => e);
        expect(thrownTextOf(error)).toMatch(/ana has no access to the configuration of https:\/\/acme\.zarel\.test \(invalid_target\)/);
        expect(thrownTextOf(error)).not.toMatch(/[Ss]ign in again/);
        expect(credentials.sessionFor(ISSUER)?.refresh_token).toBe('rt-1');
    });

    it('not signed in: the command says to run zarel login', async () => {
        const { client } = load();
        installFetch(() => undefined);
        await expect(client.createClient().runtime.tools.list()).rejects.toMatchObject({ reason: expect.stringMatching(/Not signed in to https:\/\/acme\.zarel\.test\. Run `zarel login`/) });
    });
});

describe('an API key wins over a stored login for its plane', () => {
    it('ZAREL_RUNTIME_API_KEY: the runtime plane exchanges the key; the contract plane still uses the login', async () => {
        restoreEnv();
        restoreEnv = withEnv({ ...APP_ENV, ZAREL_RUNTIME_API_KEY: 'zrl_sk_pipeline' });
        const { credentials, client } = load();
        credentials.storeSession(ISSUER, { refresh_token: 'rt-1', person: 'ana', obtained_at: 'x' });
        const fake = installFetch((r) => {
            if (pathOf(r) === '/v1/auth/api-key') return json({ access_token: 'key.jwt', token_type: 'Bearer', expires_in: 900 });
            if (pathOf(r) === '/oidc/token') return json({ access_token: 'login.jwt', token_type: 'Bearer', expires_in: 3600, refresh_token: 'rt-2' });
            return undefined;
        });
        const zarel = client.createClient();
        await zarel.runtime.tools.list();
        await zarel.contract.entities.list();

        expect(fake.calls.map((c) => [pathOf(c), c.headers.Authorization])).toEqual([
            ['/v1/auth/api-key', undefined],
            ['/v1/runtime/tools', 'Bearer key.jwt'],
            ['/oidc/token', undefined],
            ['/v1/contract/entities', 'Bearer login.jwt'],
        ]);
        expect(fake.calls[0]!.json).toEqual({ api_key: 'zrl_sk_pipeline' });
        expect(fake.calls[0]!.url).toBe(`${RUNTIME_BASE}/auth/api-key`);
        expect(fake.calls[2]!.form.resource).toBe(CONTRACT_RESOURCE);
    });

    it('ZAREL_CONTRACT_API_KEY is exchanged on the admin host', async () => {
        restoreEnv();
        restoreEnv = withEnv({ ...APP_ENV, ZAREL_CONTRACT_API_KEY: 'zrl_ck_pipeline' });
        const { client } = load();
        const fake = installFetch((r) => (pathOf(r) === '/v1/auth/api-key' ? json({ access_token: 'ckey.jwt', token_type: 'Bearer', expires_in: 900 }) : undefined));
        await client.createClient().contract.entities.list();
        expect(fake.calls.map((c) => c.url)).toEqual([`${CONTRACT_RESOURCE}/v1/auth/api-key`, `${CONTRACT_RESOURCE}/v1/contract/entities`]);
    });
});

describe('the retired plane tokens', () => {
    it('are not read: a warning names each and what replaces it, once, and no value reaches a request', async () => {
        restoreEnv();
        restoreEnv = withEnv({ ...APP_ENV, ZAREL_RUNTIME_TOKEN: 'eyJ.retired-runtime', ZAREL_CONTRACT_TOKEN: 'eyJ.retired-contract' });
        fs.mkdirSync(home.zarelDir, { recursive: true, mode: 0o700 });
        fs.writeFileSync(`${home.zarelDir}/config.json`, JSON.stringify({ runtimeToken: 'eyJ.retired-config' }), { mode: 0o600 });
        const { client } = load();
        const fake = installFetch(() => undefined);

        const zarel = client.createClient();
        client.createClient();
        await expect(zarel.runtime.tools.list()).rejects.toMatchObject({ reason: expect.stringMatching(/Not signed in/) });

        const warnings = err.join('').split('\n').filter((l) => l.startsWith('warning:'));
        expect(warnings).toEqual([
            'warning: ZAREL_RUNTIME_TOKEN is set and no longer read: use `zarel login`, or ZAREL_RUNTIME_API_KEY in a pipeline.',
            'warning: ZAREL_CONTRACT_TOKEN is set and no longer read: use `zarel login`, or ZAREL_CONTRACT_API_KEY in a pipeline.',
            'warning: runtimeToken in the config is no longer read: use `zarel login`, or ZAREL_RUNTIME_API_KEY in a pipeline. Remove it with `zarel config delete runtimeToken`.',
        ]);
        expect(JSON.stringify(fake.calls)).not.toMatch(/retired/);
    });
});

describe('zarel whoami', () => {
    it('renews the session, and names the person the sign-in stored: the token holds only their reference', async () => {
        const { whoami, credentials } = load();
        credentials.storeSession(ISSUER, { refresh_token: 'rt-1', person: 'ana', obtained_at: 'x' });
        const fake = installFetch((r) => (pathOf(r) === '/oidc/token'
            ? json({ access_token: ACCESS, token_type: 'Bearer', expires_in: 3600, refresh_token: 'rt-2' })
            : undefined));
        await run(whoami.registerWhoamiCommand, ['whoami']);
        expect(fake.calls.map(pathOf)).toEqual(['/oidc/token']);
        expect(out).toEqual([`Signed in to acme as ana (${ISSUER}).`]);
    });

    it('a session the provider refuses is reported, not answered from the file', async () => {
        const { whoami, credentials } = load();
        credentials.storeSession(ISSUER, { refresh_token: 'rt-1', person: 'ana', obtained_at: 'x' });
        installFetch(() => json({ error: 'invalid_grant' }, 400));
        await run(whoami.registerWhoamiCommand, ['whoami']);
        expect(process.exitCode).toBe(1);
        expect(err.join('\n')).toMatch(/Sign in again/);
        expect(out).toEqual([]);
    });
});
