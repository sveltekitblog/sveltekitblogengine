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

import type { StorageAdapter, StorageObject } from '$lib/server/storageAdapter';

const MEDIA_VARIANTS = ['desktop', 'mobile', 'thumbnail', 'original'] as const;
const MAX_SCAN_PAGES = 200;

/** Safely decode percent-encoded storage keys without throwing on malformed sequences. */
export function safeDecodeKey(key: string): string {
    try {
        return decodeURIComponent(key);
    } catch {
        return key;
    }
}

/**
 * Normalize a storage key or URL into a canonical `posts/...` key.
 * Returns null for keys outside `posts/`, directory markers, or traversal patterns.
 */
export function normalizeStorageKey(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim().replace(/&quot;/g, '');
    if (!trimmed) return null;

    const withoutQuery = trimmed.split('?')[0].split('#')[0].replace(/^\/+/, '');
    const postsIdx = withoutQuery.indexOf('posts/');
    if (postsIdx === -1) return null;

    const key = withoutQuery.slice(postsIdx);
    if (!key.startsWith('posts/') || key.endsWith('/') || key.includes('..') || key.includes('\\')) {
        return null;
    }
    return key;
}

/**
 * Expand `posts/{slug}/{variant}/{file}` into all four generated image variants
 * so that `mobile`/`thumbnail`/`original` siblings referenced via `desktop` are never marked orphan.
 */
export function expandVariantSiblings(key: string): string[] {
    const match = key.match(/^posts\/([^/]+)\/(desktop|mobile|thumbnail|original)\/(.+)$/);
    if (!match) return [key];
    const [, slug, , filename] = match;
    return MEDIA_VARIANTS.map((variant) => `posts/${slug}/${variant}/${filename}`);
}

/**
 * Collect all storage keys referenced anywhere in `posts` (published, draft, scheduled)
 * or `blog_settings`, including all sibling image variants.
 */
export async function collectReferencedPostKeys(db: any): Promise<Set<string>> {
    const referenced = new Set<string>();
    if (!db) return referenced;

    const addNormalized = (rawCandidate: unknown) => {
        const norm = normalizeStorageKey(rawCandidate);
        if (!norm) return;
        for (const sibling of expandVariantSiblings(norm)) {
            referenced.add(sibling);
        }
        const decoded = safeDecodeKey(norm);
        if (decoded !== norm) {
            for (const sibling of expandVariantSiblings(decoded)) {
                referenced.add(sibling);
            }
        }
    };

    const addTextRefs = (text: string | null | undefined) => {
        if (!text || typeof text !== 'string') return;
        const normalizedText = text
            .replace(/&amp;/gi, '&')
            .replace(/&#39;/g, "'")
            .replace(/&quot;/gi, '"');

        const regex = /(?:^|[\s"'(\[=,/])(posts\/[^\s"'<>)\]#?&]+)/gi;
        let match: RegExpExecArray | null;
        while ((match = regex.exec(normalizedText)) !== null) {
            addNormalized(match[1]);
        }

        // Also parse full HTML attribute values (src/data-original/href) so special characters are never truncated
        const attrRegex = /(?:src|data-original|href)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi;
        while ((match = attrRegex.exec(normalizedText)) !== null) {
            const attrVal = match[1] || match[2];
            if (attrVal && attrVal.includes('posts/')) {
                addNormalized(attrVal);
            }
        }
    };

    const { results: posts } = await db
        .prepare('SELECT content, content_markdown, featured_image FROM posts')
        .all();

    for (const post of (posts || []) as any[]) {
        addTextRefs(post.content);
        addTextRefs(post.content_markdown);
        addTextRefs(post.featured_image);
    }

    try {
        const { results: settings } = await db
            .prepare("SELECT value FROM blog_settings WHERE value LIKE '%posts/%'")
            .all();
        for (const row of (settings || []) as any[]) {
            addTextRefs(row.value);
        }
    } catch (e) {
        console.warn('[MediaOrphan] Failed to scan blog_settings:', e);
    }

    return referenced;
}

/** Collect all existing post slugs in D1 (published, draft, scheduled) to flag active-slug orphans. */
export async function collectExistingPostSlugs(db: any): Promise<Set<string>> {
    const slugs = new Set<string>();
    if (!db) return slugs;
    try {
        const { results } = await db
            .prepare("SELECT DISTINCT slug FROM posts WHERE slug IS NOT NULL AND slug != ''")
            .all();
        for (const row of (results || []) as any[]) {
            if (typeof row?.slug === 'string' && row.slug.trim()) {
                const raw = row.slug.trim();
                slugs.add(raw);
                const decoded = safeDecodeKey(raw);
                if (decoded !== raw) {
                    slugs.add(decoded);
                }
            }
        }
    } catch (e) {
        console.warn('[MediaOrphan] Failed to collect existing post slugs:', e);
    }
    return slugs;
}

/**
 * Scan all file keys under `posts/` across both flat-list adapters (KV)
 * and delimiter-based folder adapters (R2, ImageKit, Supabase).
 */
export async function scanAllPostKeys(
    adapter: StorageAdapter
): Promise<{ objects: StorageObject[]; truncated: boolean; pagesScanned: number }> {
    const queue: string[] = ['posts/'];
    const visited = new Set<string>();
    const seenKeys = new Set<string>();
    const objects: StorageObject[] = [];
    let truncated = false;
    let pagesScanned = 0;

    while (queue.length > 0 && !truncated) {
        const prefix = queue.shift()!;
        if (visited.has(prefix)) continue;
        visited.add(prefix);

        let cursor: string | undefined;
        do {
            pagesScanned++;
            const result = await adapter.list(prefix, cursor, { action: 'orphan-scan' });
            if (result.disabled) {
                throw new Error(result.disabledReason || 'Storage listing is disabled');
            }

            for (const obj of result.objects || []) {
                const norm = normalizeStorageKey(obj.key);
                if (norm && !seenKeys.has(norm)) {
                    seenKeys.add(norm);
                    objects.push({ ...obj, key: norm });
                }
            }

            for (const folder of result.folders || []) {
                const normFolder = String(folder).replace(/^\/+/, '');
                if (normFolder.startsWith('posts/') && !visited.has(normFolder)) {
                    queue.push(normFolder);
                }
            }

            cursor = result.truncated ? result.cursor : undefined;
            if (cursor && pagesScanned >= MAX_SCAN_PAGES) {
                truncated = true;
                break;
            }
        } while (cursor);

        if (queue.length > 0 && pagesScanned >= MAX_SCAN_PAGES) {
            truncated = true;
            break;
        }
    }

    return { objects, truncated, pagesScanned };
}
