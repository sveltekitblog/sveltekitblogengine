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

export const load: LayoutServerLoad = async ({ locals }) => {
    const db = locals.blogDb;
    let ui_dictionary: Record<string, any> = {};
    let languages: any[] = [];
    let dbDefaultLang = 'ko';
    let timezone = 'Asia/Seoul';

    if (db) {
        try {
            const layoutMeta = await getOrSetAdminCache('admin:layout_meta', 120, async () => {
                const [{ results: settingsResults }, { results: langResults }] = await Promise.all([
                    db.prepare("SELECT key, value FROM blog_settings WHERE key IN ('ui_dictionary', 'timezone')").all(),
                    db.prepare("SELECT * FROM languages ORDER BY sort_order ASC, code ASC").all()
                ]);

                let parsedDict: Record<string, any> = {};
                let resolvedTimezone = 'Asia/Seoul';
                for (const row of (settingsResults || []) as any[]) {
                    if (row.key === 'ui_dictionary' && row.value) {
                        const fullDict = JSON.parse(row.value as string);
                        parsedDict = buildUiDictionaryOverrides(fullDict);
                    } else if (row.key === 'timezone' && row.value && String(row.value).trim()) {
                        resolvedTimezone = String(row.value).trim();
                    }
                }

                const langs = (langResults || []) as any[];
                const defaultLang =
                    langs.find((l: any) => l.is_default === 1)?.code || langs[0]?.code || 'ko';

                return {
                    ui_dictionary: parsedDict,
                    languages: langs,
                    dbDefaultLang: defaultLang,
                    timezone: resolvedTimezone
                };
            });

            ui_dictionary = { ...layoutMeta.ui_dictionary };
            languages = [...layoutMeta.languages];
            dbDefaultLang = layoutMeta.dbDefaultLang;
            timezone = layoutMeta.timezone;
        } catch (e) {
            console.error('Failed to load ui_dictionary/languages in global layout:', e);
        }
    }

    return {
        ui_dictionary,
        languages,
        dbDefaultLang,
        timezone,
        isDashboardOnly: locals.isDashboardOnly || false,
        i18n: {
            lang: dbDefaultLang,
            dbDefaultLang,
            dictionary: ui_dictionary
        }
    };
};
