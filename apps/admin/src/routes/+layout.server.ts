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

import type { LayoutServerLoad } from './$types';
import { fallbackDictionary } from '@blog/shared/i18n';
import { getOrSetAdminCache } from '$lib/server/adminCache';

/**
 * Strip dictionary keys that match the bundled `fallbackDictionary` identically
 * so only user overrides or additional languages are serialized on every admin load.
 */
function buildUiDictionaryOverrides(rawDict: Record<string, any>): Record<string, any> {
    const overrides: Record<string, any> = {};
    const defDict = fallbackDictionary as Record<string, Record<string, string>>;

    for (const [key, val] of Object.entries(rawDict)) {
        const defVal = defDict[key];
        if (!defVal) {
            overrides[key] = val;
            continue;
        }

        if (val && typeof val === 'object' && !Array.isArray(val)) {
            const valKeys = Object.keys(val);
            const defKeys = Object.keys(defVal);
            const hasDiff =
                valKeys.length !== defKeys.length ||
                valKeys.some((lang) => val[lang] !== defVal[lang]);
            if (hasDiff) {
                overrides[key] = val;
            }
        } else if (val !== defVal) {
            overrides[key] = val;
        }
    }

    return overrides;
}

export const load: LayoutServerLoad = async ({ locals, platform }) => {
    const db = locals.blogDb;
    let ui_dictionary: Record<string, any> = {};
    let languages: any[] = [];
    let dbDefaultLang = 'ko';
    let timezone = 'Asia/Seoul';
    let site_title: any = '';
    let d1Colo = '';

    if (db) {
        try {
            const layoutMeta = await getOrSetAdminCache('admin:layout_meta', 120, async () => {
                const [settingsRes, langRes] = await Promise.all([
                    db.prepare("SELECT key, value FROM blog_settings WHERE key IN ('ui_dictionary', 'timezone', 'site_title')").all(),
                    db.prepare("SELECT * FROM languages ORDER BY sort_order ASC, code ASC").all()
                ]);

                const settingsResults = settingsRes?.results;
                const langResults = langRes?.results;
                const resolvedD1Colo = String(
                    (settingsRes as any)?.meta?.served_by_colo ||
                    (settingsRes as any)?.meta?.served_by_region ||
                    ''
                ).trim().toUpperCase();

                let parsedDict: Record<string, any> = {};
                let resolvedTimezone = 'Asia/Seoul';
                let resolvedSiteTitle: any = '';
                for (const row of (settingsResults || []) as any[]) {
                    if (row.key === 'ui_dictionary' && row.value) {
                        const fullDict = JSON.parse(row.value as string);
                        parsedDict = buildUiDictionaryOverrides(fullDict);
                    } else if (row.key === 'timezone' && row.value && String(row.value).trim()) {
                        resolvedTimezone = String(row.value).trim();
                    } else if (row.key === 'site_title' && row.value !== undefined && row.value !== null) {
                        const rawVal = String(row.value).trim();
                        if (rawVal) {
                            try {
                                resolvedSiteTitle = JSON.parse(rawVal);
                            } catch {
                                resolvedSiteTitle = rawVal;
                            }
                        }
                    }
                }

                const langs = (langResults || []) as any[];
                const defaultLang =
                    langs.find((l: any) => l.is_default === 1)?.code || langs[0]?.code || 'ko';

                return {
                    ui_dictionary: parsedDict,
                    languages: langs,
                    dbDefaultLang: defaultLang,
                    timezone: resolvedTimezone,
                    site_title: resolvedSiteTitle,
                    d1Colo: resolvedD1Colo
                };
            });

            ui_dictionary = { ...layoutMeta.ui_dictionary };
            languages = [...layoutMeta.languages];
            dbDefaultLang = layoutMeta.dbDefaultLang;
            timezone = layoutMeta.timezone;
            site_title =
                layoutMeta.site_title && typeof layoutMeta.site_title === 'object' && !Array.isArray(layoutMeta.site_title)
                    ? { ...layoutMeta.site_title }
                    : (layoutMeta.site_title || '');
            d1Colo = layoutMeta.d1Colo || '';
        } catch (e) {
            console.error('Failed to load ui_dictionary/languages in global layout:', e);
        }
    }

    const edgeColo = String((platform as any)?.cf?.colo || '').trim().toUpperCase();

    return {
        ui_dictionary,
        languages,
        dbDefaultLang,
        timezone,
        site_title,
        region: {
            edge: edgeColo,
            db: d1Colo
        },
        isDashboardOnly: locals.isDashboardOnly || false,
        i18n: {
            lang: dbDefaultLang,
            dbDefaultLang,
            dictionary: ui_dictionary
        }
    };
};
