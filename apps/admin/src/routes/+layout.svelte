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
    import { page, navigating } from "$app/stores";
    import { t, adminLang } from "$lib/i18n.svelte";
    import { adminTheme, sidebarState, ADMIN_THEMES } from "$lib/adminTheme.svelte";
    import { FULL_VERSION } from "@blog/shared";
    import {
        Sun,
        Moon,
        LayoutDashboard,
        FileText,
        MessageSquare,
        Users,
        PenTool,
        Image,
        Database,
        Settings,
        Globe,
        PanelLeftClose,
        PanelLeftOpen,
    } from "lucide-svelte";
    import { onMount } from "svelte";
    import "../app.css";
    
    let { data, children } = $props();

    const isLoginPage = $derived(
        $page.url.pathname.startsWith("/login") || 
        $page.url.pathname.startsWith("/dashboard/login")
    );
    const isDashboardOnly = $derived(data?.isDashboardOnly || false);
    const isDesignEditor = $derived($page.url.pathname.startsWith("/design-editor"));

    const siteBrandTitle = $derived.by(() => {
        const raw = data?.site_title;
        let resolved = '';
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            const currentLang = adminLang.value;
            const defaultLang = data?.dbDefaultLang || 'ko';
            const candidate =
                raw[currentLang] ||
                raw[defaultLang] ||
                raw['ko'] ||
                Object.values(raw).find((v: any) => typeof v === 'string' && v.trim() !== '');
            resolved = typeof candidate === 'string' ? candidate.trim() : '';
        } else if (typeof raw === 'string') {
            resolved = raw.trim();
        }
        return resolved || 'SKBE';
    });

    const regionInfo = $derived.by(() => {
        const edge = String(data?.region?.edge || '').trim().toUpperCase();
        const db = String(data?.region?.db || '').trim().toUpperCase();
        if (edge && db) {
            return {
                label: edge === db ? edge : `${edge}→${db}`,
                tooltip: `Edge: ${edge} / DB: ${db}`
            };
        }
        if (edge) return { label: edge, tooltip: `Edge: ${edge}` };
        if (db) return { label: db, tooltip: `DB: ${db}` };
        return { label: '', tooltip: '' };
    });

    $effect(() => {
        sidebarState.syncRoute($page.url.pathname);
    });

    let mobileTheme = $state<'dark' | 'light'>('dark');

    onMount(() => {
        const saved = localStorage.getItem('dash_mobile_theme') as 'dark' | 'light' | null;
        if (saved === 'light' || saved === 'dark') {
            mobileTheme = saved;
        } else if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
            mobileTheme = 'light';
        }
    });

    function toggleTheme() {
        mobileTheme = mobileTheme === 'dark' ? 'light' : 'dark';
        if (typeof window !== 'undefined') {
            localStorage.setItem('dash_mobile_theme', mobileTheme);
        }
    }
</script>

<svelte:head>
    <title>{$page.url.pathname.startsWith("/dashboard/login") ? `${t('admin.dashboard.login.title')} - ${siteBrandTitle}` : (isDashboardOnly ? siteBrandTitle : `${siteBrandTitle} Admin`)}</title>
</svelte:head>

<div
    class="admin-layout"
    class:mobile-viewer={isDashboardOnly}
    class:design-editor-mode={isDesignEditor && !isDashboardOnly}
    data-theme={isDashboardOnly ? mobileTheme : undefined}
    data-admin-theme={!isDashboardOnly ? adminTheme.value : undefined}
>
    {#if $navigating}
        <div class="global-loader">
            <div class="spinner"></div>
            <p>{t('admin.common.loading', { default: '로딩 중...' })}</p>
        </div>
    {/if}

    <!-- 모바일 대시보드 뷰어 전용 상단 헤더 -->
    {#if isDashboardOnly && !isLoginPage}
        <header class="mobile-dash-header">
            <div class="mobile-dash-brand">
                <img src="/favicon.svg" alt="" width="22" height="22" class="mobile-dash-logo" />
                <span class="mobile-dash-title" title={siteBrandTitle}>{siteBrandTitle}</span>
                <select bind:value={adminLang.value} class="admin-lang-select mobile-lang">
                    <option value="ko">KO</option>
                    <option value="en">EN</option>
                    <option value="ja">JA</option>
                </select>
            </div>
            <div class="mobile-dash-actions">
                <button
                    type="button"
                    class="mobile-theme-toggle"
                    onclick={toggleTheme}
                    title={mobileTheme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
                    aria-label="Toggle theme"
                >
                    {#if mobileTheme === 'dark'}
                        <Sun size={17} class="text-amber-400" />
                    {:else}
                        <Moon size={17} class="text-indigo-600" />
                    {/if}
                </button>
                <form method="POST" action="/dashboard/login?/logout">
                    <button type="submit" class="mobile-logout-btn">
                        {t('admin.dashboard.logout')}
                    </button>
                </form>
            </div>
        </header>
    {/if}

    <!-- PC 최고 관리자 사이드바 (모바일 뷰어이거나 로그인 페이지일 때는 숨김) -->
    {#if !isLoginPage && !isDashboardOnly}
        <nav class="sidebar" class:collapsed={sidebarState.collapsed} aria-label="Admin Navigation">
            <div class="sidebar-header">
                <div class="brand-group">
                    <img src="/favicon.svg" alt="SKBE" width="28" height="28" class="brand-mark" />
                    {#if !sidebarState.collapsed}
                        <span class="brand-title" title="{siteBrandTitle} Admin">{siteBrandTitle} Admin</span>
                    {/if}
                </div>
                <button
                    type="button"
                    class="sidebar-toggle"
                    onclick={() => sidebarState.toggle($page.url.pathname)}
                    title={sidebarState.collapsed
                        ? t('admin.sidebar.expand', { default: '사이드바 펼치기' })
                        : t('admin.sidebar.collapse', { default: '사이드바 접기' })}
                    aria-label="Toggle sidebar"
                >
                    {#if sidebarState.collapsed}
                        <PanelLeftOpen size={16} strokeWidth={1.7} />
                    {:else}
                        <PanelLeftClose size={16} strokeWidth={1.7} />
                    {/if}
                </button>
            </div>

            <div class="sidebar-nav-scroll">
                <div class="nav-group">
                    {#if !sidebarState.collapsed}
                        <div class="nav-group-label">{t('admin.sidebar.group.operations', { default: '운영' })}</div>
                    {/if}
                    <ul>
                        <li>
                            <a href="/dashboard" class:active={$page.url.pathname === "/dashboard"} title={t('admin.left.menu.dashboard')}>
                                <LayoutDashboard size={16} strokeWidth={1.65} class="nav-icon" />
                                {#if !sidebarState.collapsed}<span class="nav-label">{t('admin.left.menu.dashboard')}</span>{/if}
                            </a>
                        </li>
                        <li>
                            <a href="/posts" class:active={$page.url.pathname.startsWith("/posts")} title={t('admin.left.menu.posts')}>
                                <FileText size={16} strokeWidth={1.65} class="nav-icon" />
                                {#if !sidebarState.collapsed}<span class="nav-label">{t('admin.left.menu.posts')}</span>{/if}
                            </a>
                        </li>
                        <li>
                            <a href="/interactions" class:active={$page.url.pathname.startsWith("/interactions")} title={t('admin.left.menu.interactions')}>
                                <MessageSquare size={16} strokeWidth={1.65} class="nav-icon" />
                                {#if !sidebarState.collapsed}<span class="nav-label">{t('admin.left.menu.interactions')}</span>{/if}
                            </a>
                        </li>
                        <li>
                            <a href="/users" class:active={$page.url.pathname.startsWith("/users")} title={t('admin.left.menu.users')}>
                                <Users size={16} strokeWidth={1.65} class="nav-icon" />
                                {#if !sidebarState.collapsed}<span class="nav-label">{t('admin.left.menu.users')}</span>{/if}
                            </a>
                        </li>
                    </ul>
                </div>

                <div class="nav-group">
                    {#if !sidebarState.collapsed}
                        <div class="nav-group-label">{t('admin.sidebar.group.studio', { default: '스튜디오' })}</div>
                    {/if}
                    <ul>
                        <li>
                            <a href="/design-editor" class:active={$page.url.pathname.startsWith("/design-editor")} title={t('admin.left.menu.theme_editor')}>
                                <PenTool size={16} strokeWidth={1.65} class="nav-icon" />
                                {#if !sidebarState.collapsed}<span class="nav-label">{t('admin.left.menu.theme_editor')}</span>{/if}
                            </a>
                        </li>
                        <li>
                            <a href="/media" class:active={$page.url.pathname.startsWith("/media")} title={t('admin.left.menu.media')}>
                                <Image size={16} strokeWidth={1.65} class="nav-icon" />
                                {#if !sidebarState.collapsed}<span class="nav-label">{t('admin.left.menu.media')}</span>{/if}
                            </a>
                        </li>
                    </ul>
                </div>

                <div class="nav-group">
                    {#if !sidebarState.collapsed}
                        <div class="nav-group-label">{t('admin.sidebar.group.system', { default: '시스템' })}</div>
                    {/if}
                    <ul>
                        <li>
                            <a href="/backup" class:active={$page.url.pathname.startsWith("/backup")} title={t('admin.left.menu.backup')}>
                                <Database size={16} strokeWidth={1.65} class="nav-icon" />
                                {#if !sidebarState.collapsed}<span class="nav-label">{t('admin.left.menu.backup')}</span>{/if}
                            </a>
                        </li>
                        <li>
                            <a href="/settings" class:active={$page.url.pathname === "/settings"} title={t('admin.left.menu.settings')}>
                                <Settings size={16} strokeWidth={1.65} class="nav-icon" />
                                {#if !sidebarState.collapsed}<span class="nav-label">{t('admin.left.menu.settings')}</span>{/if}
                            </a>
                        </li>
                        <li>
                            <a href="/settings/languages" class:active={$page.url.pathname.startsWith("/settings/languages")} title={t('admin.left.menu.languages')}>
                                <Globe size={16} strokeWidth={1.65} class="nav-icon" />
                                {#if !sidebarState.collapsed}<span class="nav-label">{t('admin.left.menu.languages')}</span>{/if}
                            </a>
                        </li>
                    </ul>
                </div>
            </div>

            <div class="sidebar-footer">
                {#if !sidebarState.collapsed}
                    <div class="footer-row">
                        <span class="version-text">{FULL_VERSION}</span>
                        <select bind:value={adminLang.value} class="admin-lang-select" aria-label="Admin language">
                            <option value="ko">한국어</option>
                            <option value="en">English</option>
                            <option value="ja">日本語</option>
                        </select>
                    </div>
                {/if}
                <div class="footer-bottom-row" class:collapsed={sidebarState.collapsed}>
                    <div class="theme-dots" class:vertical={sidebarState.collapsed} role="group" aria-label="Admin theme">
                        {#each ADMIN_THEMES as themeOpt}
                            <button
                                type="button"
                                class="theme-dot"
                                class:selected={adminTheme.value === themeOpt.id}
                                style="background: {themeOpt.dotBg}; border-color: {themeOpt.dotBorder};"
                                onclick={() => (adminTheme.value = themeOpt.id)}
                                title={themeOpt.name}
                                aria-label={themeOpt.name}
                            ></button>
                        {/each}
                    </div>
                    {#if !sidebarState.collapsed && regionInfo.label}
                        <span class="region-badge" title={regionInfo.tooltip}>{regionInfo.label}</span>
                    {/if}
                </div>
            </div>
        </nav>
    {/if}

    <main class="content">
        {@render children()}
    </main>
</div>

<style>
    .global-loader {
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(255, 255, 255, 0.7);
        backdrop-filter: blur(4px);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        z-index: 9999;
        color: #111827;
        font-weight: 500;
    }

    .spinner {
        width: 40px;
        height: 40px;
        border: 4px solid #f3f4f6;
        border-top: 4px solid #111827;
        border-radius: 50%;
        animation: spin 1s linear infinite;
        margin-bottom: 1rem;
    }

    @keyframes spin {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
    }

    .admin-layout {
        display: flex;
        min-height: 100vh;
        background-color: var(--adm-bg, #FAF9F6);
        color: var(--adm-text, #18181B);
        transition: background-color 180ms ease, color 180ms ease;
    }
    .sidebar {
        width: 224px;
        flex-shrink: 0;
        background: var(--adm-sidebar-bg, #F3F1EC);
        border-right: 1px solid var(--adm-sidebar-border, #E5E2DA);
        display: flex;
        flex-direction: column;
        position: sticky;
        top: 0;
        height: 100vh;
        transition: width 200ms cubic-bezier(0.2, 0.8, 0.2, 1), background-color 180ms ease, border-color 180ms ease;
        user-select: none;
    }
    .sidebar.collapsed {
        width: 60px;
    }
    .sidebar-header {
        height: 54px;
        padding: 0 0.75rem;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        border-bottom: 1px solid var(--adm-sidebar-border, #E5E2DA);
        flex-shrink: 0;
    }
    .sidebar.collapsed .sidebar-header {
        padding: 0 0.5rem;
        justify-content: center;
        flex-direction: column;
        height: auto;
        padding-top: 0.65rem;
        padding-bottom: 0.65rem;
        gap: 0.45rem;
    }
    .brand-group {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        min-width: 0;
    }
    .brand-mark {
        width: 28px;
        height: 28px;
        display: block;
        flex-shrink: 0;
        object-fit: contain;
    }
    .brand-title {
        font-size: 0.85rem;
        font-weight: 700;
        color: var(--adm-sidebar-text-active, #18181B);
        letter-spacing: -0.02em;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .sidebar-toggle {
        width: 28px;
        height: 28px;
        border-radius: 6px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--adm-sidebar-text, #57534E);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color 140ms ease, color 140ms ease;
    }
    .sidebar-toggle:hover {
        background: var(--adm-sidebar-hover, #EAE7DF);
        color: var(--adm-sidebar-text-active, #18181B);
    }
    .sidebar-nav-scroll {
        flex: 1;
        overflow-y: auto;
        padding: 0.75rem 0.6rem;
        display: flex;
        flex-direction: column;
        gap: 1rem;
    }
    .nav-group-label {
        font-size: 0.68rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--adm-sidebar-text, #57534E);
        opacity: 0.72;
        padding: 0 0.6rem 0.35rem;
    }
    ul {
        list-style: none;
        padding: 0;
        margin: 0;
        display: flex;
        flex-direction: column;
        gap: 0.15rem;
    }
    li {
        margin: 0;
    }
    .sidebar a {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        padding: 0.5rem 0.65rem;
        border-radius: var(--adm-radius, 8px);
        border: 1px solid transparent;
        color: var(--adm-sidebar-text, #57534E);
        font-size: 0.82rem;
        font-weight: 500;
        text-decoration: none;
        transition: background-color 130ms ease, color 130ms ease, border-color 130ms ease;
        white-space: nowrap;
    }
    .sidebar.collapsed a {
        justify-content: center;
        padding: 0.55rem 0;
    }
    .sidebar a:hover {
        background: var(--adm-sidebar-hover, #EAE7DF);
        color: var(--adm-sidebar-text-active, #18181B);
    }
    .sidebar a.active {
        background: var(--adm-sidebar-active-bg, #FFFFFF);
        color: var(--adm-sidebar-text-active, #18181B);
        border-color: var(--adm-sidebar-active-border, #DFDCD2);
        font-weight: 600;
    }
    .sidebar :global(.nav-icon) {
        flex-shrink: 0;
    }
    .nav-label {
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .sidebar-footer {
        padding: 0.7rem 0.75rem;
        border-top: 1px solid var(--adm-sidebar-border, #E5E2DA);
        display: flex;
        flex-direction: column;
        gap: 0.55rem;
        flex-shrink: 0;
    }
    .sidebar.collapsed .sidebar-footer {
        padding: 0.65rem 0.35rem;
        align-items: center;
    }
    .footer-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.4rem;
    }
    .version-text {
        font-size: 0.7rem;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        color: var(--adm-sidebar-text, #57534E);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .admin-lang-select {
        font-size: 0.72rem;
        padding: 0.2rem 0.4rem;
        border-radius: 5px;
        border: 1px solid var(--adm-sidebar-border, #E5E2DA);
        background: var(--adm-card, #FFFFFF);
        color: var(--adm-sidebar-text-active, #18181B);
        cursor: pointer;
    }
    .theme-dots {
        display: flex;
        align-items: center;
        gap: 0.45rem;
    }
    .theme-dots.vertical {
        flex-direction: column;
        gap: 0.45rem;
    }
    .theme-dot {
        width: 16px;
        height: 16px;
        border-radius: 9999px;
        border: 1.5px solid;
        cursor: pointer;
        padding: 0;
        transition: transform 120ms ease, box-shadow 120ms ease;
    }
    .theme-dot:hover {
        transform: scale(1.12);
    }
    .theme-dot.selected {
        box-shadow: 0 0 0 2px var(--adm-sidebar-bg, #F3F1EC), 0 0 0 3.5px var(--adm-accent, #18181B);
    }
    .footer-bottom-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.45rem;
    }
    .footer-bottom-row.collapsed {
        justify-content: center;
    }
    .region-badge {
        font-size: 0.68rem;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-weight: 600;
        color: var(--adm-sidebar-text, #57534E);
        background: var(--adm-sidebar-hover, #EAE7DF);
        border: 1px solid var(--adm-sidebar-border, #E5E2DA);
        border-radius: 5px;
        padding: 0.12rem 0.4rem;
        line-height: 1.25;
        white-space: nowrap;
        flex-shrink: 0;
    }
    .content {
        flex: 1;
        min-width: 0;
        padding: 1.75rem 2rem;
        overflow-y: auto;
    }
    .admin-layout.design-editor-mode .content {
        padding: 0.75rem 1rem;
    }

    .admin-layout.mobile-viewer {
        flex-direction: column;
        min-height: 100vh;
        transition: background-color 0.2s ease, color 0.2s ease;
    }

    .admin-layout.mobile-viewer[data-theme="dark"] {
        --dash-bg: #0b1120;
        --dash-header-bg: rgba(19, 29, 49, 0.92);
        --dash-header-border: #26354f;
        --dash-card-bg: #172339;
        --dash-card-border: #26354f;
        --dash-text-main: #f8fafc;
        --dash-text-sub: #94a3b8;
        --dash-text-muted: #64748b;
        --dash-control-bg: #0f172a;
        --dash-control-border: #334155;
        --dash-card-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
        background-color: var(--dash-bg);
        color: var(--dash-text-main);
    }

    .admin-layout.mobile-viewer[data-theme="light"] {
        --dash-bg: #f8fafc;
        --dash-header-bg: rgba(255, 255, 255, 0.92);
        --dash-header-border: #e2e8f0;
        --dash-card-bg: #ffffff;
        --dash-card-border: #e2e8f0;
        --dash-text-main: #0f172a;
        --dash-text-sub: #64748b;
        --dash-text-muted: #94a3b8;
        --dash-control-bg: #f1f5f9;
        --dash-control-border: #cbd5e1;
        --dash-card-shadow: 0 1px 3px rgba(0, 0, 0, 0.05), 0 4px 12px rgba(0, 0, 0, 0.03);
        background-color: var(--dash-bg);
        color: var(--dash-text-main);
    }

    .mobile-dash-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0.65rem 1rem;
        background: var(--dash-header-bg);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        border-bottom: 1px solid var(--dash-header-border);
        position: sticky;
        top: 0;
        z-index: 50;
    }

    .mobile-dash-brand {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        min-width: 0;
        flex: 1;
    }

    .mobile-dash-logo {
        width: 22px;
        height: 22px;
        display: block;
        flex-shrink: 0;
        object-fit: contain;
    }

    .mobile-dash-title {
        font-weight: 700;
        font-size: 1.05rem;
        color: var(--dash-text-main);
        letter-spacing: -0.02em;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .mobile-lang {
        padding: 0.2rem 0.45rem;
        font-size: 0.72rem;
        background: var(--dash-control-bg);
        border: 1px solid var(--dash-control-border);
        border-radius: 0.375rem;
        color: var(--dash-text-sub);
    }

    .mobile-dash-actions {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-shrink: 0;
    }

    .mobile-theme-toggle {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        background: var(--dash-control-bg);
        border: 1px solid var(--dash-control-border);
        border-radius: 0.5rem;
        cursor: pointer;
        transition: all 0.2s;
    }

    .mobile-theme-toggle:hover {
        opacity: 0.85;
    }

    .mobile-logout-btn {
        padding: 0.3rem 0.65rem;
        background: rgba(239, 68, 68, 0.12);
        color: #ef4444;
        border: 1px solid rgba(239, 68, 68, 0.25);
        border-radius: 0.5rem;
        font-size: 0.75rem;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.2s;
    }

    .mobile-viewer .content {
        padding: 0.65rem 0.35rem;
        max-width: 100%;
        box-sizing: border-box;
    }
</style>
