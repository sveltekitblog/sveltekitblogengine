<!--
 Copyright (C) 2026 SvelteKit Blog Engine

 This program is free software: you can redistribute it and/or modify
 it under the terms of the GNU Affero General Public License as published by
 the Free Software Foundation, either version 3 of the License, or
 (at your option) any later version.

 This program is distributed in the hope that it will be useful,
 but WITHOUT ANY WARRANTY; without even the implied warranty of
 MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 GNU Affero General Public License for more details.

 You should have received a copy of the GNU Affero General Public License
 along with this program.  If not, see <https://www.gnu.org/licenses/>.
-->

<script lang="ts">
    import { page } from "$app/state";
    import Header from "$lib/components/Header.svelte";
    import Footer from "$lib/components/Footer.svelte";
    import LayoutRenderer from "$lib/components/LayoutRenderer.svelte";
    import DynamicBgRenderer from "$lib/components/DynamicBgRenderer.svelte";
    import DesignSlotSwitcher from "$lib/components/DesignSlotSwitcher.svelte";
    import { t } from "$lib/i18n";
    import { normalizeBackground, getBgValue } from "$lib/utils/background";
    import { onMount, untrack } from "svelte";

    let { data, children }: { data: any; children: any } = $props();

    let isMobile = $state(untrack(() => data.isMobile ?? true));

    onMount(() => {
        const media = window.matchMedia("(max-width: 768px)");
        isMobile = media.matches;
        const listener = (e: MediaQueryListEvent) => {
            isMobile = e.matches;
        };
        media.addEventListener("change", listener);
        return () => media.removeEventListener("change", listener);
    });

    // 방문자가 선택한 디자인 슬롯 ID 동기화 (localStorage)
    let selectedSlotId = $state<string>(untrack(() => {
        if (typeof window !== "undefined") {
            try {
                const stored = localStorage.getItem("skbe_design_slot");
                const available = data.designSlotInfo?.availableSlots?.map((s: any) => s.id) || ['1'];
                if (data.designSlotInfo?.allowVisitorSelection && stored && available.includes(stored)) {
                    return stored;
                }
            } catch (e) {}
        }
        return data.activeSlotId || "1";
    }));

    // 만약 사용자가 선택한 슬롯이 서버 기본 슬롯과 다르고 해당 슬롯 데이터가 존재할 경우
    const activeSlotBundle = $derived.by(() => {
        if (
            data.designSlotInfo?.allowVisitorSelection &&
            selectedSlotId !== data.activeSlotId &&
            data.designSlotInfo?.slots?.[selectedSlotId]
        ) {
            return data.designSlotInfo.slots[selectedSlotId];
        }
        return null;
    });

    const settings = $derived.by(() => {
        const base = data.settings || {};
        if (!activeSlotBundle) return base;
        return {
            ...base,
            theme: activeSlotBundle.theme || base.theme || {},
            header: activeSlotBundle.header || base.header || {},
            footer: activeSlotBundle.footer || base.footer || {},
            // 다른 슬롯으로 전환 시 1번 슬롯의 사전 컴파일 정적 헤더를 무효화하여
            // 선택된 슬롯의 고유 헤더(색상, 높이 등)가 정상 렌더링되도록 처리
            headerStaticHtml: activeSlotBundle.staticHtmls?.headerStaticHtml || ""
        };
    });

    // Pure Svelte 5: Reactive proxy to current page data
    const seo = $derived(page.data.seo || {});
    const theme = $derived(settings.theme || {});
    const headerConfig = $derived(settings.header || {});
    const layoutConfig = $derived(
        activeSlotBundle?.layout ||
        data.activeLayout || {
            id: 0,
            name: "Default",
            columnCount: 1,
            columnWidths: "1fr",
        },
    );
    const layoutWidgets = $derived(activeSlotBundle?.widgets || data.layoutWidgets || []);
    const effectiveDesktopWidgets = $derived(
        activeSlotBundle
            ? layoutWidgets.filter((w: any) => w.device !== "mobile")
            : (data.desktopWidgets || [])
    );
    const effectiveMobileWidgets = $derived(
        activeSlotBundle
            ? layoutWidgets.filter((w: any) => w.device !== "desktop")
            : (data.mobileWidgets || [])
    );
    const effectiveMobileLayout = $derived(
        activeSlotBundle?.layout
            ? {
                columnCount: activeSlotBundle.layout.mobileColumnCount || 1,
                columnWidths: activeSlotBundle.layout.mobileColumnWidths || "1fr"
              }
            : (data.mobileLayout || { columnCount: 1, columnWidths: "1fr" })
    );
    const footerConfig = $derived(settings.footer || {});
    const globalCss = $derived(settings.global_css || "");
    const headCode = $derived(settings.head_code || "");
    const headerCss = $derived(settings.header_css || "");
    const footerCss = $derived(settings.footer_css || "");

    const normalizedBodyBg = $derived.by(() => {
        const rawBg = theme.bodyBackground || theme.background;
        const normalized = normalizeBackground(
            rawBg,
            theme.bodyBackgroundOpacity,
            theme.bodyBackgroundBlur,
        );
        if (isMobile) {
            if (normalized.mobile) {
                const isJs = normalized.mobile.type === "js";
                const actualJsCode = isJs && normalized.mobile.inheritJs
                    ? (normalized.jsCode || "")
                    : (normalized.mobile.jsCode || "");
                return {
                    ...normalized.mobile,
                    jsCode: actualJsCode,
                    allowMobile: isJs
                };
            } else {
                return {
                    ...normalized,
                    allowMobile: false
                };
            }
        }
        return { ...normalized, allowMobile: true };
    });

    const bodyBlur = $derived(normalizedBodyBg.blur);
    const bodyLayerBlur = $derived(normalizedBodyBg.layerBlur);
    const bodyOpacity = $derived(normalizedBodyBg.opacity);
    const bodyBg = $derived(getBgValue(normalizedBodyBg));
    const headerBg = $derived(getBgValue(headerConfig.headerBackground));
    const footerBg = $derived(getBgValue(footerConfig.footerBackground));

    const baseFontSize = $derived(theme.baseFontSize || "16px");
    const mobileBaseFontSize = $derived(theme.mobileBaseFontSize || baseFontSize);
    const fontFamily = $derived(theme.fontFamily || "Inter");
    const postFontSize = $derived(settings.post_font_size || baseFontSize);

    function getRadius(radius: any, fallback: string) {
        if (!radius) return fallback;
        const { topLeft, topRight, bottomLeft, bottomRight } = radius;
        const format = (v: any) => {
            if (v === undefined || v === null || v === "") return "0px";
            if (
                typeof v === "number" ||
                (!isNaN(Number(v)) && String(v).trim() !== "")
            )
                return `${v}px`;
            return v;
        };
        return `${format(topLeft)} ${format(topRight)} ${format(bottomRight)} ${format(bottomLeft)}`;
    }

    const headerRadius = $derived(
        getRadius(headerConfig.borderRadius, "0 0 12px 12px"),
    );
    const footerRadius = $derived(
        getRadius(footerConfig.borderRadius, "12px 12px 0 0"),
    );
    const headerShadow = $derived(
        headerConfig.boxShadow || "0 4px 6px -1px rgba(0, 0, 0, 0.05)",
    );
    const footerShadow = $derived(footerConfig.boxShadow || "none");
    const dbDefaultLang = $derived(data.dbDefaultLang || "ko");
    const lang = $derived(data.lang || dbDefaultLang);

    function getTrans(val: any) {
        if (!val) return "";
        if (typeof val === "string" && val.startsWith("{")) {
            try {
                const parsed = JSON.parse(val);
                return (
                    parsed[lang] ||
                    parsed[dbDefaultLang] ||
                    Object.values(parsed)[0] ||
                    val
                );
            } catch (e) {
                return val;
            }
        }
        if (typeof val === "object" && val !== null) {
            return (
                val[lang] ||
                val[dbDefaultLang] ||
                Object.values(val).find((v: any) => typeof v === "string" && v.trim() !== "") ||
                ""
            );
        }
        return val;
    }

    const siteTitle = $derived(
        getTrans(settings.header?.logoText) || getTrans(settings.site_title) || "Blog",
    );
    const siteDescription = $derived(
        getTrans(settings.description) || "Welcome to my blog",
    );
    // [CRITICAL] SEO title from page loader MUST take precedence
    const displayTitle = $derived(
        seo?.title || getTrans(headerConfig.logoText) || siteTitle,
    );
    const displayDescription = $derived(seo?.description || siteDescription);
    const lcpImageUrl = $derived(page.data.lcpImage || "");

    const safeSideMargin = $derived(headerConfig.safeSideMargin || "0px");
    const safeSideMarginMobile = $derived(headerConfig.safeSideMarginMobile || "0px");
    const safeTopMargin = $derived(headerConfig.safeTopMargin || "0px");
    const safeTopMarginMobile = $derived(headerConfig.safeTopMarginMobile || "0px");

    const langPrefix = $derived(lang && lang !== dbDefaultLang ? `/${lang}` : "");

    // noindex, 에러(4xx/5xx) 또는 비콘텐츠 화면(/guestbook, /tags, /login, /profile)에서는 AdSense 광고 스크립트만 제외
    const shouldSuppressAds = $derived.by(() => {
        if (page.status >= 400 || page.error) return true;
        if (seo?.noindex) return true;
        const pathname = page.url?.pathname || "";
        return /(^|\/)(guestbook|login|profile)(\/|$)|(^|\/)tags(\/|$)/i.test(pathname);
    });

    const effectiveHeadCode = $derived.by(() => {
        if (!headCode) return "";
        if (!shouldSuppressAds) return headCode;
        return headCode
            .replace(/<script\b[^>]*pagead2\.googlesyndication\.com[^>]*>[\s\S]*?<\/script>/gi, "")
            .replace(/<link\b[^>]*pagead2\.googlesyndication\.com[^>]*>/gi, "")
            .trim();
    });

    function resolveNoticeUrl(rawUrlInput: any): { href: string; isExternal: boolean } {
        let raw = "";
        if (typeof rawUrlInput === "object" && rawUrlInput !== null) {
            raw =
                rawUrlInput[lang] ||
                rawUrlInput[dbDefaultLang] ||
                rawUrlInput["ko"] ||
                Object.values(rawUrlInput).find((v: any) => typeof v === "string" && v.trim() !== "") ||
                "";
        } else if (typeof rawUrlInput === "string") {
            raw = rawUrlInput;
        }
        const trimmed = String(raw || "").trim();
        if (!trimmed) return { href: "", isExternal: false };
        if (/^(mailto:|tel:)/i.test(trimmed)) return { href: trimmed, isExternal: true };
        if (
            !trimmed.startsWith("/") &&
            !trimmed.startsWith("#") &&
            !/^https?:\/\//i.test(trimmed) &&
            /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+(\/.*)?$/.test(trimmed)
        ) {
            return { href: `https://${trimmed}`, isExternal: true };
        }
        if (/^https?:\/\//i.test(trimmed)) {
            try {
                const parsed = new URL(trimmed);
                const currentOrigin = page.url?.origin || "";
                const siteOrigin = settings?.siteUrl ? new URL(settings.siteUrl).origin : "";
                if ((currentOrigin && parsed.origin === currentOrigin) || (siteOrigin && parsed.origin === siteOrigin)) {
                    let internalPath = parsed.pathname + parsed.search + parsed.hash;
                    const activeLangs = (data.languages || []).map((l: any) => l.code).filter(Boolean);
                    if (activeLangs.length > 0) {
                        const langRegex = new RegExp(`^\\/(${activeLangs.join("|")})(?=\\/|$)`, "i");
                        internalPath = internalPath.replace(langRegex, "") || "/";
                    }
                    return {
                        href: internalPath === "/" ? (langPrefix || "/") : `${langPrefix}${internalPath}`,
                        isExternal: false
                    };
                }
            } catch {}
            return { href: trimmed, isExternal: true };
        }
        let internalPath = `/${trimmed.replace(/^\/+/, "")}`;
        const activeLangs = (data.languages || []).map((l: any) => l.code).filter(Boolean);
        if (activeLangs.length > 0) {
            const langRegex = new RegExp(`^\\/(${activeLangs.join("|")})(?=\\/|$)`, "i");
            internalPath = internalPath.replace(langRegex, "") || "/";
        }
        return {
            href: internalPath === "/" ? (langPrefix || "/") : `${langPrefix}${internalPath}`,
            isExternal: false
        };
    }

    const noticeBar = $derived.by(() => {
        const nb = headerConfig.noticeBar;
        if (!nb || !nb.enabled) return null;
        const text = getTrans(nb.text).trim();
        if (!text) return null;
        const badgeText = getTrans(nb.badgeText).trim();
        const { href, isExternal } = resolveNoticeUrl(nb.url);
        const openInNewTab = nb.openInNewTab !== undefined ? Boolean(nb.openInNewTab) : isExternal;

        const shadow = nb.shadow;
        const globalShadow = settings?.widget_shadow_global;
        let normalShadow = "none";
        let hoverShadow = "none";
        let hoverTranslateY = 0;
        if (shadow && shadow.useGlobal === false) {
            normalShadow = shadow.normal || "none";
            hoverShadow = shadow.hover || "none";
            hoverTranslateY = shadow.hoverTranslateY !== undefined ? Number(shadow.hoverTranslateY) : -2;
        } else if (globalShadow && globalShadow.enabled) {
            normalShadow = globalShadow.normal || "none";
            hoverShadow = globalShadow.hover || "none";
            hoverTranslateY = globalShadow.hoverTranslateY !== undefined ? Number(globalShadow.hoverTranslateY) : -2;
        }

        return {
            badgeText,
            text,
            href,
            openInNewTab,
            bgColor: nb.bgColor || "var(--surface-color, #ffffff)",
            textColor: nb.textColor || "var(--text-color, #1e293b)",
            badgeColor: nb.badgeColor || "var(--primary-color, #3b82f6)",
            borderColor: nb.borderColor || "var(--border-color, #e2e8f0)",
            normalShadow,
            hoverShadow,
            hoverTranslateY
        };
    });
</script>

<svelte:head>
    {#if lcpImageUrl}
        <link
            rel="preload"
            href={lcpImageUrl}
            as="image"
            fetchpriority="high"
        />
    {/if}

    <!-- 범용 페이지용 전역 Hreflang 자동 생성 (하드코딩 배제, DB 활성화 언어 연동) -->
    {#if page.status < 400 && !page.error && !seo?.noindex && !seo?.alternates && data.languages && data.languages.length > 0}
        {@const dbDefaultLang = data.dbDefaultLang || 'ko'}
        {@const allLangs = data.languages.map(l => l.code)}
        {@const langRegex = new RegExp(`^\\/(${allLangs.join('|')})(\\/|$)`)}
        {@const currentPath = page.url.pathname}
        {@const cleanPath = currentPath.replace(langRegex, '$2')}
        
        {#each data.languages as l}
            {@const isDefault = l.code === dbDefaultLang}
            {@const path = isDefault
                ? (cleanPath === '/' ? '' : cleanPath)
                : `/${l.code}${cleanPath === '/' ? '' : cleanPath}`}
            <link rel="alternate" hreflang={l.code} href="{settings.siteUrl || ''}{path}" />
        {/each}
        <link rel="alternate" hreflang="x-default" href="{settings.siteUrl || ''}{cleanPath === '/' ? '' : cleanPath}" />
    {/if}

    {#if data.googleFonts && data.googleFonts.length > 0}
        {#each data.googleFonts as fontName}
            {@html `<link rel="preload" as="style" href="/api/font-css?name=${fontName}" onload="this.onload=null;this.rel='stylesheet'"><noscript><link rel="stylesheet" href="/api/font-css?name=${fontName}"></noscript>`}
        {/each}
    {:else}
        {@html `<link rel="preload" as="style" href="/api/font-css?name=Inter" onload="this.onload=null;this.rel='stylesheet'"><noscript><link rel="stylesheet" href="/api/font-css?name=Inter"></noscript>`}
    {/if}

    {#if fontFamily.includes("Pretendard")}
        {@html `<link rel="preload" as="style" crossorigin="anonymous" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css" onload="this.onload=null;this.rel='stylesheet'"><noscript><link rel="stylesheet" crossorigin="anonymous" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css"></noscript>`}
    {/if}

    {#if effectiveHeadCode}
        {@html effectiveHeadCode}
    {/if}

    {#if data.cfAnalyticsSiteTag}
        <script
            defer
            src="https://static.cloudflareinsights.com/beacon.min.js"
            data-cf-beacon={JSON.stringify({ token: data.cfAnalyticsSiteTag })}
        ></script>
    {/if}

    {#if globalCss}
        {@html `<style>${globalCss}</style>`}
    {/if}

    {#if headerCss}
        {@html `<style>${headerCss}</style>`}
    {/if}

    {#if footerCss}
        {@html `<style>${footerCss}</style>`}
    {/if}
</svelte:head>

<div
    class="app-root"
    style="
        --base-font-family: {fontFamily};
        --base-font-size: {baseFontSize};
        --mobile-base-font-size: {mobileBaseFontSize};
        --primary-color: {theme.primary || '#3b82f6'};
        --secondary-color: {theme.secondary || '#64748b'};
        --bg-value: {bodyBg === 'transparent'
        ? 'var(--surface-color, #f8fafc)'
        : bodyBg};
        --body-blur: {bodyBlur}px;
        --body-layer-blur: {bodyLayerBlur}px;
        --header-bg: {headerBg};
        --footer-bg: {footerBg};
        --surface-color: {theme.cardBg};
        --text-color: {theme.text};
        --accent-color: {theme.accent || '#10b981'};
        --border-color: {theme.border || '#e2e8f0'};
        --max-width: {theme.maxWidth};
        --side-margin: {theme.sideMargin || '1.5rem'};
        --mobile-side-margin: {theme.mobileSideMargin || '24px'};
        --header-bottom-margin: {theme.headerBodySpacing || '1rem'};
        --header-bottom-margin-mobile: {theme.headerBodySpacingMobile || '0.5rem'};
        --footer-top-margin: {theme.bodyFooterSpacing || '1rem'};
        --footer-top-margin-mobile: {theme.bodyFooterSpacingMobile || '0.5rem'};
        --post-font-size: {postFontSize};
        --header-radius: {headerRadius};
        --header-shadow: {headerShadow};
        --footer-radius: {footerRadius};
        --footer-shadow: {footerShadow};
        --header-side-margin: {headerConfig.sideMargin || '0'};
        --footer-side-margin: {footerConfig.sideMargin || '0'};
        --safe-side-margin: {safeSideMargin};
        --safe-side-margin-mobile: {safeSideMarginMobile};
        --safe-top-margin: {safeTopMargin};
        --safe-top-margin-mobile: {safeTopMarginMobile};
        --body-overlay-color: {normalizedBodyBg.overlayColor};
        --body-overlay-opacity: {normalizedBodyBg.overlayOpacity};
        --header-height: {headerConfig.height || '64px'};
        --mobile-header-height: {headerConfig.mobile?.height || headerConfig.height || '64px'};
    "
>
    <div class="body-background-wrapper">
        <div class="body-backdrop-layer"></div>
        {#if normalizedBodyBg.type === "js"}
            <DynamicBgRenderer
                area="main"
                code={normalizedBodyBg.jsCode || ""}
                config={normalizedBodyBg.jsConfig || {}}
                zIndex={2}
                opacity={bodyOpacity}
                layerBlur={bodyLayerBlur}
                allowMobile={normalizedBodyBg.allowMobile}
                fallbackColor={normalizedBodyBg.fallbackColor}
            />
        {:else}
            <div class="body-visual-layer"></div>
        {/if}
        <div class="body-overlay-layer"></div>
    </div>
    <Header
        {settings}
        user={data.user}
        categories={data.categories || []}
        navIconSvgs={data.navIconSvgs || {}}
        isMobile={isMobile}
    />

    {#if noticeBar}
        <div class="notice-bar-wrapper">
            {#if noticeBar.href}
                <a
                    href={noticeBar.href}
                    target={noticeBar.openInNewTab ? "_blank" : undefined}
                    rel={noticeBar.openInNewTab ? "noopener noreferrer" : undefined}
                    class="notice-bar-inner is-link"
                    style="
                        --notice-bg: {noticeBar.bgColor};
                        --notice-text: {noticeBar.textColor};
                        --notice-badge: {noticeBar.badgeColor};
                        --notice-border: {noticeBar.borderColor};
                        --notice-normal-shadow: {noticeBar.normalShadow};
                        --notice-hover-shadow: {noticeBar.hoverShadow};
                        --notice-hover-translate-y: {noticeBar.hoverTranslateY}px;
                    "
                >
                    {#if noticeBar.badgeText}
                        <span class="notice-badge">{noticeBar.badgeText}</span>
                    {/if}
                    <span class="notice-text">{noticeBar.text}</span>
                    <span class="notice-arrow" aria-hidden="true">→</span>
                </a>
            {:else}
                <div
                    class="notice-bar-inner"
                    style="
                        --notice-bg: {noticeBar.bgColor};
                        --notice-text: {noticeBar.textColor};
                        --notice-badge: {noticeBar.badgeColor};
                        --notice-border: {noticeBar.borderColor};
                        --notice-normal-shadow: {noticeBar.normalShadow};
                    "
                >
                    {#if noticeBar.badgeText}
                        <span class="notice-badge">{noticeBar.badgeText}</span>
                    {/if}
                    <span class="notice-text">{noticeBar.text}</span>
                </div>
            {/if}
        </div>
    {/if}

    <main>
        <div class="container">
            <LayoutRenderer
                layout={layoutConfig}
                {layoutWidgets}
                desktopWidgets={effectiveDesktopWidgets}
                mobileWidgets={effectiveMobileWidgets}
                mobileLayout={effectiveMobileLayout}
                categories={data.categories || []}
                recentPosts={data.recentPosts || []}
                popularPosts={data.popularPosts || []}
                tags={data.tags || []}
                recentComments={data.recentComments || []}
                recentGuestbooks={data.recentGuestbooks || []}
                {settings}
            >
                {@render children()}
            </LayoutRenderer>
        </div>
    </main>

    <Footer {settings} />
    <DesignSlotSwitcher designSlotInfo={data.designSlotInfo} />
</div>

<style>
    :global(*, *::before, *::after) {
        box-sizing: border-box;
    }

    :global(html, body) {
        margin: 0;
        padding: 0;
        transition: color 0.3s ease;
        overflow-x: clip; /* sticky 헤더를 깨뜨리지 않고 가로 넘침 방어 */
    }

    .body-background-wrapper {
        position: fixed;
        inset: 0;
        z-index: -1;
        pointer-events: none;
        overflow: hidden;
    }

    .body-backdrop-layer {
        position: absolute;
        inset: 0;
        z-index: 1;
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
        pointer-events: none;
    }

    :global(.app-root:not([style*="--body-blur: 0px"])) .body-backdrop-layer {
        backdrop-filter: blur(var(--body-blur, 0px));
        -webkit-backdrop-filter: blur(var(--body-blur, 0px));
    }

    .body-overlay-layer {
        position: absolute;
        inset: 0;
        z-index: 3;
        background: var(--body-overlay-color, #000000);
        opacity: var(--body-overlay-opacity, 0);
        pointer-events: none;
        transition: opacity 0.3s ease;
    }

    .body-visual-layer {
        position: absolute;
        inset: 0;
        z-index: 2;
        background: var(--bg-value, transparent);
        background-size: cover;
        background-position: center;
        background-repeat: no-repeat;
        opacity: var(--body-opacity, 1);
        filter: blur(var(--body-layer-blur, 0px));
        transform: scale(calc(1 + var(--body-layer-blur, 0) * 0.01));
        pointer-events: none;
    }

    .app-root {
        min-height: 100vh;
        display: flex;
        flex-direction: column;
        background: var(--bg-value, transparent);
        background-size: cover;
        background-position: center;
        transition: background 0.3s ease;
        color: var(--text-color);
        font-family: var(--base-font-family, "Inter"), sans-serif;
        font-size: var(--base-font-size, 16px);
        position: relative;
        isolation: isolate;
        overflow-x: clip;
    }

    .notice-bar-wrapper {
        max-width: var(--max-width, 1200px);
        width: 100%;
        margin: var(--header-bottom-margin, 1rem) auto 0;
    }

    .notice-bar-inner {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        padding: 0.65rem 1rem;
        border-radius: 10px;
        background: var(--notice-bg, var(--surface-color, #ffffff));
        color: var(--notice-text, var(--text-color, #1e293b));
        border: 1px solid var(--notice-border, var(--border-color, #e2e8f0));
        text-decoration: none;
        font-size: 0.9rem;
        line-height: 1.4;
        box-shadow: var(--notice-normal-shadow, none);
        transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease, background-color 0.2s ease;
    }

    .notice-bar-inner.is-link:hover {
        transform: translateY(var(--notice-hover-translate-y, 0px));
        box-shadow: var(--notice-hover-shadow, var(--notice-normal-shadow, none));
        border-color: var(--notice-badge, var(--primary-color, #3b82f6));
    }

    .notice-badge {
        flex-shrink: 0;
        display: inline-flex;
        align-items: center;
        padding: 0.15rem 0.55rem;
        border-radius: 9999px;
        background: var(--notice-badge, var(--primary-color, #3b82f6));
        color: #ffffff;
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.03em;
    }

    .notice-text {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-weight: 500;
    }

    .notice-arrow {
        flex-shrink: 0;
        opacity: 0.6;
        font-size: 0.9rem;
        transition: transform 0.15s ease, opacity 0.15s ease;
    }

    .notice-bar-inner.is-link:hover .notice-arrow {
        transform: translateX(3px);
        opacity: 1;
    }

    main {
        flex-grow: 1;
        padding-top: var(--header-bottom-margin, 1rem);
        padding-bottom: var(--footer-top-margin, 1rem);
    }

    .container {
        max-width: var(--max-width, 1200px);
        margin: 0 auto;
        width: 100%;
    }

    @media (max-width: 768px) {
        .notice-bar-wrapper {
            margin-top: var(--header-bottom-margin-mobile, 0.5rem);
            padding: 0 var(--mobile-side-margin);
        }
        .notice-bar-inner {
            padding: 0.55rem 0.8rem;
            gap: 0.55rem;
            font-size: 0.85rem;
        }
        .app-root {
            --base-font-size: var(--mobile-base-font-size, 16px) !important;
            font-size: var(--mobile-base-font-size, 16px) !important;
        }
        main {
            padding-top: var(--header-bottom-margin-mobile, 0.5rem);
            padding-bottom: var(--footer-top-margin-mobile, 0.5rem);
        }
        .container {
            padding: 0 var(--mobile-side-margin) !important;
        }
    }
</style>
