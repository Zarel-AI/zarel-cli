// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * The CLI holds no long-lived credential but a refresh token in the
 * owner-only credentials file, or an API key from the environment. No access token is written to
 * disk, and no retired token key is read.
 *
 * Two instruments, because each is blind where the other sees:
 *
 *  1. A CENSUS over `src/`: every call that can write a file is in a declared place — the one
 *     owner-only routine (called only by the config and the credentials modules), or a command that
 *     writes the `--output` path a person names with bytes the API answered — and every declared
 *     place still has its site. Every environment read names a variable the CLI declares; the
 *     retired variables are spelled only in `retired-credentials.ts`, which checks their presence.
 *  2. BEHAVIOUR: sign in, run commands on all three resources across a refresh-token rotation, use
 *     an API key, with the retired variables and config key set to markers — then read every file
 *     under HOME and every request. Only `config.json` and `credentials.json` exist, neither holds an
 *     access token or a key, and no marker reached the wire.
 *
 * Each instrument is run against a planted defect below and must go red: a census that cannot see
 * a write it was written to see, or a disk scan that cannot see a token on disk, is a green that
 * means nothing.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
    APP_ENV, CONTRACT_RESOURCE, ISSUER, MCP_RESOURCE, RUNTIME_RESOURCE, filesUnder, installFetch, json, jwt, tempHome, withEnv,
    type Recorded,
} from '../_helpers/fake-provider';

const SRC = path.join(__dirname, '..', '..', 'src');

// ── 1. The census ──────────────────────────────────────────────────────

/** A call that writes a file. */
const WRITE_CALL = /\b(?:writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream|renameSync|copyFileSync|cpSync|symlinkSync|linkSync)\s*\(/g;
/** The one routine the CLI writes its own files with, and the only modules that call it. */
const OWNER_ONLY_ROUTINE = 'owner-only-file.ts';
const ROUTINE_CALLERS: ReadonlySet<string> = new Set(['config.ts', 'credentials.ts']);
/** Commands that write the `--output` path a person names, with bytes the API answered. */
const USER_OUTPUTS: ReadonlySet<string> = new Set([
    'commands/contracts.ts',
    'commands/trace/bundle.ts',
    'commands/audit/checkpoints.ts',
    'commands/audit/evidence.ts',
    'commands/trust-keys/fetch.ts',
]);
/** Every environment variable the CLI reads. A credential among them is an API key, never a token. */
const ALLOWED_ENV: ReadonlySet<string> = new Set([
    'ZAREL_TENANT', 'ZAREL_BASE_URL', 'ZAREL_CONTRACT_API_URL', 'ZAREL_LOCALE', 'ZAREL_DEBUG', 'ZAREL_API_VERSION',
    'ZAREL_RUNTIME_API_KEY', 'ZAREL_CONTRACT_API_KEY', 'ZAREL_BASE_DOMAIN', 'ZAREL_PUBLIC_PROTOCOL',
    'ZAREL_PLATFORM_API_KEY', 'ZAREL_PLATFORM_API_URL', 'ZAREL_PLATFORM_IDENTITY_ORIGIN',
]);
const RETIRED_MODULE = 'retired-credentials.ts';
const RETIRED_ENV = ['ZAREL_RUNTIME_TOKEN', 'ZAREL_CONTRACT_TOKEN'];

const stripComments = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');

function sources(dir = SRC): Map<string, string> {
    const out = new Map<string, string>();
    const walk = (at: string): void => {
        for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
            const full = path.join(at, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith('.ts')) out.set(path.relative(dir, full).split(path.sep).join('/'), stripComments(fs.readFileSync(full, 'utf-8')));
        }
    };
    walk(dir);
    return out;
}

/** Every violation of the census in `files` (relative path → comment-stripped source). */
function census(files: ReadonlyMap<string, string>): string[] {
    const violations: string[] = [];
    const writers = new Set<string>();
    for (const [file, code] of files) {
        if ((code.match(WRITE_CALL) ?? []).length > 0) {
            writers.add(file);
            if (file !== OWNER_ONLY_ROUTINE && !USER_OUTPUTS.has(file)) {
                violations.push(`${file}: writes a file outside the owner-only routine and the declared --output commands`);
            }
        }
        if (file !== OWNER_ONLY_ROUTINE && /\bwriteOwnerOnlyFile\s*\(/.test(code) && !ROUTINE_CALLERS.has(file)) {
            violations.push(`${file}: calls the owner-only routine — only the config and the credentials files are the CLI's own`);
        }
        for (const m of code.matchAll(/process\.env(?:\.([A-Za-z_][A-Za-z0-9_]*)|\[\s*['"]([^'"]+)['"]\s*\]|\b)/g)) {
            const name = m[1] ?? m[2];
            if (name === undefined) {
                if (file !== RETIRED_MODULE) violations.push(`${file}: reads the environment by a computed name`);
            } else if (!ALLOWED_ENV.has(name)) {
                violations.push(`${file}: reads ${name}, which the CLI does not declare`);
            }
        }
        for (const retired of RETIRED_ENV) {
            if (file !== RETIRED_MODULE && code.includes(retired)) violations.push(`${file}: names the retired ${retired}`);
        }
    }
    for (const declared of [OWNER_ONLY_ROUTINE, ...USER_OUTPUTS]) {
        if (!writers.has(declared)) violations.push(`${declared}: declared as a writer and writes nothing — remove the entry, or restore the site`);
    }
    for (const caller of ROUTINE_CALLERS) {
        if (!/\bwriteOwnerOnlyFile\s*\(/.test(files.get(caller) ?? '')) violations.push(`${caller}: declared as the routine's caller and calls it no more`);
    }
    return violations;
}

describe('QI-003 — the census over src/', () => {
    const real = sources();

    it('reads the tree it claims to (non-vacuity)', () => {
        expect(real.size).toBeGreaterThan(40);
        expect(real.has(OWNER_ONLY_ROUTINE)).toBe(true);
        expect(real.has(RETIRED_MODULE)).toBe(true);
    });

    it('holds: writes only through the declared places, reads only declared variables, the retired ones nowhere else', () => {
        expect(census(real)).toEqual([]);
    });

    describe('controls — each planted defect is seen', () => {
        const planted = (file: string, code: string): Map<string, string> => new Map(real).set(file, `${real.get(file) ?? ''}\n${code}`);

        it.each([
            ['an access token cached to a file', 'token-providers.ts', 'fs.writeFileSync(cachePath, tokens.access_token);', /token-providers\.ts: writes a file outside/],
            ['a second caller of the owner-only routine', 'token-providers.ts', 'writeOwnerOnlyFile(dir, file, token);', /token-providers\.ts: calls the owner-only routine/],
            ['a retired token read as a fallback', 'auth.ts', 'const t = process.env.ZAREL_RUNTIME_TOKEN;', /auth\.ts: reads ZAREL_RUNTIME_TOKEN/],
            ['a retired token read by bracket', 'client.ts', 'const t = process.env[\'ZAREL_CONTRACT_TOKEN\'];', /client\.ts: reads ZAREL_CONTRACT_TOKEN/],
            ['an environment read by a computed name', 'client.ts', 'const t = process.env[name];', /client\.ts: reads the environment by a computed name/],
        ])('%s', (_name, file, code, expected) => {
            expect(census(planted(file, code)).join('\n')).toMatch(expected);
        });

        it('a declared writer that lost its site', () => {
            const withoutRoutine = new Map(real).set(OWNER_ONLY_ROUTINE, 'export const nothing = 1;');
            expect(census(withoutRoutine).join('\n')).toMatch(/owner-only-file\.ts: declared as a writer and writes nothing/);
        });

        it('a comment naming a retired variable is not a read', () => {
            expect(census(planted('auth.ts', stripComments('// ZAREL_RUNTIME_TOKEN was retired')))).toEqual([]);
        });
    });
});

// ── 2. The behaviour ───────────────────────────────────────────────────

/** Every file under `home` holding any of `secrets`, as `file: secret`. */
function secretsOnDisk(home: string, secrets: readonly string[]): string[] {
    return filesUnder(home).flatMap((file) => {
        const text = fs.readFileSync(path.join(home, file), 'utf-8');
        return secrets.filter((s) => text.includes(s)).map((s) => `${file}: ${s}`);
    });
}

const OWN_FILES = ['.zarel/config.json', '.zarel/credentials.json'];

describe('QI-003 — what reaches the disk and the wire', () => {
    let home: ReturnType<typeof tempHome>;
    let restoreEnv: () => void;

    beforeEach(() => {
        restoreEnv = withEnv({
            ...APP_ENV,
            ZAREL_RUNTIME_TOKEN: 'retired-marker-env-runtime',
            ZAREL_CONTRACT_TOKEN: 'retired-marker-env-contract',
        });
        home = tempHome();
        jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
        jest.spyOn(console, 'log').mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
        home.cleanup();
        restoreEnv();
    });

    it('signed in, three resources, a rotation and an API key: only the two files, holding no access token or key', async () => {
        fs.mkdirSync(home.zarelDir, { recursive: true, mode: 0o700 });
        fs.writeFileSync(path.join(home.zarelDir, 'config.json'), JSON.stringify({
            runtimeToken: 'retired-marker-config-runtime',
            contractToken: 'retired-marker-config-contract',
        }), { mode: 0o600 });

        const issuedAccess: string[] = [];
        let refresh = 0;
        const fake = installFetch((r: Recorded) => {
            const p = new URL(r.url).pathname;
            const access = (): string => {
                const token = jwt({ user_name: 'ana', tenant_name: 'acme', n: issuedAccess.length, resource: r.form.resource });
                issuedAccess.push(token);
                return token;
            };
            if (p === '/oidc/device/auth') return json({ device_code: 'd', user_code: 'U', verification_uri: `${ISSUER}/device`, expires_in: 600, interval: 1 });
            if (p === '/oidc/token') {
                refresh += 1;
                return json({ access_token: access(), token_type: 'Bearer', expires_in: 3600, refresh_token: `rt-${refresh}` });
            }
            if (p === '/v1/auth/api-key') return json({ access_token: access(), token_type: 'Bearer', expires_in: 900 });
            if (p === '/v1/runtime/mcp') return json({ jsonrpc: '2.0', id: 1, result: {} });
            return undefined;
        });

        /* eslint-disable @typescript-eslint/no-require-imports */
        const { deviceLogin } = require('../../src/device-login') as typeof import('../../src/device-login');
        const { createClient } = require('../../src/client') as typeof import('../../src/client');
        /* eslint-enable @typescript-eslint/no-require-imports */

        await deviceLogin(ISSUER, { runtime: RUNTIME_RESOURCE, contract: CONTRACT_RESOURCE, mcp: MCP_RESOURCE }, { browser: false }, {
            tell: () => undefined, sleep: () => Promise.resolve(), openBrowser: () => Promise.resolve(false), now: () => 0,
        });
        const zarel = createClient();
        await zarel.runtime.tools.list();
        await zarel.contract.entities.list();
        await zarel.runtime.mcp.call({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

        const restoreKey = withEnv({ ZAREL_RUNTIME_API_KEY: 'zrl_sk_marker-key' });
        try {
            await createClient().runtime.tools.list();
        } finally {
            restoreKey();
        }

        expect(issuedAccess.length).toBeGreaterThanOrEqual(5);
        expect(filesUnder(home.home).filter((f) => !OWN_FILES.includes(f))).toEqual([]);
        expect(secretsOnDisk(home.home, [...issuedAccess, 'zrl_sk_marker-key'])).toEqual([]);
        // The credentials file holds the LATEST refresh token, and that is all it holds.
        const stored = JSON.parse(fs.readFileSync(home.credentialsPath, 'utf-8')) as { sessions: Record<string, Record<string, string>> };
        expect(Object.keys(stored.sessions[ISSUER]!).sort()).toEqual(['obtained_at', 'person', 'refresh_token']);
        expect(stored.sessions[ISSUER]!.refresh_token).toBe(`rt-${refresh}`);
        // No value set under a retired name reached any request.
        expect(JSON.stringify(fake.calls)).not.toContain('retired-marker');
    });

    describe('controls — the disk scan sees what it is there to see', () => {
        it('an access token written into the credentials file is found', () => {
            fs.mkdirSync(home.zarelDir, { recursive: true });
            fs.writeFileSync(home.credentialsPath, JSON.stringify({ version: 1, sessions: { [ISSUER]: { refresh_token: 'rt', access_token: 'at-marker' } } }));
            expect(secretsOnDisk(home.home, ['at-marker'])).toEqual(['.zarel/credentials.json: at-marker']);
        });

        it('a token cache beside the two files is found', () => {
            fs.mkdirSync(path.join(home.zarelDir, 'cache'), { recursive: true });
            fs.writeFileSync(path.join(home.zarelDir, 'cache', 'acme.json'), 'at-marker');
            expect(filesUnder(home.home).filter((f) => !OWN_FILES.includes(f))).toEqual(['.zarel/cache/acme.json']);
        });
    });
});
