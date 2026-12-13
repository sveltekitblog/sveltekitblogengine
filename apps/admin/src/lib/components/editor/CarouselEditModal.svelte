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
    import { t } from "$lib/i18n.svelte";
    import { sanitizeHref, type CarouselSlide } from "$lib/utils/carouselHtml";

    interface EditableSlide {
        src: string;
        alt: string;
        originalUrl: string | null;
        caption: string;
        linkUrl: string;
        linkTargetBlank: boolean;
    }

    interface Props {
        isOpen?: boolean;
        slides?: CarouselSlide[];
        caption?: string;
        onSave: (
            updatedSlides: CarouselSlide[],
            updatedCaption: string,
            removedSlides: CarouselSlide[],
        ) => void;
        onDeleteAll: (allSlides: CarouselSlide[]) => void;
        onClose: () => void;
    }

    let {
        isOpen = $bindable(false),
        slides = [],
        caption = "",
        onSave,
        onDeleteAll,
        onClose,
    }: Props = $props();

    let editSlides = $state<EditableSlide[]>([]);
    let removedSlides = $state<CarouselSlide[]>([]);
    let isDeleting = $state(false);

    $effect(() => {
        if (isOpen) {
            const legacyCaption = (caption || "").trim();
            editSlides = (slides || []).map((s) => ({
                src: s.src,
                alt: s.alt || "",
                originalUrl: s.originalUrl || null,
                caption:
                    typeof s.caption === "string" && s.caption.length > 0
                        ? s.caption
                        : legacyCaption,
                linkUrl: s.linkUrl || "",
                linkTargetBlank: s.linkTarget === "_blank",
            }));
            removedSlides = [];
            isDeleting = false;
        }
    });

    function moveSlide(index: number, delta: -1 | 1) {
        const target = index + delta;
        if (target < 0 || target >= editSlides.length) return;
        const next = [...editSlides];
        [next[index], next[target]] = [next[target], next[index]];
        editSlides = next;
    }

    function removeSlide(index: number) {
        if (editSlides.length <= 1) {
            alert(
                t("admin.editor.carousel_no_slides_warning", {
                    default:
                        "최소 1장 이상의 이미지가 필요합니다. 모두 지우려면 '캐러셀 전체 삭제'를 사용하세요.",
                }),
            );
            return;
        }
        const target = editSlides[index];
        if (!target) return;
        removedSlides = [
            ...removedSlides,
            {
                src: target.src,
                alt: target.alt,
                originalUrl: target.originalUrl,
                caption: target.caption.trim() || null,
                linkUrl: target.linkUrl || null,
                linkTarget: target.linkTargetBlank ? "_blank" : null,
            },
        ];
        editSlides = editSlides.filter((_, idx) => idx !== index);
    }

    function handleSave() {
        const nextSlides: CarouselSlide[] = editSlides.map((s) => {
            const safeLink = sanitizeHref(s.linkUrl);
            return {
                src: s.src,
                alt: s.alt,
                originalUrl: s.originalUrl,
                caption: s.caption.trim() || null,
                linkUrl: safeLink,
                linkTarget: safeLink && s.linkTargetBlank ? "_blank" : null,
            };
        });
        onSave(nextSlides, "", removedSlides);
    }

    function handleDeleteAll() {
        if (
            confirm(
                t("admin.editor.carousel_confirm_delete", {
                    default:
                        "캐러셀과 포함된 모든 이미지를 삭제하시겠습니까?\n서버에서도 삭제됩니다.",
                }),
            )
        ) {
            isDeleting = true;
            onDeleteAll(slides || []);
        }
    }
</script>

{#if isOpen}
    <div class="modal-backdrop" role="dialog" aria-modal="true">
        <div class="modal-container" onclick={(e) => e.stopPropagation()}>
            <h2 class="modal-title">
                {t("admin.editor.carousel_edit_title", {
                    default: "캐러셀 설정 편집",
                })}
            </h2>

            <div class="modal-body">
                <!-- 슬라이드 리스트 -->
                <div class="slides-list">
                    {#each editSlides as slide, i (slide.src + i)}
                        <div class="slide-row">
                            <div class="slide-thumb-col">
                                <span class="slide-idx">{i + 1}</span>
                                <img
                                    src={slide.src}
                                    alt={slide.alt || `Slide ${i + 1}`}
                                    class="slide-thumb"
                                />
                                <div class="slide-order-btns">
                                    <button
                                        type="button"
                                        onclick={() => moveSlide(i, -1)}
                                        disabled={isDeleting || i === 0}
                                        aria-label="Move up"
                                    >▲</button>
                                    <button
                                        type="button"
                                        onclick={() => moveSlide(i, 1)}
                                        disabled={isDeleting || i === editSlides.length - 1}
                                        aria-label="Move down"
                                    >▼</button>
                                </div>
                            </div>

                            <div class="slide-meta-col">
                                <label class="block-label-sm">
                                    #{i + 1} {t("admin.editor.carousel_slide_caption", {
                                        default: "슬라이드 설명 (선택사항)",
                                    })}
                                </label>
                                <input
                                    type="text"
                                    bind:value={slide.caption}
                                    class="text-input"
                                    placeholder={`#${i + 1} ${t("admin.editor.caption_placeholder", { default: "이미지 아래에 표시될 설명" })}`}
                                />
                                <label class="block-label-sm">
                                    {t("admin.editor.carousel_slide_link", {
                                        default: "슬라이드 링크 URL",
                                    })}
                                </label>
                                <input
                                    type="text"
                                    bind:value={slide.linkUrl}
                                    class="text-input"
                                    placeholder="https://example.com"
                                />
                                <label class="checkbox-inline">
                                    <input
                                        type="checkbox"
                                        bind:checked={slide.linkTargetBlank}
                                    />
                                    <span>
                                        {t("admin.editor.link_target_blank", {
                                            default: "새 창으로 열기",
                                        })}
                                    </span>
                                </label>
                            </div>

                            <button
                                type="button"
                                class="slide-remove-btn"
                                onclick={() => removeSlide(i)}
                                disabled={isDeleting}
                                aria-label="Remove slide"
                            >×</button>
                        </div>
                    {/each}
                </div>
            </div>

            <div class="modal-footer">
                <button
                    type="button"
                    onclick={handleDeleteAll}
                    class="btn btn-danger"
                    disabled={isDeleting}
                >
                    {#if isDeleting}
                        {t("admin.editor.deleting")}
                    {:else}
                        {t("admin.editor.carousel_delete_all", {
                            default: "🗑️ 캐러셀 전체 삭제",
                        })}
                    {/if}
                </button>
                <div class="footer-right">
                    <button
                        type="button"
                        onclick={onClose}
                        class="btn btn-secondary"
                        disabled={isDeleting}
                    >
                        {t("admin.common.cancel")}
                    </button>
                    <button
                        type="button"
                        onclick={handleSave}
                        class="btn btn-primary"
                        disabled={isDeleting || editSlides.length === 0}
                    >
                        {t("admin.common.save")}
                    </button>
                </div>
            </div>
        </div>
    </div>
{/if}

<style>
    .modal-backdrop {
        position: fixed;
        inset: 0;
        background-color: rgba(0, 0, 0, 0.5);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 1000;
    }

    .modal-container {
        background: white;
        border-radius: 8px;
        box-shadow:
            0 20px 25px -5px rgba(0, 0, 0, 0.1),
            0 10px 10px -5px rgba(0, 0, 0, 0.04);
        width: 100%;
        max-width: 620px;
        max-height: 90vh;
        display: flex;
        flex-direction: column;
        padding: 1.5rem;
        margin: 1rem;
    }

    .modal-title {
        font-size: 1.2rem;
        font-weight: 700;
        margin-bottom: 1rem;
        color: #111827;
    }

    .modal-body {
        display: flex;
        flex-direction: column;
        gap: 1rem;
        overflow-y: auto;
        padding-right: 0.25rem;
    }

    .form-group {
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
    }

    .block-label {
        display: block;
        font-size: 0.875rem;
        font-weight: 500;
        color: #374151;
    }

    .block-label-sm {
        display: block;
        font-size: 0.75rem;
        font-weight: 600;
        color: #4b5563;
    }

    .text-input {
        width: 100%;
        border: 1px solid #d1d5db;
        border-radius: 0.375rem;
        padding: 0.45rem 0.6rem;
        font-size: 0.85rem;
    }

    .slides-list {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        max-height: 48vh;
        overflow-y: auto;
        padding: 0.25rem 0;
    }

    .slide-row {
        display: flex;
        align-items: flex-start;
        gap: 0.75rem;
        padding: 0.75rem;
        background: #f9fafb;
        border: 1px solid #e5e7eb;
        border-radius: 0.5rem;
    }

    .slide-thumb-col {
        position: relative;
        width: 84px;
        flex-shrink: 0;
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
    }

    .slide-idx {
        position: absolute;
        top: 0.25rem;
        left: 0.25rem;
        background: rgba(15, 23, 42, 0.75);
        color: #ffffff;
        font-size: 0.65rem;
        font-weight: 700;
        padding: 0.05rem 0.35rem;
        border-radius: 9999px;
    }

    .slide-thumb {
        width: 84px;
        height: 60px;
        object-fit: cover;
        border-radius: 0.375rem;
        border: 1px solid #e5e7eb;
    }

    .slide-order-btns {
        display: flex;
        gap: 0.25rem;
    }

    .slide-order-btns button {
        flex: 1;
        font-size: 0.65rem;
        padding: 0.15rem 0;
        border: 1px solid #d1d5db;
        border-radius: 0.25rem;
        background: #ffffff;
        color: #374151;
        cursor: pointer;
    }

    .slide-order-btns button:disabled {
        opacity: 0.35;
        cursor: not-allowed;
    }

    .slide-meta-col {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
    }

    .checkbox-inline {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        font-size: 0.78rem;
        color: #4b5563;
        cursor: pointer;
    }

    .slide-remove-btn {
        width: 24px;
        height: 24px;
        border-radius: 9999px;
        border: 1px solid #fecaca;
        background: #fef2f2;
        color: #dc2626;
        font-size: 0.9rem;
        line-height: 1;
        cursor: pointer;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .modal-footer {
        margin-top: 1.25rem;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.75rem;
    }

    .footer-right {
        display: flex;
        gap: 0.75rem;
    }

    .btn {
        padding: 0.5rem 1rem;
        font-size: 0.875rem;
        font-weight: 500;
        border-radius: 0.375rem;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background-color 0.15s;
    }

    .btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }

    .btn-secondary {
        color: #374151;
        background-color: white;
        border: 1px solid #d1d5db;
    }

    .btn-primary {
        color: white;
        background-color: #2563eb;
        border: 1px solid transparent;
    }

    .btn-danger {
        color: white;
        background-color: #ef4444;
        border: 1px solid transparent;
    }
</style>
