// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { thrownTextOf, ZarelAuthError, type PlatformApi } from '@zarel-ai/sdk';
import { handleCommandError } from '../../error-handler';
import { createPlatformClient } from '../../platform-client';

/** The platform API key was refused: what that means and what the person does, never the key. */
export class PlatformKeyRefusedError extends Error {
    constructor(readonly reason: string) {
        super('The platform API key was refused');
        this.name = 'PlatformKeyRefusedError';
    }
}

/**
 * A refused credential on the tenant API is the key's: unknown, revoked, or exchanged on an identity
 * host that is not its tenant's. Every one answers alike, so the person is told all three and what
 * to do. Anything else is rendered as it came.
 */
function explained(err: unknown): unknown {
    if (!(err instanceof ZarelAuthError) || err.code !== 'unauthorized') return err;
    return new PlatformKeyRefusedError(
        `The platform API key in ZAREL_PLATFORM_API_KEY was refused (${thrownTextOf(err)}). It is unknown or revoked, or the identity origin `
        + 'is not its tenant\'s. Check `zarel config get platformIdentityOrigin` and `zarel config get tenant`, or ask the installation\'s administrator for a new key.',
    );
}

/** Run one tenant API call under the configured platform key, and render whatever it throws. */
export async function answering(work: (platform: PlatformApi) => Promise<void>): Promise<void> {
    try {
        await work(createPlatformClient());
    } catch (err) {
        handleCommandError(explained(err));
    }
}
