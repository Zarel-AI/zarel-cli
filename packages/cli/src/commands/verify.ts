// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import * as fs from 'node:fs';
import { Command } from 'commander';
import { handleCommandError } from '../error-handler';
import { printStdout, printStderr } from '../printers/stdout';
import { verifyBundle } from '../lib/bundle-verifier';
import { verifyAuditBundle, renderAnchoring, renderCustody, renderDecisions, renderNonEquivocation, parseWitnessPolicy, type AnchoringOutcome, type CustodyOutcome, type DecisionEvidenceOutcome, type NonEquivocationOutcome, type PublishedHeadsOutcome } from '../lib/audit-bundle-verifier';

/** Parse one-or-more PEM CERTIFICATE blocks into DER bytes (pinned TSA roots). */
function parsePemCerts(pem: string): Uint8Array[] {
    const blocks = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? [];
    return blocks.map((block) => {
        const body = block.replace(/-----(BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '');
        return new Uint8Array(Buffer.from(body, 'base64'));
    });
}

/** Print the anchoring outcome; returns false on a tamper (caller exits non-zero). */
function printAnchoring(anchoring: AnchoringOutcome): boolean {
    const { stdout, stderr, ok } = renderAnchoring(anchoring);
    stdout.forEach(printStdout);
    stderr.forEach(printStderr);
    return ok;
}

/** Print what decided the events; returns false when the join or its chain fails. */
function printDecisions(outcome: DecisionEvidenceOutcome): boolean {
    const { stdout, stderr, ok } = renderDecisions(outcome);
    stdout.forEach(printStdout);
    stderr.forEach(printStderr);
    return ok;
}

/** Print what the custody chain says over the bundle's interval; returns false when its chain, signatures or replay fail. */
function printCustody(outcome: CustodyOutcome): boolean {
    const { stdout, stderr, ok } = renderCustody(outcome);
    stdout.forEach(printStdout);
    stderr.forEach(printStderr);
    return ok;
}

/** Print the transparency-log outcome; returns false on a tamper (caller exits non-zero). */
function printNonEquivocation(outcome: NonEquivocationOutcome): boolean {
    const { stdout, stderr, ok } = renderNonEquivocation(outcome);
    stdout.forEach(printStdout);
    stderr.forEach(printStderr);
    return ok;
}

/**
 * Print the published-heads outcome; returns false when the bundle diverges from a
 * published head, no published head falls inside it, or a published page's anchor is tampered.
 */
function printPublishedHeads(outcome: PublishedHeadsOutcome): boolean {
    const { verdict } = outcome;
    let ok = verdict.ok;
    if (verdict.ok) {
        printStdout(`✓ Agrees with ${verdict.headsMatched} published head(s); ${verdict.headsNotCovered} published head(s) fall outside this bundle.`);
    } else {
        printStderr(`✗ Published heads verification FAILED (${verdict.failures.length} anomalies):`);
        for (const f of verdict.failures) {
            printStderr(f.seq < 0 ? `  ${f.reason}` : `  seq ${f.seq}: ${f.reason}`);
        }
    }
    outcome.anchoring.forEach((anchoring, i) => {
        if (anchoring.status === 'none') return;
        printStdout(`  Published page ${i + 1} anchoring:`);
        if (!printAnchoring(anchoring)) ok = false;
    });
    return ok;
}

/**
 * `zarel verify <bundle-path>` — verify a trace evidence bundle or an audit
 * tamper-evidence bundle.
 *
 * Standalone (offline) verifier. Reads the .tar.gz; if it is an AUDIT evidence
 * bundle (contains events.json) it recomputes the hash-chain + validates the
 * checkpoints via `@zarel-ai/audit-chain`'s `verifyChain`, reporting any tampering at the exact
 * sequence position. Otherwise it falls back to the trace-bundle integrity
 * check. Exits 0 on success; 1 on any failure.
 *
 * Defensive design: NO HTTP calls. The trust-keys path is supplied via
 * `--keys <path>` (typically the file written by `zarel trust-keys fetch`), and
 * published heads via `--checkpoints <path>` (the file `zarel audit checkpoints`
 * writes): the bundle must agree with every published head inside its range.
 */
export function registerVerifyCommand(program: Command): void {
    program
        .command('verify <bundle>')
        .description('Verify an evidence bundle offline (trace bundles and audit bundles)')
        .requiredOption('--keys <path>', 'Path to a trust-keys manifest JSON file')
        .option('--tsa-roots <path>', 'Path to pinned RFC 3161 TSA root certificate(s) (PEM) to verify external timestamp anchoring')
        .option('--witness-policy <path>', 'Path to a named witness-policy JSON to verify transparency-log non-equivocation')
        .option('--checkpoints <path>', 'Path to published checkpoints (`zarel audit checkpoints`): fail if the bundle diverges from a published head')
        .option('--revocation <mode>', 'Revocation policy: "lenient" (honest-degraded, default) or "strict" (compliance: every anchored/renewal token must carry a positive non-revocation proof)', 'lenient')
        .action(async (bundlePath: string, opts: { keys: string; tsaRoots?: string; witnessPolicy?: string; revocation: string; checkpoints?: string }) => {
            try {
                if (opts.revocation !== 'lenient' && opts.revocation !== 'strict') {
                    throw new Error('--revocation must be "lenient" or "strict"');
                }
                const revocationPolicy = opts.revocation;
                const bundleBytes = new Uint8Array(fs.readFileSync(bundlePath));
                const trustKeysJson: unknown = JSON.parse(fs.readFileSync(opts.keys, 'utf8'));
                const pinnedTsaRoots = opts.tsaRoots ? parsePemCerts(fs.readFileSync(opts.tsaRoots, 'utf8')) : [];
                const witnessPolicy = opts.witnessPolicy ? parseWitnessPolicy(JSON.parse(fs.readFileSync(opts.witnessPolicy, 'utf8'))) : null;

                const publishedCheckpoints: unknown = opts.checkpoints ? JSON.parse(fs.readFileSync(opts.checkpoints, 'utf8')) : undefined;

                const audit = await verifyAuditBundle({
                    bundleBytes, trustKeysManifest: trustKeysJson, pinnedTsaRoots, witnessPolicy, revocationPolicy,
                    ...(publishedCheckpoints !== undefined ? { publishedCheckpoints } : {}),
                });

                if (audit.isAuditBundle && audit.verdict) {
                    const { verdict, integrity } = audit;
                    if (!integrity.ok) {
                        printStderr(`✗ Bundle integrity failed: ${integrity.code}`);
                        printStderr(`  ${integrity.message}`);
                        process.exitCode = 1;
                        return;
                    }
                    if (verdict.ok) {
                        const attested = verdict.attestedRange;
                        const tail = verdict.unattestedTail;
                        printStdout(tail === null
                            ? `✓ Audit chain ${bundlePath} verified and attested.`
                            : `✓ Audit chain ${bundlePath} verified; attested only up to seq ${attested ? attested.to : '(none)'}.`);
                        printStdout(`  Attested seq: ${attested ? `${attested.from}..${attested.to}` : '(empty)'}`);
                        if (tail !== null) {
                            // Hash-consistent, and covered by no signature: a truncated or rewritten
                            // tail would read exactly the same, so it is never called attested.
                            printStdout(`  ⚠ Not attested: seq ${tail.from}..${tail.to} — no checkpoint signs it yet.`);
                        }
                        printStdout(`  Checkpoints verified: ${verdict.checkpointsVerified}`);
                        if (verdict.keyKid) printStdout(`  Signed by: ${verdict.keyKid}`);
                        // Terminality is proven from the SIGNATURE, offline.
                        if (verdict.terminal) {
                            printStdout(
                                verdict.terminal.kind === 'empty_chain'
                                    ? '  ⛔ Terminally sealed (EMPTY chain — signed "no events ever existed").'
                                    : '  ⛔ Terminally sealed — this chain is closed; no further events can be appended.',
                            );
                        }
                    } else if (verdict.failures.every((f) => f.reason === 'no_verified_checkpoint')) {
                        // Consistent, and signed by nothing: self-consistency is not authenticity, so
                        // it does not verify, and it is said for what it is rather than as tampering.
                        const tail = verdict.unattestedTail;
                        printStderr(`⚠ Audit chain ${bundlePath} is internally consistent but UNATTESTED.`);
                        printStderr(`  Not attested: ${tail ? `seq ${tail.from}..${tail.to}` : '(empty)'} — no verified checkpoint signs any of it.`);
                        process.exitCode = 1;
                    } else {
                        printStderr(`✗ Audit chain verification FAILED (${verdict.failures.length} anomalies):`);
                        for (const f of verdict.failures) {
                            printStderr(`  seq ${f.seq}: ${f.reason}`);
                        }
                        process.exitCode = 1;
                    }

                    // Anchoring is a separable assurance — reported even
                    // when chain verification failed; a tampered anchor exits non-zero.
                    if (!printAnchoring(audit.anchoring)) {
                        process.exitCode = 1;
                    }
                    // Transparency-log non-equivocation — also separable;
                    // a tampered proof / forged cosignature exits non-zero, a sub-floor or
                    // absent policy degrades to the TSA anchor label (exit 0).
                    if (!printNonEquivocation(audit.nonEquivocation)) {
                        process.exitCode = 1;
                    }
                    if (audit.publishedHeads && !printPublishedHeads(audit.publishedHeads)) {
                        process.exitCode = 1;
                    }
                    // Which version decided each event, and who let it run — offline.
                    if (!printDecisions(audit.decisions)) {
                        process.exitCode = 1;
                    }
                    // What the deployment's custody chain says of the contract layer over the same interval.
                    if (!printCustody(audit.custody)) {
                        process.exitCode = 1;
                    }
                    return;
                }
                if (opts.checkpoints) {
                    throw new Error('--checkpoints applies to an audit evidence bundle; this is not one.');
                }

                // Trace bundle fallback.
                const result = await verifyBundle({ bundleBytes, trustKeysManifest: trustKeysJson });
                if (result.ok) {
                    printStdout(`✓ Bundle ${bundlePath} verified.`);
                    printStdout(`  Trace:  ${result.traceId}`);
                    printStdout(`  Tenant: ${result.tenant}`);
                    printStdout(`  Signed by: ${result.kid}`);
                } else {
                    printStderr(`✗ Verification failed: ${result.code}`);
                    printStderr(`  ${result.message}`);
                    process.exitCode = 1;
                }
            } catch (err) {
                handleCommandError(err);
            }
        });
}
