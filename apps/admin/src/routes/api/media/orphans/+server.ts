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
import {
    collectExistingPostSlugs,
    collectReferencedPostKeys,
    normalizeStorageKey,
    safeDecodeKey,
    scanAllPostKeys
} from '$lib/server/mediaOrphan';

const DELETE_BATCH_SIZE = 50;

function parsePostKeyMeta(key: string): { slug: string; variant: string } {
    const parts = key.split('/');
    return {
        slug: parts[1] || '',
        variant: parts[2] || 'other'
    };
}

/** GET: Scan `posts/` storage objects and report unreferenced orphan files (read-only). */
export const GET: RequestHandler = async ({ platform, locals }) => {
    const db = locals.blogDb ?? null;
    if (!db) {
        return json({ error: 'Database not found' }, { status: 500 });
    }

    try {
        const { results: settings } = await db
            .prepare("SELECT key, value FROM blog_settings WHERE key IN ('siteUrl', 'storage_type')")
            .all<{ key: string; value: string }>();

        let siteUrl = '';
        let storageType = 'kv';
        for (const row of settings || []) {
            if (row.key === 'siteUrl' && row.value) siteUrl = row.value;
            if (row.key === 'storage_type' && row.value) storageType = row.value;
        }
        if (siteUrl.endsWith('/')) siteUrl = siteUrl.slice(0, -1);

        const adapter = await getStorageAdapter(platform!, db);
        const [scanned, referencedKeys, existingSlugs] = await Promise.all([
            scanAllPostKeys(adapter),
            collectReferencedPostKeys(db),
            collectExistingPostSlugs(db)
        ]);

        const orphans = scanned.objects
            .filter((obj) => !referencedKeys.has(obj.key) && !referencedKeys.has(safeDecodeKey(obj.key)))
            .map((obj) => {
                const { slug, variant } = parsePostKeyMeta(obj.key);
                const postExists = Boolean(
                    slug && (existingSlugs.has(slug) || existingSlugs.has(safeDecodeKey(slug)))
                );
                return {
                    key: obj.key,
                    slug,
                    variant,
                    postExists,
                    size: obj.size,
                    uploaded: obj.uploaded,
                    url: adapter.getPublicUrl(obj.key, siteUrl),
                    previewUrl: `/images/${obj.key}`
                };
            });

        return json({
            orphans,
            totalScanned: scanned.objects.length,
            referencedCount: referencedKeys.size,
            orphanCount: orphans.length,
            storageType,
            truncated: scanned.truncated
        });
    } catch (e: any) {
        console.error('[Media Orphans Scan] Error:', e);
        return json({ error: 'Failed to scan orphan media', details: e.message }, { status: 500 });
    }
};

/** DELETE: Re-verify against DB and delete selected unreferenced `posts/` keys in batches. */
export const DELETE: RequestHandler = async ({ request, platform, locals }) => {
    const db = locals.blogDb ?? null;
    if (!db) {
        return json({ error: 'Database not found' }, { status: 500 });
    }

    try {
        const body = await request.json();
        const rawKeys = body?.keys;
        if (!Array.isArray(rawKeys) || rawKeys.length === 0) {
            return json({ error: 'No keys provided' }, { status: 400 });
        }

        const uniqueValidKeys = Array.from(
            new Set(rawKeys.map((k) => normalizeStorageKey(k)).filter((k): k is string => k !== null))
        );

        if (uniqueValidKeys.length === 0) {
            return json({ error: 'No valid posts/ keys provided' }, { status: 400 });
        }

        const referencedKeys = await collectReferencedPostKeys(db);
        const safeKeys = uniqueValidKeys.filter(
            (key) => !referencedKeys.has(key) && !referencedKeys.has(safeDecodeKey(key))
        );

        if (safeKeys.length > 0) {
            const adapter = await getStorageAdapter(platform!, db);
            for (let i = 0; i < safeKeys.length; i += DELETE_BATCH_SIZE) {
                await adapter.delete(safeKeys.slice(i, i + DELETE_BATCH_SIZE));
            }
        }

        return json({
            success: true,
            deleted: safeKeys.length,
            skippedReferenced: uniqueValidKeys.length - safeKeys.length
        });
    } catch (e: any) {
        console.error('[Media Orphans Delete] Error:', e);
        return json({ error: 'Failed to delete orphan media', details: e.message }, { status: 500 });
    }
};
