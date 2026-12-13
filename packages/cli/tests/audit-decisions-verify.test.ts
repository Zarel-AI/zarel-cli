// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel verify` resolves, offline, the contract version that decided every
 * event, and who let that version run.
 *
 * An evidence bundle carries the bytes of each version its events cite and the tenant's
 * `publications` chain. The verifier recomputes each version's hash from its bytes, verifies the
 * publications chain on its own checkpoints, and joins the two. Each case below is a bundle a real
 * signer produced, and each tampering is one a
 * holder of the deployment's keys could attempt: altered version bytes, a version left out, an
 * approval dropped from the publications chain, an outcome dropped from the decisions chain — the
 * last two rebuilt and re-signed, so only the join can see them — an approval appended after the
 * last checkpoint, and another tenant's publications chain, signed for that tenant. And the plan
 * each publication was made with (ADR-0150 D2): its bytes altered, or an approval, rebuilt and
 * re-signed, of another plan than the one proposed.
 */

import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { verifyAuditBundle, type DecisionEvidenceOutcome } from '../src/lib/audit-bundle-verifier';
import { registerVerifyCommand } from '../src/commands/verify';

const FIXTURES = join(__dirname, 'fixtures', 'bundles');
const INDEX = JSON.parse(readFileSync(join(FIXTURES, 'index.json'), 'utf8')) as Record<string, { archive: string; trustKeys: unknown }>;

function fixture(name: string): { bundleBytes: Uint8Array; trustKeysManifest: unknown } {
    const c = INDEX[name];
    if (c === undefined) throw new Error(`no bundle fixture named '${name}'.`);
    return { bundleBytes: new Uint8Array(readFileSync(join(FIXTURES, c.archive))), trustKeysManifest: c.trustKeys };
}

async function decisionsOf(name: string): Promise<Exclude<DecisionEvidenceOutcome, { status: 'absent' }>> {
    const res = await verifyAuditBundle({ ...fixture(name), revocationPolicy: 'lenient' });
    expect(res.integrity.ok).toBe(true);
    expect(res.verdict?.ok).toBe(true);
    if (res.decisions.status === 'absent') throw new Error(`${name} carries no versions.`);
    return res.decisions;
}

describe('every event resolves to the version that decided it, and the approval that let it run', () => {
    it('a clean bundle resolves each version to its bytes and its four-eyes approval', async () => {
        const decisions = await decisionsOf('decided-clean');
        expect(decisions.status).toBe('verified');
        expect(decisions.publications.ok).toBe(true);
        expect(decisions.report.versions).toEqual([expect.objectContaining({
            resolved: true, citedBy: 4, firstSeq: 1,
            publications: [{ kind: 'approved', seq: 3, proposedBy: 'ann', sections: [{ section: 'timezone', by: 'bea', role: 'approver', mode: 'four_eyes' }], plan: expect.stringMatching(/^[0-9a-f]{64}$/) }],
        })]);
        expect(decisions.report.plans).toEqual({ cited: 1, resolved: 1 });
    });

    it('altered plan bytes fail against the plan, and it does not resolve', async () => {
        const decisions = await decisionsOf('decided-altered-plan');
        expect(decisions.status).toBe('failed');
        expect(decisions.report.failures).toEqual([expect.objectContaining({ where: 'plans', reason: 'plan_bytes_mismatch' })]);
        expect(decisions.report.plans).toEqual({ cited: 1, resolved: 0 });
    });

    it('an approval of another plan than the one proposed fails at the approval, though the rebuilt chain verifies', async () => {
        const decisions = await decisionsOf('decided-approval-of-another-plan');
        expect(decisions.publications.ok).toBe(true);
        expect(decisions.report.failures).toEqual([expect.objectContaining({ where: 'publications', seq: 2, reason: 'approval_of_another_plan' })]);
    });

    it('altered version bytes fail, against the version, at the first event citing it', async () => {
        const decisions = await decisionsOf('decided-altered-version');
        expect(decisions.status).toBe('failed');
        expect(decisions.report.failures).toEqual([expect.objectContaining({ where: 'versions', seq: 1, reason: 'version_bytes_mismatch' })]);
    });

    it('a version the bundle does not carry is unresolved, at the first event citing it', async () => {
        const decisions = await decisionsOf('decided-unresolved');
        expect(decisions.report.failures).toEqual([expect.objectContaining({ where: 'events', seq: 1, reason: 'version_unresolved' })]);
    });

    it('a dropped approval fails at the publication that names it, though the rebuilt chain verifies', async () => {
        const decisions = await decisionsOf('decided-dropped-approval');
        expect(decisions.publications.ok).toBe(true);
        expect(decisions.report.failures).toEqual([expect.objectContaining({ where: 'publications', seq: 2, reason: 'approval_missing' })]);
    });

    it('an approval no checkpoint signs yet is not believed: the version it made live is unattested', async () => {
        const decisions = await decisionsOf('decided-unattested-approval');
        expect(decisions.status).toBe('failed');
        expect(decisions.publications.attestedRange).toEqual({ from: 1, to: 1 });
        expect(decisions.report.failures).toEqual([expect.objectContaining({ where: 'events', seq: 1, reason: 'publication_unattested' })]);
        expect(decisions.report.versions[0]?.publications).toEqual([]);
    });

    it('another tenant\'s publications chain is not this bundle\'s, though every signature over it verifies', async () => {
        const decisions = await decisionsOf('decided-foreign-publications');
        expect(decisions.status).toBe('failed');
        expect(decisions.publications.ok).toBe(false);
        expect(decisions.publications.failures).toEqual(expect.arrayContaining([{ seq: 3, reason: 'tenant_mismatch' }]));
    });

    it('a dropped outcome leaves its verdict open, at the verdict\'s seq', async () => {
        const decisions = await decisionsOf('decided-dropped-outcome');
        expect(decisions.report.openVerdicts).toEqual([{ seq: 3, verdictId: '22222222-0000-0000-0000-000000000002' }]);
    });

    it('a publications chain nothing depends on is reported, not failed: no event cites a version', async () => {
        const decisions = await decisionsOf('decided-nothing-cited');
        expect(decisions.publications.ok).toBe(false);
        expect([decisions.status, decisions.report.versions, decisions.report.uncited]).toEqual(['verified', [], 4]);
    });

    it('a bundle that carries no versions says so, and is not failed for it', async () => {
        const res = await verifyAuditBundle({ ...fixture('checkpointed-4'), revocationPolicy: 'lenient' });
        expect(res.decisions).toEqual({ status: 'absent' });
    });
});

describe('zarel verify prints it, and fails a tampering', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zarel-decisions-'));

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

    it('a clean bundle exits 0 and names who approved the version, in which role and how', async () => {
        const { exitCode, stdout } = await run('decided-clean');
        expect(exitCode).toBeUndefined();
        expect(stdout).toMatch(/Decisions: 1 contract version\(s\) cited, 1 resolved offline to their bytes\./);
        expect(stdout).toMatch(/approved \(timezone: bea as approver, four-eyes\), proposed by ann, publications seq 3, plan [0-9a-f]{12}/);
        expect(stdout).toMatch(/Plans: 1 cited by the publications, 1 resolved offline to their bytes\./);
        expect(stdout).toMatch(/Publications chain attested seq 1\.\.3\./);
    });

    it.each([
        ['decided-altered-version', /versions seq 1: version_bytes_mismatch/],
        ['decided-unresolved', /events seq 1: version_unresolved/],
        ['decided-dropped-approval', /publications seq 2: approval_missing/],
        ['decided-unattested-approval', /events seq 1: publication_unattested/],
        ['decided-foreign-publications', /Publications chain verification FAILED[\s\S]*seq 3: tenant_mismatch/],
        ['decided-altered-plan', /✗ plans: plan_bytes_mismatch/],
        ['decided-approval-of-another-plan', /publications seq 2: approval_of_another_plan/],
    ])('%s exits 1, naming the position', async (name, line) => {
        const { exitCode, stderr } = await run(name);
        expect(exitCode).toBe(1);
        expect(stderr).toMatch(line);
    });

    it('a publications chain nothing depends on exits 0, and says why it was not verified', async () => {
        const { exitCode, stdout } = await run('decided-nothing-cited');
        expect(exitCode).toBeUndefined();
        expect(stdout).toMatch(/Publications chain not verified — no event cites a version/);
    });

    it('an open verdict is listed by seq, and does not fail the bundle', async () => {
        const { exitCode, stdout } = await run('decided-dropped-outcome');
        expect(exitCode).toBeUndefined();
        expect(stdout).toMatch(/1 open verdict\(s\) — admitted, with no outcome recorded: seq 3/);
    });
});
