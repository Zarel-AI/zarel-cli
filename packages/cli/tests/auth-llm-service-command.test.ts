// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
//
// `auth-llm-service set` and `unset` keep what another operator wrote between their read and
// their write. The client is the real SDK over a small grant store at `fetch`, because which calls were
// made cannot show whether that operator's scope survived; what the store holds afterwards can.
import { Command } from 'commander';
import { Zarel } from '@zarel-ai/sdk';
import { registerAuthLlmServiceCommands } from '../src/commands/auth-llm-service';

interface Statement { actions: string[]; scope?: string[] }

let held: Statement[] | null;
let version: number;
/** Runs once, after a read is answered: another operator's write landing before this command's. */
let landAfterRead: (() => void) | null;
let writes: string[];

const answer = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const ok = (status: number): Response =>
    answer(status, { success: true, data: { on: 'llm/services/primary', statements: held, version: `v${version}` } });
const refused = (status: number, code: string): Response => answer(status, { error: { type: 'conflict', code, message: code } });

async function serve(_input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const method = init?.method ?? 'GET';
    if (method === 'GET') {
        if (held === null) return refused(404, 'NOT_FOUND');
        const read = ok(200);
        const land = landAfterRead;
        landAfterRead = null;
        land?.();
        return read;
    }
    writes.push(method);
    if (method === 'POST') {
        if (held !== null) return refused(409, 'CONFLICT');
        held = (JSON.parse(init?.body as string) as { statements: Statement[] }).statements;
        version++;
        return ok(201);
    }
    if (held === null) return refused(404, 'NOT_FOUND');
    if (new Headers(init?.headers).get('If-Match') !== `"v${version}"`) return refused(412, 'grant_version_mismatch');
    held = method === 'DELETE' ? null : (JSON.parse(init?.body as string) as { statements: Statement[] }).statements;
    version++;
    return method === 'DELETE' ? answer(200, { success: true, data: { message: 'Grant deleted' } }) : ok(200);
}

jest.mock('../src/client', () => ({ createClient: jest.fn(() => mockClient()) }));
const mockClient = (): Zarel => new Zarel({ tenant: 'acme', contractToken: 'ct', fetch: serve as typeof globalThis.fetch, maxRetries: 0 });

const run = async (verb: 'set' | 'unset', scope: string): Promise<void> => {
    const program = new Command();
    registerAuthLlmServiceCommands(program);
    await program.parseAsync(['auth-llm-service', verb, '--scope', scope, '--service', 'primary', '--role', 'support', '--action', 'use'], { from: 'user' });
};
const another = (scope: string[]): (() => void) => () => { held = [{ actions: ['use'], scope }]; version++; };

describe('auth-llm-service set / unset', () => {
    beforeEach(() => {
        held = null;
        version = 1;
        landAfterRead = null;
        writes = [];
        jest.spyOn(console, 'log').mockImplementation(() => undefined);
        process.exitCode = undefined;
    });
    afterEach(() => {
        jest.restoreAllMocks();
        process.exitCode = undefined;
    });

    it('`set` on no grant creates it', async () => {
        await run('set', 'contract');
        expect(writes).toEqual(['POST']);
        expect(held).toEqual([{ actions: ['use'], scope: ['contract'] }]);
    });

    it('`set` adds to a `use` with no scope, which is the runtime plane', async () => {
        held = [{ actions: ['use'] }];
        await run('set', 'contract');
        expect(held).toEqual([{ actions: ['use'], scope: ['contract', 'runtime'] }]);
    });

    it('`set` already held writes nothing', async () => {
        held = [{ actions: ['use'] }];
        await run('set', 'runtime');
        expect(writes).toEqual([]);
        expect(process.exitCode).toBeUndefined();
    });

    it('`set` keeps what another operator narrowed between its read and its write', async () => {
        // It reads a `use` with no scope, the runtime plane, and wants `contract` too. Another operator narrows
        // the grant to `contract` first, so writing what it read would bring `runtime` back.
        held = [{ actions: ['use'] }];
        landAfterRead = another(['contract']);
        await run('set', 'contract');
        // Its PATCH is refused at the version it read; read again, `contract` is held and nothing is written.
        expect(writes).toEqual(['PATCH']);
        expect(held).toEqual([{ actions: ['use'], scope: ['contract'] }]);
        expect(process.exitCode).toBeUndefined();
    });

    it('`unset` keeps the scope another operator set between its read and its write', async () => {
        held = [{ actions: ['use'], scope: ['contract', 'runtime'] }];
        landAfterRead = another(['contract', 'runtime']);
        await run('unset', 'runtime');
        expect(writes).toEqual(['PATCH', 'PATCH']);
        expect(held).toEqual([{ actions: ['use'], scope: ['contract'] }]);
    });

    it('`unset` of the last scope decides "last" from the grant it wrote against: another operator\'s scope survives', async () => {
        held = [{ actions: ['use'], scope: ['runtime'] }];
        landAfterRead = another(['contract', 'runtime']);
        await run('unset', 'runtime');
        // Decided from the first read, this was a DELETE of the whole grant, taking `contract` with it.
        expect(writes).toEqual(['DELETE', 'PATCH']);
        expect(held).toEqual([{ actions: ['use'], scope: ['contract'] }]);
    });

    it('`unset` of the last scope removes the grant', async () => {
        held = [{ actions: ['use'], scope: ['runtime'] }];
        await run('unset', 'runtime');
        expect(writes).toEqual(['DELETE']);
        expect(held).toBeNull();
    });

    it('`unset` on no grant writes nothing', async () => {
        await run('unset', 'runtime');
        expect(writes).toEqual([]);
    });
});
