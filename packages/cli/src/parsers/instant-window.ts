// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * The window of a list a person reads at a terminal. The API's rule is one for every list: `from` and `to` are UTC instants
 * (ISO-8601, ending in `Z`). A person writes a day, so a bare `YYYY-MM-DD` is turned into its instants here, in one place for
 * every command that takes dates: `--from` is the start of that day in UTC, `--to` its last millisecond. Anything else is
 * sent as stated and the server judges it.
 */

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

function instantOf(value: string, flag: string, edge: 'start' | 'end'): string {
    const day = DAY.exec(value);
    if (day === null) return value;
    const at = edge === 'start' ? 'T00:00:00.000Z' : 'T23:59:59.999Z';
    const instant = `${value}${at}`;
    // `Date` reads 2026-02-30 as March 2: only a day the calendar has is one.
    if (Number.isNaN(Date.parse(instant)) || new Date(instant).toISOString().slice(0, 10) !== value) {
        throw new Error(`Invalid ${flag}: ${value}. That day does not exist.`);
    }
    return instant;
}

/** The `from` and `to` a command's options hold, as the instants the API takes; absent stays absent. */
export function instantWindow(opts: { readonly from?: string | undefined; readonly to?: string | undefined }): { from?: string; to?: string } {
    return {
        ...(opts.from !== undefined ? { from: instantOf(opts.from, '--from', 'start') } : {}),
        ...(opts.to !== undefined ? { to: instantOf(opts.to, '--to', 'end') } : {}),
    };
}
