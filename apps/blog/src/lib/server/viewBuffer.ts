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

import type { D1Database } from '@cloudflare/workers-types';
import { generateSidebarSnapshot } from '@blog/shared';

/**
 * Immediate D1 persistence is used in Cloudflare Workers; no views are held in isolate memory.
 */
export function getPendingViews(_postId: string): number {
    return 0;
}

export async function flushViewBuffer(_blogD1?: D1Database, _userD1?: D1Database): Promise<void> {
    return;
}

const SNAPSHOT_MIN_INTERVAL_MS = 5 * 60 * 1000;
let lastSnapshotRefreshAt = 0;

/**
 * Persist a page view immediately to USER_DB (daily statistics) and BLOG_DB (post view_count).
 */
export async function recordView(
    blogD1: D1Database | undefined,
    userD1: D1Database | undefined,
    postId: string,
    lang: string,
    waitUntil?: (promise: Promise<unknown>) => void
): Promise<void> {
    const today = new Date().toISOString().split('T')[0];
    const writes: Promise<unknown>[] = [];

    if (userD1) {
        writes.push(
            userD1.prepare(`
                INSERT INTO post_views (post_id, lang, date, views)
                VALUES (?, ?, ?, 1)
                ON CONFLICT(post_id, date) DO UPDATE SET
                    views = post_views.views + 1,
                    lang = excluded.lang
            `).bind(postId, lang, today).run()
        );
    }

    if (blogD1) {
        writes.push(
            blogD1.prepare(`
                UPDATE posts
                SET view_count = COALESCE(view_count, 0) + 1
                WHERE id = ?
            `).bind(postId).run()
        );
    }

    await Promise.all(writes);

    const now = Date.now();
    if (blogD1 && now - lastSnapshotRefreshAt >= SNAPSHOT_MIN_INTERVAL_MS) {
        lastSnapshotRefreshAt = now;
        const snapshotTask = generateSidebarSnapshot(blogD1).catch(err => {
            console.error('[ViewBuffer] Failed to refresh sidebar snapshot:', err);
        });
        if (waitUntil) {
            waitUntil(snapshotTask);
        }
    }
}
