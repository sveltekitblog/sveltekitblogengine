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

import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals, url, setHeaders }) => {
    if (!locals.db) {
        throw error(500, "Database not available");
    }

    const post = await locals.db.getPostBySlugAndLang(params.category, params.slug, locals.lang || locals.dbDefaultLang, locals.dbDefaultLang);

    if (!post) {
        throw error(404, 'Post not found');
    }



    // Fetch Likes
    let likeCount = 0;
    let liked = false;

    if (locals.userDb) {
        const { postLikes } = await import('@blog/shared/db/user-schema');
        const { eq, and, count } = await import('drizzle-orm');

        // Get total likes
        const likeResult = await locals.userDb
            .select({ count: count() })
            .from(postLikes)
            .where(eq(postLikes.postId, post.slug))
            .get();
        likeCount = likeResult?.count || 0;

        // Check if user liked
        const user = locals.user;
        if (user) {
            const userLike = await locals.userDb
                .select()
                .from(postLikes)
                .where(and(eq(postLikes.postId, post.slug), eq(postLikes.userId, user.id)))
                .get();
            liked = !!userLike;
        }
    }

    // --- SEO Data Calculation (Server Side) ---
    const settings = await locals.db.getSettings(locals.lang || locals.dbDefaultLang, locals.dbDefaultLang);

    const enableCdnCache = settings?.enable_cdn_cache === 'true' || settings?.enable_cdn_cache === true;
    const cdnCacheTtl = Number(settings?.cdn_cache_ttl) || 120;

    if (locals.user) {
        setHeaders({
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate'
        });
    } else if (enableCdnCache) {
        setHeaders({
            'Cache-Control': `public, max-age=0, s-maxage=${cdnCacheTtl}, stale-while-revalidate=60`,
            'Cloudflare-CDN-Cache-Control': `public, max-age=${cdnCacheTtl}`,
            'Vary': 'Cookie'
        });
    } else {
        setHeaders({
            'Cache-Control': 'no-store, no-cache, must-revalidate'
        });
    }

    const rawSiteUrl = settings?.siteUrl || url.origin;
    const siteUrl = rawSiteUrl.endsWith('/') ? rawSiteUrl.slice(0, -1) : rawSiteUrl;
    
    // Helper to get translated string from potentially localized object/string
    const getTrans = (val: any) => {
        if (!val) return "";
        if (typeof val === 'string') {
            try {
                const parsed = JSON.parse(val);
                return parsed[locals.lang || locals.dbDefaultLang] || parsed[locals.dbDefaultLang] || val;
            } catch(e) { return val; }
        }
        if (typeof val === 'object') {
            return val[locals.lang || locals.dbDefaultLang] || val[locals.dbDefaultLang] || Object.values(val)[0] || "";
        }
        return val;
    };

    const siteTitle = getTrans(settings?.site_title) || 'Blog';
    const postTitle = getTrans(post.title);
    
    // Generate Safe Excerpt
    const generateExcerpt = (html: string): string => {
        if (!html) return "";
        const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        return text.length > 160 ? text.substring(0, 157) + "..." : text;
    };
    const excerpt = getTrans(post.excerpt) || generateExcerpt(post.content || '');
    
    // Full URL
    const fullUrl = `${siteUrl}${locals.lang !== locals.dbDefaultLang ? `/${locals.lang}` : ''}/${post.categorySlug}/${post.slug}`;
    
    // Generate hreflang alternates for translated posts
    const alternates: { lang: string; url: string }[] = [];
    if (post.translations && post.translations.length > 0) {
        for (const tr of post.translations) {
            const trCat = tr.categorySlug || post.categorySlug;
            const trUrl = `${siteUrl}${tr.lang !== locals.dbDefaultLang ? `/${tr.lang}` : ''}/${trCat}/${tr.slug}`;
            alternates.push({ lang: tr.lang, url: trUrl });
        }
    } else {
        alternates.push({ lang: post.lang, url: fullUrl });
    }

    // Find x-default URL (default language URL or fallback)
    const defaultTr = post.translations?.find((t: any) => t.lang === locals.dbDefaultLang);
    const xDefaultUrl = defaultTr 
        ? `${siteUrl}/${defaultTr.categorySlug || post.categorySlug}/${defaultTr.slug}`
        : (post.lang === locals.dbDefaultLang ? fullUrl : `${siteUrl}/${post.categorySlug}/${post.slug}`);

    // OG Image (절대 URL 보장)
    // JSON-LD image: featuredImage → content 첫 번째 이미지 → 없으면 필드 제거 (Google 가이드라인 준수)
    const extractFirstImage = (html: string | null | undefined): string => {
        if (!html) return '';
        const match = html.match(/<img[^>]+src=["']([^"']+)["']/i);
        return match?.[1] || '';
    };
    const rawOgImage = post.featuredImage || extractFirstImage(post.content) || '';
    const ogImage = rawOgImage
        ? (rawOgImage.startsWith('http') ? rawOgImage : `${siteUrl}${rawOgImage.startsWith('/') ? '' : '/'}${rawOgImage}`)
        : '';

    // ISO 8601 타임존 보정 (오프셋 없는 레거시 KST 문자열은 T 치환 + '+09:00' 부여)
    const ensureTimezone = (dateStr: string | null | undefined): string | undefined => {
        if (!dateStr) return undefined;
        const trimmed = dateStr.trim();
        if (trimmed.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(trimmed)) return trimmed;
        if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)) {
            return `${trimmed.replace(' ', 'T')}+09:00`;
        }
        return trimmed;
    };

    // Prepare JSON-LD (Safe stringify with BlogPosting & BreadcrumbList)
    const jsonLd = [
        {
            "@context": "https://schema.org",
            "@type": "BlogPosting",
            "headline": postTitle,
            "description": excerpt,
            ...(ogImage ? { "image": ogImage } : {}),
            "datePublished": ensureTimezone(post.publishedAt || post.createdAt),
            "dateModified": ensureTimezone(post.updatedAt || post.createdAt),
            "author": {
                "@type": "Person",
                "name": settings?.authorName || "Blog Author",
                "url": siteUrl
            },
            "publisher": {
                "@type": "Organization",
                "name": siteTitle,
                ...((settings?.logo || ogImage) ? {
                    "logo": {
                        "@type": "ImageObject",
                        "url": settings?.logo || ogImage
                    }
                } : {})
            }
        },
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
                {
                    "@type": "ListItem",
                    "position": 1,
                    "name": "Home",
                    "item": `${siteUrl}${locals.lang !== locals.dbDefaultLang ? `/${locals.lang}` : ''}/`
                },
                {
                    "@type": "ListItem",
                    "position": 2,
                    "name": post.categoryName || post.categorySlug || "Category",
                    "item": `${siteUrl}${locals.lang !== locals.dbDefaultLang ? `/${locals.lang}` : ''}/${post.categorySlug}`
                },
                {
                    "@type": "ListItem",
                    "position": 3,
                    "name": postTitle,
                    "item": fullUrl
                }
            ]
        }
    ];

    let lcpImage = "";
    const rawImg = post.featuredImage || post.featured_image;
    if (rawImg) {
        const desktopUrl = rawImg.replace("maxresdefault.jpg", "hqdefault.jpg")
                                 .replace("/mobile/", "/desktop/")
                                 .replace("/thumbnail/", "/desktop/");
        lcpImage = desktopUrl.replace("/desktop/", "/mobile/");
    } else {
        lcpImage = "/images/no_image_placeholder.webp";
    }

    return {
        post,
        likeCount,
        liked,
        lcpImage,
        seo: {
            title: `${postTitle} - ${siteTitle}`,
            description: excerpt,
            ogType: "article",
            url: post.isFallback ? xDefaultUrl : fullUrl,
            image: ogImage,
            siteTitle,
            jsonLd: JSON.stringify(jsonLd),
            alternates: post.isFallback ? [] : alternates,
            xDefaultUrl: post.isFallback ? "" : xDefaultUrl,
            noindex: post.isFallback ? true : false
        }
    };
};
