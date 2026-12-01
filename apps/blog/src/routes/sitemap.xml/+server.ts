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

import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ platform, url, locals }) => {
    const db = platform?.env?.BLOG_DB;
    if (!db) {
        return new Response('Database not available', { status: 500 });
    }

    try {
        const dbDefaultLang = locals.dbDefaultLang || 'ko';

        const siteUrlRow = await db
            .prepare("SELECT value FROM blog_settings WHERE key = 'siteUrl' LIMIT 1")
            .first<{ value?: string }>();
        let configuredSiteUrl = '';
        if (siteUrlRow?.value) {
            try { configuredSiteUrl = JSON.parse(siteUrlRow.value); } catch { configuredSiteUrl = String(siteUrlRow.value); }
        }
        const rawSiteUrl = String(configuredSiteUrl || '').trim();
        const siteUrl = (/^https?:\/\//i.test(rawSiteUrl) ? rawSiteUrl : url.origin).replace(/\/+$/, '');

        // Fetch published article posts
        const { results: posts } = await db
            .prepare(`
                SELECT slug, category_slug, updated_at, lang, translation_group_id 
                FROM posts 
                WHERE status = 'published' 
                  AND type = 'post'
                  AND category_slug IS NOT NULL 
                  AND category_slug != ''
                ORDER BY updated_at DESC
            `)
            .all();

        // Fetch published CMS pages (about, privacy, contact, etc.)
        const { results: pages } = await db
            .prepare(`
                SELECT slug, updated_at, lang, translation_group_id 
                FROM posts 
                WHERE status = 'published' 
                  AND type = 'page'
                  AND slug NOT IN ('guestbook', 'login', 'profile')
                ORDER BY updated_at DESC
            `)
            .all();

        // Fetch all active languages configured in admin DB
        const { results: dbLanguages } = await db
            .prepare('SELECT code FROM languages ORDER BY sort_order ASC')
            .all();
        const activeLangs = (dbLanguages && dbLanguages.length > 0) ? dbLanguages.map((l: any) => l.code) : [dbDefaultLang];

        // Group posts by translation_group_id for alternates
        const groupMap = new Map<string, Array<{ lang: string; slug: string; category_slug: string }>>();
        (posts || []).forEach((p: any) => {
            if (p.translation_group_id) {
                const list = groupMap.get(p.translation_group_id) || [];
                list.push({ lang: p.lang, slug: p.slug, category_slug: p.category_slug });
                groupMap.set(p.translation_group_id, list);
            }
        });

        // Group CMS pages by translation_group_id for alternates
        const pageGroupMap = new Map<string, Array<{ lang: string; slug: string }>>();
        (pages || []).forEach((p: any) => {
            if (p.translation_group_id) {
                const list = pageGroupMap.get(p.translation_group_id) || [];
                list.push({ lang: p.lang, slug: p.slug });
                pageGroupMap.set(p.translation_group_id, list);
            }
        });

        const toIsoDate = (val: any) => {
            if (!val) return new Date().toISOString();
            const d = new Date(val);
            return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
        };

        // 실제 발행 포스트가 존재하는 언어 목록 및 (category_slug -> Set<lang>) 집계
        const langsWithPosts = new Set<string>([dbDefaultLang]);
        const categoryLangsMap = new Map<string, Set<string>>();
        (posts || []).forEach((p: any) => {
            const pLang = p.lang || dbDefaultLang;
            langsWithPosts.add(pLang);
            if (p.category_slug) {
                const set = categoryLangsMap.get(p.category_slug) || new Set<string>();
                set.add(pLang);
                categoryLangsMap.set(p.category_slug, set);
            }
        });

        const homeLangs = activeLangs.filter((code: string) => langsWithPosts.has(code));
        const homeLastMod = posts && posts.length > 0 ? toIsoDate((posts[0] as any).updated_at) : new Date().toISOString();
        const buildHomeUrl = (code: string) => (code === dbDefaultLang ? `${siteUrl}/` : `${siteUrl}/${code}`);

        const homeUrls = homeLangs.map((code: string) => {
            const altLinks = homeLangs
                .map((altCode: string) => `        <xhtml:link rel="alternate" hreflang="${altCode}" href="${buildHomeUrl(altCode)}" />`)
                .join('\n');
            return `    <url>
        <loc>${buildHomeUrl(code)}</loc>
${altLinks}
        <xhtml:link rel="alternate" hreflang="x-default" href="${siteUrl}/" />
        <lastmod>${homeLastMod}</lastmod>
        <changefreq>daily</changefreq>
        <priority>1.0</priority>
    </url>`;
        }).join('\n');

        const categoryUrls = Array.from(categoryLangsMap.entries()).flatMap(([slug, langSet]) => {
            const catLangs = activeLangs.filter((code: string) => langSet.has(code));
            const xDefaultLang = catLangs.includes(dbDefaultLang) ? dbDefaultLang : catLangs[0];
            const buildCatUrl = (code: string) => `${siteUrl}${code === dbDefaultLang ? '' : `/${code}`}/${slug}`;
            return catLangs.map((code: string) => {
                const altLinks = catLangs
                    .map((altCode: string) => `        <xhtml:link rel="alternate" hreflang="${altCode}" href="${buildCatUrl(altCode)}" />`)
                    .join('\n');
                return `    <url>
        <loc>${buildCatUrl(code)}</loc>
${altLinks}
        <xhtml:link rel="alternate" hreflang="x-default" href="${buildCatUrl(xDefaultLang)}" />
        <changefreq>weekly</changefreq>
        <priority>0.7</priority>
    </url>`;
            });
        }).join('\n');

        const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<?xml-stylesheet type="text/xsl" href="/sitemap.xsl"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${homeUrls}
${(pages || []).map((page: any) => {
    const translations = page.translation_group_id ? (pageGroupMap.get(page.translation_group_id) || []) : [];
    const buildPageUrl = (langCode: string, slug: string) => `${siteUrl}${langCode !== dbDefaultLang ? `/${langCode}` : ''}/${slug}`;
    const defaultTr = translations.find((tr: any) => tr.lang === dbDefaultLang);
    const xDefaultHref = defaultTr ? buildPageUrl(defaultTr.lang, defaultTr.slug) : buildPageUrl(page.lang, page.slug);
    const alternateLinks = translations.length > 0
        ? translations.map((tr: any) => `        <xhtml:link rel="alternate" hreflang="${tr.lang}" href="${buildPageUrl(tr.lang, tr.slug)}" />`).join('\n')
          + `\n        <xhtml:link rel="alternate" hreflang="x-default" href="${xDefaultHref}" />`
        : '';
    return `    <url>
        <loc>${buildPageUrl(page.lang, page.slug)}</loc>
${alternateLinks ? alternateLinks + '\n' : ''}        <lastmod>${toIsoDate(page.updated_at)}</lastmod>
        <changefreq>weekly</changefreq>
        <priority>0.9</priority>
    </url>`;
}).join('\n')}
${(posts || []).map((post: any) => {
    const translations = post.translation_group_id ? (groupMap.get(post.translation_group_id) || []) : [];
    const buildPostUrl = (langCode: string, catSlug: string, slug: string) => `${siteUrl}${langCode !== dbDefaultLang ? `/${langCode}` : ''}/${catSlug}/${slug}`;
    const defaultTr = translations.find((tr: any) => tr.lang === dbDefaultLang);
    const xDefaultHref = defaultTr ? buildPostUrl(defaultTr.lang, defaultTr.category_slug, defaultTr.slug) : buildPostUrl(post.lang, post.category_slug, post.slug);
    const alternateLinks = translations.length > 0
        ? translations.map((tr: any) => `        <xhtml:link rel="alternate" hreflang="${tr.lang}" href="${buildPostUrl(tr.lang, tr.category_slug, tr.slug)}" />`).join('\n')
          + `\n        <xhtml:link rel="alternate" hreflang="x-default" href="${xDefaultHref}" />`
        : '';
    return `    <url>
        <loc>${buildPostUrl(post.lang, post.category_slug, post.slug)}</loc>
${alternateLinks ? alternateLinks + '\n' : ''}        <lastmod>${toIsoDate(post.updated_at)}</lastmod>
        <changefreq>weekly</changefreq>
        <priority>0.8</priority>
    </url>`;
}).join('\n')}
${categoryUrls}
</urlset>`;

        return new Response(sitemap, {
            headers: {
                'Content-Type': 'application/xml; charset=utf-8',
                'Cache-Control': 'public, max-age=3600'
            }
        });
    } catch (error) {
        console.error('Error generating sitemap:', error);
        return new Response('Error generating sitemap', { status: 500 });
    }
};
