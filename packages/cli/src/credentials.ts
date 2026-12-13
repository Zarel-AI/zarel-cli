// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `~/.zarel/credentials.json` — the ONE long-lived secret a signed-in CLI keeps: a refresh token per
 * identity provider (issuer), apart from the configuration. Access tokens are never written: they
 * live in the memory of the process that obtained them (`token-providers.ts`).
 *
 * Written by the same owner-only routine as the config (`owner-only-file.ts`). Unlike the config,
 * a credentials file anyone else can read is REFUSED, not warned about: it is a live session, and
 * the person who can fix its mode is the one told how.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { getConfigDir } from './config';
import { isReadableByOthers, writeOwnerOnlyFile } from './owner-only-file';

/** One signed-in session: the refresh token, who it is, and when this refresh token was obtained. */
export interface StoredSession {
    readonly refresh_token: string;
    readonly person: string;
    readonly obtained_at: string;
}

export interface CredentialsFile {
    readonly version: 1;
    readonly sessions: Readonly<Record<string, StoredSession>>;
}

const EMPTY: CredentialsFile = { version: 1, sessions: {} };

export function getCredentialsPath(): string {
    return path.join(getConfigDir(), 'credentials.json');
}

/** A credentials file the CLI will not use, and what the person does about it. */
export class CredentialsFileError extends Error {
    /** `reason`: what is wrong with the file and how to fix it, which names its path: for the terminal. */
    constructor(readonly reason: string) {
        super('The credentials file cannot be used');
        this.name = 'CredentialsFileError';
    }
}

function isStoredSession(value: unknown): value is StoredSession {
    if (typeof value !== 'object' || value === null) return false;
    const v = value as Record<string, unknown>;
    return typeof v.refresh_token === 'string' && v.refresh_token !== ''
        && typeof v.person === 'string' && typeof v.obtained_at === 'string';
}

function parse(raw: string, file: string): CredentialsFile {
    const unusable = new CredentialsFileError(
        `${file} is not a credentials file this CLI wrote. Sign in again with \`zarel login\` after removing it.`,
    );
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw unusable;
    }
    if (typeof parsed !== 'object' || parsed === null) throw unusable;
    const { version, sessions } = parsed as Record<string, unknown>;
    if (version !== 1 || typeof sessions !== 'object' || sessions === null) throw unusable;
    const entries = Object.entries(sessions as Record<string, unknown>);
    if (!entries.every(([, session]) => isStoredSession(session))) throw unusable;
    return { version: 1, sessions: Object.fromEntries(entries) as Record<string, StoredSession> };
}

/** The stored sessions; none when the file does not exist. Refuses a file others can read. */
export function readCredentials(): CredentialsFile {
    const file = getCredentialsPath();
    let raw: string;
    try {
        raw = fs.readFileSync(file, 'utf-8');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return EMPTY;
        throw error;
    }
    if (isReadableByOthers(file)) {
        throw new CredentialsFileError(
            `${file} holds your sign-in and is readable by other users on this machine, so it is not used. `
            + `Fix it with: chmod 600 ${file}`,
        );
    }
    return parse(raw, file);
}

function writeCredentials(credentials: CredentialsFile): void {
    writeOwnerOnlyFile(getConfigDir(), getCredentialsPath(), JSON.stringify(credentials, null, 2) + '\n');
}

/** The session stored for `issuer`, if any. */
export function sessionFor(issuer: string): StoredSession | undefined {
    return (Object.prototype.hasOwnProperty.call(readCredentials().sessions, issuer) ? readCredentials().sessions[issuer] : undefined);
}

/** Store (or replace) the session for `issuer`, leaving every other issuer's untouched. */
export function storeSession(issuer: string, session: StoredSession): void {
    const current = readCredentials();
    writeCredentials({ version: 1, sessions: { ...current.sessions, [issuer]: session } });
}

/** Remove the session for `issuer`. */
export function removeSession(issuer: string): void {
    const current = readCredentials();
    const sessions = { ...current.sessions };
    delete sessions[issuer];
    writeCredentials({ version: 1, sessions });
}
