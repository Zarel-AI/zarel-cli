// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { isReadableByOthers, writeOwnerOnlyFile } from './owner-only-file';

// ── Types ───────────────────────────────────────────────────────────────

/**
 * What `~/.zarel/config.json` holds: where the application is, never a credential. A person signs
 * in with `zarel login` (its refresh token lives in `credentials.json`), and a pipeline sets an API
 * key in the environment. The retired `runtimeToken` / `contractToken` keys are not read
 * (`retired-credentials.ts`).
 */
export interface ZarelConfig {
    tenant?: string;
    baseUrl?: string;
    // Contract-plane API base URL. Auto-derived
    // from `baseUrl` (inserting `.admin.` before the parent zone) when
    // omitted; an explicit value pins the contract plane to a different
    // host than the runtime plane.
    contractBaseUrl?: string;
    // Persisted locale preference (lowest priority in the resolution
    // chain: per-command --locale flag → ZAREL_LOCALE → this).
    locale?: string;
    // The tenant API's base URL (`https://platform.<zone>/v1`), which `zarel platform` calls. It is the
    // installation's, not a tenant's, so nothing derives it.
    platformBaseUrl?: string;
    // The origin of the identity host a platform API key is exchanged on. Derived from the configured
    // application (`https://{tenant}.id.<zone>`) when omitted; an explicit value names another tenant's.
    platformIdentityOrigin?: string;
}

// ── Paths ───────────────────────────────────────────────────────────────

const CONFIG_DIR = path.join(os.homedir(), '.zarel');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

export function getConfigDir(): string {
    return CONFIG_DIR;
}

export function getConfigPath(): string {
    return CONFIG_FILE;
}

// ── Read ────────────────────────────────────────────────────────────────

export function loadConfig(): ZarelConfig {
    try {
        const raw = fs.readFileSync(CONFIG_FILE, 'utf-8');
        warnIfReadableByOthers();
        return JSON.parse(raw) as ZarelConfig;
    } catch {
        return {};
    }
}

/**
 * The repair in `saveConfig` reaches an install that WRITES AGAIN. The common shape is the
 * opposite: a token was set once under a version that had no mode, every command since has only
 * READ, and that file stays 0644 — with the retired plane JWTs still in it in plaintext until they
 * are deleted — for the life of the account; upgrading changes nothing and says nothing.
 *
 * So the read path says something. It does not repair: a read that mutates the user's files is a
 * surprise, and the one-line fix belongs to the person who can also decide the file was fine.
 * Warned once per process, on stderr, so it never contaminates `--format json` on stdout.
 */
let warnedAboutMode = false;
function warnIfReadableByOthers(): void {
    if (warnedAboutMode || !isReadableByOthers(CONFIG_FILE)) return;
    warnedAboutMode = true;
    process.stderr.write(
        `warning: ${CONFIG_FILE} is readable by other users on this machine. `
        + `Fix it with: chmod 600 ${CONFIG_FILE}\n`,
    );
}

// ── Write ───────────────────────────────────────────────────────────────

export function saveConfig(config: ZarelConfig): void {
    writeOwnerOnlyFile(CONFIG_DIR, CONFIG_FILE, JSON.stringify(config, null, 2) + '\n');
}

// ── Get / Set / Delete / List ───────────────────────────────────────────

const VALID_KEYS: ReadonlySet<string> = new Set(['tenant', 'baseUrl', 'contractBaseUrl', 'locale', 'platformBaseUrl', 'platformIdentityOrigin']);

export function isValidConfigKey(key: string): key is keyof ZarelConfig {
    return VALID_KEYS.has(key);
}

export function getConfigValue(key: keyof ZarelConfig): string | undefined {
    const config = loadConfig();
    return config[key];
}

export function setConfigValue(key: keyof ZarelConfig, value: string): void {
    const config = loadConfig();
    config[key] = value;
    saveConfig(config);
}

/**
 * Remove a key. Takes any name, not only a valid one: a retired key (`runtimeToken`) is not read,
 * and deleting it is how a person takes the plaintext JWT an earlier version stored out of the file.
 */
export function deleteConfigValue(key: string): void {
    const config: Record<string, unknown> = { ...loadConfig() };
    delete config[key];
    saveConfig(config as ZarelConfig);
}

export function listConfig(): ZarelConfig {
    return loadConfig();
}
