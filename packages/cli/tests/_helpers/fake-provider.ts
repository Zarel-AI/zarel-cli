// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * A fake identity provider and planes behind `globalThis.fetch`, and a CLI loaded against a temp
 * HOME — so the credentials file is written with its real modes by the real routine.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ISSUER = 'https://acme.id.zarel.test';
export const RUNTIME_BASE = 'https://acme.zarel.test/v1';
export const RUNTIME_RESOURCE = 'https://acme.zarel.test';
export const CONTRACT_RESOURCE = 'https://acme.admin.zarel.test';
export const MCP_RESOURCE = 'https://acme.zarel.test/v1/runtime/mcp';

/** A JWT-shaped string whose payload carries `claims` (unsigned: the CLI only displays them). */
export function jwt(claims: Record<string, unknown>): string {
    const part = (v: unknown): string => Buffer.from(JSON.stringify(v)).toString('base64url');
    return `${part({ alg: 'EdDSA' })}.${part(claims)}.sig`;
}

export interface Recorded {
    readonly url: string;
    readonly form: Record<string, string>;
    /** The form as sent, for a field that repeats (`resource`). */
    readonly raw: URLSearchParams;
    readonly json: unknown;
    readonly headers: Record<string, string>;
}

const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export type Answer = (request: Recorded) => Response | undefined;

/**
 * Install the fake: every request is recorded; `answer` decides the reply, falling back to an empty
 * `{success,data:[]}` envelope for a plane call.
 */
export function installFetch(answer: Answer): { calls: Recorded[]; restore: () => void } {
    const calls: Recorded[] = [];
    const spy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const body = typeof init?.body === 'string' ? init.body : '';
        const headers = (init?.headers ?? {}) as Record<string, string>;
        const isForm = (headers['Content-Type'] ?? '').includes('x-www-form-urlencoded');
        const recorded: Recorded = {
            url,
            form: isForm ? Object.fromEntries(new URLSearchParams(body)) : {},
            raw: new URLSearchParams(isForm ? body : ''),
            json: !isForm && body !== '' ? JSON.parse(body) as unknown : undefined,
            headers,
        };
        calls.push(recorded);
        return answer(recorded) ?? json({ success: true, data: [] });
    });
    return { calls, restore: () => spy.mockRestore() };
}

export { json };

/** A temp HOME, with `os.homedir` pointed at it BEFORE the CLI modules load. */
export function tempHome(): { home: string; zarelDir: string; credentialsPath: string; cleanup: () => void } {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'zarel-cli-login-'));
    jest.resetModules();
    jest.spyOn(os, 'homedir').mockReturnValue(home);
    const zarelDir = path.join(home, '.zarel');
    return { home, zarelDir, credentialsPath: path.join(zarelDir, 'credentials.json'), cleanup: () => fs.rmSync(home, { recursive: true, force: true }) };
}

/** Every file under `dir`, relative, recursively. */
export function filesUnder(dir: string): string[] {
    if (!fs.existsSync(dir)) return [];
    const walk = (at: string): string[] => fs.readdirSync(at, { withFileTypes: true }).flatMap((d) => {
        const full = path.join(at, d.name);
        return d.isDirectory() ? walk(full) : [path.relative(dir, full)];
    });
    return walk(dir).sort();
}

/** Run a command through a fresh commander program with the given registrar. */
export async function run(register: (program: import('commander').Command) => void, args: string[]): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Command } = require('commander') as typeof import('commander');
    const program = new Command();
    program.exitOverride();
    register(program);
    await program.parseAsync(args, { from: 'user' });
}

/** The env the tests set, saved and restored. */
export function withEnv(values: Record<string, string | undefined>): () => void {
    const saved: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(values)) {
        saved[k] = process.env[k];
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
    return () => {
        for (const [k, v] of Object.entries(saved)) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
    };
}

/** The CLI-related env, cleared, with the application pointed at the fake. */
export const APP_ENV: Record<string, string | undefined> = {
    ZAREL_TENANT: undefined,
    ZAREL_BASE_URL: RUNTIME_BASE,
    ZAREL_CONTRACT_API_URL: undefined,
    ZAREL_RUNTIME_API_KEY: undefined,
    ZAREL_CONTRACT_API_KEY: undefined,
    ZAREL_PLATFORM_API_KEY: undefined,
    ZAREL_PLATFORM_API_URL: undefined,
    ZAREL_PLATFORM_IDENTITY_ORIGIN: undefined,
    ZAREL_RUNTIME_TOKEN: undefined,
    ZAREL_CONTRACT_TOKEN: undefined,
    ZAREL_DEBUG: undefined,
};
