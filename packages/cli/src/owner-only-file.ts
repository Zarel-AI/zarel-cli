// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import * as fs from 'node:fs';

/**
 * THE ONE ROUTINE the CLI writes its own files with — `~/.zarel/config.json` and
 * `~/.zarel/credentials.json` — so both are owner-only by the same code, and a repair made to one
 * reaches the other.
 *
 * OWNER-ONLY. The credentials file holds refresh tokens, and the config held both plane JWTs in
 * plaintext until they were retired. Without a mode the default umask yields 0755/0644, so on any
 * shared host — a CI runner, a jump box, a container image built with the CLI configured — another
 * local user reads them with `cat`. `gh`, `aws` and `npm` all take 0700/0600 for the same reason.
 *
 * WRITE-THEN-RENAME, not write-then-chmod. `mode` applies only at CREATION, and `writeFileSync` on
 * an EXISTING path truncates and writes with that file's current mode — so for a file left at 0644
 * by an earlier version, the sequence would be truncate → write the secret at 0644 → narrow.
 * Another local user polling the file, or a crash between the two calls, gets or leaves it
 * world-readable. Writing a fresh 0600 temp file and renaming over the old one closes that window
 * and makes the update atomic: a reader sees either the whole previous file or the whole new one,
 * never a truncated one.
 *
 * The directory is repaired too. `mkdirSync` with `recursive` is a no-op on an existing path and
 * never touches its mode, so `~/.zarel` created 0755 by an earlier version would stay
 * world-traversable for the life of the account while the file inside it was narrowed.
 */
export function writeOwnerOnlyFile(dir: string, file: string, contents: string): void {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    // A REPAIR MUST NOT BREAK THE WRITE IT IS HARDENING. `chmod` needs ownership, where the
    // `mkdirSync` above is a silent no-op on any existing writable directory — so an unconditional
    // one turns every write into EPERM wherever `~/.zarel` is not ours: a container whose build
    // stage created it as root and whose runtime runs as another uid, a group-shared HOME, a
    // DrvFs/CIFS mount that rejects chmod outright. Narrow it when we can; never fail because we
    // could not.
    try {
        if ((fs.statSync(dir).mode & 0o077) !== 0) fs.chmodSync(dir, 0o700);
    } catch { /* not ours, or the filesystem has no modes — the file below is still 0600 */ }

    // A SYMLINK IS A DELIBERATE CHOICE. `writeFileSync` followed it; `renameSync` would replace it
    // with a regular file and the target — a dotfiles repo, a mounted secrets volume — would
    // silently stop receiving updates while its stale contents kept being read. Resolve it and
    // write through, keeping the atomic rename on the real path.
    let target = file;
    try {
        if (fs.lstatSync(file).isSymbolicLink()) target = fs.realpathSync(file);
    } catch { /* no file yet, or a dangling link — write the path we were given */ }

    const scratch = `${target}.${process.pid}.tmp`;
    try {
        fs.writeFileSync(scratch, contents, { encoding: 'utf-8', mode: 0o600 });
        fs.chmodSync(scratch, 0o600);
        fs.renameSync(scratch, target);
    } finally {
        // A crash between write and rename would otherwise leave the secret in a stray `.tmp` —
        // at 0600 inside a 0700 directory, so not an exposure, but not litter to keep.
        if (fs.existsSync(scratch)) fs.rmSync(scratch, { force: true });
    }
}

/** Whether anyone but the owner may read `file` (`false` when it is gone or has no modes). */
export function isReadableByOthers(file: string): boolean {
    try {
        return (fs.statSync(file).mode & 0o077) !== 0;
    } catch {
        return false;
    }
}
