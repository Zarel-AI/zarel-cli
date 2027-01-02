// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
// `zarel refusals` : what was refused, and the marks.
import { Command } from 'commander';
import { registerRefusalsCommands } from '../src/commands/refusals';
import { printOutput } from '../src/printers/output';

const mockRefusals = {
    list: jest.fn().mockResolvedValue({ groups: [], more: false }),
    cases: jest.fn().mockResolvedValue([]),
    mark: jest.fn().mockResolvedValue({ verdict_id: 'v1', expected: 'should_pass' }),
    unmark: jest.fn().mockResolvedValue(undefined),
};

jest.mock('../src/client', () => ({ createClient: jest.fn(() => ({ runtime: { refusals: mockRefusals } })) }));
jest.mock('../src/printers/output', () => ({ printOutput: jest.fn() }));

async function run(...args: string[]): Promise<void> {
    const program = new Command();
    program.exitOverride();
    registerRefusalsCommands(program);
    await program.parseAsync(['refusals', ...args], { from: 'user' });
}

describe('zarel refusals', () => {
    beforeEach(() => { jest.clearAllMocks(); process.exitCode = undefined; });

    it('list sends the window and prints the groups', async () => {
        await run('list', '--from', '2026-12-01T00:00:00Z', '--format', 'json');
        expect(mockRefusals.list).toHaveBeenCalledWith({ from: '2026-12-01T00:00:00Z' });
        expect(printOutput).toHaveBeenCalledWith({ groups: [], more: false }, 'json');
    });

    it('list reads a bare day as its instants in UTC', async () => {
        await run('list', '--from', '2026-12-01', '--to', '2026-12-02');
        expect(mockRefusals.list).toHaveBeenCalledWith({ from: '2026-12-01T00:00:00.000Z', to: '2026-12-02T23:59:59.999Z' });
    });

    it.each([['should-pass', 'should_pass'], ['rightly-refused', 'rightly_refused']])('mark --expect %s sends %s', async (spelled, sent) => {
        await run('mark', 'v1', '--expect', spelled);
        expect(mockRefusals.mark).toHaveBeenCalledWith('v1', sent);
    });

    it('refuses another expectation without calling the API', async () => {
        const stderr = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        await run('mark', 'v1', '--expect', 'toString');
        expect(mockRefusals.mark).not.toHaveBeenCalled();
        expect(process.exitCode).not.toBe(0);
        stderr.mockRestore();
        process.exitCode = undefined;
    });

    it('cases lists the marks and unmark takes one back', async () => {
        await run('cases');
        await run('unmark', 'v1');
        expect(mockRefusals.cases).toHaveBeenCalledTimes(1);
        expect(mockRefusals.unmark).toHaveBeenCalledWith('v1');
    });
});
