// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
// The typed confirmation in front of what cannot be undone.
import { PassThrough } from 'node:stream';
import { confirmByTyping, ConfirmationUnavailableError } from '../src/confirm';

function terminal(isTTY: boolean): { input: PassThrough & { isTTY?: boolean }; output: PassThrough; shown: () => string } {
    const input: PassThrough & { isTTY?: boolean } = new PassThrough();
    input.isTTY = isTTY;
    const output = new PassThrough();
    const chunks: Buffer[] = [];
    output.on('data', (chunk: Buffer) => chunks.push(chunk));
    return { input, output, shown: () => Buffer.concat(chunks).toString('utf-8') };
}

describe('confirmByTyping', () => {
    it('is a yes only for the exact name, and shows the warning before it asks', async () => {
        const t = terminal(true);
        const asked = confirmByTyping('acme-shop', 'This deletes acme-shop.', t);
        t.input.write('acme-shop\n');
        await expect(asked).resolves.toBe(true);
        expect(t.shown()).toContain('This deletes acme-shop.');
        expect(t.shown()).toContain('Type acme-shop to confirm: ');
    });

    it.each([['another name', 'acme\n'], ['an empty line', '\n'], ['a yes', 'y\n'], ['the name in another case', 'ACME-SHOP\n']])('%s is a no', async (_name, typed) => {
        const t = terminal(true);
        const asked = confirmByTyping('acme-shop', 'This deletes acme-shop.', t);
        t.input.write(typed);
        await expect(asked).resolves.toBe(false);
    });

    it('an input closed before a line is a no', async () => {
        const t = terminal(true);
        const asked = confirmByTyping('acme-shop', 'This deletes acme-shop.', t);
        t.input.end();
        await expect(asked).resolves.toBe(false);
    });

    it('refuses an input that is not a terminal, though it holds the name, and reads nothing from it', async () => {
        const t = terminal(false);
        t.input.write('acme-shop\n');
        await expect(confirmByTyping('acme-shop', 'This deletes acme-shop.', t)).rejects.toBeInstanceOf(ConfirmationUnavailableError);
        expect(t.shown()).toBe('');
        expect(t.input.readableLength).toBeGreaterThan(0);
    });
});
