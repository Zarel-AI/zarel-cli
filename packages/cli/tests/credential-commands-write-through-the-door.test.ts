// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * The CLI's credential commands write through the one credential door, `client.runtime.credentials`, under the
 * kind the command manages: the body as the wire takes it (`baseURL`), never a per-kind writer.
 */
import { Readable } from 'node:stream';
import { Command } from 'commander';
import { registerLlmCredentialCommands } from '../src/commands/llm-credential';
import { registerEmbeddingCredentialCommands } from '../src/commands/embedding-credential';

const credentials = { put: jest.fn().mockResolvedValue({ credential_masked: '••••1234' }), delete: jest.fn().mockResolvedValue(undefined) };

jest.mock('../src/client', () => ({ createClient: jest.fn(() => ({ runtime: { credentials } })) }));

/** STDIN as a pipe carrying `text`, as `echo "$KEY" | zarel …` gives it. */
function pipeStdin(text: string): void {
    const stream = Readable.from([Buffer.from(text)]);
    Object.defineProperty(process, 'stdin', { value: Object.assign(stream, { isTTY: false }), configurable: true });
}

async function run(register: (program: Command) => void, argv: string[]): Promise<void> {
    const program = new Command();
    register(program);
    await program.parseAsync(argv, { from: 'user' });
}

describe('the CLI writes credentials through the door', () => {
    const stdin = process.stdin;
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(console, 'log').mockImplementation(() => undefined);
        process.exitCode = undefined;
    });
    afterEach(() => Object.defineProperty(process, 'stdin', { value: stdin, configurable: true }));

    it('llm-credential set sends the key, and the base URL as the wire names it', async () => {
        pipeStdin('sk-1234\n');
        await run(registerLlmCredentialCommands, ['llm-credential', 'set', 'primary', '--api-key-stdin', '--base-url', 'https://llm.example.com']);
        expect(credentials.put).toHaveBeenCalledWith('llm_service', 'primary', { apiKey: 'sk-1234', baseURL: 'https://llm.example.com' });
    });

    it('llm-credential unset removes through the door', async () => {
        await run(registerLlmCredentialCommands, ['llm-credential', 'unset', 'primary']);
        expect(credentials.delete).toHaveBeenCalledWith('llm_service', 'primary');
    });

    it('embedding-credential set sends an AWS credential as is, and unset removes it', async () => {
        const aws = { accessKeyId: 'AKIA', secretAccessKey: 'sk', region: 'us-east-1' };
        pipeStdin(JSON.stringify(aws));
        await run(registerEmbeddingCredentialCommands, ['embedding-credential', 'set', 'cold', '--aws-stdin']);
        expect(credentials.put).toHaveBeenCalledWith('embedding_service', 'cold', aws);
        await run(registerEmbeddingCredentialCommands, ['embedding-credential', 'unset', 'cold']);
        expect(credentials.delete).toHaveBeenCalledWith('embedding_service', 'cold');
    });

    it('embedding-credential set sends an API key without a base URL it was not given', async () => {
        pipeStdin('sk-5678');
        await run(registerEmbeddingCredentialCommands, ['embedding-credential', 'set', 'semantic', '--api-key-stdin']);
        expect(credentials.put).toHaveBeenCalledWith('embedding_service', 'semantic', { apiKey: 'sk-5678' });
    });
});
