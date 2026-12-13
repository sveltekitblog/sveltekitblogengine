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

import { json, type Cookies } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { hasValidAdminSession } from '$lib/server/adminSession';

const DESIGNS_BASE_URL = 'https://designs.sveltekitblog.com';
const UPSTREAM_TIMEOUT_MS = 15000;

type ShareResourceType = 'design' | 'js';

function getResourceEndpoint(type: ShareResourceType): string {
    return type === 'js' ? '/api/v1/js-effects/ingest' : '/api/v1/designs/ingest';
}

function normalizeAcceptLang(raw: string | null | undefined, fallback: string): string {
    const candidate = String(raw || fallback || 'ko').trim().toLowerCase();
    if (candidate.startsWith('en')) return 'en';
    if (candidate.startsWith('ja')) return 'ja';
    return 'ko';
}

async function resolveAuthAndApiKey(locals: App.Locals, cookies: Cookies) {
    const db = locals.blogDb;
    if (!db) {
        return {
            errorResponse: json(
                {
                    success: false,
                    code: 'DATABASE_UNAVAILABLE',
                    error: 'DATABASE_UNAVAILABLE',
                    message: '데이터베이스 연결을 확인할 수 없습니다.',
                },
                { status: 500 }
            ),
        };
    }

    const isAuthed = await hasValidAdminSession(db, cookies.get('admin_session'), 'admin');
    if (!isAuthed) {
        return {
            errorResponse: json(
                {
                    success: false,
                    code: 'UNAUTHORIZED',
                    error: 'UNAUTHORIZED',
                    message: '관리자 인증이 필요합니다.',
                },
                { status: 401 }
            ),
        };
    }

    const [keyRow, langRow] = await Promise.all([
        db.prepare("SELECT value FROM blog_settings WHERE key = 'board_api_key'").first<{ value?: string }>(),
        db.prepare('SELECT code FROM languages WHERE is_default = 1 LIMIT 1').first<{ code?: string }>().catch(() => null),
    ]);

    const rawApiKey = String(keyRow?.value || '').trim();
    const apiKey = rawApiKey.replace(/^Bearer\s+/i, '').trim();
    const defaultLang = String(langRow?.code || 'ko').trim() || 'ko';

    if (!apiKey) {
        return {
            errorResponse: json(
                {
                    success: false,
                    code: 'UNAUTHORIZED',
                    error: 'UNAUTHORIZED',
                    message: '통합 API Key가 설정되지 않았거나 유효하지 않습니다. Blog Hub에서 API Key를 발급받아 설정에 입력해 주세요.',
                },
                { status: 401 }
            ),
        };
    }

    return { apiKey, defaultLang };
}

async function callUpstream(
    path: string,
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    apiKey: string,
    acceptLang: string,
    body?: Record<string, any>
): Promise<{ ok: boolean; status: number; data: any }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    try {
        const res = await fetch(`${DESIGNS_BASE_URL}${path}`, {
            method,
            headers: {
                Authorization: `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
                'Accept-Language': acceptLang,
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: controller.signal,
        });

        let data: any = null;
        try {
            data = await res.json();
        } catch {
            data = null;
        }

        if (!data || typeof data !== 'object') {
            return {
                ok: false,
                status: res.status >= 400 ? res.status : 502,
                data: {
                    success: false,
                    code: 'UPSTREAM_ERROR',
                    error: 'UPSTREAM_ERROR',
                    message: '디자인 플랫폼과의 통신 중 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
                },
            };
        }

        return {
            ok: res.ok && data.success !== false,
            status: res.status,
            data,
        };
    } catch (err) {
        console.error('[share-to-designs] Upstream request failed:', path, method, err);
        return {
            ok: false,
            status: 502,
            data: {
                success: false,
                code: 'UPSTREAM_ERROR',
                error: 'UPSTREAM_ERROR',
                message: '디자인 플랫폼과의 통신 중 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
            },
        };
    } finally {
        clearTimeout(timer);
    }
}

export const GET: RequestHandler = async ({ url, locals, cookies }) => {
    const auth = await resolveAuthAndApiKey(locals, cookies);
    if (auth.errorResponse) return auth.errorResponse;

    const rawType = url.searchParams.get('type');
    const type: ShareResourceType = rawType === 'js' ? 'js' : 'design';
    const acceptLang = normalizeAcceptLang(url.searchParams.get('lang'), auth.defaultLang);

    const upstream = await callUpstream(getResourceEndpoint(type), 'GET', auth.apiKey, acceptLang);
    return json(upstream.data, { status: upstream.status });
};

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
    const auth = await resolveAuthAndApiKey(locals, cookies);
    if (auth.errorResponse) return auth.errorResponse;

    let body: any;
    try {
        body = await request.json();
    } catch {
        return json(
            {
                success: false,
                code: 'INVALID_REQUEST',
                error: 'INVALID_REQUEST',
                message: '요청 본문(JSON) 형식이 올바르지 않습니다.',
            },
            { status: 400 }
        );
    }

    const mode = body?.mode;
    const acceptLang = normalizeAcceptLang(body?.lang, auth.defaultLang);

    if (mode === 'design') {
        if (!body?.designPayload || typeof body.designPayload !== 'object') {
            return json(
                {
                    success: false,
                    code: 'INGEST_FAILED',
                    error: 'INGEST_FAILED',
                    message: '전송할 디자인 프리셋 데이터가 없습니다.',
                },
                { status: 400 }
            );
        }
        const designPayload = {
            ...body.designPayload,
            lang: body.designPayload.lang || acceptLang,
        };
        const upstream = await callUpstream('/api/v1/designs/ingest', 'POST', auth.apiKey, acceptLang, designPayload);
        return json(upstream.data, { status: upstream.status });
    }

    if (mode === 'js') {
        if (!body?.jsPayload || typeof body.jsPayload !== 'object') {
            return json(
                {
                    success: false,
                    code: 'INGEST_JS_FAILED',
                    error: 'INGEST_JS_FAILED',
                    message: '전송할 커스텀 JS 데이터가 없습니다.',
                },
                { status: 400 }
            );
        }
        const upstream = await callUpstream('/api/v1/js-effects/ingest', 'POST', auth.apiKey, acceptLang, body.jsPayload);
        return json(upstream.data, { status: upstream.status });
    }

    if (mode === 'both') {
        if (!body?.jsPayload || typeof body.jsPayload !== 'object' || !body?.designPayload || typeof body.designPayload !== 'object') {
            return json(
                {
                    success: false,
                    code: 'INGEST_FAILED',
                    error: 'INGEST_FAILED',
                    message: '동시 공유를 위한 커스텀 JS 또는 디자인 프리셋 데이터가 누락되었습니다.',
                },
                { status: 400 }
            );
        }

        // 1단계: 커스텀 JS 선행 공유 (실패 시 즉시 중단)
        const jsRes = await callUpstream('/api/v1/js-effects/ingest', 'POST', auth.apiKey, acceptLang, body.jsPayload);
        if (!jsRes.ok || !jsRes.data?.id) {
            return json(jsRes.data, { status: jsRes.status });
        }

        // 2단계: 발급된 id를 related_js_id로 연결해 디자인 프리셋 공유 (jsEffectId가 아닌 id 사용)
        const nextDesignPayload = {
            ...body.designPayload,
            lang: body.designPayload.lang || acceptLang,
            related_js_id: jsRes.data.id,
        };
        const designRes = await callUpstream('/api/v1/designs/ingest', 'POST', auth.apiKey, acceptLang, nextDesignPayload);
        if (!designRes.ok) {
            return json(
                {
                    success: false,
                    code: designRes.data?.code || 'INGEST_FAILED',
                    error: designRes.data?.error || 'DESIGN_FAILED',
                    message: designRes.data?.message || '디자인 공유에 실패했습니다.',
                    forbiddenKeyword: designRes.data?.forbiddenKeyword,
                    partialJsResult: {
                        id: jsRes.data.id,
                        url: jsRes.data.url || '',
                    },
                },
                { status: designRes.status }
            );
        }

        return json(
            {
                ...designRes.data,
                jsResult: {
                    id: jsRes.data.id,
                    url: jsRes.data.url || '',
                },
            },
            { status: designRes.status }
        );
    }

    return json(
        {
            success: false,
            code: 'INVALID_MODE',
            error: 'INVALID_MODE',
            message: '지원하지 않는 공유 모드입니다.',
        },
        { status: 400 }
    );
};

export const PATCH: RequestHandler = async ({ request, locals, cookies }) => {
    const auth = await resolveAuthAndApiKey(locals, cookies);
    if (auth.errorResponse) return auth.errorResponse;

    let body: any;
    try {
        body = await request.json();
    } catch {
        return json(
            {
                success: false,
                code: 'INVALID_REQUEST',
                error: 'INVALID_REQUEST',
                message: '요청 본문(JSON) 형식이 올바르지 않습니다.',
            },
            { status: 400 }
        );
    }

    const type: ShareResourceType = body?.type === 'js' ? 'js' : 'design';
    const id = String(body?.id || '').trim();
    if (!id || !body?.payload || typeof body.payload !== 'object') {
        return json(
            {
                success: false,
                code: 'INVALID_REQUEST',
                error: 'INVALID_REQUEST',
                message: '수정할 게시물 ID와 본문 데이터가 필요합니다.',
            },
            { status: 400 }
        );
    }

    const acceptLang = normalizeAcceptLang(body?.lang, auth.defaultLang);
    const payload =
        type === 'design'
            ? { ...body.payload, lang: body.payload.lang || acceptLang }
            : body.payload;

    const upstream = await callUpstream(
        `${getResourceEndpoint(type)}/${encodeURIComponent(id)}`,
        'PATCH',
        auth.apiKey,
        acceptLang,
        payload
    );
    return json(upstream.data, { status: upstream.status });
};

export const DELETE: RequestHandler = async ({ url, locals, cookies }) => {
    const auth = await resolveAuthAndApiKey(locals, cookies);
    if (auth.errorResponse) return auth.errorResponse;

    const type: ShareResourceType = url.searchParams.get('type') === 'js' ? 'js' : 'design';
    const id = String(url.searchParams.get('id') || '').trim();
    if (!id) {
        return json(
            {
                success: false,
                code: 'INVALID_REQUEST',
                error: 'INVALID_REQUEST',
                message: '삭제할 게시물 ID가 필요합니다.',
            },
            { status: 400 }
        );
    }

    const acceptLang = normalizeAcceptLang(url.searchParams.get('lang'), auth.defaultLang);
    const upstream = await callUpstream(
        `${getResourceEndpoint(type)}/${encodeURIComponent(id)}`,
        'DELETE',
        auth.apiKey,
        acceptLang
    );
    return json(upstream.data, { status: upstream.status });
};
