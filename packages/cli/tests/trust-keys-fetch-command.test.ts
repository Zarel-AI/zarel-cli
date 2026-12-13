// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
// `zarel trust-keys fetch <deployment>`: the argument is a host, because it builds both the address
// of what the CLI trusts afterwards and the path that manifest is written to.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Command } from 'commander';
import { deploymentHostOf, registerTrustKeysFetchCommand } from '../src/commands/trust-keys/fetch';

// Node reads the home directory from the real environment, which jest's `process.env` is a copy of.
jest.mock('node:os', () => ({ ...jest.requireActual<typeof os>('node:os'), homedir: jest.fn() }));

const MANIFEST = JSON.stringify({ schema_version: 1, keys: [] });

describe('deploymentHostOf', () => {
    it.each([
        ['acme.example', 'acme.example'],
        ['ACME.example', 'acme.example'],
        ['acme.example:8443', 'acme.example:8443'],
        ['acme.example:443', 'acme.example'],
        ['münchen.example', 'xn--mnchen-3ya.example'],
        ['[::1]:8443', '[::1]:8443'],
        ['127.0.0.1:8443', '127.0.0.1:8443'],
    ])('%s is a host', (given, host) => {
        expect(deploymentHostOf(given)).toBe(host);
    });

    it.each([
        ['another path', 'evil.example/x#'],
        ['a query', 'evil.example/?'],
        ['credentials that hide the host', 'acme.example@evil.example'],
        ['a backslash the parser reads as a slash', 'evil.example\\x'],
        ['a path that climbs out of the trust-keys directory', 'acme.example/../../../x'],
        ['a trailing slash', 'acme.example/'],
        ['a name of only dots', '..'],
        ['a tab the parser would drop', 'acme.\texample'],
        ['nothing', ''],
        ['no parseable host', 'a b'],
    ])('refuses %s', (_name, given) => {
        expect(() => deploymentHostOf(given)).toThrow('is not a deployment host');
    });
});

describe('trust-keys fetch', () => {
    const realFetch = global.fetch;
    let home: string;
    let fetchMock: jest.Mock;

    const run = async (...args: string[]): Promise<void> => {
        const program = new Command();
        program.exitOverride();
        registerTrustKeysFetchCommand(program);
        await program.parseAsync(['fetch', ...args], { from: 'user' });
    };

    beforeEach(() => {
        home = fs.mkdtempSync(path.join(os.tmpdir(), 'trust-keys-'));
        (os.homedir as jest.Mock).mockReturnValue(home);
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
        fetchMock = jest.fn().mockResolvedValue(new Response(MANIFEST, { status: 200 }));
        global.fetch = fetchMock;
    });

    afterEach(() => {
        global.fetch = realFetch;
        process.exitCode = undefined;
        jest.restoreAllMocks();
        fs.rmSync(home, { recursive: true, force: true });
    });

    it('asks the named host, follows no redirect, and writes under the trust-keys directory', async () => {
        await run('acme.example');
        expect(fetchMock).toHaveBeenCalledWith('https://acme.example/.well-known/zarel-trust-keys.json', { redirect: 'manual' });
        expect(fs.readFileSync(path.join(home, '.zarel', 'trust-keys', 'acme.example.json'), 'utf8')).toBe(MANIFEST);
    });

    it('a redirect is a failed answer: nothing is written', async () => {
        fetchMock.mockResolvedValue(new Response(null, { status: 301, headers: { location: 'https://evil.example/' } }));
        await run('acme.example');
        expect(process.exitCode).toBe(1);
        expect(fs.readdirSync(home)).toEqual([]);
    });

    it('fetches nothing and writes nothing for an argument that is not a host', async () => {
        await run('evil.example/../../x');
        expect(fetchMock).not.toHaveBeenCalled();
        expect(process.exitCode).toBe(1);
        expect(fs.readdirSync(home)).toEqual([]);
    });
});
