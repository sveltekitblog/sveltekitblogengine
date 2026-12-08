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

import { page } from '$app/stores';
import { derived } from 'svelte/store';
import { createTranslator, type TranslationKey } from '@blog/shared/i18n';
import { getValidLangParam } from '$lib/utils';

export const t = derived(page, ($page) => {
    const i18nData = $page.data.i18n || {};
    const dictionary = i18nData.dictionary || $page.data.settings?.ui_dictionary || {};
    const dbDefaultLang = i18nData.dbDefaultLang || $page.data.dbDefaultLang || 'ko';
    
    // URL 기반 다국어 지원: DB 등록 언어에 해당하는 $page.params.lang만 우선 사용하고, 없을 경우 i18nData.lang 적용
    const activeLang = getValidLangParam($page.params.lang, $page.data.languages) || i18nData.lang || dbDefaultLang;

    return (key: TranslationKey | string, vars?: Record<string, string>) => {
        const translate = createTranslator(activeLang, dbDefaultLang, dictionary);
        return translate(key, vars);
    };
});

