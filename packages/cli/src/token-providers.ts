// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * Access tokens for a signed-in CLI, one per RESOURCE — the runtime origin, the admin origin, the
 * MCP server — each obtained from the stored refresh token and held IN MEMORY ONLY, until 60 s
 * before it expires. They are handed to the SDK as token providers, which it calls before every
 * request.
 *
 * ONE SESSION PER ISSUER, and its refreshes run ONE AT A TIME. The provider rotates the refresh
 * token on every use and treats a rotated one presented again as a replay that ends the whole grant;
 * so two resources refreshing in parallel from the same stored token would sign the person out.
 * Each refresh reads the stored token afresh and writes the rotated one back before the next runs.
 *
 * A refused refresh says "sign in again" and never falls back to another credential.
 */
import { ProviderError, refreshAccessToken, type TokenSet } from './oidc';
import { sessionFor, storeSession } from './credentials';

/** Renew an access token this long before it expires. */
const RENEW_MARGIN_MS = 60_000;

/** No stored session for the application, or one the provider no longer honours. */
export class SignInRequiredError extends Error {
    /** `reason`: what to do, naming the application: for the terminal. */
    constructor(readonly reason: string) {
        super('A sign-in is required');
        this.name = 'SignInRequiredError';
    }
}

/** Signed in, but the person's roles do not admit them to the resource asked for. */
export class NoAccessError extends Error {
    /** `reason`: who may not reach what: for the terminal. */
    constructor(readonly reason: string) {
        super('The person has no access to this resource');
        this.name = 'NoAccessError';
    }
}

export class LoginSession {
    private readonly held = new Map<string, { token: string; renewAt: number }>();
    private readonly pending = new Map<string, Promise<string>>();
    private turn: Promise<unknown> = Promise.resolve();

    /** `application` names the application in a message (its runtime origin). */
    constructor(readonly issuer: string, private readonly application: string) {}

    /** A token provider for `resource`, as the SDK takes one. */
    provider(resource: string): () => Promise<string> {
        return () => this.accessToken(resource);
    }

    /** An access token for `resource`: the held one, or a refreshed one. `fresh` skips the held one. */
    async accessToken(resource: string, options: { fresh?: boolean } = {}): Promise<string> {
        const held = this.held.get(resource);
        if (options.fresh !== true && held !== undefined && Date.now() < held.renewAt) return held.token;
        const inFlight = this.pending.get(resource);
        if (inFlight !== undefined) return await inFlight;
        const refreshing = this.turn.then(() => this.refresh(resource)).finally(() => this.pending.delete(resource));
        this.pending.set(resource, refreshing);
        this.turn = refreshing.catch(() => undefined);
        return await refreshing;
    }

    private async refresh(resource: string): Promise<string> {
        const stored = sessionFor(this.issuer);
        if (stored === undefined) {
            throw new SignInRequiredError(`Not signed in to ${this.application}. Run \`zarel login\`.`);
        }
        let tokens: TokenSet;
        try {
            tokens = await refreshAccessToken(this.issuer, stored.refresh_token, resource);
        } catch (error) {
            if (!(error instanceof ProviderError)) throw error;
            if (error.code === 'invalid_target') {
                // Signed in, and stays so: the person's roles do not admit them to this resource
                // (the contract plane's admission, as the Dashboard's). Signing in again changes nothing.
                throw new NoAccessError(
                    `${stored.person} has no access to the configuration of ${this.application} (invalid_target): their roles do not admit them to ${resource}.`,
                );
            }
            throw new SignInRequiredError(
                `The sign-in stored for ${this.application} was refused by its provider (${error.code}). Sign in again with \`zarel login\`.`,
            );
        }
        if (tokens.refresh_token !== undefined && tokens.refresh_token !== stored.refresh_token) {
            storeSession(this.issuer, { ...stored, refresh_token: tokens.refresh_token, obtained_at: new Date().toISOString() });
        }
        this.held.set(resource, { token: tokens.access_token, renewAt: Date.now() + tokens.expires_in * 1000 - RENEW_MARGIN_MS });
        return tokens.access_token;
    }
}
