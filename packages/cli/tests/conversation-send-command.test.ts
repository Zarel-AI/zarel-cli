// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
// `conversation send` asks the SDK for the turn's reply once it settled, prints it flat, and
// exits 1 for a turn that settled `failed`, as it did when the refusal was a status.
import { Command } from 'commander';
import { registerConversationCommands } from '../src/commands/conversation';
import { printOutput } from '../src/printers/output';

const ask = jest.fn();

jest.mock('../src/client', () => ({
    createClient: jest.fn(() => ({ runtime: { conversation: { ask } } })),
}));

jest.mock('../src/printers/output', () => ({
    printOutput: jest.fn(),
}));

const ACCEPTED = { session_key: 'sk', conversation_turn_seq: 3, turn_number: 4, state: 'pending', trace_id: 'trc' };

async function send(): Promise<void> {
    const program = new Command();
    registerConversationCommands(program);
    await program.parseAsync(['conversation', 'send', 'hi', '--session-key', 'sk', '--format', 'json'], { from: 'user' });
}

describe('conversation send', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        process.exitCode = undefined;
    });
    afterAll(() => {
        process.exitCode = undefined;
    });

    it('prints a settled turn flat, with the challenge its session holds, and exits 0', async () => {
        ask.mockResolvedValue({
            accepted: ACCEPTED,
            turn: { turn_number: 4, role: 'assistant', state: 'answered', content: 'Done.', created_at: 'x', pending_confirmation: { id: 'c1', scope: 'action', code: 'K7' } },
        });
        await send();
        expect(ask).toHaveBeenCalledWith({ message: 'hi', session_key: 'sk' });
        expect(printOutput).toHaveBeenCalledWith({
            success: true, state: 'answered', message: 'Done.', conversation_turn_seq: 3, trace_id: 'trc', pending_confirmation: { id: 'c1', scope: 'action', code: 'K7' },
        }, 'json');
        expect(process.exitCode).toBeUndefined();
    });

    it('exits 1 for a turn that settled failed, and prints its refusal\'s code', async () => {
        ask.mockResolvedValue({
            accepted: ACCEPTED,
            turn: { turn_number: 4, role: 'assistant', state: 'failed', content: 'No service answered.', failure_code: 'NO_LLM_SERVICE_ANSWERED', created_at: 'x' },
        });
        await send();
        expect(printOutput).toHaveBeenCalledWith(expect.objectContaining({ state: 'failed', failure_code: 'NO_LLM_SERVICE_ANSWERED' }), 'json');
        expect(process.exitCode).toBe(1);
    });

    it('an answered turn whose answer did not succeed prints success false and its error, and exits 0 as its reply did', async () => {
        ask.mockResolvedValue({
            accepted: ACCEPTED,
            turn: { turn_number: 4, role: 'assistant', state: 'answered', content: 'Not here.', answer: { success: false, error: 'INTENT_OUT_OF_SCOPE: x', intent_type: 'conversation.out_of_scope' }, created_at: 'x' },
        });
        await send();
        expect(printOutput).toHaveBeenCalledWith(expect.objectContaining({ success: false, state: 'answered', error: 'INTENT_OUT_OF_SCOPE: x', intent_type: 'conversation.out_of_scope' }), 'json');
        expect(process.exitCode).toBeUndefined();
    });

    it('prints a reply that answered at once as it is', async () => {
        ask.mockResolvedValue({ success: true, message: 'ok' });
        await send();
        expect(printOutput).toHaveBeenCalledWith({ success: true, message: 'ok' }, 'json');
    });
});
