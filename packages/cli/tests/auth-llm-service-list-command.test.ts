// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
//
// `auth-llm-service list` reads every role's grants in ONE request, and answers the roles that
// hold a `use` of the service on the asked plane: a bare `use` is the runtime plane, a role the
// contract does not declare (`public`, `owner`) is listed with the rest, and a role with no grant on the
// service is not.
import { Command } from 'commander';
import { Zarel } from '@zarel-ai/sdk';
import { registerAuthLlmServiceCommands } from '../src/commands/auth-llm-service';

const requests: string[] = [];

const everyRole = {
    roles: [
        { role: 'owner', grants: [{ on: 'llm/services/primary', statements: [{ actions: ['use'] }], version: 'v1' }] },
        { role: 'public', grants: [{ on: 'llm/services/primary', statements: [{ actions: ['use'], scope: ['contract'] }], version: 'v2' }] },
        { role: 'support', grants: [{ on: 'llm/services/other', statements: [{ actions: ['use'] }], version: 'v3' }, { on: 'entities', statements: [{ actions: ['read'] }], version: 'v4' }] },
    ],
};

async function serve(input: string | URL | Request): Promise<Response> {
    requests.push(new URL(input as string).pathname);
    return new Response(JSON.stringify({ success: true, data: everyRole }), { status: 200, headers: { 'content-type': 'application/json' } });
}

jest.mock('../src/client', () => ({ createClient: jest.fn(() => new Zarel({ tenant: 'acme', contractToken: 'ct', fetch: serve as typeof globalThis.fetch, maxRetries: 0 })) }));

const list = async (scope: string): Promise<unknown> => {
    const out: string[] = [];
    jest.spyOn(console, 'log').mockImplementation((s: unknown) => { out.push(String(s)); });
    const program = new Command();
    registerAuthLlmServiceCommands(program);
    await program.parseAsync(['auth-llm-service', 'list', '--scope', scope, '--service', 'primary', '--format', 'json'], { from: 'user' });
    return JSON.parse(out.join('\n'));
};

describe('auth-llm-service list', () => {
    beforeEach(() => { requests.length = 0; });
    afterEach(() => { jest.restoreAllMocks(); });

    it('asks once for every role, whatever their number', async () => {
        await list('runtime');
        expect(requests).toEqual(['/v1/contract/authorization']);
    });

    it('lists the roles holding `use` on the plane: a bare `use` is runtime, and a role the contract does not declare counts', async () => {
        expect(await list('runtime')).toEqual([{ role: 'owner', action: 'use', scope: 'runtime' }]);
        expect(await list('contract')).toEqual([{ role: 'public', action: 'use', scope: 'contract' }]);
    });
});
