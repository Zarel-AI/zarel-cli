// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { instantWindow } from '../src/parsers/instant-window';

describe('instantWindow: a bare day is turned into its instants in UTC, once, for every list that takes dates', () => {
    it('reads --from as the start of the day and --to as its last millisecond', () => {
        expect(instantWindow({ from: '2026-06-01', to: '2026-06-30' })).toEqual({ from: '2026-06-01T00:00:00.000Z', to: '2026-06-30T23:59:59.999Z' });
    });

    it('leaves an instant exactly as stated, an offset included: the server judges it', () => {
        expect(instantWindow({ from: '2026-12-01T00:00:00Z', to: '2026-12-01T10:00:00+02:00' })).toEqual({ from: '2026-12-01T00:00:00Z', to: '2026-12-01T10:00:00+02:00' });
    });

    it('holds only what was given', () => {
        expect(instantWindow({})).toEqual({});
        expect(instantWindow({ to: '2026-06-01' })).toEqual({ to: '2026-06-01T23:59:59.999Z' });
    });

    it('refuses a day the calendar does not have, naming the flag', () => {
        expect(() => instantWindow({ from: '2026-02-30' })).toThrow('--from');
    });
});
