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
    import { X, Copy, Check, ExternalLink, RotateCcw, Link2, AlertTriangle, Share2 } from 'lucide-svelte';
    import { t } from '$lib/i18n.svelte';
    import {
        buildPostPublicUrl,
        buildSocialShareIntentUrl,
        countSocialShareLength,
        formatSocialShareText,
        SOCIAL_SHARE_PLATFORM_LIMITS,
        type SocialSharePlatform,
        type SocialSharePostInput
    } from '@blog/shared';

    type ShareModalPost = SocialSharePostInput & { status?: string };

    let {
        open = false,
        loading = false,
        errorMessage = '',
        post = null,
        siteUrl = '',
        defaultLang = 'ko',
        onClose = () => {}
    }: {
        open?: boolean;
        loading?: boolean;
        errorMessage?: string;
        post?: ShareModalPost | null;
        siteUrl?: string;
        defaultLang?: string;
        onClose?: () => void;
    } = $props();

    let activePlatform = $state<SocialSharePlatform>('threads');
    let includeSummary = $state(true);
    let includeTags = $state(true);
    let draftText = $state('');
    let copiedTarget = $state<'text' | 'url' | 'facebook' | null>(null);
    let copyTimer: ReturnType<typeof setTimeout> | null = null;

    const tabs: { id: SocialSharePlatform; labelKey?: string; fallback: string }[] = [
        { id: 'threads', fallback: 'Threads' },
        { id: 'x', fallback: 'X' },
        { id: 'bluesky', fallback: 'Bluesky' },
        { id: 'facebook', fallback: 'Facebook' },
        { id: 'general', labelKey: 'admin.posts.share_tab_general', fallback: '일반 복사' }
    ];

    let postUrl = $derived(
        post
            ? buildPostPublicUrl(
                  siteUrl,
                  post.lang || defaultLang,
                  post.categorySlug,
                  post.slug,
                  defaultLang,
                  post.type || 'post'
              )
            : ''
    );

    let generatedText = $derived(
        post
            ? formatSocialShareText(activePlatform, post, postUrl, {
                  includeSummary,
                  includeTags
              })
            : ''
    );

    let charLimit = $derived(SOCIAL_SHARE_PLATFORM_LIMITS[activePlatform]);
    let currentLength = $derived(countSocialShareLength(activePlatform, draftText));
    let isOverLimit = $derived(currentLength > charLimit);
    let intentUrl = $derived(buildSocialShareIntentUrl(activePlatform, draftText, postUrl));
    let isUnpublished = $derived(Boolean(post && post.status && post.status !== 'published'));

    let openBtnLabel = $derived.by(() => {
        if (activePlatform === 'threads') {
            return t('admin.posts.share_open_threads', { default: 'Threads에서 열기' });
        }
        if (activePlatform === 'x') {
            return t('admin.posts.share_open_x', { default: 'X에서 열기' });
        }
        if (activePlatform === 'bluesky') {
            return t('admin.posts.share_open_bluesky', { default: 'Bluesky에서 열기' });
        }
        if (activePlatform === 'facebook') {
            return t('admin.posts.share_open_facebook', { default: '본문 복사 후 Facebook 열기' });
        }
        return '';
    });

    $effect(() => {
        if (open && post) {
            // Sync editable draft whenever modal opens, post changes, platform or options change
            draftText = generatedText;
        } else if (!open) {
            copiedTarget = null;
        }
        return () => {
            if (copyTimer) {
                clearTimeout(copyTimer);
                copyTimer = null;
            }
        };
    });

    function markCopied(target: 'text' | 'url' | 'facebook') {
        copiedTarget = target;
        if (copyTimer) clearTimeout(copyTimer);
        copyTimer = setTimeout(() => {
            copiedTarget = null;
            copyTimer = null;
        }, 1800);
    }

    async function copyToClipboard(value: string, target: 'text' | 'url' | 'facebook') {
        if (!value) return false;
        try {
            if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(value);
                markCopied(target);
                return true;
            }
        } catch {
            // Fallback below
        }

        try {
            const ta = document.createElement('textarea');
            ta.value = value;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.left = '-9999px';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            if (ok) {
                markCopied(target);
                return true;
            }
        } catch {
            // Ignore
        }
        return false;
    }

    async function handleOpenPlatform() {
        if (!intentUrl) return;
        if (activePlatform === 'facebook' && draftText.trim()) {
            await copyToClipboard(draftText, 'facebook');
        }
        window.open(intentUrl, '_blank', 'noopener,noreferrer');
    }

    function handleKeydown(e: KeyboardEvent) {
        if (open && e.key === 'Escape') {
            onClose();
        }
    }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
    <div class="share-modal-overlay" role="presentation" onclick={onClose}>
        <div
            class="share-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="social-share-modal-title"
            onclick={(e) => e.stopPropagation()}
        >
            <div class="share-modal-header">
                <div class="share-modal-title-wrap">
                    <div class="share-modal-title-row">
                        <Share2 size={18} />
                        <h2 id="social-share-modal-title">
                            {t('admin.posts.share_modal_title', { default: 'SNS 공유 포맷 생성' })}
                        </h2>
                    </div>
                    <p class="share-modal-subtitle">
                        {t('admin.posts.share_modal_subtitle', {
                            default: '별도 API 설정 없이 플랫폼별 글자 수에 맞춘 문구를 복사하거나 공유 창을 바로 열 수 있습니다.'
                        })}
                    </p>
                </div>
                <button type="button" class="share-close-btn" onclick={onClose} aria-label="Close">
                    <X size={18} />
                </button>
            </div>

            <div class="share-modal-body">
                {#if loading}
                    <div class="share-state-box">
                        {t('admin.posts.share_loading', { default: '공유 포맷을 불러오는 중...' })}
                    </div>
                {:else if errorMessage}
                    <div class="share-alert share-alert-error">
                        <AlertTriangle size={16} />
                        <span>{errorMessage}</span>
                    </div>
                {:else if post}
                    {#if isUnpublished}
                        <div class="share-alert share-alert-warn">
                            <AlertTriangle size={16} />
                            <span>
                                {t('admin.posts.share_draft_warning', {
                                    status: post.status || '',
                                    default: `아직 공개되지 않은 글(${post.status})입니다. 공개 후 공유해야 외부에서 링크 카드와 본문이 정상 노출됩니다.`
                                })}
                            </span>
                        </div>
                    {/if}

                    {#if !postUrl}
                        <div class="share-alert share-alert-warn">
                            <AlertTriangle size={16} />
                            <span>
                                {t('admin.posts.share_url_missing', {
                                    default: '사이트 URL(siteUrl)이 설정되지 않아 원문 링크를 생성할 수 없습니다. 사이트 설정에서 siteUrl을 입력해 주세요.'
                                })}
                            </span>
                        </div>
                    {/if}

                    <div class="share-tabs" role="tablist">
                        {#each tabs as tab (tab.id)}
                            <button
                                type="button"
                                role="tab"
                                aria-selected={activePlatform === tab.id}
                                class="share-tab-btn"
                                class:is-active={activePlatform === tab.id}
                                onclick={() => {
                                    activePlatform = tab.id;
                                }}
                            >
                                {tab.labelKey ? t(tab.labelKey, { default: tab.fallback }) : tab.fallback}
                            </button>
                        {/each}
                    </div>

                    <div class="share-options-row">
                        <label class="share-checkbox">
                            <input type="checkbox" bind:checked={includeSummary} />
                            <span>{t('admin.posts.share_opt_excerpt', { default: '요약 포함' })}</span>
                        </label>
                        <label class="share-checkbox">
                            <input type="checkbox" bind:checked={includeTags} />
                            <span>{t('admin.posts.share_opt_tags', { default: '해시태그 포함' })}</span>
                        </label>
                        <div class="share-options-spacer"></div>
                        <button
                            type="button"
                            class="share-reset-btn"
                            onclick={() => {
                                draftText = generatedText;
                            }}
                        >
                            <RotateCcw size={13} />
                            {t('admin.posts.share_reset', { default: '포맷 초기화' })}
                        </button>
                    </div>

                    <div class="share-textarea-wrap">
                        <textarea
                            class="share-textarea"
                            class:is-over={isOverLimit}
                            rows="8"
                            bind:value={draftText}
                        ></textarea>
                        <div class="share-counter-row">
                            <span class="share-hint-inline">
                                {#if activePlatform === 'x'}
                                    {t('admin.posts.share_x_weight_hint', {
                                        default: 'X 기준 가중치 (한글/일문 2자, 영문 1자, URL 23자 환산)'
                                    })}
                                {:else if activePlatform === 'facebook'}
                                    {t('admin.posts.share_facebook_hint', {
                                        default: 'Facebook 정책상 공유 창에 본문을 자동 입력할 수 없습니다. 버튼을 누르면 위 본문이 자동 복사되니 공유 창에 붙여넣기(Ctrl+V)하세요.'
                                    })}
                                {:else if activePlatform === 'general'}
                                    {t('admin.posts.share_general_hint', {
                                        default: '카카오톡, 디스코드, 슬랙, 링크드인, 커뮤니티 등에 바로 붙여넣기 할 수 있는 완결형 포맷입니다.'
                                    })}
                                {/if}
                            </span>
                            <span class="share-counter" class:is-over={isOverLimit}>
                                {currentLength} / {charLimit}
                            </span>
                        </div>
                        {#if isOverLimit}
                            <p class="share-over-warning">
                                {t('admin.posts.share_over_limit', {
                                    default: '권장 글자 수를 초과했습니다. 공유 전 문구를 줄여 주세요.'
                                })}
                            </p>
                        {/if}
                    </div>

                    {#if postUrl}
                        <div class="share-url-box">
                            <div class="share-url-meta">
                                <Link2 size={14} />
                                <span class="share-url-label">
                                    {t('admin.posts.share_url_label', { default: '공유 링크 (원문 URL)' })}
                                </span>
                            </div>
                            <div class="share-url-row">
                                <input type="text" readonly value={postUrl} class="share-url-input" />
                                <button
                                    type="button"
                                    class="share-btn-secondary"
                                    onclick={() => copyToClipboard(postUrl, 'url')}
                                >
                                    {#if copiedTarget === 'url'}
                                        <Check size={14} />
                                        {t('admin.posts.share_copied', { default: '복사됨!' })}
                                    {:else}
                                        <Copy size={14} />
                                        {t('admin.posts.share_copy_url', { default: '링크만 복사' })}
                                    {/if}
                                </button>
                            </div>
                        </div>
                    {/if}
                {/if}
            </div>

            {#if post && !loading && !errorMessage}
                <div class="share-modal-footer">
                    <button
                        type="button"
                        class="share-btn-secondary"
                        onclick={() => copyToClipboard(draftText, 'text')}
                        disabled={!draftText.trim()}
                    >
                        {#if copiedTarget === 'text' || copiedTarget === 'facebook'}
                            <Check size={15} />
                            {t('admin.posts.share_copied', { default: '복사됨!' })}
                        {:else}
                            <Copy size={15} />
                            {t('admin.posts.share_copy_text', { default: '텍스트 복사' })}
                        {/if}
                    </button>

                    {#if intentUrl}
                        <button
                            type="button"
                            class="share-btn-primary"
                            onclick={handleOpenPlatform}
                        >
                            <ExternalLink size={15} />
                            {openBtnLabel}
                        </button>
                    {/if}
                </div>
            {/if}
        </div>
    </div>
{/if}

<style>
    .share-modal-overlay {
        position: fixed;
        inset: 0;
        z-index: 1100;
        background: rgba(15, 23, 42, 0.52);
        backdrop-filter: blur(2px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 1rem;
    }

    .share-modal {
        width: 100%;
        max-width: 640px;
        max-height: 92vh;
        display: flex;
        flex-direction: column;
        background: var(--adm-card, #ffffff);
        color: var(--adm-text, #18181b);
        border: 1px solid var(--adm-border, #e2e8f0);
        border-radius: 12px;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.22);
        overflow: hidden;
    }

    .share-modal-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 1rem;
        padding: 1.1rem 1.25rem;
        border-bottom: 1px solid var(--adm-border, #e2e8f0);
        background: var(--adm-card-subtle, #f8fafc);
    }

    .share-modal-title-wrap {
        min-width: 0;
    }

    .share-modal-title-row {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        color: var(--adm-text, #18181b);
    }

    .share-modal-title-row h2 {
        margin: 0;
        font-size: 1.05rem;
        font-weight: 700;
    }

    .share-modal-subtitle {
        margin: 0.3rem 0 0;
        font-size: 0.78rem;
        color: var(--adm-muted, #64748b);
        line-height: 1.45;
    }

    .share-close-btn {
        flex-shrink: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        border-radius: 8px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--adm-muted, #64748b);
        cursor: pointer;
        transition: all 0.15s;
    }

    .share-close-btn:hover {
        background: var(--adm-card, #ffffff);
        border-color: var(--adm-border, #e2e8f0);
        color: var(--adm-text, #18181b);
    }

    .share-modal-body {
        padding: 1.15rem 1.25rem;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 0.9rem;
    }

    .share-state-box {
        padding: 2.5rem 1rem;
        text-align: center;
        font-size: 0.875rem;
        color: var(--adm-muted, #64748b);
    }

    .share-alert {
        display: flex;
        align-items: flex-start;
        gap: 0.5rem;
        padding: 0.65rem 0.8rem;
        border-radius: 8px;
        font-size: 0.78rem;
        line-height: 1.45;
    }

    .share-alert-warn {
        background: #fffbeb;
        border: 1px solid #fcd34d;
        color: #92400e;
    }

    .share-alert-error {
        background: #fef2f2;
        border: 1px solid #fca5a5;
        color: #991b1b;
    }

    .share-tabs {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem;
        border-bottom: 1px solid var(--adm-border, #e2e8f0);
        padding-bottom: 0.6rem;
    }

    .share-tab-btn {
        padding: 0.42rem 0.82rem;
        font-size: 0.8rem;
        font-weight: 600;
        border-radius: 999px;
        border: 1px solid var(--adm-border, #e2e8f0);
        background: var(--adm-card-subtle, #f8fafc);
        color: var(--adm-muted, #64748b);
        cursor: pointer;
        transition: all 0.15s;
    }

    .share-tab-btn:hover {
        color: var(--adm-text, #18181b);
        border-color: var(--adm-input-border, #cbd5e1);
    }

    .share-tab-btn.is-active {
        background: var(--adm-accent, #18181b);
        color: var(--adm-accent-fg, #ffffff);
        border-color: var(--adm-accent, #18181b);
    }

    .share-options-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.9rem;
    }

    .share-checkbox {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        font-size: 0.8rem;
        font-weight: 500;
        color: var(--adm-text, #18181b);
        cursor: pointer;
        user-select: none;
    }

    .share-options-spacer {
        flex: 1;
    }

    .share-reset-btn {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        padding: 0.28rem 0.6rem;
        font-size: 0.74rem;
        font-weight: 500;
        border-radius: 6px;
        border: 1px solid var(--adm-border, #e2e8f0);
        background: var(--adm-card, #ffffff);
        color: var(--adm-muted, #64748b);
        cursor: pointer;
    }

    .share-reset-btn:hover {
        color: var(--adm-text, #18181b);
        background: var(--adm-card-subtle, #f8fafc);
    }

    .share-textarea-wrap {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
    }

    .share-textarea {
        width: 100%;
        box-sizing: border-box;
        padding: 0.8rem 0.9rem;
        font-family: inherit;
        font-size: 0.875rem;
        line-height: 1.55;
        color: var(--adm-text, #18181b);
        background: var(--adm-card, #ffffff);
        border: 1px solid var(--adm-input-border, #cbd5e1);
        border-radius: 8px;
        resize: vertical;
        min-height: 160px;
    }

    .share-textarea:focus {
        outline: none;
        border-color: var(--adm-accent, #2563eb);
        box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.14);
    }

    .share-textarea.is-over {
        border-color: #dc2626;
    }

    .share-counter-row {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 0.75rem;
    }

    .share-hint-inline {
        font-size: 0.74rem;
        color: var(--adm-muted, #64748b);
        line-height: 1.4;
    }

    .share-counter {
        flex-shrink: 0;
        font-size: 0.76rem;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        color: var(--adm-muted, #64748b);
    }

    .share-counter.is-over {
        color: #dc2626;
    }

    .share-over-warning {
        margin: 0;
        font-size: 0.75rem;
        color: #dc2626;
        font-weight: 500;
    }

    .share-url-box {
        padding: 0.7rem 0.8rem;
        border-radius: 8px;
        border: 1px solid var(--adm-border, #e2e8f0);
        background: var(--adm-card-subtle, #f8fafc);
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
    }

    .share-url-meta {
        display: flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 0.74rem;
        font-weight: 600;
        color: var(--adm-muted, #64748b);
    }

    .share-url-row {
        display: flex;
        align-items: center;
        gap: 0.5rem;
    }

    .share-url-input {
        flex: 1;
        min-width: 0;
        padding: 0.42rem 0.65rem;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 0.76rem;
        color: var(--adm-text, #18181b);
        background: var(--adm-card, #ffffff);
        border: 1px solid var(--adm-input-border, #cbd5e1);
        border-radius: 6px;
    }

    .share-modal-footer {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: 0.6rem;
        padding: 0.9rem 1.25rem;
        border-top: 1px solid var(--adm-border, #e2e8f0);
        background: var(--adm-card-subtle, #f8fafc);
    }

    .share-btn-secondary,
    .share-btn-primary {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.5rem 0.9rem;
        font-size: 0.82rem;
        font-weight: 600;
        border-radius: 8px;
        cursor: pointer;
        transition: all 0.15s;
        white-space: nowrap;
    }

    .share-btn-secondary {
        background: var(--adm-card, #ffffff);
        color: var(--adm-text, #18181b);
        border: 1px solid var(--adm-input-border, #cbd5e1);
    }

    .share-btn-secondary:hover:not(:disabled) {
        background: var(--adm-card-subtle, #f1f5f9);
    }

    .share-btn-secondary:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }

    .share-btn-primary {
        background: var(--adm-accent, #18181b);
        color: var(--adm-accent-fg, #ffffff);
        border: 1px solid var(--adm-accent, #18181b);
    }

    .share-btn-primary:hover {
        opacity: 0.9;
    }
</style>
