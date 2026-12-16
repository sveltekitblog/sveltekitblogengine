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

export interface LinkedMediaItem {
    postId: string;
    postTitle: string;
    postSlug: string;
    type: 'image' | 'video' | 'iframe' | 'file';
    url: string;
    isInternal: boolean;
}

/** GET: Scan post HTML contents on demand to list embedded/linked media URLs. */
export const GET: RequestHandler = async ({ locals }) => {
    const db = locals.blogDb;
    if (!db) {
        return json({ error: 'Database not found' }, { status: 500 });
    }

    try {
        const { results: posts } = await db.prepare(
            'SELECT id, title, slug, content FROM posts WHERE content IS NOT NULL'
        ).all();

        const linkedMedia: LinkedMediaItem[] = [];
        const imgRegex = /<img[^>]+src=["']([^"']+)["']/gi;
        const videoRegex = /<video[^>]+src=["']([^"']+)["']/gi;
        const iframeRegex = /<iframe[^>]+src=["']([^"']+)["']/gi;
        const fileRegex = /<a[^>]+href=["']([^"']+)["']/gi;

        for (const post of (posts || []) as any[]) {
            const content = post.content || '';
            let match: RegExpExecArray | null;

            imgRegex.lastIndex = 0;
            while ((match = imgRegex.exec(content)) !== null) {
                linkedMedia.push({
                    postId: post.id,
                    postTitle: post.title,
                    postSlug: post.slug,
                    type: 'image',
                    url: match[1],
                    isInternal: match[1].includes('/images/') || match[1].startsWith('/images/'),
                });
            }

            videoRegex.lastIndex = 0;
            while ((match = videoRegex.exec(content)) !== null) {
                linkedMedia.push({
                    postId: post.id,
                    postTitle: post.title,
                    postSlug: post.slug,
                    type: 'video',
                    url: match[1],
                    isInternal: match[1].includes('/images/'),
                });
            }

            iframeRegex.lastIndex = 0;
            while ((match = iframeRegex.exec(content)) !== null) {
                linkedMedia.push({
                    postId: post.id,
                    postTitle: post.title,
                    postSlug: post.slug,
                    type: 'iframe',
                    url: match[1],
                    isInternal: false,
                });
            }

            fileRegex.lastIndex = 0;
            while ((match = fileRegex.exec(content)) !== null) {
                if (match[1].includes('/images/')) {
                    linkedMedia.push({
                        postId: post.id,
                        postTitle: post.title,
                        postSlug: post.slug,
                        type: 'file',
                        url: match[1],
                        isInternal: true,
                    });
                }
            }
        }

        return json({ linkedMedia });
    } catch (err: any) {
        console.error('Failed to scan linked media:', err);
        return json({ error: 'Failed to load linked media' }, { status: 500 });
    }
};
