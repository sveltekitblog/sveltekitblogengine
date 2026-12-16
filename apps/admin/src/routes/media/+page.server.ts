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

import type { PageServerLoad } from './$types';
import { error } from '@sveltejs/kit';

export const load: PageServerLoad = async ({ locals }) => {
    const db = locals.blogDb;

    if (!db) {
        throw error(500, 'Database not found');
    }

    try {
        // Get storage_type from blog_settings (default to r2)
        // Linked media scan is deferred to /api/media/linked when the tab is opened
        const row = await db.prepare('SELECT value FROM blog_settings WHERE key = ?').bind('storage_type').first();
        const storageType = (row?.value as string) || 'r2';

        return {
            storageType,
            bucketInfo: {
                name: 'blog-images',
                folderStructure: 'posts/{slug}/{variant}/',
                variants: ['desktop', 'mobile', 'original'],
            },
        };
    } catch (err: any) {
        console.error('Failed to load media page:', err);
        throw error(500, 'Failed to load media data');
    }
};
