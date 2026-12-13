// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import { registerAssistantCommands } from '../src/commands/contract/assistant';

const mockAssistant = {
    createSession: jest.fn().mockResolvedValue({ session_key: 's-1' }),
    ask: jest.fn().mockResolvedValue({ accepted: { session_key: 's-1', turn_number: 2 }, turn: { state: 'answered', content: 'ok', changeset_id: 'cs-1' } }),
    getChangeset: jest.fn().mockResolvedValue({ id: 'cs-1', status: 'pending' }),
    applyChangeset: jest.fn().mockResolvedValue({ applied: true, applied_version: 6 }),
    discardChangeset: jest.fn().mockResolvedValue({ discarded: true }),
    putCheckLabels: jest.fn().mockResolvedValue({ entity: 'withdrawal_requests', check: 'daily_total', labels: {} }),
};

jest.mock('../src/client', () => ({
    createClient: jest.fn(() => ({ contract: { assistant: mockAssistant } })),
}));

jest.mock('../src/printers/output', () => ({
    printOutput: jest.fn(),
}));

function run(...argv: string[]): Promise<Command> {
    const program = new Command();
    program.exitOverride();
    program.configureOutput({ writeErr: () => {}, writeOut: () => {} });
    registerAssistantCommands(program);
    return program.parseAsync(argv, { from: 'user' });
}

describe('contract assistant command', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        process.exitCode = undefined;
    });
    afterEach(() => {
        process.exitCode = undefined;
    });

    it('session create passes the optional llm-service', async () => {
        await run('assistant', 'session', 'create', '--llm-service', 'primary');
        expect(mockAssistant.createSession).toHaveBeenCalledWith({ llm_service: 'primary' });
    });

    it('conversation send passes session_key + message to the SDK\'s wait for the settled turn', async () => {
        await run('assistant', 'conversation', 'send', '--session', 's-1', '--message', 'add a field');
        expect(mockAssistant.ask).toHaveBeenCalledWith({ session_key: 's-1', message: 'add a field' });
    });

    it('conversation send exits 1 when the turn settles failed, and 0 when it is answered', async () => {
        await run('assistant', 'conversation', 'send', '--session', 's-1', '--message', 'add a field');
        expect(process.exitCode).toBeUndefined();
        mockAssistant.ask.mockResolvedValueOnce({ accepted: { session_key: 's-1', turn_number: 2 }, turn: { state: 'failed', failure_code: 'TURN_INTERRUPTED' } });
        await run('assistant', 'conversation', 'send', '--session', 's-1', '--message', 'add a field');
        expect(process.exitCode).toBe(1);
    });

    it('changeset get passes the id', async () => {
        await run('assistant', 'changeset', 'get', 'cs-1');
        expect(mockAssistant.getChangeset).toHaveBeenCalledWith('cs-1');
    });

    it('changeset apply REQUIRES and passes base, and --force', async () => {
        await run('assistant', 'changeset', 'apply', 'cs-1', '--base', 'v5', '--force');
        expect(mockAssistant.applyChangeset).toHaveBeenCalledWith('cs-1', { base: 'v5', force: true });
    });

    it('changeset apply without --base errors (consent over a known base)', async () => {
        await expect(run('assistant', 'changeset', 'apply', 'cs-1')).rejects.toBeTruthy();
        expect(mockAssistant.applyChangeset).not.toHaveBeenCalled();
    });

    // ADR-0150 D7 — the gating flags are retired: commander refuses them as unknown options.
    it('changeset apply refuses the retired --max-changes and --reject-breaking', async () => {
        await expect(run('assistant', 'changeset', 'apply', 'cs-1', '--base', 'v5', '--max-changes', '3')).rejects.toBeTruthy();
        await expect(run('assistant', 'changeset', 'apply', 'cs-1', '--base', 'v5', '--reject-breaking')).rejects.toBeTruthy();
        expect(mockAssistant.applyChangeset).not.toHaveBeenCalled();
    });

    it('changeset label passes both languages\' name and text', async () => {
        await run('assistant', 'changeset', 'label', 'cs-1', 'withdrawal_requests', 'daily_total',
            '--en-label', 'Daily total', '--en-text', 'Not allowed past 500,000 a day.',
            '--es-label', 'Total diario', '--es-text', 'No se permite pasar 500.000 por día.');
        expect(mockAssistant.putCheckLabels).toHaveBeenCalledWith('cs-1', 'withdrawal_requests', 'daily_total', {
            en: { label: 'Daily total', description: 'Not allowed past 500,000 a day.' },
            es: { label: 'Total diario', description: 'No se permite pasar 500.000 por día.' },
        });
    });

    it('changeset label without every language errors, and writes nothing', async () => {
        await expect(run('assistant', 'changeset', 'label', 'cs-1', 'withdrawal_requests', 'daily_total',
            '--en-label', 'Daily total', '--en-text', 'Not allowed.')).rejects.toBeTruthy();
        expect(mockAssistant.putCheckLabels).not.toHaveBeenCalled();
    });

    it('changeset discard passes the id', async () => {
        await run('assistant', 'changeset', 'discard', 'cs-1');
        expect(mockAssistant.discardChangeset).toHaveBeenCalledWith('cs-1');
    });
});
