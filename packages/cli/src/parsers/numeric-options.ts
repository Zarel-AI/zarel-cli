// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
export function parseIntegerOption(value: string, optionName: string): number {
    if (!/^\d+$/.test(value)) {
        throw new Error(`Invalid ${optionName}: ${value}. Expected a non-negative integer.`);
    }
    return Number(value);
}

/** An optional inclusive `seq` bound of a hash chain: a non-negative integer, or absent. */
export function parseSeqOption(raw: string | undefined, flag: string): number | undefined {
    return raw === undefined ? undefined : parseIntegerOption(raw, flag);
}
