// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * Minimal subdomain-origin builder, self-contained so the `zarel` CLI depends
 * only on published packages. Reads `ZAREL_BASE_DOMAIN` and
 * `ZAREL_PUBLIC_PROTOCOL` so the generated bundle README footer resolves the
 * deployment's docs URL.
 */

const DEFAULT_BASE_DOMAIN = 'zarel.local';
const DEFAULT_PROTOCOL = 'https';

function getBaseDomain(): string {
    const raw = process.env.ZAREL_BASE_DOMAIN ?? DEFAULT_BASE_DOMAIN;
    return raw.replace(/^\./, '').replace(/\/+$/, '');
}

function getPublicProtocol(): string {
    return process.env.ZAREL_PUBLIC_PROTOCOL ?? DEFAULT_PROTOCOL;
}

/** `${protocol}://${subdomain}.${baseDomain}` — no trailing path. */
export function buildSubdomainOrigin(subdomain: string): string {
    return `${getPublicProtocol()}://${subdomain}.${getBaseDomain()}`;
}
