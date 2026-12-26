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
import { extractHubPlainText } from '@blog/shared';

export const GET: RequestHandler = async ({ params, locals }) => {
    const db = locals.blogDb;
    if (!db) {
        return json({ error: 'Database not found' }, { status: 500 });
    }

    const postId = params.id?.trim();
    if (!postId) {
        return json({ error: 'Invalid post id' }, { status: 400 });
    }

    try {
        const [post, siteUrlRow, defaultLangRow] = await Promise.all([
            db
                .prepare(`
                    SELECT id, title, slug, excerpt, content, content_type, content_markdown,
                           category_slug, type, status, tags, lang
                    FROM posts
                    WHERE id = ?
                `)
                .bind(postId)
                .first<any>(),
            db
                .prepare("SELECT value FROM blog_settings WHERE key = 'siteUrl'")
                .first<{ value?: string }>()
                .catch(() => null),
            db
                .prepare('SELECT code FROM languages WHERE is_default = 1 LIMIT 1')
                .first<{ code?: string }>()
                .catch(() => null)
        ]);

        if (!post) {
            return json({ error: 'Post not found' }, { status: 404 });
        }

        const rawExcerpt = (post.excerpt || '').replace(/\s+/g, ' ').trim();
        const contentType = post.content_type || 'html';
        const rawBody = contentType === 'markdown' ? post.content_markdown : post.content;
        const summary = rawExcerpt
            ? rawExcerpt
            : extractHubPlainText(rawBody, contentType)
                  .replace(/\s+/g, ' ')
                  .trim()
                  .slice(0, 1600);

        return json(
            {
                post: {
                    id: post.id,
                    title: post.title || '',
                    slug: post.slug || '',
                    excerpt: summary,
                    content: '',
                    contentType,
                    categorySlug: post.category_slug || '',
                    type: post.type || 'post',
                    status: post.status || 'draft',
                    tags: post.tags || '',
                    lang: post.lang || 'ko'
                },
                siteUrl: siteUrlRow?.value || '',
                defaultLang: defaultLangRow?.code || 'ko'
            },
            {
                headers: {
                    'cache-control': 'no-store'
                }
            }
        );
    } catch (err) {
        console.error('[Share Snippet Error]:', err);
        return json({ error: 'Failed to load post share data' }, { status: 500 });
    }
};
