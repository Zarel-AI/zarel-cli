// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel verify` checks, in the tenant's evidence bundle, the segment of the deployment's custody chain that
 * covers its interval (ADR-0154): the chain's hashes, its checkpoints under a key of purpose `custody`,
 * and the replay of its observations. Each case is a bundle a real signer produced; each refusal is one a holder
 * of the deployment's keys could attempt: an event edited after it was signed (the manifest re-signed so
 * integrity passes), a checkpoint signed by the tenant checkpoint key, drift the observations replay finds.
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

const verify = async (name: string): ReturnType<typeof verifyAuditBundle> => await verifyAuditBundle({ ...fixture(name), revocationPolicy: 'lenient' });

describe('the custody chain a bundle carries', () => {
    it('verifies a clean segment, attested by the custody key, with nothing said of this tenant', async () => {
        const res = await verify('custody-clean');
        expect(res.integrity.ok).toBe(true);
        expect(res.verdict?.ok).toBe(true);
        if (res.custody.status !== 'verified') throw new Error(`custody was ${res.custody.status}`);
        expect(res.custody.verdict).toMatchObject({ observations: 2, comparisons: 2, ownDrift: [], replay: [], malformed: [] });
        expect(res.custody.verdict.chain.attestedRange).toEqual({ from: 5, to: 8 });
    });

    it('reads the comparison that named THIS tenant by its reference, and no other tenant\'s', async () => {
        const res = await verify('custody-own-drift');
        if (res.custody.status !== 'verified') throw new Error(`custody was ${res.custody.status}`);
        expect(res.custody.verdict.ownDrift).toEqual([{ seq: 8, drift: { reference: 'ref-of-demo-tenant', version: 'v1', tables: ['roles'] } }]);
    });

    it('refuses drift the replay finds between observations of one applied sha, naming its section', async () => {
        const res = await verify('custody-replay-drift');
        expect(res.custody.status).toBe('failed');
        expect(res.custody.status === 'failed' && res.custody.verdict.replay).toEqual([{ kind: 'drift', between: ['obs-1', 'obs-2'], sections: ['acl'] }]);
    });

    it('takes a moved hash that a bootstrap recorded for a declaration changed on purpose', async () => {
        expect((await verify('custody-bootstrap-moves-hash')).custody.status).toBe('verified');
    });

    it('refuses a checkpoint signed by the tenant checkpoint key: it attests no custody chain', async () => {
        const res = await verify('custody-wrong-key');
        expect(res.custody.status).toBe('failed');
        expect(res.custody.status === 'failed' && res.custody.verdict.chain.failures.map((f) => f.reason)).toContain('kid_wrong_purpose');
    });

    it('refuses an event edited after the segment was signed, the manifest re-signed so integrity passes', async () => {
        const res = await verify('custody-edited-event');
        expect(res.integrity.ok).toBe(true);
        expect(res.custody.status).toBe('failed');
        expect(res.custody.status === 'failed' && res.custody.verdict.chain.failures).toContainEqual({ seq: 6, reason: 'event_hash_mismatch' });
    });

    it('is absent from a bundle the manifest does not vouch it for, and says so', async () => {
        expect((await verify('checkpointed-4')).custody).toEqual({ status: 'absent' });
    });
});

describe('zarel verify prints it, and fails a tampering', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zarel-custody-'));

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

    it('a clean bundle exits 0 and says how many observations and comparisons the custody key attested', async () => {
        const { exitCode, stdout } = await run('custody-clean');
        expect(exitCode).toBeUndefined();
        expect(stdout).toMatch(/Custody: 2 observation\(s\) and 2 comparison\(s\) of the contract tables, seq 5\.\.8 attested by 1 checkpoint\(s\) of the custody key\./);
        expect(stdout).toMatch(/No comparison named this tenant/);
    });

    it('a comparison naming this tenant is printed with its tables, and does not fail the bundle', async () => {
        const { exitCode, stdout } = await run('custody-own-drift');
        expect(exitCode).toBeUndefined();
        expect(stdout).toMatch(/At seq 8 this tenant's contract tables \(roles\) differed from the version in force v1, with no publication\./);
    });

    it.each([
        ['custody-replay-drift', /Custody drift between observations obs-1 and obs-2 with no bootstrap between: acl/],
        ['custody-wrong-key', /Custody chain verification FAILED[\s\S]*kid_wrong_purpose/],
        ['custody-edited-event', /Custody chain verification FAILED[\s\S]*seq 6: event_hash_mismatch/],
    ])('%s exits 1 and says why', async (name, message) => {
        const { exitCode, stderr } = await run(name);
        expect(exitCode).toBe(1);
        expect(stderr).toMatch(message);
    });
});
