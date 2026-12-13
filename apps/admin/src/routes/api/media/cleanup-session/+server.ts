/**
 * Copyright (C) 2026 SvelteKit Blog Engine
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getStorageAdapter } from '$lib/server/storageAdapter';
import { collectReferencedPostKeys, normalizeStorageKey, safeDecodeKey } from '$lib/server/mediaOrphan';

const MAX_SESSION_CLEANUP_KEYS = 100;

/** Delete unsaved editor-session uploaded `posts/` keys after verifying none are referenced in DB. */
export const POST: RequestHandler = async ({ request, platform, locals }) => {
    const db = locals.blogDb ?? null;
    if (!db) {
        return json({ error: 'Database not found' }, { status: 500 });
    }

    try {
        const rawBody = await request.text();
        if (!rawBody.trim()) {
            return json({ success: true, deleted: 0, skippedReferenced: 0 });
        }

        let parsed: any;
        try {
            parsed = JSON.parse(rawBody);
        } catch {
            return json({ error: 'Invalid JSON payload' }, { status: 400 });
        }

        if (!Array.isArray(parsed?.keys) || parsed.keys.length === 0) {
            return json({ success: true, deleted: 0, skippedReferenced: 0 });
        }

        const candidateSet = new Set<string>();
        for (const rawKey of parsed.keys) {
            const norm = normalizeStorageKey(rawKey);
            if (norm) {
                candidateSet.add(norm);
                if (candidateSet.size >= MAX_SESSION_CLEANUP_KEYS) break;
            }
        }

        const candidateKeys = Array.from(candidateSet);
        if (candidateKeys.length === 0) {
            return json({ success: true, deleted: 0, skippedReferenced: 0 });
        }

        const referencedKeys = await collectReferencedPostKeys(db);
        const safeKeys = candidateKeys.filter(
            (key) => !referencedKeys.has(key) && !referencedKeys.has(safeDecodeKey(key))
        );

        if (safeKeys.length > 0) {
            const adapter = await getStorageAdapter(platform!, db);
            await adapter.delete(safeKeys);
        }

        return json({
            success: true,
            deleted: safeKeys.length,
            skippedReferenced: candidateKeys.length - safeKeys.length
        });
    } catch (e: any) {
        console.error('[Media Session Cleanup] Error:', e);
        return json({ error: 'Failed to cleanup session media', details: e.message }, { status: 500 });
    }
};
