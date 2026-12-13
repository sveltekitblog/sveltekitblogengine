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
    import type { Layout, LayoutWidget } from "$lib/types";
    import { t } from "$lib/i18n";
    import { page } from "$app/stores";
    import {
        parseWidgetConfig,
        extractDeviceConfig,
        getValidLangParam,
    } from "$lib/utils";
    import RecentPostsWidget from "./widgets/RecentPostsWidget.svelte";
    import CategoryList from "./widgets/CategoryList.svelte";
    import PopularPostsWidget from "./widgets/PopularPostsWidget.svelte";
    import TagCloudWidget from "./widgets/TagCloudWidget.svelte";
    import HtmlWidget from "./widgets/HtmlWidget.svelte";
    import RecentCommentsWidget from "./widgets/RecentCommentsWidget.svelte";
    import RecentGuestbooksWidget from "./widgets/RecentGuestbooksWidget.svelte";

    const widgetComponents: Record<string, any> = {
        RecentPosts: RecentPostsWidget,
        CategoryList: CategoryList,
        PopularPosts: PopularPostsWidget,
        TagCloud: TagCloudWidget,
        HtmlWidget: HtmlWidget,
        RecentComments: RecentCommentsWidget,
        RecentGuestbooks: RecentGuestbooksWidget,
    };

    let {
        layout,
        layoutWidgets,
        desktopWidgets,
        mobileWidgets,
        mobileLayout,
        categories = [],
        recentPosts = [],
        popularPosts = [],
        tags = [],
        recentComments = [],
        recentGuestbooks = [],
        settings,
        children,
    }: {
        layout: Layout;
        layoutWidgets: LayoutWidget[];
        settings?: any;
        desktopWidgets?: LayoutWidget[];
        mobileWidgets?: LayoutWidget[];
        mobileLayout?: { columnCount: number; columnWidths: string };
        categories: any[];
        recentPosts: any[];
        popularPosts: any[];
        tags: string[];
        recentComments?: any[];
        recentGuestbooks?: any[];
        children: any;
    } = $props();

    // ─── 데이터 처리 ──────────────────────────────────────────────────
    const dbDefaultLang = $derived($page.data.dbDefaultLang || "ko");
    const lang = $derived(
        getValidLangParam($page.params.lang, $page.data.languages) ||
            $page.data.lang ||
            dbDefaultLang,
    );
    // 본문(PostContent) 위젯은 데스크톱/모바일 구분 없이 전체 페이지에서 단 하나만 존재해야 합니다.
    // 디자인 에디터에서 데스크톱과 모바일용으로 각각 저장된 PostContent가 둘 다 렌더링되어
    // 동일 포스트 목록 및 SEO 메타가 2벌 중복 출력되는 애드센스 정책 위반 결함을 원천 방지합니다.
    const allWidgets = $derived.by(() => {
        const raw =
            layoutWidgets && layoutWidgets.length > 0
                ? layoutWidgets
                : desktopWidgets && desktopWidgets.length > 0
                  ? desktopWidgets
                  : [];

        const pcWidgets = raw.filter(
            (w: any) => w.type === "post_content" || w.type === "PostContent",
        );
        const primaryPc =
            pcWidgets.find((w: any) => w.device !== "mobile") || pcWidgets[0];

        return raw
            .filter((w: any) => {
                if (w.type === "post_content" || w.type === "PostContent") {
                    return w === primaryPc;
                }
                return true;
            })
            .map((w: any) => {
                if (w.type === "post_content" || w.type === "PostContent") {
                    // 본문 블록은 데스크톱/모바일 양쪽 모두에서 display: none 되지 않는 단일 반응형 요소로 동작
                    return { ...w, device: "all" };
                }
                return w;
            });
    });

    // PostContent widget config parsing to link TagCloud text size to the post card font size
    const defaultPcConfig = {
        cardFontSize: "1rem",
    };

    const dWidget = $derived(
        (allWidgets || []).find(
            (w) => w.type === "post_content" || w.type === "PostContent",
        ),
    );
    const dParsed = $derived(parseWidgetConfig(dWidget?.config));
    const desktopPcConfig = $derived(
        extractDeviceConfig(dParsed, "desktop", defaultPcConfig),
    );
    const desktopCardFontSize = $derived(
        desktopPcConfig.cardFontSize || "1rem",
    );

    function isWidgetRenderable(w: any): boolean {
        if (!w || !w.type) return false;
        if (w.type === "HtmlWidget") {
            const cfg =
                typeof w.config === "string"
                    ? JSON.parse(w.config || "{}")
                    : w.config || {};
            if (!cfg.html || !cfg.html.trim()) return false;
        }
        return true;
    }

    // 컬럼별 위젯 분류 (camelCase 및 snake_case 속성 완벽 지원)
    function getWidgetsByCol(allWidgets: any[], colCount: number) {
        return Array.from({ length: colCount }, (_, i) => {
            return allWidgets
                .filter(
                    (w) => Number(w.columnIndex ?? w.column_index ?? 0) === i,
                )
                .sort(
                    (a, b) =>
                        Number(a.sortOrder ?? a.sort_order ?? 0) -
                        Number(b.sortOrder ?? b.sort_order ?? 0),
                );
        });
    }

    const dCols = $derived(
        getWidgetsByCol(allWidgets, layout?.columnCount || 1),
    );

    // 본문 위젯 존재 여부 감지 (누락 시에도 children fallback 렌더링)
    const hasPostContentWidget = $derived(
        (allWidgets || []).some(
            (w) => w.type === "post_content" || w.type === "PostContent",
        ),
    );

    function buildGrid(
        columnWidths: string | undefined | null,
        colCount: number,
    ): string {
        if (!columnWidths)
            return "repeat(" + (colCount || 1) + ", minmax(0, 1fr))";
        return columnWidths
            .replace(/-/g, " ")
            .split(" ")
            .filter((w) => w)
            .map((w) => {
                const val =
                    w.endsWith("fr") || w.endsWith("%") || w.endsWith("px")
                        ? w
                        : `${w}fr`;
                // Wrap in minmax(0, val) to prevent grid blowout if the content is too wide
                return `minmax(0, ${val})`;
            })
            .join(" ");
    }

    const desktopGridTemplate = $derived(
        buildGrid(layout?.columnWidths, layout?.columnCount || 1),
    );

    // ─── 헬퍼 함수 ────────────────────────────────────────────────────
    // ─── 헬퍼 함수 (위젯 기본 키값 w.type 중심 구동) ───────────────────
    function getWidgetTitle(w: any) {
        if (!w || !w.type) return "";

        // 시스템 표준 위젯은 고유 키값(w.type)에 정의된 표준 다국어 키를 절대적 기준으로 반환
        switch (w.type) {
            case "RecentPosts":
                return $t("blog.widget.recent_posts", {
                    default: "최신 포스트",
                });
            case "PopularPosts":
                return $t("blog.widget.popular_posts", {
                    default: "인기 포스트",
                });
            case "CategoryList":
            case "CategoryMenu":
            case "category_link":
                return $t("blog.widget.categories", { default: "카테고리" });
            case "TagCloud":
                return $t("blog.widget.tags", { default: "태그" });
            case "RecentComments":
                return $t("admin.theme.widget_type_recent_comments", {
                    default: "최근 댓글",
                });
            case "RecentGuestbooks":
                return $t("admin.theme.widget_type_recent_guestbooks", {
                    default: "최근 방명록",
                });
            case "PostContent":
            case "post_content":
                return "";
        }

        // 그 외 커스텀 위젯(HtmlWidget 등)에 한해서만 커스텀 타이틀 또는 위젯명 허용
        let title =
            typeof w.customTitle === "string"
                ? w.customTitle.trim()
                : (w.customTitle ?? w.custom_title);
        if (title && typeof title === "object") {
            title =
                title[lang] ||
                title[dbDefaultLang] ||
                Object.values(title)[0] ||
                "";
        }
        if (title && typeof title === "string" && title.startsWith("{")) {
            try {
                const parsed = JSON.parse(title);
                title =
                    parsed[lang] ||
                    parsed[dbDefaultLang] ||
                    Object.values(parsed)[0] ||
                    title;
            } catch (e) {}
        }
        if (title && title !== "{}" && !title.includes("{}"))
            return $t(title, { default: title });
        return w.name || "";
    }

    function getWidgetShadowStyle(w: any) {
        const cfg =
            typeof w.config === "string"
                ? JSON.parse(w.config || "{}")
                : w.config || {};
        const shadow = cfg.shadow;
        const global = settings?.widget_shadow_global;
        let normal = "none",
            hover = "none",
            hoverTranslateY = -2;
        if (shadow && shadow.useGlobal === false) {
            normal = shadow.normal || "none";
            hover = shadow.hover || "none";
            hoverTranslateY =
                shadow.hoverTranslateY !== undefined
                    ? Number(shadow.hoverTranslateY)
                    : -2;
        } else if (global && global.enabled) {
            normal = global.normal || "none";
            hover = global.hover || "none";
            hoverTranslateY =
                global.hoverTranslateY !== undefined
                    ? Number(global.hoverTranslateY)
                    : -2;
        }
        return `--widget-normal-shadow: ${normal}; --widget-hover-shadow: ${hover}; --widget-hover-translate-y: ${hoverTranslateY}px;`;
    }

    function getGlobalWidgetStyles() {
        const style = settings?.theme?.widgetItemStyle;
        const titleStyle = settings?.theme?.widgetTitleStyle;
        const globalShadow = settings?.widget_shadow_global;
        let shadowVars = "";

        if (globalShadow?.enabled) {
            shadowVars = `
                --widget-normal-shadow: ${globalShadow.normal || "none"};
                --widget-hover-shadow: ${globalShadow.hover || "none"};
                --widget-hover-translate-y: ${globalShadow.hoverTranslateY ?? -2}px;
            `;
        }

        let vars = `${shadowVars}`;
        if (style) {
            vars += `
                --widget-item-font-family: ${style.fontFamily || "inherit"};
                --widget-item-font-size: ${style.fontSize || "0.95rem"};
                --widget-item-font-weight: ${style.fontWeight || "400"};
                --widget-item-color: ${style.color || "inherit"};
                --widget-item-padding: ${style.padding || "1.5rem"};
            `;
        }
        if (titleStyle) {
            vars += `
                --widget-title-font-family: ${titleStyle.fontFamily || "inherit"};
                --widget-title-font-size: ${titleStyle.fontSize || "1.1rem"};
                --widget-title-font-weight: ${titleStyle.fontWeight || "700"};
                --widget-title-color: ${titleStyle.color || "var(--primary-color)"};
            `;
        }
        return vars;
    }
</script>

<div
    class="layout-wrapper"
    style="--d-grid: {desktopGridTemplate}; {getGlobalWidgetStyles()}"
>
    {#if dCols.length === 0}
        <div class="layout-column">
            <div class="main-content-block widget-item">
                {@render children()}
            </div>
        </div>
    {/if}
    {#each dCols as widgets, colIdx}
        {@const isSidebar = !widgets.some(
            (w) => w.type === "post_content" || w.type === "PostContent",
        )}
        {#if isSidebar}
            <aside
                class="layout-column sidebar-column"
                id="sidebar-col-{colIdx}"
            >
                {#each widgets as w}
                    {#if isWidgetRenderable(w)}
                        <section
                            class="widget-item widget-{(
                                w.type || ''
                            ).toLowerCase()}"
                            data-widget-type={w.type}
                            id="widget-{(w.type || '').toLowerCase()}"
                            class:desktop-only-widget={w.device === "desktop"}
                            class:mobile-only-widget={w.device === "mobile"}
                            style={getWidgetShadowStyle(w)}
                        >
                            {#if getWidgetTitle(w)}
                                <h3 class="widget-title">
                                    {getWidgetTitle(w)}
                                </h3>
                            {/if}
                            <div class="widget-body">
                                {#if w.type === "RecentPosts" && widgetComponents["RecentPosts"]}
                                    {@const Component =
                                        widgetComponents["RecentPosts"]}
                                    <Component
                                        posts={recentPosts.slice(
                                            0,
                                            w.config?.limit
                                                ? parseInt(w.config.limit, 10)
                                                : undefined,
                                        )}
                                    />
                                {:else if (w.type === "CategoryList" || w.type === "CategoryMenu" || w.type === "category_link") && widgetComponents["CategoryList"]}
                                    {@const Component =
                                        widgetComponents["CategoryList"]}
                                    {@const cfg =
                                        typeof w.config === "string"
                                            ? JSON.parse(w.config || "{}")
                                            : w.config || {}}
                                    <Component {categories} config={cfg} />
                                {:else if w.type === "PopularPosts" && widgetComponents["PopularPosts"]}
                                    {@const Component =
                                        widgetComponents["PopularPosts"]}
                                    <Component
                                        posts={popularPosts.slice(
                                            0,
                                            w.config?.limit
                                                ? parseInt(w.config.limit, 10)
                                                : undefined,
                                        )}
                                    />
                                {:else if w.type === "TagCloud" && widgetComponents["TagCloud"]}
                                    {@const rawCfg =
                                        w.config && typeof w.config === "string"
                                            ? JSON.parse(w.config)
                                            : w.config || {}}
                                    {@const Component =
                                        widgetComponents["TagCloud"]}
                                    <Component
                                        {tags}
                                        config={rawCfg.desktop || rawCfg}
                                        cardFontSize={desktopCardFontSize}
                                    />
                                {:else if w.type === "RecentComments" && widgetComponents["RecentComments"]}
                                    {@const Component =
                                        widgetComponents["RecentComments"]}
                                    <Component
                                        comments={recentComments.slice(
                                            0,
                                            w.config?.limit
                                                ? parseInt(w.config.limit, 10)
                                                : undefined,
                                        )}
                                    />
                                {:else if w.type === "RecentGuestbooks" && widgetComponents["RecentGuestbooks"]}
                                    {@const Component =
                                        widgetComponents["RecentGuestbooks"]}
                                    <Component
                                        guestbooks={recentGuestbooks.slice(
                                            0,
                                            w.config?.limit
                                                ? parseInt(w.config.limit, 10)
                                                : undefined,
                                        )}
                                    />
                                {:else if w.type === "HtmlWidget" && widgetComponents["HtmlWidget"]}
                                    {@const Component =
                                        widgetComponents["HtmlWidget"]}
                                    {@const cfg =
                                        typeof w.config === "string"
                                            ? JSON.parse(w.config || "{}")
                                            : w.config || {}}
                                    <Component
                                        html={cfg.html || ""}
                                        useShadowDom={cfg.useShadowDom ?? true}
                                    />
                                {/if}
                            </div>
                        </section>
                    {/if}
                {/each}
            </aside>
        {:else}
            <div class="layout-column main-column" id="main-col-{colIdx}">
                {#if !hasPostContentWidget}
                    <div class="main-content-block widget-item">
                        {@render children()}
                    </div>
                {/if}
                {#each widgets as w}
                    {#if isWidgetRenderable(w)}
                        {#if w.type === "post_content" || w.type === "PostContent"}
                            <div
                                class="main-content-block widget-item"
                                style={getWidgetShadowStyle(w)}
                            >
                                {@render children()}
                            </div>
                        {:else}
                            <section
                                class="widget-item widget-{(
                                    w.type || ''
                                ).toLowerCase()}"
                                data-widget-type={w.type}
                                id="widget-{(w.type || '').toLowerCase()}"
                                class:desktop-only-widget={w.device ===
                                    "desktop"}
                                class:mobile-only-widget={w.device === "mobile"}
                                style={getWidgetShadowStyle(w)}
                            >
                                {#if getWidgetTitle(w)}
                                    <h3 class="widget-title">
                                        {getWidgetTitle(w)}
                                    </h3>
                                {/if}
                                <div class="widget-body">
                                    {#if w.type === "RecentPosts" && widgetComponents["RecentPosts"]}
                                        {@const Component =
                                            widgetComponents["RecentPosts"]}
                                        <Component
                                            posts={recentPosts.slice(
                                                0,
                                                w.config?.limit
                                                    ? parseInt(
                                                          w.config.limit,
                                                          10,
                                                      )
                                                    : undefined,
                                            )}
                                        />
                                    {:else if (w.type === "CategoryList" || w.type === "CategoryMenu" || w.type === "category_link") && widgetComponents["CategoryList"]}
                                        {@const Component =
                                            widgetComponents["CategoryList"]}
                                        {@const cfg =
                                            typeof w.config === "string"
                                                ? JSON.parse(w.config || "{}")
                                                : w.config || {}}
                                        <Component {categories} config={cfg} />
                                    {:else if w.type === "PopularPosts" && widgetComponents["PopularPosts"]}
                                        {@const Component =
                                            widgetComponents["PopularPosts"]}
                                        <Component
                                            posts={popularPosts.slice(
                                                0,
                                                w.config?.limit
                                                    ? parseInt(
                                                          w.config.limit,
                                                          10,
                                                      )
                                                    : undefined,
                                            )}
                                        />
                                    {:else if w.type === "TagCloud" && widgetComponents["TagCloud"]}
                                        {@const rawCfg =
                                            w.config &&
                                            typeof w.config === "string"
                                                ? JSON.parse(w.config)
                                                : w.config || {}}
                                        {@const Component =
                                            widgetComponents["TagCloud"]}
                                        <Component
                                            {tags}
                                            config={rawCfg.desktop || rawCfg}
                                            cardFontSize={desktopCardFontSize}
                                        />
                                    {:else if w.type === "RecentComments" && widgetComponents["RecentComments"]}
                                        {@const Component =
                                            widgetComponents["RecentComments"]}
                                        <Component
                                            comments={recentComments.slice(
                                                0,
                                                w.config?.limit
                                                    ? parseInt(
                                                          w.config.limit,
                                                          10,
                                                      )
                                                    : undefined,
                                            )}
                                        />
                                    {:else if w.type === "RecentGuestbooks" && widgetComponents["RecentGuestbooks"]}
                                        {@const Component =
                                            widgetComponents[
                                                "RecentGuestbooks"
                                            ]}
                                        <Component
                                            guestbooks={recentGuestbooks.slice(
                                                0,
                                                w.config?.limit
                                                    ? parseInt(
                                                          w.config.limit,
                                                          10,
                                                      )
                                                    : undefined,
                                            )}
                                        />
                                    {:else if w.type === "HtmlWidget" && widgetComponents["HtmlWidget"]}
                                        {@const Component =
                                            widgetComponents["HtmlWidget"]}
                                        {@const cfg =
                                            typeof w.config === "string"
                                                ? JSON.parse(w.config || "{}")
                                                : w.config || {}}
                                        <Component
                                            html={cfg.html || ""}
                                            useShadowDom={cfg.useShadowDom ??
                                                true}
                                        />
                                    {/if}
                                </div>
                            </section>
                        {/if}
                    {/if}
                {/each}
            </div>
        {/if}
    {/each}
</div>

<style>
    .layout-wrapper {
        display: grid;
        grid-template-columns: var(--d-grid);
        gap: 2rem;
        width: 100%;
        padding: 0;
        align-items: start;
    }

    .layout-column {
        display: flex;
        flex-direction: column;
        gap: 2rem;
        min-width: 0;
    }

    .main-content-block {
        width: 100%;
        background-color: var(--surface-color);
        border-radius: 12px;
        min-height: 200px;
    }

    .widget-item {
        background-color: var(--surface-color);
        border-radius: 12px;
        padding: var(--widget-item-padding, 1.5rem);
        box-shadow: var(--widget-normal-shadow, none);
        transition: all 0.3s ease;
        min-width: 0;
        width: 100%;
    }

    .widget-item:hover {
        box-shadow: var(
            --widget-hover-shadow,
            var(--widget-normal-shadow, none)
        );
        transform: translateY(var(--widget-hover-translate-y, -2px));
    }

    .widget-title {
        font-family: var(--widget-title-font-family, inherit);
        font-size: var(--widget-title-font-size, 1.1rem);
        font-weight: var(--widget-title-font-weight, 700);
        color: var(--widget-title-color, var(--primary-color));
        border-left: 4px solid var(--primary-color);
        padding-left: 0.75rem;
        margin-bottom: 1.25rem;
    }

    .widget-body {
        font-family: var(--widget-item-font-family);
        font-size: var(--widget-item-font-size);
        font-weight: var(--widget-item-font-weight);
        color: var(--widget-item-color);
    }

    /* 기본(데스크탑): 모바일 전용 위젯 숨김 */
    .mobile-only-widget {
        display: none !important;
    }

    @media (max-width: 768px) {
        .layout-wrapper {
            display: flex;
            flex-direction: column;
            gap: 1.5rem;
            padding: 0;
            align-items: stretch;
        }

        .layout-column {
            display: contents; /* 모바일에서는 컬럼 구조를 해체하여 평면화 */
        }

        /* 모바일에서는 본문 블록을 최상단으로 올림 */
        .main-content-block {
            order: -1;
        }

        /* 모바일: 데스크탑 전용 위젯 숨기고 모바일 전용 위젯 표시 */
        .desktop-only-widget {
            display: none !important;
        }

        .mobile-only-widget {
            display: block !important;
        }
    }
</style>
