// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import { registerEntitiesCommands } from '../src/commands/entities';
import { registerRuntimeEntitiesCommands } from '../src/commands/runtime-entities';
import { registerRuntimeJobsCommands } from '../src/commands/runtime-jobs';

const mockEntities = {
    list: jest.fn().mockResolvedValue({ success: true, data: [] }),
    get: jest.fn().mockResolvedValue({ success: true, data: { name: 'tickets' } }),
    create: jest.fn().mockResolvedValue({ success: true, data: { name: 'tasks' } }),
};

// `recompute` is a RUNTIME-plane verb — it rewrites the entity's records.
// The rest of the family authors contract state. Two namespaces, deliberately.
const mockRuntimeEntities = {
    recompute: jest.fn().mockResolvedValue({ id: '7a1f3c2e-0d4b-4c8a-9e6f-2b5d8c1a4e70', state: 'queued' }),
};
const mockRuntimeJobs = {
    get: jest.fn().mockResolvedValue({ id: '7a1f3c2e-0d4b-4c8a-9e6f-2b5d8c1a4e70', state: 'succeeded' }),
};

jest.mock('../src/client', () => ({
    createClient: jest.fn(() => ({
        contract: { entities: mockEntities },
        runtime: { entities: mockRuntimeEntities, jobs: mockRuntimeJobs },
    })),
}));

jest.mock('../src/printers/output', () => ({
    printOutput: jest.fn(),
}));

describe('entities command', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        process.exitCode = undefined;
    });

    afterEach(() => {
        process.exitCode = undefined;
    });

    it('list calls entities.list()', async () => {
        const program = new Command();
        registerEntitiesCommands(program);

        await program.parseAsync(['entities', 'list'], { from: 'user' });

        expect(mockEntities.list).toHaveBeenCalled();
    });

    it('get passes entity name', async () => {
        const program = new Command();
        registerEntitiesCommands(program);

        await program.parseAsync(['entities', 'get', 'tickets'], { from: 'user' });

        expect(mockEntities.get).toHaveBeenCalledWith('tickets');
    });

    it('create passes name and extra data', async () => {
        const program = new Command();
        registerEntitiesCommands(program);

        await program.parseAsync(
            ['entities', 'create', '--name', 'tasks', '--data', '{"description":"Task entity"}'],
            { from: 'user' },
        );

        expect(mockEntities.create).toHaveBeenCalledWith({ name: 'tasks', description: 'Task entity' });
    });

    it('recompute passes entity name — via the RUNTIME namespace', async () => {
        const program = new Command();
        registerRuntimeEntitiesCommands(program);

        await program.parseAsync(['entities', 'recompute', 'orders'], { from: 'user' });

        expect(mockRuntimeEntities.recompute).toHaveBeenCalledWith('orders');
    });

    // A recompute answers its job, which `jobs get` reads again.
    it('jobs get reads the job by its id — via the RUNTIME namespace', async () => {
        const program = new Command();
        registerRuntimeJobsCommands(program);

        await program.parseAsync(['jobs', 'get', '7a1f3c2e-0d4b-4c8a-9e6f-2b5d8c1a4e70'], { from: 'user' });

        expect(mockRuntimeJobs.get).toHaveBeenCalledWith('7a1f3c2e-0d4b-4c8a-9e6f-2b5d8c1a4e70');
    });

    // The contract-plane family must NOT carry the verb: the contract plane has no
    // recompute route, so every call would 404.
    it('the contract-plane entities family does not expose recompute', () => {
        const program = new Command();
        registerEntitiesCommands(program);
        const entities = program.commands.find(c => c.name() === 'entities');
        expect(entities?.commands.map(c => c.name())).not.toContain('recompute');
    });
});
