// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * Copy-module skeleton.
 *
 * English-default user-facing strings emitted by the CLI for the new
 * trace / dry-run / bundle surfaces. Each module is a flat object
 * whose keys are the message identifiers; consumers can override per-key
 * without forking the module. v1 ships English only — other-locale
 * translations are a purely additive future capability.
 *
 * No string literal in `src/commands/**` should bypass these
 * modules.
 */

export { traceMessages } from './trace-messages';
export type { TraceMessages } from './trace-messages';

export { dryRunMessages } from './dry-run-messages';
export type { DryRunMessages } from './dry-run-messages';

export { bundleMessages } from './bundle-messages';
export type { BundleMessages } from './bundle-messages';
