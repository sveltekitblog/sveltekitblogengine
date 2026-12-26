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

import type { PageServerLoad, Actions } from './$types';
import { error, fail, redirect } from '@sveltejs/kit';
import { parseMarkdown } from '$lib/utils/markdown';
import { processContentHtml } from '$lib/utils/contentProcessor';
import { escapeHtmlAttr, resolveFeaturedImage, unescapeHtmlAttr } from '$lib/utils/carouselHtml';
import { isValidHubCategory, parseTagInput, syncCategoryPostCounts, syncNextScheduledAt, zonedLocalInputToUtcIso } from '@blog/shared';

// Helper: Extract first image src or YouTube thumbnail from HTML content
function extractFirstImageSrc(html: string): string | undefined {
    if (!html) return undefined;

    // 1. Try to find the first <img> tag
    const imgMatch = html.match(/<img[^>]+src=["']([^"']+)["']/i);
    if (imgMatch) return imgMatch[1];

    // 2. Try to find a YouTube video ID (from iframe src or link)
    // Supports: youtube.com/embed/ID, youtube.com/watch?v=ID, youtu.be/ID
    const youtubeMatch = html.match(/(?:youtube\.com\/(?:embed\/|watch\?v=)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    if (youtubeMatch) {
        return `https://img.youtube.com/vi/${youtubeMatch[1]}/0.jpg`;
    }

    return undefined;
}

// Helper: Strip <figure> wrappers while preserving <figcaption> and figure alignment on <img>
function stripFigureWrapper(html: string): string {
    if (!html) return '';
    return html.replace(/<figure([^>]*)>([\s\S]*?)<\/figure>/gi, (match, figureAttrs, innerContent) => {
        const figcaptionMatch = innerContent.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i);
        const captionText = figcaptionMatch
            ? unescapeHtmlAttr(figcaptionMatch[1].replace(/<[^>]*>/g, '')).trim()
            : '';
        const alignMatch = (figureAttrs || '').match(/data-align\s*=\s*["']([^"']+)["']/i);
        const figureAlign = alignMatch ? alignMatch[1].trim() : '';

        let contentWithoutCaption = innerContent.replace(/<figcaption[^>]*>[\s\S]*?<\/figcaption>/gi, '').trim();

        if (captionText || figureAlign) {
            contentWithoutCaption = contentWithoutCaption.replace(/<img\b([^>]*?)(\s*\/?)>/i, (_imgMatch, attrs, closing) => {
                let nextAttrs = attrs || '';
                if (captionText) {
                    const escaped = escapeHtmlAttr(captionText);
                    if (/data-caption\s*=\s*["'][^"']*["']/i.test(nextAttrs)) {
                        nextAttrs = nextAttrs.replace(/data-caption\s*=\s*["'][^"']*["']/i, `data-caption="${escaped}"`);
                    } else {
                        nextAttrs += ` data-caption="${escaped}"`;
                    }
                }
                if (figureAlign && !/data-align\s*=\s*["'][^"']*["']/i.test(nextAttrs)) {
                    nextAttrs += ` data-align="${escapeHtmlAttr(figureAlign)}"`;
                }
                return `<img${nextAttrs}${closing}>`;
            });
        }

        return contentWithoutCaption;
    });
}

export const load: PageServerLoad = async ({ params, locals }) => {
    const db = locals.blogDb;
    if (!db) throw error(500, 'Database not found');

    try {
        // 1. Fetch current post to get translation_group_id
        const currentPost = await db.prepare('SELECT translation_group_id, id FROM posts WHERE id = ?').bind(params.id).first();
        if (!currentPost) throw error(404, 'Post not found');

        const groupId = (currentPost.translation_group_id as string) || currentPost.id;

        // 2 & 3. Fetch translation group posts, languages, categories, and siteUrl in parallel
        const [{ results: posts }, { results: languages }, { results: categories }, siteUrlRow] = await Promise.all([
            db.prepare(`
                SELECT p.*, c.name as category_name
                FROM posts p
                LEFT JOIN categories c ON p.category_slug = c.slug AND c.lang = p.lang
                WHERE p.translation_group_id = ?
            `).bind(groupId).all(),
            db.prepare('SELECT * FROM languages ORDER BY sort_order ASC, code ASC').all(),
            db.prepare('SELECT slug, name, lang FROM categories ORDER BY name ASC').all(),
            db.prepare("SELECT value FROM blog_settings WHERE key = 'siteUrl'").first().catch(() => null)
        ]);

        // 4. Strip figure wrappers from post content for editor parsing compatibility
        const parsedPosts = (posts || []).map((post: any) => {
            if (post.content) {
                post.content = stripFigureWrapper(post.content);
            }
            return post;
        });

        return { 
            posts: parsedPosts, 
            groupId,
            languages: languages || [],
            categories: categories || [],
            siteUrl: (siteUrlRow as any)?.value || ''
        };
    } catch (err) {
        console.error('Failed to load post translations:', err);
        throw error(500, 'Failed to load post');
    }
};

export const actions: Actions = {
    default: async ({ request, params, locals, platform }) => {
        const db = locals.blogDb;
        if (!db) return fail(500, { error: 'Database not found' });

        const data = await request.formData();
        const groupDataStr = data.get('groupData') as string;
        
        if (!groupDataStr) {
            return fail(400, { error: 'Group data is missing' });
        }

        let groupData: any[];
        try {
            groupData = JSON.parse(groupDataStr);
        } catch(e) {
            return fail(400, { error: 'Invalid group data' });
        }

        try {
            const { results: metaSettings } = await db.prepare(
                "SELECT key, value FROM blog_settings WHERE key IN ('admin_user_id', 'timezone')"
            ).all();
            const metaMap: Record<string, string> = {};
            (metaSettings || []).forEach((r: any) => { metaMap[r.key] = r.value; });
            const defaultAuthorId = metaMap['admin_user_id'] || 'admin';
            const siteTimezone = metaMap['timezone']?.trim() || 'Asia/Seoul';

            const nowIso = new Date().toISOString();
            const scheduledUtcMap = new Map<any, string>();

            // 저장 전 예약 시각 전수 검증 (부분 저장 방지)
            for (const item of groupData) {
                if (!item.title?.trim() || !item.slug) continue;
                if (item.status === 'scheduled') {
                    const utcIso = zonedLocalInputToUtcIso(item.scheduledAt, siteTimezone);
                    if (!utcIso) {
                        return fail(400, { error: '예약 공개 시각을 입력해 주세요.' });
                    }
                    if (utcIso <= nowIso) {
                        return fail(400, { error: '과거 시각은 예약할 수 없습니다. 현재 이후 시각을 선택해 주세요.' });
                    }
                    scheduledUtcMap.set(item, utcIso);
                }
            }

            const hubTasks: Promise<any>[] = [];
            const hubResults: any[] = [];
            let hasPublishedChange = false;
            let hasScheduledChange = false;

            for (const item of groupData) {
                // Skip any tab (new or existing) that has no title — prevents ghost posts from empty translation tabs
                if (!item.title?.trim()) continue;

                const id = item.id.startsWith('new-') ? crypto.randomUUID() : item.id;
                const title = item.title;
                const slug = item.slug;
                const contentType = item.contentType || item.content_type || 'html';
                const contentMarkdown = item.contentMarkdown || item.content_markdown || '';
                let content = item.content || '';

                if (contentType === 'markdown') {
                    // Extract body if Front-Matter is present
                    const parts = contentMarkdown.split(/^---\s*$/m);
                    const mdBody = parts.length >= 3 ? parts.slice(2).join("---").trim() : contentMarkdown.trim();
                    content = parseMarkdown(mdBody);
                }

                // 저장 시점 파싱 (Save-Time Parsing) 적용
                content = processContentHtml(content);

                const excerpt = item.excerpt;
                const category = item.category;
                const categoryName = item.categoryName;
                const status = item.status || 'draft';
                const type = item.type || 'post';
                const author_id = item.authorId || item.author_id || defaultAuthorId;
                const lang = item.lang || 'ko';
                const tagsJson = JSON.stringify(parseTagInput(item.tags));
                const featured_image = resolveFeaturedImage(item.featuredImage ?? item.featured_image, content, extractFirstImageSrc(content));
                const thumbnail_fit = item.thumbnailFit || item.thumbnail_fit || 'cover';
                const groupId = item.translation_group_id;

                if (!title || !slug) continue; // Skip incomplete tabs

                // 카테고리 정보 저장 (INSERT OR REPLACE: lang별 카테고리명 업데이트 허용)
                if (type === 'post' && category) {
                    await db.prepare(`
                        INSERT OR REPLACE INTO categories (slug, name, lang, translation_group_id)
                        VALUES (?, ?, ?, ?)
                    `).bind(category, categoryName || category, lang, category).run();
                }

                const wantsSyndicate = item.submitToBoard === true || item.submitToBoard === 'true';
                const shouldPublishToHub = status === 'published' && wantsSyndicate;
                const isSyndicatedVal = shouldPublishToHub ? 1 : 0;
                const rawHubCategory = typeof item.hubCategory === 'string' ? item.hubCategory.trim() : '';
                const hubCategoryVal = isValidHubCategory(rawHubCategory) ? rawHubCategory : null;

                // Check if exists
                const existing = await db.prepare('SELECT id, status, is_syndicated, slug, category_slug, lang, published_at, created_at FROM posts WHERE id = ?').bind(id).first();
                const prevStatus = (existing as any)?.status;
                if (status === 'published' || prevStatus === 'published') {
                    hasPublishedChange = true;
                }
                if (status === 'scheduled' || prevStatus === 'scheduled') {
                    hasScheduledChange = true;
                }

                const publishedAtVal = status === 'published'
                    ? (prevStatus === 'published' && (existing as any)?.published_at ? (existing as any).published_at : nowIso)
                    : (status === 'scheduled' ? (scheduledUtcMap.get(item) || null) : null);
                
                if (existing) {
                    await db.prepare(`
                        UPDATE posts
                        SET title = ?, slug = ?, content = ?, excerpt = ?, category_slug = ?, type = ?,
                             author_id = ?, status = ?, tags = ?, featured_image = ?, lang = ?,
                             content_type = ?, content_markdown = ?, thumbnail_fit = ?, is_syndicated = ?, hub_category = ?,
                             updated_at = ?,
                             published_at = ?
                        WHERE id = ?
                    `).bind(
                        title, slug, content, excerpt || '', type === 'post' ? (category || '일반') : null, type,
                        author_id, status, tagsJson, featured_image, lang, contentType, contentMarkdown || null, thumbnail_fit, isSyndicatedVal, hubCategoryVal, nowIso, publishedAtVal, id
                    ).run();
                } else {
                    await db.prepare(`
                        INSERT INTO posts (id, title, slug, content, excerpt, category_slug, type, author_id, status, tags, featured_image, lang, translation_group_id, content_type, content_markdown, thumbnail_fit, is_syndicated, hub_category, created_at, updated_at, published_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    `).bind(
                        id, title, slug, content, excerpt || '', type === 'post' ? (category || '일반') : null, type, author_id, status, tagsJson, featured_image, lang, groupId, contentType, contentMarkdown || null, thumbnail_fit, isSyndicatedVal, hubCategoryVal, nowIso, nowIso, publishedAtVal
                    ).run();
                }

                // 허브 동기화 / 비공개(숨김) 라이프사이클 처리
                const wasPublishedToHub = existing && prevStatus === 'published' && (existing as any).is_syndicated === 1;
                if (shouldPublishToHub || wasPublishedToHub) {
                    hubTasks.push((async () => {
                        try {
                            const { publishPostToHub, hidePostFromHub, removePostFromHub, buildPostUrl, getHubUrlContext } = await import('$lib/server/hub');
                            const { siteUrl, defaultLang } = await getHubUrlContext(db);
                            const currUrl = buildPostUrl(siteUrl, lang, category || '일반', slug, defaultLang);

                            // 💡 [핵심] 글 수정 시 수정일이 아닌 최초 발행일(published_at 또는 created_at)을 보존
                            const originalPublishedAt = publishedAtVal || (existing as any)?.published_at || (existing as any)?.created_at || nowIso;

                            // URL 변경 감지: 이전에 허브에 등록된 글의 슬러그/카테고리/언어가 변경된 경우 이전 URL 삭제
                            if (wasPublishedToHub) {
                                const prevSlug = (existing as any).slug;
                                const prevCat = (existing as any).category_slug || '일반';
                                const prevLang = (existing as any).lang || 'ko';
                                const prevUrl = buildPostUrl(siteUrl, prevLang, prevCat, prevSlug, defaultLang);

                                if (prevUrl && prevUrl !== currUrl) {
                                    await removePostFromHub(prevUrl, db);
                                }
                            }

                            if (shouldPublishToHub) {
                                // 1. 공개 발행/수정 -> 허브 카드 갱신
                                const res = await publishPostToHub({
                                    title,
                                    slug,
                                    excerpt,
                                    content: contentType === 'markdown' ? contentMarkdown : content,
                                    contentType,
                                    categorySlug: category || '일반',
                                    hubCategory: hubCategoryVal || undefined,
                                    featuredImage: featured_image,
                                    tags: tagsJson,
                                    lang,
                                    url: currUrl,
                                    publishedAt: originalPublishedAt
                                }, db);
                                hubResults.push(res);
                            } else if (wasPublishedToHub) {
                                // 2. 이전에 허브에 발행되었으나 비공개(draft/scheduled)로 전환되었거나 허브 체크가 해제된 경우 -> 허브 피드 숨김 (좋아요 보존)
                                const res = await hidePostFromHub({
                                    title,
                                    slug,
                                    excerpt,
                                    categorySlug: category || '일반',
                                    featuredImage: featured_image,
                                    tags: tagsJson,
                                    lang,
                                    url: currUrl,
                                    publishedAt: originalPublishedAt
                                }, db);
                                hubResults.push(res);
                            }
                        } catch (e: any) {
                            console.error('[Hub Sync/Hide Error]', e);
                            hubResults.push({ success: false, error: e?.message || String(e), lang, title });
                        }
                    })());
                }
            }

            const postSaveTasks: Promise<any>[] = [...hubTasks];

            if (hasPublishedChange) {
                postSaveTasks.push(
                    (async () => {
                        // Sync category post_counts & 정적 사이드바 스냅샷 재계산
                        await syncCategoryPostCounts(db);
                        try {
                            const { generateSidebarSnapshot } = await import('@blog/shared');
                            await generateSidebarSnapshot(db);
                        } catch (snapErr) {
                            console.error('[Snapshot Error]', snapErr);
                        }
                    })(),
                    (async () => {
                        try {
                            const cacheRow = await db.prepare("SELECT value FROM blog_settings WHERE key = 'enable_cdn_cache'").first();
                            if (cacheRow?.value === 'true') {
                                const firstItem = groupData.find(item => item.title?.trim() && item.slug);
                                const purgeOptions = firstItem ? {
                                    categorySlug: firstItem.category || '일반',
                                    slug: firstItem.slug
                                } : { purgeEverything: true };

                                const { purgeCdnCache } = await import('$lib/server/cachePurge');
                                purgeCdnCache(platform, db, purgeOptions).catch(e => console.error('[Purge Error]', e));
                            }
                        } catch (e) {
                            console.error('[Purge Error]', e);
                        }
                    })()
                );
            }

            if (hasScheduledChange) {
                postSaveTasks.push(syncNextScheduledAt(db));
            }

            if (postSaveTasks.length > 0) {
                await Promise.all(postSaveTasks);
            }

            const hasHubNotice = hubResults.some((r) => (!r.success && r.reason !== 'no_api_key') || r.isAbuseReset);
            if (hasHubNotice) {
                return {
                    saved: true,
                    hubResults
                };
            }

            throw redirect(303, `/posts?refreshed=${Date.now()}`);
        } catch (err: any) {
            if (err.status === 303) throw err;
            console.error('Failed to update group posts:', err);
            if (err.message?.includes('UNIQUE constraint failed')) {
                return fail(409, { error: 'Slug must be unique per language' });
            }
            return fail(500, { error: `Failed to update posts: ${err.message || err}` });
        }
    }
};
