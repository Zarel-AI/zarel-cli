// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import { registerAuditCheckpointsCommand } from './checkpoints';
import { registerAuditCoverageCommand } from './coverage';
import { registerAuditEvidenceCommand } from './evidence';
import { registerAuditListCommand } from './list';

/**
 * `zarel audit ...` — audit surfaces.
 *
 *   - `zarel audit list <log>`      → list rows of an audit table
 *                                     (binding_violations | topic_refusals)
 *   - `zarel audit evidence <log>`  → download a signed evidence bundle (.tar.gz)
 *                                     for an event hash-chain (AUDIT_LOG_NAMES)
 *   - `zarel audit checkpoints <log>` → download the chain's published signed checkpoints
 *                                     (no events); `--anonymous` for a reader with no account
 *   - `zarel audit coverage`        → how many recorded writes a hash chain attests, per table
 *
 * Verify a downloaded bundle offline with `zarel verify <file> --keys <trust-keys.json>`.
 */
export function registerAuditCommands(program: Command): void {
    const auditCmd = program
        .command('audit')
        .description('Audit surfaces: list privacy-preserving audit rows, download a signed evidence bundle or a chain\'s published checkpoints');

    registerAuditListCommand(auditCmd);
    registerAuditEvidenceCommand(auditCmd);
    registerAuditCheckpointsCommand(auditCmd);
    registerAuditCoverageCommand(auditCmd);
}
