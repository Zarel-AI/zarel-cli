// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel verify` over an audit-evidence bundle. Each case reads a bundle a
 * real signer PRODUCED, then checks what the verifier says about it:
 *   - a clean bundle with no checkpoint → RED (self-consistent is not authentic);
 *   - a tampered event (content edited, manifest re-signed so integrity passes)
 *     → RED at the exact seq with `event_hash_mismatch`;
 *   - a deleted event → `seq_gap`;
 *   - a chain anchored by a signed checkpoint → GREEN;
 *   - and the key-validity window around that checkpoint's `signed_at`.
 *
 * THE BUNDLES ARE FIXTURES, AND THAT IS THE POINT. Producing an evidence bundle takes the
 * signer that writes the evidence in the first place; verifying one takes nothing but this
 * package. That asymmetry is the whole claim the verifier makes, so the tests are built to
 * respect it: the bundles were produced upstream by the real producer, committed here, and
 * are only ever READ. `fixtures/bundles/index.json` says what each one is.
 *
 * The alternative — a signer written inside the test — would check the verifier against a
 * second implementation of the thing under test, which is worth less than checking it against
 * bytes that were really signed.
 *
 * What is NOT a fixture is the trust-keys manifest's validity window. Editing
 * `valid_from` / `valid_until` / `revoked_at` is a JSON edit that needs no signer, so it stays
 * here, next to the assertion it explains. The fixtures can be reproduced at any time; nothing
 * below asserts on their bytes, only on the verdict about them.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifyAuditBundle, logSigningKeys } from '../src/lib/audit-bundle-verifier';

const FIXTURES = join(__dirname, 'fixtures', 'bundles');

interface FixtureCase {
    describes: string;
    archive: string;
    trustKeys: { schema_version: string; keys: Array<Record<string, unknown>> };
}
const INDEX = JSON.parse(readFileSync(join(FIXTURES, 'index.json'), 'utf8')) as Record<string, FixtureCase>;

function caseOf(name: string): FixtureCase {
    const c = INDEX[name];
    if (!c) {
        throw new Error(`no bundle fixture named '${name}' in fixtures/bundles/index.json.`);
    }
    return c;
}

/** The archive bytes a real signer produced for `name`. */
const bundleOf = (name: string): Uint8Array => new Uint8Array(readFileSync(join(FIXTURES, caseOf(name).archive)));

type KeyPatch = { valid_from?: string; valid_until?: string | null; revoked_at?: string | null; purpose?: string };

/**
 * The case's trust-keys manifest — a CHECKPOINT key and a BUNDLE key — with an optional
 * patch laid over the key of one purpose: the checkpoint key by default, since most cases put a
 * validity window around the checkpoint's `signed_at`.
 */
function trustKeysOf(name: string, patch: KeyPatch = {}, target: 'checkpoint' | 'bundle' = 'checkpoint'): unknown {
    const base = caseOf(name).trustKeys;
    return { ...base, keys: base.keys.map((k) => (k.purpose === target ? { ...k, ...patch } : k)) };
}

const verify = async (name: string, patch: KeyPatch = {}, target: 'checkpoint' | 'bundle' = 'checkpoint'): ReturnType<typeof verifyAuditBundle> => await verifyAuditBundle({
    bundleBytes: bundleOf(name),
    trustKeysManifest: trustKeysOf(name, patch, target),
    revocationPolicy: 'lenient',
});

describe('zarel verify — audit bundle', () => {
    it('rejects a clean but UNATTESTED chain (no checkpoint) → RED', async () => {
        // A well-formed, internally-consistent chain with NO signed checkpoint has
        // no cryptographic anchor. The manifest signature (integrity) still passes,
        // but the chain verdict must NOT be ok — self-consistency ≠ authenticity.
        const res = await verify('clean-5');
        expect(res.isAuditBundle).toBe(true);
        expect(res.integrity.ok).toBe(true);
        expect(res.verdict?.ok).toBe(false);
        expect([res.verdict?.attestedRange, res.verdict?.unattestedTail]).toEqual([null, { from: 1, to: 5 }]);
        expect(res.verdict?.failures.some((f) => f.reason === 'no_verified_checkpoint')).toBe(true);
    });

    // The archive root is the FIRST segment of the first entry that has one, not everything before
    // that entry's last `/`. Here the first entry sits one directory below the root, so a root read
    // any other way finds no manifest.
    it('finds the bundle root when the first entry is nested one directory below it', async () => {
        const res = await verify('nested-root');
        expect(res.isAuditBundle).toBe(true);
        expect(res.integrity.ok).toBe(true);
        expect([res.verdict?.attestedRange, res.verdict?.unattestedTail]).toEqual([null, { from: 1, to: 5 }]);
    });

    it('detects a tampered event at the exact seq (integrity still passes)', async () => {
        // seq 3's content was edited and its stored event_hash left alone, and the manifest was
        // re-signed over the tampered events.json — so the integrity (content-hash) check passes
        // and the chain check is the only thing that can catch it.
        const res = await verify('tampered-event');
        expect(res.integrity.ok).toBe(true);
        expect(res.verdict?.ok).toBe(false);
        expect(res.verdict?.failures.some((f) => f.seq === 3 && f.reason === 'event_hash_mismatch')).toBe(true);
    });

    it('detects a deleted event as a seq gap', async () => {
        const res = await verify('seq-gap');
        expect(res.verdict?.ok).toBe(false);
        expect(res.verdict?.failures.some((f) => f.seq === 4 && f.reason === 'seq_gap')).toBe(true);
    });

    // An archive may carry entries the manifest does not cover; nothing rejects them, and nothing
    // needs to. What must not happen is a VERDICT about them. Reading the chain by basename would
    // find whichever `events.json` came first in the archive, so an unsigned `x/events.json` placed
    // ahead of the signed one would supply the chain the report described — with
    // `integrity.ok === true`, because integrity checks the root copy. The two read the same
    // file: the one at the archive root that the manifest names.
    it('ignores an unsigned events.json shadowing the signed one, and reports the signed chain', async () => {
        const res = await verify('shadowed-events');
        expect(res.integrity.ok).toBe(true);
        expect(res.isAuditBundle).toBe(true);
        // The shadow holds two events; the signed chain holds five.
        expect([res.verdict?.attestedRange, res.verdict?.unattestedTail]).toEqual([null, { from: 1, to: 5 }]);
    });

    it('verifies a chain anchored by a signed checkpoint → GREEN', async () => {
        const res = await verify('checkpointed-4');
        expect(res.verdict?.ok).toBe(true);
        expect(res.verdict?.checkpointsVerified).toBe(1);
    });

    // A chain whose head does not move is signed once a day, not at every hourly run: its run of
    // checkpoints holds several at one seq, a day apart. Nothing in a verdict depends on how long
    // passed between two checkpoints, only on their links, their order and what each one signs.
    it('verifies an idle chain whose checkpoints are a day apart → GREEN, every one of them verified', async () => {
        const res = await verify('checkpointed-a-day-apart');
        expect(res.integrity.ok).toBe(true);
        expect(res.verdict?.ok).toBe(true);
        expect(res.verdict?.failures).toEqual([]);
        expect(res.verdict?.checkpointsVerified).toBe(4);
        expect([res.verdict?.attestedRange, res.verdict?.unattestedTail]).toEqual([{ from: 1, to: 4 }, null]);
    });
});

// The manifest's validity window must flow through toTrustKeys()
// into verifyChain. `checkpointed-4`'s checkpoint is signed at 2026-06-14T01:00:00Z;
// each case varies the trust-key window around that instant.
describe('zarel verify — kid validity window passthrough', () => {
    it('revoked archived kid (revoked_at before signed_at) fails the bundle with kid_revoked', async () => {
        const res = await verify('checkpointed-4', { revoked_at: '2026-06-14T00:00:00.000Z' });
        expect(res.verdict?.ok).toBe(false);
        expect(res.verdict?.failures.some((f) => f.seq === 4 && f.reason === 'kid_revoked')).toBe(true);
    });

    it('expired kid (valid_until before signed_at) fails the bundle with kid_expired', async () => {
        const res = await verify('checkpointed-4', { valid_until: '2026-06-14T00:30:00.000Z' });
        expect(res.verdict?.ok).toBe(false);
        expect(res.verdict?.failures.some((f) => f.seq === 4 && f.reason === 'kid_expired')).toBe(true);
    });

    it('archived kid within window (valid_until after signed_at) still verifies → GREEN', async () => {
        const res = await verify('checkpointed-4', {
            valid_from: '2026-06-01T00:00:00.000Z',
            valid_until: '2026-06-20T00:00:00.000Z',
            revoked_at: null,
        });
        expect(res.verdict?.ok).toBe(true);
        expect(res.verdict?.checkpointsVerified).toBe(1);
    });

    // The manifest-signature verifier enforces
    // valid_from / valid_until as well as revoked_at. manifest.sig's
    // signed_at is stamped when the fixture was produced, so a far-past valid_until is
    // unambiguously expired and a far-future valid_from is not-yet-valid, whenever that was.
    it('manifest.sig integrity fails kid_expired when the key validity ended before signing', async () => {
        const res = await verify('clean-3', { valid_until: '2020-01-01T00:00:00.000Z' }, 'bundle');
        expect(res.integrity.ok).toBe(false);
        if (!res.integrity.ok) {
            expect(res.integrity.code).toBe('kid_expired');
        }
    });

    it('manifest.sig integrity fails kid_not_yet_valid when the key was not valid at signing', async () => {
        const res = await verify('clean-3', { valid_from: '2099-01-01T00:00:00.000Z' }, 'bundle');
        expect(res.integrity.ok).toBe(false);
        if (!res.integrity.ok) {
            expect(res.integrity.code).toBe('kid_not_yet_valid');
        }
    });
});

// The deployment signs checkpoints and bundle manifests with DIFFERENT keys, and publishes
// each with its purpose. A signature by a bundle key must never attest a checkpoint, and a key
// that declares no purpose is trusted for nothing. The fixtures are real signatures, so each refusal below is a purpose refusal and not a
// cryptographic one — the unpatched case verifies GREEN.
describe('zarel verify — trust key purpose', () => {
    it('GREEN control: each key under its own purpose verifies both the manifest and the chain', async () => {
        const res = await verify('checkpointed-4');
        expect(res.integrity.ok).toBe(true);
        expect(res.verdict?.ok).toBe(true);
    });

    it('a checkpoint signed by a key published as a BUNDLE key is refused with kid_wrong_purpose', async () => {
        const res = await verify('checkpointed-4', { purpose: 'bundle' }, 'checkpoint');
        expect(res.verdict?.ok).toBe(false);
        expect(res.verdict?.checkpointsVerified).toBe(0);
        expect(res.verdict?.failures).toContainEqual({ seq: 4, reason: 'kid_wrong_purpose' });
    });

    it('a manifest signed by a key published as a CHECKPOINT key fails integrity with kid_wrong_purpose', async () => {
        const res = await verify('checkpointed-4', { purpose: 'checkpoint' }, 'bundle');
        expect(res.integrity.ok).toBe(false);
        if (!res.integrity.ok) {
            expect(res.integrity.code).toBe('kid_wrong_purpose');
        }
    });

    it('keys that declare no purpose are refused for both jobs', async () => {
        const base = caseOf('checkpointed-4').trustKeys;
        const res = await verifyAuditBundle({
            bundleBytes: bundleOf('checkpointed-4'),
            trustKeysManifest: { ...base, keys: base.keys.map(({ purpose: _purpose, ...rest }) => rest) },
            revocationPolicy: 'lenient',
        });
        expect(res.integrity.ok).toBe(false);
        if (!res.integrity.ok) {
            expect(res.integrity.code).toBe('kid_wrong_purpose');
        }
        expect(res.verdict?.failures).toContainEqual({ seq: 4, reason: 'kid_wrong_purpose' });
    });
});

describe('zarel verify — which keys may sign the transparency log', () => {
    it('only the checkpoint-purpose keys: a bundle key and a purpose-less key resolve to nothing', () => {
        const base = caseOf('checkpointed-4').trustKeys;
        const checkpoint = base.keys.find((k) => k.purpose === 'checkpoint')!;
        const bundle = base.keys.find((k) => k.purpose === 'bundle')!;
        const unlabelled = { ...checkpoint, kid: 'k_0000000000000000', purpose: undefined };
        const keys = logSigningKeys({ ...base, keys: [...base.keys, unlabelled] });
        expect([...keys.keys()]).toEqual([checkpoint.kid]);
        expect(keys.has(bundle.kid as string)).toBe(false);
    });
});
