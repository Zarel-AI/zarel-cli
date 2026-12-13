// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel contract spec dry-run <file>` sends the proposal as `publish` would send it: the structural
 * file, its sibling `<base>.i18n.<locale>.yaml` sidecars, what it replaces (`--replaces`) and `--force`. A document that
 * declares hard refusals is publishable only with its sidecars, so a dry-run without them is
 * refused before it replays anything.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Command } from 'commander';
import { registerContractSpecCommands } from '../src/commands/contracts';

const submit = jest.fn().mockResolvedValue({ report_id: 'rep_1', status: 'running' });

jest.mock('../src/client', () => ({
    createClient: jest.fn(() => ({ contract: { spec: { dryRun: { submit } } } })),
}));

jest.mock('../src/printers/stdout', () => ({
    printStdout: jest.fn(),
    printStderr: jest.fn(),
}));

function run(...argv: string[]): Promise<Command> {
    const program = new Command();
    program.exitOverride();
    program.configureOutput({ writeErr: () => {}, writeOut: () => {} });
    registerContractSpecCommands(program);
    return program.parseAsync(argv, { from: 'user' });
}

describe('contract spec dry-run', () => {
    let dir: string;

    beforeEach(() => {
        jest.clearAllMocks();
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zarel-dry-run-'));
        fs.writeFileSync(path.join(dir, 'support.yaml'), 'metadata:\n  name: support\n');
        fs.writeFileSync(path.join(dir, 'support.i18n.en.yaml'), 'roles: {}\n');
    });
    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
        process.exitCode = undefined;
    });

    it('sends the sidecars, --replaces and --force with the structural file', async () => {
        await run('spec', 'dry-run', path.join(dir, 'support.yaml'), '--replaces', 'all', '--force', '--replay-window', '7d');

        expect(submit).toHaveBeenCalledWith(expect.objectContaining({
            proposed_spec: 'metadata:\n  name: support\n',
            semantic_by_locale: { en: 'roles: {}\n' },
            replaces: { kind: 'all' },
            force: true,
        }));
    });

    it('sends the roots a comma list names, and no `mode`', async () => {
        await run('spec', 'dry-run', path.join(dir, 'support.yaml'), '-r', 'entities, roles', '--replay-window', '7d');

        const request = submit.mock.calls[0]?.[0] as Record<string, unknown>;
        expect(request['replaces']).toEqual({ kind: 'only', only: ['entities', 'roles'] });
        expect(request).not.toHaveProperty('mode');
    });

    it('refuses to run without --replaces, and sends nothing', async () => {
        await expect(run('spec', 'dry-run', path.join(dir, 'support.yaml'))).rejects.toMatchObject({ code: 'commander.missingMandatoryOptionValue' });
        expect(submit).not.toHaveBeenCalled();
    });

    it('sends neither sidecars nor force when there are none', async () => {
        fs.rmSync(path.join(dir, 'support.i18n.en.yaml'));
        await run('spec', 'dry-run', path.join(dir, 'support.yaml'), '--replaces', 'entities');

        const request = submit.mock.calls[0]?.[0] as Record<string, unknown>;
        expect(request['replaces']).toEqual({ kind: 'only', only: ['entities'] });
        expect(request).not.toHaveProperty('semantic_by_locale');
        expect(request).not.toHaveProperty('force');
    });
});
