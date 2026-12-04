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

export type AdminThemeId = 'paper' | 'warm-svelte' | 'graphite';

export interface AdminThemeOption {
    id: AdminThemeId;
    name: string;
    labelKey: string;
    descKey: string;
    defaultLabel: string;
    defaultDesc: string;
    swatches: [string, string, string, string];
    dotBg: string;
    dotBorder: string;
}

export const ADMIN_THEMES: AdminThemeOption[] = [
    {
        id: 'paper',
        name: 'Paper & Ink',
        labelKey: 'admin.theme.paper.name',
        descKey: 'admin.theme.paper.desc',
        defaultLabel: 'Paper & Ink (라이트)',
        defaultDesc: '웜 화이트 바탕과 먹색 단일 포인트의 정제된 기본 라이트 테마',
        swatches: ['#FAF9F6', '#F3F1EC', '#FFFFFF', '#18181B'],
        dotBg: '#FAF9F6',
        dotBorder: '#A8A29E',
    },
    {
        id: 'warm-svelte',
        name: 'Warm Svelte',
        labelKey: 'admin.theme.warm_svelte.name',
        descKey: 'admin.theme.warm_svelte.desc',
        defaultLabel: 'Warm Svelte (오렌지 린넨)',
        defaultDesc: '따뜻한 린넨 톤에 SvelteKit 오렌지 포인트를 배합한 시그니처 테마',
        swatches: ['#FCFBF8', '#F4F0E8', '#E63B00', '#FFF0E8'],
        dotBg: '#FF3E00',
        dotBorder: '#C23200',
    },
    {
        id: 'graphite',
        name: 'Graphite Studio',
        labelKey: 'admin.theme.graphite.name',
        descKey: 'admin.theme.graphite.desc',
        defaultLabel: 'Graphite Studio (다크 그레이)',
        defaultDesc: '완전한 검정 대신 부드러운 다크 그레이 계층으로 눈의 피로를 줄인 다크 테마',
        swatches: ['#181A1F', '#1E2025', '#252830', '#F06435'],
        dotBg: '#252830',
        dotBorder: '#6B7280',
    },
];

const THEME_STORAGE_KEY = 'skbe_admin_theme';
const SIDEBAR_STORAGE_KEY = 'skbe_admin_sidebar_collapsed';

function isValidTheme(val: string | null): val is AdminThemeId {
    return val === 'paper' || val === 'warm-svelte' || val === 'graphite';
}

let _theme = $state<AdminThemeId>('paper');
let _userCollapsed = $state(false);
let _collapsed = $state(false);
let _lastRouteWasEditor: boolean | null = null;

if (typeof window !== 'undefined') {
    const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidTheme(savedTheme)) {
        _theme = savedTheme;
    }
    const savedCollapsed = localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    _userCollapsed = savedCollapsed;
    _collapsed = savedCollapsed;
}

export const adminTheme = {
    get value(): AdminThemeId {
        return _theme;
    },
    set value(next: AdminThemeId) {
        if (!isValidTheme(next)) return;
        _theme = next;
        if (typeof window !== 'undefined') {
            localStorage.setItem(THEME_STORAGE_KEY, next);
        }
    },
    init() {
        if (typeof window === 'undefined') return;
        const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
        if (isValidTheme(savedTheme)) {
            _theme = savedTheme;
        }
    },
};

export const sidebarState = {
    get collapsed(): boolean {
        return _collapsed;
    },
    syncRoute(pathname: string) {
        const isEditor = pathname.startsWith('/design-editor');
        if (_lastRouteWasEditor === isEditor) return;
        _lastRouteWasEditor = isEditor;
        if (isEditor) {
            _collapsed = true;
        } else {
            _collapsed = _userCollapsed;
        }
    },
    toggle(pathname: string) {
        const isEditor = pathname.startsWith('/design-editor');
        _collapsed = !_collapsed;
        if (!isEditor) {
            _userCollapsed = _collapsed;
            if (typeof window !== 'undefined') {
                localStorage.setItem(SIDEBAR_STORAGE_KEY, String(_userCollapsed));
            }
        }
    },
};
