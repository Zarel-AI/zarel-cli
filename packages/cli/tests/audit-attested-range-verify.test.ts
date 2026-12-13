// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel verify` says what a signature attests, and nothing more.
 *
 * Events after the last anchored checkpoint are hash-consistent and signed by nothing: a tail
 * truncated or rewritten there reads exactly the same. So a bundle whose checkpoint signs only part
 * of the chain is reported as attested up to that checkpoint, with the rest named apart, and never
 * as "verified and attested". A chain no checkpoint signs is reported as UNATTESTED, not as
 * tampering, and does not verify. Every archive is a fixture a real signer produced.
 */

import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { verifyAuditBundle } from '../src/lib/audit-bundle-verifier';
import { registerVerifyCommand } from '../src/commands/verify';

const FIXTURES = join(__dirname, 'fixtures', 'bundles');
const INDEX = JSON.parse(readFileSync(join(FIXTURES, 'index.json'), 'utf8')) as Record<string, { archive: string; trustKeys: unknown }>;

function fixture(name: string): { bundleBytes: Uint8Array; trustKeysManifest: unknown } {
    const c = INDEX[name];
    if (c === undefined) throw new Error(`no bundle fixture named '${name}'.`);
    return { bundleBytes: new Uint8Array(readFileSync(join(FIXTURES, c.archive))), trustKeysManifest: c.trustKeys };
}

describe('the verdict separates what is attested from the tail no signature covers', () => {
    it('a checkpoint over seq 3 of 5 attests 1..3 and leaves 4..5 unattested', async () => {
        const res = await verifyAuditBundle({ ...fixture('checkpointed-tail'), revocationPolicy: 'lenient' });
        expect(res.verdict?.ok).toBe(true);
        expect(res.verdict?.attestedRange).toEqual({ from: 1, to: 3 });
        expect(res.verdict?.unattestedTail).toEqual({ from: 4, to: 5 });
    });

    it('a checkpoint over the last event attests the whole chain', async () => {
        const res = await verifyAuditBundle({ ...fixture('checkpointed-4'), revocationPolicy: 'lenient' });
        expect([res.verdict?.attestedRange, res.verdict?.unattestedTail]).toEqual([{ from: 1, to: 4 }, null]);
    });
});

describe('zarel verify prints it so', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zarel-attested-'));

    async function run(name: string): Promise<{ exitCode: number | undefined; stdout: string; stderr: string }> {
        const f = fixture(name);
        const bundle = join(dir, `${name}.tgz`);
        const keys = join(dir, `${name}.keys.json`);
        writeFileSync(bundle, f.bundleBytes);
        writeFileSync(keys, JSON.stringify(f.trustKeysManifest));
        const program = new Command();
        registerVerifyCommand(program);
        const outs: string[] = [];
        const errs: string[] = [];
        const err = jest.spyOn(console, 'error').mockImplementation((s: unknown) => { errs.push(String(s)); });
        const out = jest.spyOn(console, 'log').mockImplementation((s: unknown) => { outs.push(String(s)); });
        process.exitCode = undefined;
        try {
            await program.parseAsync(['node', 'zarel', 'verify', bundle, '--keys', keys]);
            return { exitCode: process.exitCode, stdout: outs.join('\n'), stderr: errs.join('\n') };
        } finally {
            err.mockRestore();
            out.mockRestore();
            process.exitCode = undefined;
        }
    }

    it('a partly attested chain is never "verified and attested", and names the tail', async () => {
        const { exitCode, stdout } = await run('checkpointed-tail');
        expect(exitCode).toBeUndefined();
        expect(stdout).not.toMatch(/verified and attested/);
        expect(stdout).toMatch(/attested only up to seq 3/);
        expect(stdout).toMatch(/Attested seq: 1\.\.3/);
        expect(stdout).toMatch(/Not attested: seq 4\.\.5/);
    });

    it('a wholly attested chain says so', async () => {
        const { exitCode, stdout } = await run('checkpointed-4');
        expect(exitCode).toBeUndefined();
        expect(stdout).toMatch(/verified and attested/);
        expect(stdout).toMatch(/Attested seq: 1\.\.4/);
    });

    it('a chain no checkpoint signs is UNATTESTED, not tampered, and does not verify', async () => {
        const { exitCode, stdout, stderr } = await run('clean-5');
        expect(exitCode).toBe(1);
        expect(stderr).toMatch(/internally consistent but UNATTESTED/);
        expect(stderr).toMatch(/Not attested: seq 1\.\.5/);
        expect(stderr).not.toMatch(/FAILED/);
        expect(stdout).not.toMatch(/Audit chain .* verified/);
    });
});
