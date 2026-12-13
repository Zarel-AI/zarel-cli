// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * The pasted plane tokens are RETIRED: a person signs in with `zarel login`,
 * and a pipeline sets an API key, which the SDK exchanges itself. The environment variables and
 * config keys that carried a token are not read — their VALUE is never looked at, here or anywhere
 * — and a person who still has one set is told, once, what replaces it.
 *
 * This module is the only place the retired names are spelled; the CLI's fitness test
 * (`tests/fitness/one-long-lived-secret.test.ts`) holds that, and that no value set under them
 * reaches a request.
 */
import type { ZarelConfig } from './config';

/** A retired name and what replaces it. */
interface Retired {
    readonly name: string;
    readonly replacement: string;
}

const RETIRED_ENV: readonly Retired[] = [
    { name: 'ZAREL_RUNTIME_TOKEN', replacement: '`zarel login`, or ZAREL_RUNTIME_API_KEY in a pipeline' },
    { name: 'ZAREL_CONTRACT_TOKEN', replacement: '`zarel login`, or ZAREL_CONTRACT_API_KEY in a pipeline' },
];

const RETIRED_CONFIG_KEYS: readonly Retired[] = [
    { name: 'runtimeToken', replacement: '`zarel login`, or ZAREL_RUNTIME_API_KEY in a pipeline' },
    { name: 'contractToken', replacement: '`zarel login`, or ZAREL_CONTRACT_API_KEY in a pipeline' },
];

/** The config keys that once held a token, masked wherever a config listing shows one. */
export const RETIRED_TOKEN_KEYS: ReadonlySet<string> = new Set(RETIRED_CONFIG_KEYS.map((k) => k.name));

/** Why `zarel config set <key>` refuses a retired key, or `undefined` when the key is not one. */
export function retiredKeyRefusal(key: string): string | undefined {
    const retired = RETIRED_CONFIG_KEYS.find((k) => k.name === key);
    return retired === undefined
        ? undefined
        : `${key} is retired and no longer read: use ${retired.replacement}.`;
}

let warned = false;

/**
 * Tell the person, once per process and on stderr, which retired names are still set and what
 * replaces each. Only their PRESENCE is checked: a value set under a retired name is never read.
 */
export function warnRetiredCredentials(config: ZarelConfig): void {
    if (warned) return;
    const lines = [
        ...RETIRED_ENV
            .filter((r) => Object.prototype.hasOwnProperty.call(process.env, r.name))
            .map((r) => `${r.name} is set and no longer read: use ${r.replacement}.`),
        ...RETIRED_CONFIG_KEYS
            .filter((r) => Object.prototype.hasOwnProperty.call(config, r.name))
            .map((r) => `${r.name} in the config is no longer read: use ${r.replacement}. Remove it with \`zarel config delete ${r.name}\`.`),
    ];
    if (lines.length === 0) return;
    warned = true;
    for (const line of lines) process.stderr.write(`warning: ${line}\n`);
}
