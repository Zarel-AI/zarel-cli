// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Command } from 'commander';
import { handleCommandError } from '../../error-handler';
import { printStdout } from '../../printers/stdout';

/**
 * `zarel trust-keys fetch <deployment-host>`.
 *
 * Downloads the deployment's `.well-known/zarel-trust-keys.json`, validates
 * its schema (best-effort here; the standalone `zarel verify` command runs
 * the full validator), and writes it to
 * `~/.zarel/trust-keys/<deployment>.json`.
 *
 * `<deployment-host>` is the public-facing host (e.g., `acme.example`), and only that: it builds
 * both the address and the default output path, so it is judged by `deploymentHostOf`. What the
 * person then trusts is what the host they named answers, so a redirect is not followed, and reads
 * as the failed answer it is. The fetch is plain HTTPS; no auth required (the file is public).
 */
export function registerTrustKeysFetchCommand(trustKeysCmd: Command): void {
    trustKeysCmd
        .command('fetch <deployment>')
        .description('Download a deployment\'s public trust-keys manifest')
        .option('-o, --output <path>', 'Override the default output path (~/.zarel/trust-keys/<deployment>.json)')
        .action(async (deployment: string, opts: { output?: string }) => {
            try {
                const host = deploymentHostOf(deployment);
                const url = `https://${host}/.well-known/zarel-trust-keys.json`;
                const res = await fetch(url, { redirect: 'manual' });
                if (!res.ok) {
                    throw new Error(`Failed to fetch ${url} — HTTP ${res.status}`);
                }
                const text = await res.text();
                // `unknown`, not `any`: `JSON.parse` hands back a value nobody has checked, and
                // the shape test below is what makes it a manifest.
                const parsed: unknown = JSON.parse(text);
                const manifest = parsed as { schema_version?: unknown; keys?: unknown } | null;
                if (!manifest?.schema_version || !Array.isArray(manifest.keys)) {
                    throw new Error(`Manifest at ${url} did not match the trust-keys schema (schema_version + keys[] required).`);
                }
                const outPath = opts.output ?? defaultOutputPath(host);
                fs.mkdirSync(path.dirname(outPath), { recursive: true });
                fs.writeFileSync(outPath, text);
                printStdout(`Wrote trust-keys manifest to ${outPath} (${manifest.keys.length} keys)`);
            } catch (err) {
                handleCommandError(err);
            }
        });
}

/**
 * The host `deployment` names, as the URL parser normalizes it, or a refusal. `evil.example/x#` would
 * fetch another path, `user@evil.example` another host and `acme.example/../../x` would write outside
 * the trust-keys directory: anything that ends the authority, which the parser also drops whitespace
 * around, is no host. A name of only dots parses, and is a path segment, not a host.
 */
export function deploymentHostOf(deployment: string): string {
    const refused = new Error(`"${deployment}" is not a deployment host: name it as host or host:port, e.g. acme.example.`);
    let host: string;
    try {
        host = new URL(`https://${deployment}`).host;
    } catch {
        throw refused;
    }
    if (/[\s/\\?#@]/.test(deployment) || /^\.+(:|$)/.test(host)) throw refused;
    return host;
}

function defaultOutputPath(deployment: string): string {
    return path.join(os.homedir(), '.zarel', 'trust-keys', `${deployment}.json`);
}
