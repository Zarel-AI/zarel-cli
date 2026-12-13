// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/**
 * `zarel audit checkpoints`: the anonymous session it opens for a reader with no account,
 * and every page it follows. `fetch` is stubbed at the network edge; the SDK in between is real.
 */
import { Zarel } from '@zarel-ai/sdk';
import { readAllPages } from '../src/commands/audit/checkpoints';
import { readerClient } from '../src/client';
import { coverageRows } from '../src/commands/audit/coverage';

type MockFetch = jest.Mock<Promise<Response>, [input: string | URL | Request, init?: RequestInit]>;

const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function page(seq: number, next: string | null): unknown {
    return {
        success: true,
        data: {
            log: 'flows',
            checkpoints: [{ tenant_name: 't', log_name: 'flows', seq, head_hash: 'h', prev_checkpoint_hash: null, checkpoint_hash: 'c', window_id: 'w', kid: 'k', signature_b64: 's', signed_at: '2026-10-07T10:00:00.000Z' }],
            anchors: { schema_version: 1, merkle_scheme: 'rfc6962', window_anchors: [], inclusions: [] },
            next_cursor: next,
        },
    };
}


/** The URL a `fetch` was called with, whatever form it took. */
const urlOf = (input: string | URL | Request): string =>
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

describe('zarel audit checkpoints', () => {
    it('--anonymous reads through the SDK\'s anonymous client: the session first, with no credential, then the heads with it', async () => {
        const previous = { base: process.env.ZAREL_BASE_URL, token: process.env.ZAREL_RUNTIME_API_KEY };
        process.env.ZAREL_BASE_URL = 'https://acme.test/v1';
        process.env.ZAREL_RUNTIME_API_KEY = 'zrl_sk_stored-credential';
        const spy = jest.spyOn(globalThis, 'fetch').mockImplementation((input) => Promise.resolve(
            new URL(urlOf(input)).pathname.endsWith('/auth/anonymous')
                ? json({ success: true, data: { access_token: 'anon.jwt', expires_in: 900, token_type: 'Bearer', user: { name: 'anonymous' } } })
                : json(page(1, null)),
        ));
        try {
            await readAllPages(readerClient(true), 'flows', {});
            const calls = spy.mock.calls.map((c) => [new URL(urlOf(c[0])).pathname, (c[1]?.headers as Record<string, string> | undefined)?.Authorization]);
            expect(calls).toEqual([['/v1/auth/anonymous', undefined], ['/v1/runtime/audit/flows/checkpoints', 'Bearer anon.jwt']]);
        } finally {
            spy.mockRestore();
            process.env.ZAREL_BASE_URL = previous.base;
            process.env.ZAREL_RUNTIME_API_KEY = previous.token;
            if (previous.base === undefined) delete process.env.ZAREL_BASE_URL;
            if (previous.token === undefined) delete process.env.ZAREL_RUNTIME_API_KEY;
        }
    });

    it('follows next_cursor to the last page and keeps every page whole', async () => {
        const answers = [page(1, 'c1'), page(2, 'c2'), page(3, null)];
        const fetchFn: MockFetch = jest.fn<Promise<Response>, [input: string | URL | Request, init?: RequestInit]>(() => Promise.resolve(json(answers.shift())));
        const zarel = new Zarel({ runtimeToken: 'anon.jwt', runtimeBaseUrl: 'https://acme.test/v1', maxRetries: 0, fetch: fetchFn });
        const pages = await readAllPages(zarel, 'flows', { from: 1 });
        expect(pages.map((p) => p.checkpoints[0]!.seq)).toEqual([1, 2, 3]);
        expect(pages[0]!.anchors).toEqual({ schema_version: 1, merkle_scheme: 'rfc6962', window_anchors: [], inclusions: [] });
        const cursors = fetchFn.mock.calls.map((c) => new URL(c[0] as string).searchParams.get('cursor'));
        expect(cursors).toEqual([null, 'c1', 'c2']);
        // The widest page the route answers, so a year of hourly heads is a few requests.
        expect(fetchFn.mock.calls.map((c) => new URL(c[0] as string).searchParams.get('limit'))).toEqual(['500', '500', '500']);
        expect(new URL(fetchFn.mock.calls[2]![0] as string).searchParams.get('from')).toBe('1');
    });
});

describe('zarel audit coverage', () => {
    it('renders one row per table, the unchained ones named so, and the totals last', () => {
        const rows = coverageRows({
            from: '2026-09-01T00:00:00.000Z', to: '2026-10-01T00:00:00.000Z',
            tables: [
                { table: 'runtime.records', attested_by: ['state_machine'], reason: 'r', mirror_rows: 10, attested_rows: 4 },
                { table: 'contract.entities', attested_by: [], reason: 'configuration', mirror_rows: 3, attested_rows: 0 },
            ],
            totals: { mirror_rows: 13, attested_rows: 4 },
        });
        expect(rows).toEqual([
            { table: 'runtime.records', attested: 4, writes: 10, attested_by: 'state_machine' },
            { table: 'contract.entities', attested: 0, writes: 3, attested_by: 'unchained' },
            { table: 'TOTAL', attested: 4, writes: 13, attested_by: '' },
        ]);
    });
});
