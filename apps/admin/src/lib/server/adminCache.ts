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

interface AdminCacheEntry<T> {
    data: T;
    expiresAt: number;
}

const adminMemoryCache = new Map<string, AdminCacheEntry<any>>();
const MAX_CACHE_ENTRIES = 100;

/**
 * Worker-side in-memory TTL cache for non-sensitive admin layout metadata
 * (`ui_dictionary`, `languages`, `timezone`). Never used for auth sessions.
 */
export async function getOrSetAdminCache<T>(
    key: string,
    ttlSeconds: number,
    fetcher: () => Promise<T>
): Promise<T> {
    const now = Date.now();
    const cached = adminMemoryCache.get(key);
    if (cached && cached.expiresAt > now) {
        return cached.data;
    }

    const freshData = await fetcher();

    if (adminMemoryCache.size >= MAX_CACHE_ENTRIES) {
        for (const [k, entry] of adminMemoryCache.entries()) {
            if (entry.expiresAt <= now) {
                adminMemoryCache.delete(k);
            }
        }
        if (adminMemoryCache.size >= MAX_CACHE_ENTRIES) {
            const firstKey = adminMemoryCache.keys().next().value;
            if (firstKey) adminMemoryCache.delete(firstKey);
        }
    }

    adminMemoryCache.set(key, {
        data: freshData,
        expiresAt: now + ttlSeconds * 1000
    });

    return freshData;
}

export function invalidateAdminCache(key: string): void {
    adminMemoryCache.delete(key);
}

export function invalidateAllAdminCache(): void {
    adminMemoryCache.clear();
}
