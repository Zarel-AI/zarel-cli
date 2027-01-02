// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import { registerStateMachineCommands } from '../src/commands/state-machine';

const mockListEvents = jest.fn().mockResolvedValue({ success: true, data: { count: 0, events: [] } });
const mockReplay = jest.fn().mockResolvedValue({ success: true, data: { total_events: 0, diverged_count: 0, events: [] } });
const mockStateMachine = {
    listEvents: mockListEvents,
    replay: mockReplay,
};

jest.mock('../src/client', () => ({
    createClient: jest.fn(() => ({
        runtime: {
            stateMachine: {
                events: { list: mockListEvents, get: jest.fn() },
                instances: { list: jest.fn(), get: jest.fn() },
                replay: mockReplay,
            },
        },
    })),
}));

jest.mock('../src/printers/output', () => ({
    printOutput: jest.fn(),
}));

describe('state-machine command', () => {
    let errorSpy: jest.SpyInstance;

    beforeEach(() => {
        jest.clearAllMocks();
        process.exitCode = undefined;
        errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
        errorSpy.mockRestore();
        process.exitCode = undefined;
    });

    it('events rejects missing selector', async () => {
        const program = new Command();
        registerStateMachineCommands(program);

        await program.parseAsync(['state-machine', 'events'], { from: 'user' });

        expect(process.exitCode).toBe(2);
        expect(errorSpy).toHaveBeenCalledWith('Error: provide exactly one of --entity or --instance');
    });

    it('events forwards entity filter', async () => {
        const program = new Command();
        registerStateMachineCommands(program);

        await program.parseAsync(['state-machine', 'events', '--entity', 'tickets'], { from: 'user' });

        expect(mockStateMachine.listEvents).toHaveBeenCalledWith(expect.objectContaining({ entity_name: 'tickets' }));
    });

    it('events forwards the record, the dates and the page', async () => {
        const program = new Command();
        registerStateMachineCommands(program);

        await program.parseAsync(
            ['state-machine', 'events', '--entity', 'tickets', '--record', '7', '--field', 'status', '--actor', 'ana', '--from', '2026-12-01T00:00:00Z', '--limit', '20', '--cursor', 'c1'],
            { from: 'user' },
        );

        expect(mockListEvents).toHaveBeenCalledWith({
            entity_name: 'tickets', record_id: 7, field_name: 'status', actor: 'ana', from: '2026-12-01T00:00:00Z', limit: 20, cursor: 'c1',
        });
    });

    it('events reads a bare day as its instants in UTC', async () => {
        const program = new Command();
        registerStateMachineCommands(program);
        await program.parseAsync(['state-machine', 'events', '--entity', 'tickets', '--from', '2026-12-01', '--to', '2026-12-01'], { from: 'user' });
        expect(mockListEvents).toHaveBeenCalledWith({ entity_name: 'tickets', from: '2026-12-01T00:00:00.000Z', to: '2026-12-01T23:59:59.999Z' });
    });

    it('events --all walks every page and prints them as one list', async () => {
        const { printOutput } = jest.requireMock('../src/printers/output') as { printOutput: jest.Mock };
        mockListEvents.mockReturnValueOnce({
            async *[Symbol.asyncIterator]() { yield { id: 'a' }; yield { id: 'b' }; },
        });
        const program = new Command();
        registerStateMachineCommands(program);

        await program.parseAsync(['state-machine', 'events', '--entity', 'tickets', '--all'], { from: 'user' });

        expect(printOutput).toHaveBeenCalledWith({ count: 2, events: [{ id: 'a' }, { id: 'b' }], next_cursor: null }, 'table');
    });

    it('replay forwards instance id + parsed config', async () => {
        const program = new Command();
        registerStateMachineCommands(program);

        const configJson = JSON.stringify({
            field: 'status',
            initial: 'requested',
            transitions: [{ from: 'requested', to: 'approved' }],
        });

        await program.parseAsync(
            ['state-machine', 'replay', '--instance', 'inst-42', '--config', configJson],
            { from: 'user' },
        );

        expect(mockStateMachine.replay).toHaveBeenCalledWith(expect.objectContaining({
            instance_id: 'inst-42',
            new_config: expect.objectContaining({ field: 'status', initial: 'requested' }),
        }));
    });
});
