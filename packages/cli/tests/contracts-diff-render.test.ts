// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
// `zarel contracts diff` renders the version diff the server answers (ADR-0150 D1): the version in
// force against the version the publication would record, change by change, by section.
import { renderDiffMarkdown } from '../src/commands/contracts';

const BASE = 'a'.repeat(64);
const PROPOSED = 'b'.repeat(64);

describe('renderDiffMarkdown', () => {
    it('names both versions and lists each change under its section', () => {
        const out = renderDiffMarkdown({
            base_hash: BASE,
            proposed_hash: PROPOSED,
            base_labels_hash: BASE,
            proposed_labels_hash: BASE,
            changes: [
                { section: 'roles', path: 'roles/auditor', kind: 'added', before: null, after: { name: 'auditor' }, versioned: true, human_summary: { en: 'Added roles/auditor', es: 'Se agrega roles/auditor' } },
                { section: 'roles', path: 'roles/owner/label', kind: 'modified', before: 'Owner', after: 'Admin', versioned: true, human_summary: { en: 'Modified roles/owner/label', es: 'Se modifica roles/owner/label' } },
                { section: 'entities', path: 'entities/order', kind: 'removed', before: { name: 'order' }, after: null, versioned: true, human_summary: { en: 'Removed entities/order', es: 'Se quita entities/order' } },
            ],
            hidden_sections: [],
        });

        expect(out.split('\n')).toEqual([
            '# Spec diff',
            '',
            `Current deployed: ${BASE.slice(0, 12)}...`,
            `Local file: ${PROPOSED.slice(0, 12)}...`,
            '',
            '## Roles',
            '- + `roles/auditor` — Added roles/auditor',
            '- ~ `roles/owner/label` — Modified roles/owner/label',
            '',
            '## Entities',
            '- - `entities/order` — Removed entities/order',
        ]);
    });

    it('says so when nothing changes, and when no version is deployed yet', () => {
        const out = renderDiffMarkdown({ base_hash: null, proposed_hash: PROPOSED, base_labels_hash: null, proposed_labels_hash: BASE, changes: [], hidden_sections: [] });

        expect(out).toContain('Current deployed: none (this would be the first version)');
        expect(out.endsWith('No changes in the sections you may read.')).toBe(true);
    });

    it('names the sections hidden from the caller, never "no changes" over a change it may not read', () => {
        expect(renderDiffMarkdown({ base_hash: BASE, proposed_hash: BASE, base_labels_hash: BASE, proposed_labels_hash: BASE, changes: [], hidden_sections: ['llm'] }))
            .toContain('Hidden: it also changes sections you may not read: llm.');
    });

    it('says a change outside the version leaves it where it stands, and marks each change the version does not cover', () => {
        const out = renderDiffMarkdown({
            base_hash: BASE, proposed_hash: BASE, base_labels_hash: BASE, proposed_labels_hash: BASE,
            changes: [{ section: 'llm', path: 'llm/services/primary/model', kind: 'modified', before: 'gemini-base', after: 'gemini-next', versioned: false, human_summary: { en: 'Modified llm/services/primary/model', es: 'Se modifica llm/services/primary/model' } }],
            hidden_sections: [],
        });
        expect(out).toContain('The contract version does not move');
        expect(out).toContain('- ~ `llm/services/primary/model` — Modified llm/services/primary/model (outside the version)');
    });
});
