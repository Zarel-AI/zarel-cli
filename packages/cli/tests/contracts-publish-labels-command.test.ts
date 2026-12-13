// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel contract spec publish-labels <file>` sends the sidecars beside <file> and nothing structural, over the
 * base it is given, as one SDK call.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Command } from 'commander';
import { registerContractSpecCommands } from '../src/commands/contracts';

const publishSemantics = jest.fn().mockResolvedValue({ outcome: 'published' });

jest.mock('../src/client', () => ({
    createClient: jest.fn(() => ({ contract: { spec: { publishSemantics } } })),
}));
jest.mock('../src/printers/stdout', () => ({ printStdout: jest.fn(), printStderr: jest.fn() }));

const BASE = 'a'.repeat(64);

function run(...argv: string[]): Promise<Command> {
    const program = new Command();
    program.exitOverride();
    program.configureOutput({ writeErr: () => {}, writeOut: () => {} });
    registerContractSpecCommands(program);
    return program.parseAsync(argv, { from: 'user' });
}

describe('contract spec publish-labels', () => {
    let dir: string;
    beforeEach(() => {
        jest.clearAllMocks();
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zarel-labels-'));
        fs.writeFileSync(path.join(dir, 'support.yaml'), 'metadata:\n  name: support\n');
        fs.writeFileSync(path.join(dir, 'support.i18n.en.yaml'), 'roles: {}\n');
        fs.writeFileSync(path.join(dir, 'support.i18n.es.yaml'), 'roles: {}\n# es\n');
    });
    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
        process.exitCode = undefined;
    });

    it('sends every sidecar and no structural file, over the base given', async () => {
        await run('spec', 'publish-labels', path.join(dir, 'support.yaml'), '--expected-base', BASE);
        expect(publishSemantics).toHaveBeenCalledWith({
            files: { semanticByLocale: { en: 'roles: {}\n', es: 'roles: {}\n# es\n' } },
            expected_base: BASE,
        });
    });

    it('sends only the locales asked for', async () => {
        await run('spec', 'publish-labels', path.join(dir, 'support.yaml'), '-e', BASE, '--locale', 'es');
        expect(publishSemantics).toHaveBeenCalledWith({ files: { semanticByLocale: { es: 'roles: {}\n# es\n' } }, expected_base: BASE });
    });

    it('refuses a locale with no sidecar, sending nothing', async () => {
        await run('spec', 'publish-labels', path.join(dir, 'support.yaml'), '-e', BASE, '--locale', 'fr');
        expect([publishSemantics.mock.calls.length, process.exitCode]).toEqual([0, 2]);
    });

    it('requires the base', async () => {
        await expect(run('spec', 'publish-labels', path.join(dir, 'support.yaml'))).rejects.toThrow(/expected-base/);
        expect(publishSemantics).not.toHaveBeenCalled();
    });
});
