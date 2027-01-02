// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
// `zarel platform` : each command is one call of the tenant API, and a delete is confirmed first.
import { Command } from 'commander';
import { ZarelAPIError, ZarelAuthError } from '@zarel-ai/sdk';
import { registerPlatformCommands } from '../src/commands/platform';
import { confirmByTyping, ConfirmationUnavailableError } from '../src/confirm';
import { createPlatformClient } from '../src/platform-client';
import { printOutput } from '../src/printers/output';

const answer = (name: string): { answered: string } => ({ answered: name });
const mockTenants = {
    availability: jest.fn().mockResolvedValue(answer('availability')),
    create: jest.fn().mockResolvedValue(answer('create')),
    get: jest.fn().mockResolvedValue(answer('get')),
    setStatus: jest.fn().mockResolvedValue(answer('setStatus')),
    ownerInvariant: jest.fn().mockResolvedValue(answer('ownerInvariant')),
    issueOwnerInvitation: jest.fn().mockResolvedValue(answer('issueOwnerInvitation')),
    apiCallUsage: jest.fn().mockResolvedValue(answer('apiCallUsage')),
    evidenceExportUsage: jest.fn().mockResolvedValue(answer('evidenceExportUsage')),
    storageUsage: jest.fn().mockResolvedValue(answer('storageUsage')),
    delete: jest.fn().mockResolvedValue(undefined),
};
const mockResourceLimits = { set: jest.fn().mockResolvedValue(answer('set')) };

jest.mock('../src/platform-client', () => ({
    createPlatformClient: jest.fn(() => ({ tenants: mockTenants, resourceLimits: mockResourceLimits })),
}));
jest.mock('../src/printers/output', () => ({ printOutput: jest.fn() }));
jest.mock('../src/confirm', () => ({
    ...jest.requireActual<typeof import('../src/confirm')>('../src/confirm'),
    confirmByTyping: jest.fn(),
}));

const confirm = confirmByTyping as jest.MockedFunction<typeof confirmByTyping>;
const everyCall = (): number => [...Object.values(mockTenants), mockResourceLimits.set].reduce((n, fn) => n + fn.mock.calls.length, 0);

async function run(...args: string[]): Promise<void> {
    const program = new Command();
    program.exitOverride();
    program.configureOutput({ writeErr: (text) => { stderr.push(text); }, writeOut: (text) => { stdout.push(text); } });
    registerPlatformCommands(program);
    await program.parseAsync(['platform', ...args], { from: 'user' });
}

let stdout: string[];
let stderr: string[];

describe('zarel platform', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        process.exitCode = undefined;
        stdout = [];
        stderr = [];
        jest.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { stdout.push(args.map(String).join(' ')); });
        jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { stderr.push(args.map(String).join(' ')); });
    });

    afterEach(() => {
        jest.restoreAllMocks();
        process.exitCode = undefined;
    });

    describe('each command is one call, with what was typed, and prints its answer', () => {
        it.each<[string, string[], jest.Mock, unknown[]]>([
            ['availability', ['tenants', 'availability', 'acme-shop'], mockTenants.availability, ['acme-shop']],
            ['create, every provider and no webhooks by default', ['tenants', 'create', 'acme-shop', '--owner', 'ana'], mockTenants.create,
                [{ tenant_name: 'acme-shop', owner_bounds: { webhooks_enabled: false }, owner_user_name: 'ana' }]],
            ['create, with the providers named and webhooks',
                ['tenants', 'create', 'acme-shop', '--owner', 'ana', '--llm-provider', 'anthropic', 'gemini', '--embedding-provider', 'openai', '--webhooks'], mockTenants.create,
                [{ tenant_name: 'acme-shop', owner_bounds: { llm_providers: ['anthropic', 'gemini'], embedding_providers: ['openai'], webhooks_enabled: true }, owner_user_name: 'ana' }]],
            ['create, with no provider at all', ['tenants', 'create', 'acme-shop', '--owner', 'ana', '--no-llm-provider', '--no-embedding-provider'], mockTenants.create,
                [{ tenant_name: 'acme-shop', owner_bounds: { llm_providers: [], embedding_providers: [], webhooks_enabled: false }, owner_user_name: 'ana' }]],
            ['show', ['tenants', 'show', 'acme-shop'], mockTenants.get, ['acme-shop']],
            ['status active', ['tenants', 'status', 'acme-shop', 'active'], mockTenants.setStatus, ['acme-shop', 'active']],
            ['status inactive', ['tenants', 'status', 'acme-shop', 'inactive'], mockTenants.setStatus, ['acme-shop', 'inactive']],
            ['owner-invariant', ['tenants', 'owner-invariant', 'acme-shop'], mockTenants.ownerInvariant, ['acme-shop']],
            ['owner-invitation', ['tenants', 'owner-invitation', 'acme-shop', '--owner', 'ana'], mockTenants.issueOwnerInvitation, ['acme-shop', 'ana', undefined]],
            ['owner-invitation with a shorter lifetime', ['tenants', 'owner-invitation', 'acme-shop', '--owner', 'ana', '--ttl-seconds', '600'], mockTenants.issueOwnerInvitation,
                ['acme-shop', 'ana', { ttlSeconds: 600 }]],
            ['api-calls', ['tenants', 'api-calls', 'acme-shop'], mockTenants.apiCallUsage, ['acme-shop']],
            ['evidence-exports', ['tenants', 'evidence-exports', 'acme-shop'], mockTenants.evidenceExportUsage, ['acme-shop']],
            ['storage', ['tenants', 'storage', 'acme-shop'], mockTenants.storageUsage, ['acme-shop']],
            ['resource-limits set, a count', ['resource-limits', 'set', 'acme-shop', 'records', '--max-count', '500'], mockResourceLimits.set, ['acme-shop', 'records', { max_count: 500 }]],
            ['resource-limits set, unlimited and kept indefinitely', ['resource-limits', 'set', 'acme-shop', 'records', '--max-count', 'none', '--retention-days', 'none'], mockResourceLimits.set,
                ['acme-shop', 'records', { max_count: null, retention_days: null }]],
            ['resource-limits set, an audit period', ['resource-limits', 'set', 'acme-shop', 'audit_trail', '--retention-days', '365', '--period-source', 'override'], mockResourceLimits.set,
                ['acme-shop', 'audit_trail', { retention_days: 365, period_source: 'override' }]],
            ['resource-limits set, an LLM service', ['resource-limits', 'set', 'acme-shop', 'llm_service_tokens_per_day', '--max-count', '1000', '--subject', 'primary', '--model', 'm-1'],
                mockResourceLimits.set, ['acme-shop', 'llm_service_tokens_per_day', { max_count: 1000, subject: 'primary', model: 'm-1' }]],
        ])('%s', async (_name, args, operation, sent) => {
            await run(...args, '--format', 'json');
            expect(operation).toHaveBeenCalledWith(...sent);
            expect(everyCall()).toBe(1);
            expect(printOutput).toHaveBeenCalledWith(await operation.mock.results[0]!.value, 'json');
            expect(process.exitCode).toBeUndefined();
        });

        it('prints a table when no format is asked', async () => {
            await run('tenants', 'storage', 'acme-shop');
            expect(printOutput).toHaveBeenCalledWith(answer('storageUsage'), 'table');
        });
    });

    describe('what was typed wrong is refused before any call', () => {
        it.each<[string, string[], RegExp]>([
            ['a status that is none', ['tenants', 'status', 'acme-shop', 'suspended'], /Invalid status 'suspended'/],
            ['a resource kind that is none', ['resource-limits', 'set', 'acme-shop', 'toString', '--max-count', '1'], /Invalid resource kind 'toString'/],
            ['a count that is no integer', ['resource-limits', 'set', 'acme-shop', 'records', '--max-count', '-1'], /Invalid --max-count/],
            ['a retention that is no integer', ['resource-limits', 'set', 'acme-shop', 'records', '--retention-days', 'null'], /Invalid --retention-days/],
            ['a period source that is none', ['resource-limits', 'set', 'acme-shop', 'audit_trail', '--period-source', 'forever'], /Invalid --period-source 'forever'/],
            ['a lifetime that is no integer', ['tenants', 'owner-invitation', 'acme-shop', '--owner', 'ana', '--ttl-seconds', '1h'], /Invalid --ttl-seconds/],
            ['an output format that is none', ['tenants', 'storage', 'acme-shop', '--format', 'xml'], /Invalid output format/],
        ])('%s', async (_name, args, said) => {
            await run(...args);
            expect(everyCall()).toBe(0);
            expect(stderr.join('\n')).toMatch(said);
            expect(process.exitCode).toBe(1);
        });
    });

    describe('delete', () => {
        const WARNING = 'This deletes the tenant \'acme-shop\': its credentials stop being accepted, and no tenant can be created under its name again.';

        it('asks for the tenant\'s own name, then deletes it', async () => {
            confirm.mockResolvedValue(true);
            await run('tenants', 'delete', 'acme-shop');
            expect(confirm).toHaveBeenCalledWith('acme-shop', WARNING);
            expect(mockTenants.delete).toHaveBeenCalledWith('acme-shop');
            expect(confirm.mock.invocationCallOrder[0]!).toBeLessThan(mockTenants.delete.mock.invocationCallOrder[0]!);
            expect(stdout).toEqual(['Tenant \'acme-shop\' deleted.']);
            expect(process.exitCode).toBeUndefined();
        });

        it('a confirmation that is not given deletes nothing, and says so', async () => {
            confirm.mockResolvedValue(false);
            await run('tenants', 'delete', 'acme-shop');
            expect(everyCall()).toBe(0);
            expect(stderr.join('\n')).toContain('nothing was deleted');
            expect(stdout).toEqual([]);
            expect(process.exitCode).toBe(1);
        });

        it('with no terminal to confirm at, deletes nothing', async () => {
            confirm.mockRejectedValue(new ConfirmationUnavailableError('This input is not a terminal, so nothing was done.'));
            await run('tenants', 'delete', 'acme-shop');
            expect(everyCall()).toBe(0);
            expect(stderr.join('\n')).toContain('nothing was done');
            expect(process.exitCode).toBe(1);
        });

        it.each([['--yes'], ['--force'], ['-y']])('no option stands in for the confirmation: %s is refused', async (flag) => {
            confirm.mockResolvedValue(true);
            await expect(run('tenants', 'delete', 'acme-shop', flag)).rejects.toMatchObject({ code: 'commander.unknownOption' });
            expect(confirm).not.toHaveBeenCalled();
            expect(everyCall()).toBe(0);
        });

        it('is not asked to confirm what it could not send: an unconfigured key refuses first', async () => {
            (createPlatformClient as jest.Mock).mockImplementationOnce(() => { throw new Error('No platform API key is set.'); });
            await run('tenants', 'delete', 'acme-shop');
            expect(confirm).not.toHaveBeenCalled();
            expect(process.exitCode).toBe(1);
        });
    });

    describe('the key is never an argument', () => {
        it.each([['--api-key'], ['--platform-api-key'], ['--key'], ['--token']])('%s is no option of any command', async (flag) => {
            for (const args of [['tenants', 'create', 'acme-shop', '--owner', 'ana'], ['tenants', 'storage', 'acme-shop'], ['resource-limits', 'set', 'acme-shop', 'records', '--max-count', '1']]) {
                await expect(run(...args, flag, 'zrl_pk_marker')).rejects.toMatchObject({ code: expect.stringMatching(/^commander\.(unknownOption|excessArguments)$/) });
            }
            expect(createPlatformClient).not.toHaveBeenCalled();
            expect(everyCall()).toBe(0);
        });
    });

    describe('a refusal is rendered through the CLI\'s one handler', () => {
        it('a refused key says what it may be and what to do', async () => {
            mockTenants.storageUsage.mockRejectedValueOnce(new ZarelAuthError('unauthorized', 'the platform API key was refused by the exchange'));
            await run('tenants', 'storage', 'acme-shop');
            const said = stderr.join('\n');
            expect(said).toContain('ZAREL_PLATFORM_API_KEY was refused (the platform API key was refused by the exchange)');
            expect(said).toContain('unknown or revoked');
            expect(said).toContain('ask the installation\'s administrator for a new key');
            expect(process.exitCode).toBe(1);
        });

        it('a tenant the key does not reach, and a spent usage limit, are the API\'s own answers', async () => {
            mockTenants.storageUsage.mockRejectedValueOnce(new ZarelAPIError(404, 'not_found', 'not_found', 'Not found.', 'req-1'));
            await run('tenants', 'storage', 'another');
            mockTenants.setStatus.mockRejectedValueOnce(new ZarelAPIError(429, 'rate_limited', 'api_call_limit', 'The usage limit allows no more calls today.', 'req-2'));
            await run('tenants', 'status', 'acme-shop', 'active');
            expect(stderr).toEqual([
                'Error: [not_found] Not found. (status: 404)', '  Request ID: req-1',
                'Error: [api_call_limit] The usage limit allows no more calls today. (status: 429)', '  Request ID: req-2',
            ]);
            expect(process.exitCode).toBe(1);
        });
    });
});
