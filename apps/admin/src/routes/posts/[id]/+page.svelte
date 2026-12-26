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
    import { onMount, untrack } from "svelte";
    import { enhance } from "$app/forms";
    import { beforeNavigate } from "$app/navigation";
    import { page } from "$app/stores";
    import { Share2 } from "lucide-svelte";
    import PostMetadataForm from "$lib/components/editor/PostMetadataForm.svelte";
    import SocialShareModal from "$lib/components/SocialShareModal.svelte";
    import TiptapEditor from "$lib/components/editor/TiptapEditor.svelte";
    import MarkdownEditor from "$lib/components/editor/MarkdownEditor.svelte";
    import type { SubmitFunction } from "./$types";
    import { t } from "$lib/i18n.svelte";
    import { processContentHtml } from "$lib/utils/contentProcessor";
    import { extractContentImageUrls } from "$lib/utils/carouselHtml";
    import { hydratePreviewCarousels } from "$lib/utils/carouselPreview";
    import "$lib/styles/carousel-preview.css";
    import { utcIsoToZonedLocalInput, zonedLocalInputToUtcIso, extractHubPlainText, getHubCategoryLabel, HUB_MIN_CONTENT_LENGTH } from "@blog/shared";

    let { data } = $props();

    type EditorMode = "visual" | "html" | "preview";
    let hubNotice = $state<{ hubResults: any[] } | null>(null);
    let formEl = $state<HTMLFormElement | null>(null);
    let shareModalOpen = $state(false);
    const TIPTAP_SAFE_STYLE_PROPS = new Set(["color", "background-color", "font-size", "text-align"]);
    function hasUnsupportedCustomHtml(html: string): boolean {
        if (!html) return false;
        const withoutSupportedBlocks = html
            .replace(/<div[^>]*data-youtube-video[^>]*>[\s\S]*?<\/div>/gi, "")
            .replace(/<div[^>]*data-skbe-carousel[^>]*>[\s\S]*?<\/div>/gi, "");
        if (/<\/?(table|thead|tbody|tr|th|td|div|section|article|style|script|details|summary|iframe)[^>]*>/i.test(withoutSupportedBlocks)) {
            return true;
        }
        const styleMatches = withoutSupportedBlocks.matchAll(/style\s*=\s*["']([^"']+)["']/gi);
        for (const m of styleMatches) {
            const decls = m[1].split(";").map((s) => s.trim()).filter(Boolean);
            for (const decl of decls) {
                const prop = decl.split(":")[0]?.trim().toLowerCase();
                if (prop && !TIPTAP_SAFE_STYLE_PROPS.has(prop)) {
                    return true;
                }
            }
        }
        return false;
    }

    const currentTargetPost = untrack(() => data.posts?.find((p: any) => p.id === $page.params.id) || data.posts?.[0]);
    const hasCustomHtml = hasUnsupportedCustomHtml(currentTargetPost?.content || '');
    let mode = $state<EditorMode>(hasCustomHtml ? "html" : "visual");
    let saveOriginal = $state(false);

    // 방안 A: 커스텀 HTML 원본 스냅샷 및 Visual 수정 감지 상태
    let rawHtmlSnapshots = $state<Record<string, string>>({});
    let isVisualDirty = $state<Record<string, boolean>>({});

    let activeLang = $state("");
    let translationsData = $state<Record<string, any>>({});
    let groupDataJson = $state("[]");
    let defaultLang = $derived(data.languages?.find((l: any) => l.is_default)?.code || data.languages?.[0]?.code || 'ko');
    let siteTimezone = $derived((data as any)?.timezone || 'Asia/Seoul');
    let minScheduleInput = $derived(utcIsoToZonedLocalInput(new Date(Date.now() + 60 * 1000), siteTimezone));

    // 실시간 모드별 글자 수 계산 유도 상태 ($derived)
    let charCount = $derived(() => {
        const curr = translationsData[activeLang];
        if (!curr) return 0;
        const raw = curr.contentType === "markdown" ? (curr.contentMarkdown || "") : (curr.content || "");
        return extractHubPlainText(raw, curr.contentType || "html").length;
    });

    let activeContentImages = $derived.by(() => {
        const curr = translationsData[activeLang];
        if (!curr) return [];
        const raw = curr.contentType === "markdown" ? (curr.contentMarkdown || "") : (curr.content || "");
        return extractContentImageUrls(raw, curr.contentType || "html");
    });

    let activeSharePost = $derived.by(() => {
        const curr = translationsData[activeLang];
        if (!curr) return null;
        return {
            title: curr.title || '',
            slug: curr.slug || '',
            excerpt: curr.excerpt || '',
            content: curr.contentType === 'markdown' ? (curr.contentMarkdown || '') : (curr.content || ''),
            contentType: curr.contentType || 'html',
            categorySlug: curr.category || '',
            type: curr.type || 'post',
            status: curr.status || 'draft',
            tags: curr.tags || '',
            lang: curr.lang || activeLang || defaultLang
        };
    });

    // Initialize data from posts group
    $effect(() => {
        if (data.languages && Object.keys(translationsData).length === 0) {
            let initialLang = 'ko';
            const basePost = data.posts?.find((p: any) => p.lang === defaultLang) || data.posts?.[0];

                        data.languages.forEach((lang: any) => {
                const existingPost = data.posts?.find((p: any) => p.lang === lang.code);
                
                if (existingPost?.id === $page.params.id) {
                    initialLang = lang.code;
                }

                let parsedTags = "";
                if (existingPost?.tags) {
                    try {
                        const parsed = JSON.parse(existingPost.tags);
                        if (Array.isArray(parsed)) {
                            parsedTags = parsed.join(", ");
                        } else {
                            parsedTags = String(existingPost.tags);
                        }
                    } catch (e) {
                        parsedTags = String(existingPost.tags);
                    }
                }
                
                const finalSlug = existingPost?.slug || (basePost ? basePost.slug : "");
                const finalCategory = existingPost?.category_slug || existingPost?.category || (basePost ? (basePost.category_slug || basePost.category) : "");
                let finalCategoryName = existingPost?.category_name || existingPost?.categoryName || "";

                if (!existingPost && finalCategory) {
                    const match = data.categories.find((c: any) => c.slug === finalCategory && c.lang === lang.code);
                    if (match) {
                        finalCategoryName = match.name;
                    }
                }

                translationsData[lang.code] = {
                    id: existingPost?.id || 'new-' + lang.code,
                    translation_group_id: data.groupId,
                    lang: lang.code,
                    title: existingPost?.title || "",
                    slug: finalSlug,
                    excerpt: existingPost?.excerpt || "",
                    category: finalCategory,
                    categoryName: finalCategoryName,
                    status: existingPost?.status || "draft",
                    scheduledAt: existingPost?.status === "scheduled" && existingPost?.published_at
                        ? utcIsoToZonedLocalInput(existingPost.published_at, siteTimezone)
                        : "",
                    type: existingPost?.type || "post",
                    authorId: existingPost?.author_id || "",
                    content: existingPost?.content || "",
                    tags: parsedTags,
                    contentType: existingPost?.content_type || "html",
                    contentMarkdown: existingPost?.content_markdown || "",
                    thumbnailFit: existingPost?.thumbnail_fit || "cover",
                    featuredImage: existingPost?.featured_image || "",
                    submitToBoard: Boolean(existingPost?.is_syndicated),
                    hubCategory: existingPost?.hub_category || ""
                };

                rawHtmlSnapshots[lang.code] = existingPost?.content || "";
                isVisualDirty[lang.code] = false;
            });
            
            activeLang = initialLang || data.languages[0]?.code;
        }
    });

    $effect(() => {
        groupDataJson = JSON.stringify(Object.values(translationsData));
    });

    function setModeSafe(newMode: EditorMode) {
        if (newMode === 'visual') {
            const html = translationsData[activeLang]?.content || '';
            const hasUnsafeTags = hasUnsupportedCustomHtml(html);

            if (hasUnsafeTags) {
                const confirmed = confirm(
                    t('admin.editor.warn_html_to_visual', { 
                        default: '⚠️ 경고: 작성하신 HTML 코드에 포함된 표(Table)나 커스텀 레이아웃 태그, 인라인 스타일은 Visual 에디터에서 지원되지 않아 기존의 HTML 문서 구조가 깨질 수 있으며 정제되어 저장될 수 있습니다. Visual 모드로 전환하시겠습니까?' 
                    })
                );
                if (!confirmed) return;
            }
        } else if (newMode === 'html' && mode === 'visual') {
            // 비주얼 모드에서 실제 타이핑/수정이 없었다면 원본 스냅샷을 그대로 복원하여 깨짐 방지
            if (!isVisualDirty[activeLang] && rawHtmlSnapshots[activeLang] !== undefined) {
                translationsData[activeLang].content = rawHtmlSnapshots[activeLang];
            }
        }
        mode = newMode;
    }

    function handleEditorTypeChange(targetLang: string, newType: 'html' | 'markdown') {
        const curr = translationsData[targetLang];
        if (!curr) return;
        const prevType = curr.contentType;
        if (prevType === newType) return;

        // 본문 내용이 실제로 작성되어 있는지 검사
        const hasContent = prevType === 'markdown'
            ? (curr.contentMarkdown && curr.contentMarkdown.replace(/^---[\s\S]*?---\s*/m, '').trim().length > 0)
            : (curr.content && curr.content.replace(/<[^>]*>/g, '').trim().length > 0);

        if (hasContent) {
            const confirmed = confirm(
                t('admin.editor.warn_change_type', { 
                    default: '⚠️ 에디터 유형을 변경하면 기존에 작성한 본문 내용이나 서식이 손실될 수 있습니다. 계속 진행하시겠습니까?' 
                })
            );
            if (!confirmed) {
                // 취소 시 라디오 버튼 원래 상태 유지
                curr.contentType = prevType;
                return;
            }
        }
        curr.contentType = newType;
    }

    let markdownEditorRef = $state<any>(null);
    let previewModeEl = $state<HTMLElement | null>(null);
    let sessionUploadedKeys = new Set<string>();
    let isSubmitting = false;

    $effect(() => {
        const _content = translationsData[activeLang]?.content;
        const _mode = mode;
        if (_mode !== "preview" || !previewModeEl) return;
        return hydratePreviewCarousels(previewModeEl);
    });

    function handleUploadedKeys(keys: string[]) {
        for (const k of keys) {
            if (k) sessionUploadedKeys.add(k);
        }
    }

    function flushUnsavedUploadedKeys() {
        if (isSubmitting || sessionUploadedKeys.size === 0) return;
        const keys = Array.from(sessionUploadedKeys);
        sessionUploadedKeys.clear();
        const payload = JSON.stringify({ keys });
        try {
            if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
                const sent = navigator.sendBeacon(
                    "/api/media/cleanup-session",
                    new Blob([payload], { type: "application/json" })
                );
                if (sent) return;
            }
            fetch("/api/media/cleanup-session", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: payload,
                keepalive: true
            }).catch(() => {});
        } catch {
            // ignore unload cleanup errors
        }
    }

    function sendCleanupSessionKeys(keys: string[]) {
        if (keys.length === 0) return;
        const payload = JSON.stringify({ keys });
        try {
            if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
                const sent = navigator.sendBeacon(
                    "/api/media/cleanup-session",
                    new Blob([payload], { type: "application/json" })
                );
                if (sent) return;
            }
            fetch("/api/media/cleanup-session", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: payload,
                keepalive: true
            }).catch(() => {});
        } catch {
            // ignore cleanup errors
        }
    }

    function cleanupUnusedSessionKeysAfterSave(savedJson: string) {
        if (sessionUploadedKeys.size === 0) return;
        const allUploaded = Array.from(sessionUploadedKeys);
        sessionUploadedKeys.clear();
        const unused = allUploaded.filter((key) => {
            const encodedKey = encodeURI(key);
            if (savedJson.includes(key) || savedJson.includes(encodedKey)) return false;
            const match = key.match(/^posts\/([^/]+)\/(desktop|mobile|thumbnail|original)\/(.+)$/);
            if (match) {
                const [, s, , file] = match;
                const siblings = ['desktop', 'mobile', 'thumbnail', 'original'].map(
                    (variant) => `posts/${s}/${variant}/${file}`
                );
                if (siblings.some((sib) => savedJson.includes(sib) || savedJson.includes(encodeURI(sib)))) {
                    return false;
                }
            }
            return true;
        });
        sendCleanupSessionKeys(unused);
    }

    beforeNavigate(() => {
        flushUnsavedUploadedKeys();
    });

    onMount(() => {
        const onPageHide = () => flushUnsavedUploadedKeys();
        window.addEventListener("pagehide", onPageHide);
        return () => {
            window.removeEventListener("pagehide", onPageHide);
        };
    });

    function handleAccordionFocusOut() {
        setTimeout(() => {
            if (markdownEditorRef?.syncFromSvelteToMarkdown) {
                markdownEditorRef.syncFromSvelteToMarkdown();
            }
        }, 0);
    }

    const submitPost: SubmitFunction = ({ formData, cancel }) => {
        // Force-sync YAML front matter before submission for absolute DB integrity
        Object.keys(translationsData).forEach(lang => {
            const item = translationsData[lang];
            if (item.contentType === 'markdown' && item.contentMarkdown) {
                const parts = item.contentMarkdown.split(/^---\s*$/m);
                const body = parts.length >= 3 ? parts.slice(2).join("---").trim() : item.contentMarkdown.trim();
                const cleanTags = item.tags ? `[${item.tags.split(",").map((t: string) => t.trim()).filter(Boolean).join(", ")}]` : "[]";
                const header = `---
title: "${item.title || ''}"
slug: "${item.slug || ''}"
category: "${item.category || ''}"
categoryName: "${item.categoryName || ''}"
tags: ${cleanTags}
excerpt: "${(item.excerpt || '').replace(/"/g, '\\"')}"
authorId: "${item.authorId || ''}"
thumbnailFit: "${item.thumbnailFit || 'cover'}"
---`;
                item.contentMarkdown = header + "\n" + body;
            }
        });

        // Sync groupDataJson string before setting
        groupDataJson = JSON.stringify(Object.values(translationsData));

        // Multi-language custom validation
        const items = Object.values(translationsData);
        for (const item of items) {
            const hasStartedWriting = item.title?.trim() || item.contentMarkdown?.trim() || item.content?.trim();
            if (hasStartedWriting) {
                const displayLang = item.lang.toUpperCase();
                if (!item.title?.trim()) {
                    alert(`[${displayLang}] ${t('admin.editor.validate_title', { default: '제목을 입력해 주세요.' })}`);
                    cancel();
                    return;
                }
                if (!item.slug?.trim()) {
                    alert(`[${displayLang}] ${t('admin.editor.validate_slug', { default: '슬러그를 입력해 주세요.' })}`);
                    cancel();
                    return;
                }
                if (item.type !== 'page' && !item.category?.trim()) {
                    alert(`[${displayLang}] ${t('admin.editor.validate_category', { default: '카테고리를 입력해 주세요.' })}`);
                    cancel();
                    return;
                }
                if (item.status === 'scheduled') {
                    const utcIso = zonedLocalInputToUtcIso(item.scheduledAt, siteTimezone);
                    if (!utcIso) {
                        alert(`[${displayLang}] ${t('admin.posts.write.schedule_required_error', { default: '예약 공개 시각을 입력해 주세요.' })}`);
                        cancel();
                        return;
                    }
                    if (utcIso <= new Date().toISOString()) {
                        alert(`[${displayLang}] ${t('admin.posts.write.schedule_past_error', { default: '과거 시각은 예약할 수 없습니다. 현재 이후 시각을 선택해 주세요.' })}`);
                        cancel();
                        return;
                    }
                }
                if (item.status === 'published' && item.submitToBoard) {
                    const itemRaw = item.contentType === 'markdown' ? (item.contentMarkdown || '') : (item.content || '');
                    const itemLen = extractHubPlainText(itemRaw, item.contentType || 'html').length;
                    if (itemLen < HUB_MIN_CONTENT_LENGTH) {
                        item.submitToBoard = false;
                    } else if (!item.hubCategory?.trim()) {
                        alert(`[${displayLang}] ${t('admin.editor.validate_hub_category', { default: '허브에 제출하려면 허브 공식 카테고리를 선택해 주세요.' })}`);
                        cancel();
                        return;
                    }
                }
            }
        }

        // Set the hidden field with the entire configured group data
        const submittedJson = groupDataJson;
        isSubmitting = true;
        formData.set("groupData", submittedJson);

        return async ({ result, update }) => {
            if (result.type === 'redirect' || result.type === 'success') {
                cleanupUnusedSessionKeysAfterSave(submittedJson);
            }
            isSubmitting = false;
            if (result.type === 'failure') {
                const errData = result.data as any;
                alert(`저장 실패: ${errData?.error || '알 수 없는 오류가 발생했습니다.'}`);
            } else if (result.type === 'error') {
                alert(`시스템 오류: 서버와의 통신에 실패했습니다.`);
            } else if (result.type === 'success' && (result.data as any)?.saved && (result.data as any)?.hubResults) {
                const d = result.data as any;
                hubNotice = { hubResults: d.hubResults || [] };
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
            await update({ reset: false });
        };
    };

    function applySuggestedCategoryAndResubmit(targetLang: string, suggested: string) {
        if (translationsData[targetLang]) {
            translationsData[targetLang].hubCategory = suggested;
            translationsData[targetLang].submitToBoard = true;
            groupDataJson = JSON.stringify(Object.values(translationsData));
            hubNotice = null;
            setTimeout(() => formEl?.requestSubmit(), 0);
        }
    }
</script>

<div class="write-container">
    <div class="header">
        <h1>{t('admin.posts.write.edit_title', { default: '글 수정 (다국어 묶음)' })}</h1>
        <div class="header-actions">
            {#if activeSharePost && activeSharePost.type !== 'page' && activeSharePost.title.trim() && activeSharePost.slug.trim()}
                <button type="button" class="btn-secondary btn-share-header" onclick={() => { shareModalOpen = true; }}>
                    <Share2 size={15} /> {t('admin.posts.share_btn', { default: 'SNS 공유' })}
                </button>
            {/if}
            <a href="/posts" class="btn-secondary">{t('admin.posts.write.back', { default: '← 목록으로' })}</a>
        </div>
    </div>

    {#if hubNotice}
        <div class="mb-6 p-4 rounded-lg border border-amber-300 bg-amber-50 text-amber-900">
            <div class="font-bold text-sm mb-2">
                ⚠️ {t('admin.posts.hub_banner.local_saved', { default: '블로그 DB에는 글이 정상 저장되었으나, 허브(Hub) 연동 중 아래 안내 사항이 발생했습니다.' })}
            </div>
            <ul class="space-y-2 text-sm mb-3">
                {#each hubNotice.hubResults as hr}
                    {#if !hr.success && hr.reason !== 'no_api_key'}
                        <li class="p-2.5 bg-white rounded border border-amber-200 flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <span class="font-semibold uppercase mr-1">[{hr.lang || 'ko'}]</span>
                                <span>{hr.message || hr.error}</span>
                                {#if hr.code === 'UNAUTHORIZED' || hr.code === 'FORBIDDEN'}
                                    <a href="/settings" class="ml-2 underline font-semibold text-blue-700">{t('admin.posts.hub_banner.check_settings', { default: '허브 API Key 및 사이트 대표 도메인 설정 확인하기' })}</a>
                                {/if}
                            </div>
                            {#if hr.code === 'CATEGORY_MISMATCH' && hr.suggestedCategory}
                                <button
                                    type="button"
                                    onclick={() => applySuggestedCategoryAndResubmit(hr.lang || activeLang, hr.suggestedCategory)}
                                    class="px-3 py-1 rounded bg-blue-600 text-white text-xs font-semibold border-0 cursor-pointer"
                                >
                                    {t('admin.posts.hub_banner.apply_suggested_category', { category: `${getHubCategoryLabel(hr.suggestedCategory, hr.lang || activeLang)} (${hr.suggestedCategory})`, default: `추천 카테고리(${getHubCategoryLabel(hr.suggestedCategory, hr.lang || activeLang)})로 변경 후 다시 저장` })}
                                </button>
                            {/if}
                        </li>
                    {:else if hr.isAbuseReset}
                        <li class="p-2.5 bg-white rounded border border-amber-200">
                            <span class="font-semibold uppercase mr-1">[{hr.lang || 'ko'}]</span>
                            <span>{t('admin.posts.hub_banner.abuse_reset', { default: '추천을 받았던 글의 제목이 큰 폭으로 변경되어 허브 추천수가 0으로 초기화되었습니다.' })}</span>
                        </li>
                    {/if}
                {/each}
            </ul>
            <a href="/posts" class="px-3 py-1.5 rounded bg-white border border-gray-300 text-gray-700 text-sm font-semibold no-underline">
                {t('admin.posts.hub_banner.go_to_list', { default: '글 목록으로 이동' })}
            </a>
        </div>
    {/if}

    <!-- Language Tabs -->
    <div class="lang-tabs pb-4 border-b border-gray-200 mb-6">
        <span class="text-sm text-gray-500 font-semibold mr-4">{t('admin.posts.write.edit_lang', { default: '편집 언어:' })}</span>
        <div class="flex gap-2">
            {#each data.languages || [] as lang}
                <button
                    type="button"
                    class="lang-tab-btn {activeLang === lang.code ? 'active' : ''}"
                    onclick={() => activeLang = lang.code}
                >
                    <span class="uppercase font-bold text-xs bg-gray-100 rounded px-1.5 py-0.5 mr-1">{lang.code}</span>
                    {lang.name}
                    {#if translationsData[lang.code]?.id?.startsWith('new-')}
                        <span class="text-xs text-gray-400 ml-1">{t('admin.posts.write.unwritten', { default: '(미작성)' })}</span>
                    {/if}
                </button>
            {/each}
        </div>
    </div>

    {#if activeLang && translationsData[activeLang]}
    <form bind:this={formEl} method="POST" use:enhance={submitPost} novalidate>
        <!-- Inject Hidden Group Data -->
        <input type="hidden" name="groupData" value={groupDataJson} />

        <!-- Editor Type Selector -->
        <div class="editor-type-selector bg-gray-50 border border-gray-200 rounded-lg p-4 mb-6 flex items-center justify-between">
            <div class="info">
                <span class="font-bold text-gray-800 block">{t('admin.editor.type_title', { default: '문서 에디터 유형 선택' })}</span>
                <span class="text-xs text-gray-500">{t('admin.editor.type_desc', { default: '작성하시는 문서의 포맷을 선택하세요. 마크다운은 YAML Front Matter 헤더 작성을 지원합니다.' })}</span>
            </div>
            <div class="flex gap-4" title={!translationsData[activeLang].id.startsWith('new-') ? t('admin.editor.type_locked_hint', { default: '저장된 포스트의 에디터 유형은 데이터 보호를 위해 고정됩니다.' }) : ''}>
                <label class="flex items-center gap-2 font-semibold text-sm {!translationsData[activeLang].id.startsWith('new-') ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}">
                    <input
                        type="radio"
                        name="editor_type_{activeLang}"
                        value="html"
                        checked={translationsData[activeLang].contentType === "html"}
                        onchange={() => handleEditorTypeChange(activeLang, "html")}
                        disabled={!translationsData[activeLang].id.startsWith('new-')}
                    />
                    <span>{t('admin.editor.type_html', { default: '비주얼 HTML 에디터' })}</span>
                </label>
                <label class="flex items-center gap-2 font-semibold text-sm {!translationsData[activeLang].id.startsWith('new-') ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}">
                    <input
                        type="radio"
                        name="editor_type_{activeLang}"
                        value="markdown"
                        checked={translationsData[activeLang].contentType === "markdown"}
                        onchange={() => handleEditorTypeChange(activeLang, "markdown")}
                        disabled={!translationsData[activeLang].id.startsWith('new-')}
                    />
                    <span>{t('admin.editor.type_markdown', { default: '마크다운 에디터' })}</span>
                </label>
            </div>
        </div>

        {#if translationsData[activeLang].contentType !== 'markdown'}
            <PostMetadataForm
                bind:title={translationsData[activeLang].title}
                bind:slug={translationsData[activeLang].slug}
                bind:category={translationsData[activeLang].category}
                bind:categoryName={translationsData[activeLang].categoryName}
                bind:authorId={translationsData[activeLang].authorId}
                bind:excerpt={translationsData[activeLang].excerpt}
                bind:tags={translationsData[activeLang].tags}
                bind:thumbnailFit={translationsData[activeLang].thumbnailFit}
                bind:featuredImage={translationsData[activeLang].featuredImage}
                contentImages={activeContentImages}
                bind:submitToBoard={translationsData[activeLang].submitToBoard}
                bind:hubCategory={translationsData[activeLang].hubCategory}
                status={translationsData[activeLang].status}
                charCount={charCount()}
                autoSyndicateDefault={false}
                type={translationsData[activeLang]?.type || 'post'}
                categories={data.categories}
                lang={activeLang}
                {defaultLang}
                oncategorysync={(newCat) => {
                    Object.keys(translationsData).forEach(lang => {
                        if (lang !== activeLang) {
                            translationsData[lang].category = newCat;
                            const match = data.categories.find((c: any) => c.slug === newCat && c.lang === lang);
                            if (match) {
                                translationsData[lang].categoryName = match.name;
                            }
                        }
                    });
                }}
                onslugsync={(newSlug) => {
                    Object.keys(translationsData).forEach(lang => {
                        if (lang !== activeLang) {
                            translationsData[lang].slug = newSlug;
                        }
                    });
                }}
            />
        {:else}
            <!-- Collapsible Metadata Accordion for Markdown Editor -->
            <div class="metadata-accordion mb-6" onfocusout={handleAccordionFocusOut}>
                <details class="bg-white border border-gray-200 rounded-lg overflow-hidden shadow-sm">
                    <summary class="bg-gray-50 p-4 font-bold text-gray-700 cursor-pointer select-none hover:bg-gray-100 flex justify-between items-center">
                        <span>⚙️ {t('admin.editor.meta_accordion', { default: '마크다운 헤더 메타데이터 보기 (YAML로 싱크됨)' })}</span>
                        <span class="text-xs text-blue-500 font-normal">{t('admin.editor.meta_accordion_hint', { default: '클릭하여 세부 정보 확인' })}</span>
                    </summary>
                    <div class="p-4 border-t border-gray-100 bg-gray-50/50">
                        <PostMetadataForm
                            bind:title={translationsData[activeLang].title}
                            bind:slug={translationsData[activeLang].slug}
                            bind:category={translationsData[activeLang].category}
                            bind:categoryName={translationsData[activeLang].categoryName}
                            bind:authorId={translationsData[activeLang].authorId}
                            bind:excerpt={translationsData[activeLang].excerpt}
                            bind:tags={translationsData[activeLang].tags}
                            bind:thumbnailFit={translationsData[activeLang].thumbnailFit}
                            bind:featuredImage={translationsData[activeLang].featuredImage}
                            contentImages={activeContentImages}
                            bind:submitToBoard={translationsData[activeLang].submitToBoard}
                            bind:hubCategory={translationsData[activeLang].hubCategory}
                            status={translationsData[activeLang].status}
                            charCount={charCount()}
                            autoSyndicateDefault={false}
                            type={translationsData[activeLang]?.type || 'post'}
                            categories={data.categories}
                            lang={activeLang}
                            {defaultLang}
                            oncategorysync={(newCat) => {
                                Object.keys(translationsData).forEach(lang => {
                                    if (lang !== activeLang) {
                                        translationsData[lang].category = newCat;
                                        const match = data.categories.find((c: any) => c.slug === newCat && c.lang === lang);
                                        if (match) {
                                            translationsData[lang].categoryName = match.name;
                                        }
                                    }
                                });
                            }}
                            onslugsync={(newSlug) => {
                                Object.keys(translationsData).forEach(lang => {
                                    if (lang !== activeLang) {
                                        translationsData[lang].slug = newSlug;
                                    }
                                });
                            }}
                        />
                    </div>
                </details>
            </div>
        {/if}

        <!-- Editor Container -->
        <div class="editor-container">
            {#if translationsData[activeLang].contentType === "markdown"}
                <MarkdownEditor
                    bind:this={markdownEditorRef}
                    lang={activeLang}
                    bind:rawText={translationsData[activeLang].contentMarkdown}
                    bind:title={translationsData[activeLang].title}
                    bind:slug={translationsData[activeLang].slug}
                    bind:category={translationsData[activeLang].category}
                    bind:categoryName={translationsData[activeLang].categoryName}
                    bind:authorId={translationsData[activeLang].authorId}
                    bind:excerpt={translationsData[activeLang].excerpt}
                    bind:tags={translationsData[activeLang].tags}
                    bind:thumbnailFit={translationsData[activeLang].thumbnailFit}
                    onUploadedKeys={handleUploadedKeys}
                />
            {:else}
                <!-- Mode Toggle -->
                <div class="mode-tabs">
                    <button
                        type="button"
                        class:active={mode === "visual"}
                        onclick={() => setModeSafe("visual")}>{t('admin.posts.write.visual', { default: 'Visual' })}</button>
                    <button
                        type="button"
                        class:active={mode === "html"}
                        onclick={() => setModeSafe("html")}>{t('admin.posts.write.html', { default: 'HTML' })}</button>
                    <button
                        type="button"
                        class:active={mode === "preview"}
                        onclick={() => setModeSafe("preview")}>{t('admin.posts.write.preview', { default: 'Preview' })}</button>
                </div>

                <!-- Visual Editor -->
                {#if mode === "visual"}
                    {#if hasUnsupportedCustomHtml(rawHtmlSnapshots[activeLang] || '')}
                        <div style="background-color: #fffbeb; border: 1px solid #fde68a; color: #92400e; padding: 0.75rem 1rem; border-radius: 0.375rem 0.375rem 0 0; display: flex; align-items: center; justify-content: space-between; font-size: 0.8125rem;">
                            <span style="font-weight: 500;">
                                {t('admin.editor.banner_custom_html_visual_warning', { default: '⚠️ 주의: 현재 문서는 커스텀 HTML 태그 또는 인라인 스타일을 포함하고 있습니다. Visual 모드에서 본문을 수정하고 저장하면 기존의 HTML 문서 구조가 깨질 수 있습니다.' })}
                            </span>
                            <button type="button" style="text-decoration: underline; font-weight: 700; color: #78350f; margin-left: 0.75rem; background: none; border: none; cursor: pointer;" onclick={() => setModeSafe("html")}>
                                {t('admin.editor.btn_return_to_html', { default: 'HTML 편집 모드로 복귀' })}
                            </button>
                        </div>
                    {/if}
                    <div oninput={() => { isVisualDirty[activeLang] = true; }}>
                        <TiptapEditor
                            bind:content={translationsData[activeLang].content}
                            bind:category={translationsData[activeLang].category}
                            bind:slug={translationsData[activeLang].slug}
                            lang={activeLang}
                            bind:saveOriginal={saveOriginal}
                            bind:featuredImage={translationsData[activeLang].featuredImage}
                            onUploadedKeys={handleUploadedKeys}
                            onDirty={() => { isVisualDirty[activeLang] = true; }}
                        />
                    </div>
                {/if}

                <!-- HTML Editor -->
                {#if mode === "html"}
                    <textarea
                        class="html-editor"
                        bind:value={translationsData[activeLang].content}
                        oninput={() => {
                            rawHtmlSnapshots[activeLang] = translationsData[activeLang].content;
                            isVisualDirty[activeLang] = false;
                        }}
                        placeholder={t('admin.posts.write.html_placeholder', { default: 'HTML 코드를 직접 입력하세요...' })}
                    ></textarea>
                {/if}

                <!-- Preview Mode -->
                {#if mode === "preview"}
                    <div bind:this={previewModeEl} class="preview-mode prose max-w-none p-4 board">
                        {@html processContentHtml(translationsData[activeLang].content)}
                    </div>
                {/if}
            {/if}
            <!-- 실시간 글자수 카운터 UI 추가 (다국어화 적용) -->
            <div class="char-counter">
                ({t('admin.editor.char_count')}: {charCount()})
            </div>
        </div>

        {#if translationsData[activeLang].status === 'scheduled'}
            <div class="schedule-picker-bar font-sans">
                <label for="scheduled-at-{activeLang}" class="schedule-label">
                    🕒 {t('admin.posts.write.schedule_at', { default: '공개 예정 시각' })}
                </label>
                <input
                    id="scheduled-at-{activeLang}"
                    type="datetime-local"
                    class="schedule-input"
                    min={minScheduleInput}
                    bind:value={translationsData[activeLang].scheduledAt}
                    onchange={(e) => {
                        const val = e.currentTarget.value;
                        const utc = zonedLocalInputToUtcIso(val, siteTimezone);
                        if (utc && utc <= new Date().toISOString()) {
                            alert(t('admin.posts.write.schedule_past_error', { default: '과거 시각은 예약할 수 없습니다. 현재 이후 시각을 선택해 주세요.' }));
                            translationsData[activeLang].scheduledAt = utcIsoToZonedLocalInput(new Date(Date.now() + 60 * 60 * 1000), siteTimezone);
                        }
                    }}
                />
                <span class="schedule-tz-hint">
                    {t('admin.posts.write.schedule_tz_hint', { tz: siteTimezone, default: `사이트 시간대(${siteTimezone}) 기준으로 예약됩니다.` })}
                </span>
            </div>
        {/if}

        <!-- Actions -->
        <div class="form-actions font-sans">
            <div class="status-selector">
                <label>
                    <input
                        type="radio"
                        name="status"
                        value="draft"
                        bind:group={translationsData[activeLang].status}
                    />
                    <span>{t('admin.posts.write.save_draft', { default: '초안으로 저장 (이 언어만)' })}</span>
                </label>
                <label>
                    <input
                        type="radio"
                        name="status"
                        value="published"
                        bind:group={translationsData[activeLang].status}
                    />
                    <span>{t('admin.posts.write.publish', { default: '발행 (이 언어만)' })}</span>
                </label>
                <label>
                    <input
                        type="radio"
                        name="status"
                        value="scheduled"
                        bind:group={translationsData[activeLang].status}
                        onchange={() => {
                            if (!translationsData[activeLang].scheduledAt) {
                                translationsData[activeLang].scheduledAt = utcIsoToZonedLocalInput(
                                    new Date(Date.now() + 60 * 60 * 1000),
                                    siteTimezone
                                );
                            }
                        }}
                    />
                    <span>{t('admin.posts.write.schedule', { default: '예약 공개 (이 언어만)' })}</span>
                </label>
            </div>
            
            <div class="type-selector ml-4 pl-4 border-l border-gray-300">
                <label class="flex items-center gap-2 cursor-pointer">
                    <input type="radio" name="type" value="post" bind:group={translationsData[activeLang].type} />
                    <span>{t("admin.posts.type_post", { default: "일반 글(Post)" })}</span>
                </label>
                <label class="flex items-center gap-2 cursor-pointer">
                    <input type="radio" name="type" value="page" bind:group={translationsData[activeLang].type} />
                    <span>{t("admin.posts.type_page", { default: "정적 페이지(Page)" })}</span>
                </label>
            </div>
            
            <div class="flex-1"></div>

            <button type="submit" class="btn-primary">
                {t('admin.posts.write.submit', { default: '모든 탭 동시 저장하기' })}
            </button>
        </div>
    </form>
    {/if}
</div>

<SocialShareModal
    open={shareModalOpen}
    post={activeSharePost}
    siteUrl={(data as any).siteUrl || ''}
    defaultLang={defaultLang}
    onClose={() => { shareModalOpen = false; }}
/>

<style>
    .write-container {
        max-width: 1200px;
        margin: 0 auto;
        padding: 2rem;
    }
    .header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 1.5rem;
    }
    .header-actions {
        display: flex;
        align-items: center;
        gap: 0.5rem;
    }
    .btn-share-header {
        cursor: pointer;
    }
    .btn-secondary {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.5rem 1rem;
        background: white;
        color: #374151;
        text-decoration: none;
        border-radius: 0.375rem;
        font-weight: 500;
        border: 1px solid #e5e7eb;
    }
    .btn-secondary:hover {
        background: #f9fafb;
    }

    /* Lang Tabs */
    .lang-tabs {
        display: flex;
        align-items: center;
    }
    .flex { display: flex; }
    .gap-2 { gap: 0.5rem; }
    .lang-tab-btn {
        padding: 0.6rem 1.2rem;
        border: 1px solid #e5e7eb;
        background: #f9fafb;
        color: #6b7280;
        border-radius: 0.375rem;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.2s;
        display: flex;
        align-items: center;
    }
    .lang-tab-btn:hover {
        background: #f3f4f6;
        color: #1f2937;
    }
    .lang-tab-btn.active {
        background: #eff6ff;
        border-color: #bfdbfe;
        color: #1d4ed8;
        box-shadow: 0 1px 2px rgba(0,0,0,0.05);
    }

    /* Mode Tabs */
    .mode-tabs {
        display: flex;
        gap: 0.5rem;
        margin-bottom: 0.5rem;
    }
    .mode-tabs button {
        padding: 0.5rem 1rem;
        background: #f3f4f6;
        border: 1px solid #e5e7eb;
        border-bottom: none;
        border-radius: 0.5rem 0.5rem 0 0;
        cursor: pointer;
        font-weight: 500;
        color: #4b5563;
    }
    .mode-tabs button.active {
        background: white;
        border-color: #e5e7eb;
        border-bottom: 1px solid white;
        color: #111827;
        margin-bottom: -1px;
        z-index: 1;
    }

    /* Editor Container */
    .editor-container {
        background: white;
        border: 1px solid #e5e7eb;
        border-radius: 0 0 0.5rem 0.5rem;
        min-height: 400px;
    }

    .html-editor {
        width: 100%;
        padding: 0.75rem;
        border: 1px solid #d1d5db;
        font-family: monospace;
        min-height: 400px;
        resize: vertical;
        border-radius: 0 0 0.5rem 0.5rem;
        border-top: none;
    }
    .preview-mode {
        min-height: 400px;
        padding: 1rem;
        background: white;
        border-radius: 0 0 0.5rem 0.5rem;
    }
    .board {
        background-color: #fff;
    }

    :global(.preview-mode img) {
        max-width: 100%;
        height: auto;
    }
    :global(.preview-mode figure) {
        margin: 1.5rem 0;
        display: flex;
        flex-direction: column;
        align-items: center;
    }
    :global(.preview-mode figure[data-align="left"]) {
        align-items: flex-start;
    }
    :global(.preview-mode figure[data-align="right"]) {
        align-items: flex-end;
    }
    :global(.preview-mode figcaption) {
        margin-top: 0.5rem;
        font-size: 0.875rem;
        color: #6b7280;
        text-align: center;
    }
    .char-counter {
        text-align: right;
        padding: 0.5rem 1rem;
        font-size: 0.875rem;
        color: #6b7280;
        background: #fafafa;
        border-top: 1px solid #e5e7eb;
        border-radius: 0 0 0.5rem 0.5rem;
    }

    /* Form Actions */
    .schedule-picker-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.75rem;
        margin-top: 1.5rem;
        padding: 1rem 1.25rem;
        background: #f5f3ff;
        border: 1px solid #ddd6fe;
        border-radius: 0.5rem;
    }
    .schedule-label {
        font-weight: 600;
        color: #5b21b6;
        font-size: 0.9rem;
        margin: 0;
    }
    .schedule-input {
        padding: 0.45rem 0.75rem;
        border: 1px solid #c4b5fd;
        border-radius: 0.375rem;
        background: white;
        color: #1f2937;
        font-size: 0.9rem;
    }
    .schedule-tz-hint {
        font-size: 0.8rem;
        color: #6d28d9;
    }
    .form-actions {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-top: 2rem;
        padding: 1.5rem;
        background: white;
        border: 1px solid #e5e7eb;
        border-radius: 0.5rem;
        box-shadow: 0 1px 3px rgba(0,0,0,0.05);
    }
    .status-selector {
        display: flex;
        gap: 1.5rem;
    }
    .status-selector label {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        cursor: pointer;
        margin: 0;
    }
    .btn-primary {
        padding: 0.75rem 2rem;
        background: #10b981;
        color: white;
        border: none;
        border-radius: 0.5rem;
        font-weight: 600;
        font-size: 1rem;
        cursor: pointer;
        transition: background 0.2s;
    }
    .btn-primary:hover {
        background: #059669;
    }

    /* === SKBE Admin 3-Theme & Typography Unification (ProseMirror / preview-mode isolated) === */
    .btn-secondary {
        background: var(--adm-surface);
        color: var(--adm-text);
        border-color: var(--adm-border);
        font-size: var(--adm-fs-sm);
    }
    .btn-secondary:hover {
        background: var(--adm-surface-hover);
        border-color: var(--adm-border-strong);
    }
    .lang-tab-btn {
        border-color: var(--adm-border);
        background: var(--adm-surface-alt);
        color: var(--adm-text-muted);
        font-size: var(--adm-fs-sm);
    }
    .lang-tab-btn:hover {
        background: var(--adm-surface-hover);
        color: var(--adm-text);
    }
    .lang-tab-btn.active {
        background: var(--adm-accent-soft);
        border-color: var(--adm-accent);
        color: var(--adm-accent);
    }
    .mode-tabs button {
        background: var(--adm-surface-alt);
        border-color: var(--adm-border);
        color: var(--adm-text-muted);
        font-size: var(--adm-fs-sm);
    }
    .mode-tabs button.active {
        background: var(--adm-surface);
        border-color: var(--adm-border);
        border-bottom-color: var(--adm-surface);
        color: var(--adm-text);
    }
    .editor-container {
        background: var(--adm-surface);
        border-color: var(--adm-border);
    }
    .html-editor {
        background: var(--adm-surface);
        border-color: var(--adm-border);
        color: var(--adm-text);
        font-size: var(--adm-fs-sm);
    }
    .char-counter {
        font-size: var(--adm-fs-xs);
        color: var(--adm-text-muted);
        background: var(--adm-surface-alt);
        border-top-color: var(--adm-border);
    }
    .schedule-picker-bar {
        background: var(--adm-accent-soft);
        border-color: var(--adm-accent);
    }
    .schedule-label {
        color: var(--adm-text);
        font-size: var(--adm-fs-body);
    }
    .schedule-input {
        background: var(--adm-surface);
        border-color: var(--adm-border-strong);
        color: var(--adm-text);
        font-size: var(--adm-fs-body);
    }
    .schedule-tz-hint {
        color: var(--adm-text-muted);
        font-size: var(--adm-fs-xs);
    }
    .form-actions {
        background: var(--adm-surface);
        border-color: var(--adm-border);
        color: var(--adm-text);
        font-size: var(--adm-fs-body);
    }
    .btn-primary {
        background: var(--adm-accent);
        color: var(--adm-accent-fg);
        font-size: var(--adm-fs-body);
    }
    .btn-primary:hover {
        background: var(--adm-accent-hover);
    }
</style>
