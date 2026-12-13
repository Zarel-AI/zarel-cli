// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel verify --checkpoints`: a bundle that diverges from a published head fails.
 *
 * `published-rewrite` is the case the flag exists for. Its chain was edited at seq 2 and every hash
 * after it recomputed, and the SAME checkpoint key signed the rewritten head — so the bundle
 * verifies on its own, green. The head that key published over the original chain is the only
 * thing that can refuse it. Both archives and both published files are fixtures a real signer
 * produced; this file only reads them.
 */

import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { verifyAuditBundle, parsePublishedCheckpoints } from '../src/lib/audit-bundle-verifier';
import { registerVerifyCommand } from '../src/commands/verify';

const FIXTURES = join(__dirname, 'fixtures', 'bundles');
const INDEX = JSON.parse(readFileSync(join(FIXTURES, 'index.json'), 'utf8')) as Record<string, { archive: string; published?: string; trustKeys: unknown }>;

function fixture(name: string): { bundleBytes: Uint8Array; trustKeysManifest: unknown; published: unknown } {
    const c = INDEX[name];
    if (!c?.published) throw new Error(`no published-heads fixture named '${name}'.`);
    return {
        bundleBytes: new Uint8Array(readFileSync(join(FIXTURES, c.archive))),
        trustKeysManifest: c.trustKeys,
        published: JSON.parse(readFileSync(join(FIXTURES, c.published), 'utf8')),
    };
}

async function verifyAgainst(name: string, published?: unknown): ReturnType<typeof verifyAuditBundle> {
    const f = fixture(name);
    return await verifyAuditBundle({
        bundleBytes: f.bundleBytes, trustKeysManifest: f.trustKeysManifest, revocationPolicy: 'lenient',
        publishedCheckpoints: published === undefined ? f.published : published,
    });
}

describe('zarel verify --checkpoints', () => {
    it('a bundle that IS the published chain agrees with its published head', async () => {
        const res = await verifyAgainst('published-agree');
        expect(res.verdict?.ok).toBe(true);
        expect(res.publishedHeads?.verdict).toEqual({ ok: true, headsMatched: 1, headsNotCovered: 0, failures: [] });
    });

    it('REWRITE: verifies on its own, and the published head refuses it', async () => {
        const res = await verifyAgainst('published-rewrite');
        expect(res.integrity.ok).toBe(true);
        expect(res.verdict?.ok).toBe(true); // its own re-signed checkpoint agrees with it
        expect(res.publishedHeads?.verdict.ok).toBe(false);
        expect(res.publishedHeads?.verdict.failures).toEqual([{ seq: 4, reason: 'published_head_mismatch' }]);
    });

    it('heads of another chain are refused as foreign, not silently ignored', async () => {
        const other = fixture('published-agree').published as { pages: Array<{ checkpoints: Array<Record<string, unknown>> }> };
        const relabeled = { ...other, log: 'flows', pages: other.pages.map((p) => ({ ...p, checkpoints: p.checkpoints.map((c) => ({ ...c, log_name: 'flows' })) })) };
        const res = await verifyAgainst('published-agree', relabeled);
        expect(res.publishedHeads?.verdict.failures).toContainEqual({ seq: 4, reason: 'published_head_foreign' });
    });

    it('without --checkpoints there is no published-heads verdict at all', async () => {
        const f = fixture('published-rewrite');
        const res = await verifyAuditBundle({ bundleBytes: f.bundleBytes, trustKeysManifest: f.trustKeysManifest, revocationPolicy: 'lenient' });
        expect(res.publishedHeads).toBeNull();
    });

    it('refuses a file that is not what `zarel audit checkpoints` writes', () => {
        expect(() => parsePublishedCheckpoints({ checkpoints: [] })).toThrow(/published-checkpoints file/);
        expect(() => parsePublishedCheckpoints({ log: 'flows', pages: [{}] })).toThrow(/page 0/);
        // A truncated entry names the page, the entry and the field, not a TypeError far below.
        const good = (fixture('published-agree').published as { pages: Array<{ checkpoints: Array<Record<string, unknown>>; anchors: unknown }> }).pages[0]!;
        const { signed_at: _dropped, ...truncated } = good.checkpoints[0]!;
        expect(() => parsePublishedCheckpoints({ log: 'state_machine', pages: [{ ...good, checkpoints: [truncated] }] }))
            .toThrow(/page 0, checkpoint 0: signed_at/);
        expect(() => parsePublishedCheckpoints({ log: 'state_machine', pages: [{ ...good, checkpoints: [{ ...good.checkpoints[0], seq: -1 }] }] }))
            .toThrow(/page 0, checkpoint 0: seq/);
        // A terminal checkpoint signs schema_version and terminal.kind together.
        expect(() => parsePublishedCheckpoints({ log: 'state_machine', pages: [{ ...good, checkpoints: [{ ...good.checkpoints[0], schema_version: 2 }] }] }))
            .toThrow(/page 0, checkpoint 0: a terminal checkpoint/);
        expect(() => parsePublishedCheckpoints({ log: 'state_machine', pages: [{ ...good, checkpoints: [{ ...good.checkpoints[0], schema_version: 2, terminal: {} }] }] }))
            .toThrow(/terminal\.kind/);
        expect(() => parsePublishedCheckpoints({ log: 'state_machine', pages: [{ ...good, checkpoints: [{ ...good.checkpoints[0], schema_version: 1, terminal: { kind: 'sealed' } }] }] }))
            .toThrow(/schema_version 2/);
        expect(() => parsePublishedCheckpoints({ log: 'state_machine', pages: [{ ...good, checkpoints: [{ ...good.checkpoints[0], terminal: { kind: 'sealed' } }] }] }))
            .toThrow(/schema_version 2/);
        // A V1 entry carrying a raw `terminal: false` is read as V1, as the verifier reads it.
        expect(() => parsePublishedCheckpoints({ log: 'state_machine', pages: [{ ...good, checkpoints: [{ ...good.checkpoints[0], terminal: false }] }] }))
            .not.toThrow();
    });

    describe('the command exits 1 on a divergence', () => {
        const dir = mkdtempSync(join(tmpdir(), 'zarel-published-'));
        const argsFor = (name: string): string[] => {
            const f = fixture(name);
            const bundle = join(dir, `${name}.tgz`);
            const keys = join(dir, `${name}.keys.json`);
            const published = join(dir, `${name}.published.json`);
            writeFileSync(bundle, f.bundleBytes);
            writeFileSync(keys, JSON.stringify(f.trustKeysManifest));
            writeFileSync(published, JSON.stringify(f.published));
            return ['node', 'zarel', 'verify', bundle, '--keys', keys, '--checkpoints', published];
        };

        async function run(name: string): Promise<{ exitCode: number | undefined; stderr: string }> {
            const program = new Command();
            registerVerifyCommand(program);
            const errs: string[] = [];
            const write = jest.spyOn(console, 'error').mockImplementation((s: unknown) => { errs.push(String(s)); });
            const out = jest.spyOn(console, 'log').mockImplementation(() => undefined);
            process.exitCode = undefined;
            try {
                await program.parseAsync(argsFor(name));
                return { exitCode: process.exitCode, stderr: errs.join('') };
            } finally {
                write.mockRestore();
                out.mockRestore();
                process.exitCode = undefined;
            }
        }

        it('published-rewrite → exit 1, naming the seq', async () => {
            const { exitCode, stderr } = await run('published-rewrite');
            expect(exitCode).toBe(1);
            expect(stderr).toMatch(/seq 4: published_head_mismatch/);
        });

        it('published-agree → exit 0', async () => {
            expect((await run('published-agree')).exitCode).toBeUndefined();
        });
    });
});
