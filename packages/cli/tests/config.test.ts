// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import { isValidConfigKey } from '../src/config';
import { registerConfigCommands } from '../src/commands/config';

jest.mock('../src/config', () => {
    const actualConfig: typeof import('../src/config') = jest.requireActual('../src/config');
    return {
        ...actualConfig,
        loadConfig: jest.fn().mockReturnValue({}),
        saveConfig: jest.fn(),
        getConfigValue: jest.fn(),
        setConfigValue: jest.fn(),
        deleteConfigValue: jest.fn(),
        listConfig: jest.fn().mockReturnValue({}),
        getConfigPath: jest.fn().mockReturnValue('/home/user/.zarel/config.json'),
    };
});

describe('config', () => {
    it('validates config keys', () => {
        // Retired: a person signs in with `zarel login`, a pipeline sets an API key.
        expect(isValidConfigKey('runtimeToken')).toBe(false);
        expect(isValidConfigKey('contractToken')).toBe(false);
        expect(isValidConfigKey('tenant')).toBe(true);
        expect(isValidConfigKey('baseUrl')).toBe(true);
        expect(isValidConfigKey('token')).toBe(false);
        expect(isValidConfigKey('foo')).toBe(false);
        expect(isValidConfigKey('')).toBe(false);
    });

    it('config set refuses a retired token key, naming what replaces it', async () => {
        const configModule = jest.requireMock('../src/config');
        const errors: string[] = [];
        const errSpy = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { errors.push(args.map(String).join(' ')); });
        const program = new Command();
        registerConfigCommands(program);
        await program.parseAsync(['config', 'set', 'runtimeToken', 'eyJ.stand-in'], { from: 'user' });
        expect(process.exitCode).toBe(2);
        expect(errors.join('\n')).toMatch(/runtimeToken is retired.*zarel login.*ZAREL_RUNTIME_API_KEY/);
        expect(errors.join('\n')).not.toContain('eyJ.stand-in');
        expect(configModule.setConfigValue).not.toHaveBeenCalled();
        process.exitCode = undefined;
        errSpy.mockRestore();
    });

    it('config delete takes a retired key, so its stored JWT can leave the file', async () => {
        const configModule = jest.requireMock('../src/config');
        const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        const program = new Command();
        registerConfigCommands(program);
        await program.parseAsync(['config', 'delete', 'contractToken'], { from: 'user' });
        expect(configModule.deleteConfigValue).toHaveBeenCalledWith('contractToken');
        logSpy.mockRestore();
    });

    describe('token masking (a retired key still listed by `config list`)', () => {
        let consoleSpy: jest.SpyInstance;
        let output: string[];

        beforeEach(() => {
            output = [];
            consoleSpy = jest.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
                output.push(args.map(String).join(' '));
            });
        });

        afterEach(() => {
            consoleSpy.mockRestore();
        });

        it('masks short tokens fully without appending ellipsis', async () => {

            const configModule = jest.requireMock('../src/config');

            (configModule.listConfig as jest.Mock).mockReturnValue({ runtimeToken: 'abc' });

            const program = new Command();
            registerConfigCommands(program);
            await program.parseAsync(['config', 'list', '--format', 'json'], { from: 'user' });

            expect(output.join('\n')).toContain('***');
            expect(output.join('\n')).not.toContain('abc...');
        });

        it('truncates long tokens with ellipsis', async () => {

            const configModule = jest.requireMock('../src/config');

            (configModule.listConfig as jest.Mock).mockReturnValue({ contractToken: 'averylongtokenthatexceedseight' });

            const program = new Command();
            registerConfigCommands(program);
            await program.parseAsync(['config', 'list', '--format', 'json'], { from: 'user' });

            expect(output.join('\n')).toContain('...');
            expect(output.join('\n')).not.toContain('averylongtokenthatexceedseight');
        });
    });
});
