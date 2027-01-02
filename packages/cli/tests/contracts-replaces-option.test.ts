// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel contract spec apply|diff` take a required `--replaces <all|root,root>` where `--mode` used to be. It is parsed
 * once, into what the SDK sends: the word `all`, or the list of roots. A value naming a root the contract does not have is
 * refused before any request is made, and so is a run that gives none. `--adds` is the same parse, for a fragment.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Command } from 'commander';
import { registerContractSpecCommands } from '../src/commands/contracts';

const publish = jest.fn().mockResolvedValue({ outcome: 'published' });
const diff = jest.fn().mockResolvedValue({ base_hash: null, proposed_hash: 'a'.repeat(64), base: 'b'.repeat(64), changes: [] });

jest.mock('../src/client', () => ({
    createClient: jest.fn(() => ({ contract: { spec: { publish, diff } } })),
}));
jest.mock('../src/printers/stdout', () => ({ printStdout: jest.fn(), printStderr: jest.fn() }));

function run(...argv: string[]): Promise<Command> {
    const program = new Command();
    program.exitOverride();
    program.configureOutput({ writeErr: () => {}, writeOut: () => {} });
    registerContractSpecCommands(program);
    return program.parseAsync(argv, { from: 'user' });
}

describe('contract spec --replaces', () => {
    let dir: string;
    let file: string;
    let errors: jest.SpyInstance;

    beforeEach(() => {
        jest.clearAllMocks();
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zarel-replaces-'));
        file = path.join(dir, 'support.yaml');
        fs.writeFileSync(file, 'metadata:\n  name: support\n');
        errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });
    afterEach(() => {
        errors.mockRestore();
        fs.rmSync(dir, { recursive: true, force: true });
        process.exitCode = undefined;
    });

    it('apply sends `all` as the `all` selector', async () => {
        await run('spec', 'apply', file, '--replaces', 'all');
        expect(publish).toHaveBeenCalledWith(expect.objectContaining({ replaces: { kind: 'all' } }));
        expect(publish.mock.calls[0]?.[0]).not.toHaveProperty('mode');
    });

    it('apply sends a comma list as an `only` selector of trimmed roots', async () => {
        await run('spec', 'apply', file, '-r', 'metadata, entities,roles');
        expect(publish).toHaveBeenCalledWith(expect.objectContaining({ replaces: { kind: 'only', only: ['metadata', 'entities', 'roles'] } }));
    });

    it('diff sends the same parse', async () => {
        await run('spec', 'diff', file, '--replaces', 'flows', '--format', 'json');
        expect(diff).toHaveBeenCalledWith(expect.objectContaining({ replaces: { kind: 'only', only: ['flows'] } }));
    });

    it.each([['apply', publish], ['diff', diff]] as const)('%s sends a fragment as what it adds, replacing nothing', async (verb, sent) => {
        await run('spec', verb, file, '--replaces', 'none', '--adds', 'all', '--format', 'json');
        expect(sent).toHaveBeenCalledWith(expect.objectContaining({ replaces: { kind: 'none' }, adds: { kind: 'all' } }));
    });

    it('sends no `adds` when none is named, and refuses one naming an unknown root', async () => {
        await run('spec', 'apply', file, '--replaces', 'all');
        expect(publish.mock.calls[0]?.[0]).not.toHaveProperty('adds');
        publish.mockClear();
        await run('spec', 'apply', file, '--replaces', 'none', '--adds', 'nonsense');
        expect(publish).not.toHaveBeenCalled();
        expect(process.exitCode).toBe(1);
    });

    it.each(['apply', 'diff'])('%s refuses a run that names no --replaces, and sends nothing', async (verb) => {
        await expect(run('spec', verb, file)).rejects.toMatchObject({ code: 'commander.missingMandatoryOptionValue' });
        expect(publish).not.toHaveBeenCalled();
        expect(diff).not.toHaveBeenCalled();
    });

    it.each([
        ['an unknown root', 'entities,nonsense'],
        ['an empty list', ','],
        ['the retired word', 'upsert'],
    ])('apply refuses %s before any request is made', async (_label, value) => {
        await run('spec', 'apply', file, '--replaces', value);
        expect(publish).not.toHaveBeenCalled();
        expect(process.exitCode).toBe(1);
    });

    it('no longer has a --mode option', async () => {
        await expect(run('spec', 'apply', file, '--replaces', 'all', '--mode', 'upsert')).rejects.toMatchObject({ code: 'commander.unknownOption' });
        expect(publish).not.toHaveBeenCalled();
    });
});
