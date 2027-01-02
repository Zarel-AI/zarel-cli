// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import * as fs from 'node:fs';
import { Command } from 'commander';
import { registerImportCommands } from '../src/commands/imports';

jest.mock('node:fs', () => ({
    readFileSync: jest.fn(),
}));

const mockImports = {
    snapshot: jest.fn().mockResolvedValue({ id: 'j1', state: 'queued' }),
    importPackage: jest.fn().mockResolvedValue({ id: 'j1', state: 'queued' }),
};
const mockJobs = {
    settle: jest.fn().mockResolvedValue({ id: 'j1', state: 'succeeded', result: [] }),
};

jest.mock('../src/client', () => ({
    createClient: jest.fn(() => ({
        runtime: { imports: mockImports, jobs: mockJobs },
    })),
}));

jest.mock('../src/printers/output', () => ({
    printOutput: jest.fn(),
}));

describe('imports command', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('imports a tenant snapshot file', async () => {
        const readFileSyncMock = fs.readFileSync as jest.MockedFunction<typeof fs.readFileSync>;
        readFileSyncMock.mockReturnValue(Buffer.from('{"metadata":{"format_version":"1.0","tenant":"support"},"users":[],"records":{}}'));
        const program = new Command();
        registerImportCommands(program);

        await program.parseAsync(['imports', 'snapshot', 'support.data.json'], { from: 'user' });

        expect(mockImports.snapshot).toHaveBeenCalledWith({
            data: { metadata: { format_version: '1.0', tenant: 'support' }, users: [], records: {} },
            mode: 'clean',
            validation_mode: 'fail-fast',
        });
    });

    it('imports a package as it is, known by its bytes', async () => {
        const packed = Buffer.from([0x1f, 0x8b, 8]);
        (fs.readFileSync as jest.MockedFunction<typeof fs.readFileSync>).mockReturnValue(packed);
        const program = new Command();
        registerImportCommands(program);

        await program.parseAsync(['imports', 'snapshot', 'support.snapshot.tar.gz', '--mode', 'restore'], { from: 'user' });

        expect(mockImports.importPackage).toHaveBeenCalledWith(new Uint8Array(packed), { mode: 'restore', validation_mode: 'fail-fast' });
        expect(mockImports.snapshot).not.toHaveBeenCalled();
    });

    it('a mistyped mode reaches no import: `clean` destroys the keys of every subject it deletes', async () => {
        const exit = jest.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
        const stderr = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        const before = process.exitCode;
        try {
            const program = new Command();
            registerImportCommands(program);
            await program.parseAsync(['imports', 'snapshot', 'support.data.json', '--mode', 'restor'], { from: 'user' });
            expect(mockImports.snapshot).not.toHaveBeenCalled();
        } finally {
            process.exitCode = before;
            exit.mockRestore();
            stderr.mockRestore();
        }
    });

    it('a refused import prints its result and exits non-zero', async () => {
        const readFileSyncMock = fs.readFileSync as jest.MockedFunction<typeof fs.readFileSync>;
        readFileSyncMock.mockReturnValue(Buffer.from('{"metadata":{"format_version":"1.0","tenant":"support"},"users":[],"records":{}}'));
        mockJobs.settle.mockResolvedValueOnce({ id: 'j1', state: 'failed', result: [{ index: 2, status: 'failed', error_code: 'X', error: 'refused' }] });
        const program = new Command();
        registerImportCommands(program);
        const before = process.exitCode;
        try {
            await program.parseAsync(['imports', 'snapshot', 'support.data.json'], { from: 'user' });
            expect(process.exitCode).toBe(1);
        } finally {
            process.exitCode = before;
        }
    });

    it('does not expose a bootstrap subcommand', () => {
        const program = new Command();
        registerImportCommands(program);
        const importsCmd = program.commands.find((c) => c.name() === 'imports');
        expect(importsCmd).toBeDefined();
        const subcommands = importsCmd?.commands.map((c) => c.name()) ?? [];
        expect(subcommands).toContain('snapshot');
        expect(subcommands).not.toContain('bootstrap');
    });
});
