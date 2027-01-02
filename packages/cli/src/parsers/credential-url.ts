// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno

/** Hosts that never leave this machine: the one place a credential may travel without TLS. */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * A URL a long-lived credential is sent to, or that the token it was exchanged for is: refused
 * unless it is `https` (plain `http` only to this machine), carries no credentials of its own, and
 * has no query or fragment. `origin` also refuses a path: the URL names a host, and the caller
 * appends its own.
 *
 * `name` is how the person set it (an environment variable or a config key), for the refusal. The
 * refusal never quotes the value: a URL pasted with credentials in it would be printed back.
 */
export function parseCredentialUrl(value: string, name: string, shape: 'origin' | 'base-url'): string {
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        throw new Error(`${name} is not a URL.`);
    }
    if (url.username !== '' || url.password !== '') {
        throw new Error(`${name} carries credentials in the URL. Remove them: the key is read from the environment.`);
    }
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))) {
        throw new Error(`${name} must be an https URL: a credential is sent to it.`);
    }
    if (url.search !== '' || url.hash !== '') {
        throw new Error(`${name} must carry no query and no fragment.`);
    }
    if (shape === 'origin') {
        if (url.pathname !== '/') throw new Error(`${name} must be an origin (https://host), with no path.`);
        return url.origin;
    }
    return value.replace(/\/+$/, '');
}
