// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel contract labels get|set` is one SDK call each, over the row it names.
 */
import { Command } from 'commander';
import { registerLabelsCommands } from '../src/commands/contract/labels';

const get = jest.fn().mockResolvedValue({ label: 'Ticket' });
const set = jest.fn().mockResolvedValue({ label: 'Ticket' });

jest.mock('../src/client', () => ({
    createClient: jest.fn(() => ({ contract: { labels: { get, set } } })),
}));
jest.mock('../src/printers/stdout', () => ({ printStdout: jest.fn(), printStderr: jest.fn() }));

function run(...argv: string[]): Promise<Command> {
    const program = new Command();
    program.exitOverride();
    registerLabelsCommands(program);
    return program.parseAsync(argv, { from: 'user' });
}

describe('contract labels', () => {
    beforeEach(() => jest.clearAllMocks());

    it('get reads the row it names, with no sub-name when none is given', async () => {
        await run('labels', 'get', 'es', 'entity', 'ticket');
        expect(get).toHaveBeenCalledWith({ locale: 'es', elementType: 'entity', elementName: 'ticket' });
    });

    it('set sends only the members it is given, and the sub-name', async () => {
        await run('labels', 'set', 'es', 'field', 'status', 'open', '--label', 'Abierto');
        expect(set).toHaveBeenCalledWith({ locale: 'es', elementType: 'field', elementName: 'status', subName: 'open' }, { label: 'Abierto' });
    });

    it('set carries the aliases and the control message under the names the row has', async () => {
        await run('labels', 'set', 'es', 'entity', 'ticket', '--alias', 'caso', 'incidencia', '--control-message', 'No.');
        expect(set).toHaveBeenCalledWith({ locale: 'es', elementType: 'entity', elementName: 'ticket' }, { control_message: 'No.', aliases: ['caso', 'incidencia'] });
    });
});
