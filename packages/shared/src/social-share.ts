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

import { extractHubPlainText } from './hub';
import { parseTagInput } from './utils/index';

export type SocialSharePlatform = 'threads' | 'x' | 'bluesky' | 'facebook' | 'general';

export const SOCIAL_SHARE_PLATFORM_LIMITS: Record<SocialSharePlatform, number> = {
    threads: 500,
    x: 280,
    bluesky: 300,
    facebook: 1500,
    general: 1500
};

export interface SocialSharePostInput {
    title: string;
    slug: string;
    excerpt?: string | null;
    content?: string | null;
    contentType?: string | null;
    categorySlug?: string | null;
    type?: string | null;
    tags?: string | string[] | null;
    lang?: string | null;
}

export interface SocialShareFormatOptions {
    includeSummary?: boolean;
    includeTags?: boolean;
    maxTags?: number;
}

const URL_REGEX = /https?:\/\/\S+/gi;
const X_URL_WEIGHT = 23;
const MIN_SUMMARY_CHARS = 16;

function unquoteSiteUrl(raw: string | undefined | null): string {
    if (!raw) return '';
    let value = String(raw).trim();
    if (!value) return '';
    try {
        const parsed = JSON.parse(value);
        if (typeof parsed === 'string') {
            value = parsed.trim();
        }
    } catch {
        // Not a JSON-quoted string; use as-is
    }
    return value.replace(/\/+$/, '');
}

/**
 * Build the public canonical URL for a blog post or static page.
 */
export function buildPostPublicUrl(
    siteUrl: string | undefined | null,
    lang: string | undefined | null,
    categorySlug: string | undefined | null,
    slug: string | undefined | null,
    defaultLang: string | undefined | null,
    postType: string | undefined | null = 'post'
): string {
    const cleanBase = unquoteSiteUrl(siteUrl);
    const cleanSlug = (slug || '').trim().replace(/^\/+|\/+$/g, '');
    if (!cleanBase || !cleanSlug) return '';

    const normalizedLang = (lang || '').trim();
    const normalizedDefault = (defaultLang || '').trim();
    const langPrefix =
        normalizedLang && normalizedDefault && normalizedLang !== normalizedDefault
            ? `/${normalizedLang}`
            : '';

    if ((postType || 'post') === 'page') {
        return `${cleanBase}${langPrefix}/${cleanSlug}`;
    }

    const cleanCat = (categorySlug || '').trim().replace(/^\/+|\/+$/g, '');
    const catPath = cleanCat ? `/${cleanCat}` : '';
    return `${cleanBase}${langPrefix}${catPath}/${cleanSlug}`;
}

/**
 * Count characters using X's weighted rule:
 * - Each http(s) URL counts as 23
 * - Characters above U+10FF (CJK, Hangul, Kana, fullwidth, emoji, etc.) count as 2
 * - Others count as 1
 */
export function countXWeightedChars(text: string): number {
    if (!text) return 0;
    let total = 0;
    const stripped = text.replace(URL_REGEX, () => {
        total += X_URL_WEIGHT;
        return '';
    });

    for (const ch of stripped) {
        const cp = ch.codePointAt(0) ?? 0;
        total += cp > 0x10ff ? 2 : 1;
    }
    return total;
}

/**
 * Count text length according to the target platform's rule.
 */
export function countSocialShareLength(platform: SocialSharePlatform, text: string): number {
    if (!text) return 0;
    if (platform === 'x') {
        return countXWeightedChars(text);
    }
    if (platform === 'bluesky') {
        if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
            const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
            let count = 0;
            for (const _ of segmenter.segment(text)) {
                count++;
            }
            return count;
        }
        return Array.from(text).length;
    }
    return Array.from(text).length;
}

function formatHashtags(rawTags: unknown, maxTags: number): string {
    if (maxTags <= 0) return '';
    const tags = parseTagInput(rawTags)
        .map((t) => t.replace(/\s+/g, '').replace(/^#+/, '').trim())
        .filter(Boolean)
        .slice(0, maxTags);
    return tags.map((t) => `#${t}`).join(' ');
}

function assembleParts(parts: string[]): string {
    return parts.filter((p) => p && p.trim().length > 0).join('\n\n');
}

function fitTruncatedText(
    platform: SocialSharePlatform,
    source: string,
    limit: number,
    buildCandidate: (piece: string) => string
): string | null {
    const chars = Array.from(source);
    if (chars.length === 0) return null;

    if (countSocialShareLength(platform, buildCandidate(source)) <= limit) {
        return source;
    }

    let low = 1;
    let high = chars.length;
    let best: string | null = null;

    while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        const prefix = chars.slice(0, mid).join('').trimEnd();
        if (!prefix) {
            low = mid + 1;
            continue;
        }
        const piece = `${prefix}…`;
        if (countSocialShareLength(platform, buildCandidate(piece)) <= limit) {
            best = piece;
            low = mid + 1;
        } else {
            high = mid - 1;
        }
    }

    return best;
}

/**
 * Format post metadata into ready-to-share text within the platform's character limit.
 * Always preserves `postUrl` when included in body (all platforms except Facebook).
 */
export function formatSocialShareText(
    platform: SocialSharePlatform,
    post: SocialSharePostInput,
    postUrl: string,
    options: SocialShareFormatOptions = {}
): string {
    const limit = SOCIAL_SHARE_PLATFORM_LIMITS[platform];
    const includeSummary = options.includeSummary !== false;
    const includeTags = options.includeTags !== false;
    const maxTags = options.maxTags ?? 5;
    const includeUrlInBody = platform !== 'facebook';

    const cleanUrl = includeUrlInBody ? (postUrl || '').trim() : '';
    const cleanTitle = (post.title || '').replace(/\s+/g, ' ').trim();

    let cleanSummary = '';
    if (includeSummary) {
        const rawExcerpt = (post.excerpt || '').replace(/\s+/g, ' ').trim();
        cleanSummary = rawExcerpt
            ? rawExcerpt
            : extractHubPlainText(post.content, post.contentType || 'html')
                  .replace(/\s+/g, ' ')
                  .trim();
    }

    const hashtags = includeTags ? formatHashtags(post.tags, maxTags) : '';

    const full = assembleParts([cleanTitle, cleanSummary, hashtags, cleanUrl]);
    if (countSocialShareLength(platform, full) <= limit) {
        return full;
    }

    // 1. Try truncating summary while keeping title, tags, and URL
    if (cleanSummary) {
        const fitted = fitTruncatedText(platform, cleanSummary, limit, (piece) =>
            assembleParts([cleanTitle, piece, hashtags, cleanUrl])
        );
        if (fitted && Array.from(fitted.replace(/…$/, '')).length >= MIN_SUMMARY_CHARS) {
            return assembleParts([cleanTitle, fitted, hashtags, cleanUrl]);
        }
    }

    // 2. Drop tags and retry truncating summary while keeping title and URL
    if (hashtags && cleanSummary) {
        const noTagsFull = assembleParts([cleanTitle, cleanSummary, cleanUrl]);
        if (countSocialShareLength(platform, noTagsFull) <= limit) {
            return noTagsFull;
        }
        const fitted = fitTruncatedText(platform, cleanSummary, limit, (piece) =>
            assembleParts([cleanTitle, piece, cleanUrl])
        );
        if (fitted && Array.from(fitted.replace(/…$/, '')).length >= MIN_SUMMARY_CHARS) {
            return assembleParts([cleanTitle, fitted, cleanUrl]);
        }
    }

    // 3. Keep title + URL (truncating title if needed)
    const titleAndUrl = assembleParts([cleanTitle, cleanUrl]);
    if (countSocialShareLength(platform, titleAndUrl) <= limit) {
        return titleAndUrl;
    }

    if (cleanTitle) {
        const fittedTitle = fitTruncatedText(platform, cleanTitle, limit, (piece) =>
            assembleParts([piece, cleanUrl])
        );
        if (fittedTitle) {
            return assembleParts([fittedTitle, cleanUrl]);
        }
    }

    if (cleanUrl) {
        return cleanUrl;
    }

    return fitTruncatedText(platform, cleanTitle, limit, (piece) => piece) || '';
}

function stripTrailingUrl(text: string, url: string): string {
    const trimmedText = (text || '').trim();
    const trimmedUrl = (url || '').trim();
    if (!trimmedUrl) return trimmedText;
    if (!trimmedText.endsWith(trimmedUrl)) return trimmedText;
    return trimmedText.slice(0, trimmedText.length - trimmedUrl.length).trimEnd();
}

/**
 * Build the official Web Intent / Share URL for the target platform.
 * Returns `null` for `general` (copy-only) or when required URL is missing.
 */
export function buildSocialShareIntentUrl(
    platform: SocialSharePlatform,
    text: string,
    postUrl: string
): string | null {
    const cleanUrl = (postUrl || '').trim();
    const cleanText = (text || '').trim();

    if (platform === 'general') {
        return null;
    }

    if (platform === 'facebook') {
        if (!cleanUrl) return null;
        return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(cleanUrl)}`;
    }

    if (platform === 'bluesky') {
        const composed =
            cleanUrl && !cleanText.includes(cleanUrl)
                ? assembleParts([cleanText, cleanUrl])
                : cleanText || cleanUrl;
        if (!composed) return null;
        return `https://bsky.app/intent/compose?text=${encodeURIComponent(composed)}`;
    }

    if (platform === 'threads') {
        const bodyWithoutUrl = stripTrailingUrl(cleanText, cleanUrl);
        const params = new URLSearchParams();
        if (bodyWithoutUrl) params.set('text', bodyWithoutUrl);
        if (cleanUrl) params.set('url', cleanUrl);
        const qs = params.toString();
        return qs ? `https://www.threads.net/intent/post?${qs}` : null;
    }

    if (platform === 'x') {
        const bodyWithoutUrl = stripTrailingUrl(cleanText, cleanUrl);
        const params = new URLSearchParams();
        if (bodyWithoutUrl) params.set('text', bodyWithoutUrl);
        if (cleanUrl) params.set('url', cleanUrl);
        const qs = params.toString();
        return qs ? `https://x.com/intent/post?${qs}` : null;
    }

    return null;
}
