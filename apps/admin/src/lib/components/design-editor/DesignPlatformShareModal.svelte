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
    import { untrack } from "svelte";
    import {
        X,
        Globe,
        Sparkles,
        RefreshCw,
        Trash2,
        ExternalLink,
        AlertTriangle,
        CheckCircle2,
        Lock,
        Send,
        KeyRound,
    } from "lucide-svelte";
    import { t, adminLang } from "$lib/i18n.svelte";
    import {
        DESIGN_SHARE_CATEGORIES,
        detectStrippedPresetFeatures,
        normalizeShareTags,
        sanitizeDesignPresetForSharing,
        validateCustomJsForSharing,
    } from "@blog/shared";

    type JsArea = "body" | "header" | "footer";

    interface JsAreaOption {
        area: JsArea;
        code: string;
        config: Record<string, any>;
        previewBgColor: string;
    }

    interface ExistingShareItem {
        id: string;
        title: string;
        description?: string;
        category?: string;
        tags?: string[];
        relatedJsId?: string | null;
        targetArea?: JsArea;
        previewBgColor?: string;
        likeCount?: number;
        downloadCount?: number;
        viewCount?: number;
        url?: string;
        createdAt?: string;
        updatedAt?: string;
    }

    interface StatusNotice {
        type: "success" | "error";
        code?: string;
        status?: number;
        text: string;
        url?: string;
        secondaryUrl?: string;
        forbiddenKeyword?: string;
    }

    let {
        open = false,
        mode = "design",
        onClose,
        slotName = "",
        rawDesignPreset = null,
        availableJsAreas = [],
        singleJsTarget = null,
        defaultLang = "ko",
    }: {
        open: boolean;
        mode: "design" | "js";
        onClose: () => void;
        slotName?: string;
        rawDesignPreset?: any;
        availableJsAreas?: JsAreaOption[];
        singleJsTarget?: JsAreaOption | null;
        defaultLang?: string;
    } = $props();

    const PRESET_MAX_BYTES = 65536;

    let activeTab = $state<"create" | "manage">("create");
    let title = $state("");
    let description = $state("");
    let category = $state<string>("minimal");
    let tagsInput = $state("");
    let includeCustomJs = $state(false);
    let selectedJsArea = $state<JsArea>("body");
    let previewBgColor = $state("#0f172a");

    let isSubmitting = $state(false);
    let isLoadingList = $state(false);
    let isDeleting = $state(false);
    let manageItems = $state<ExistingShareItem[]>([]);
    let selectedItemId = $state<string>("");
    let partialJsResult = $state<{ id: string; url: string } | null>(null);
    let statusNotice = $state<StatusNotice | null>(null);
    let wasOpen = false;

    const uiLang = $derived.by(() => {
        const current = String(adminLang.value || defaultLang || "ko").toLowerCase();
        if (current.startsWith("en")) return "en";
        if (current.startsWith("ja")) return "ja";
        return "ko";
    });

    const normalizedTags = $derived(normalizeShareTags(tagsInput));

    const selectedItem = $derived(
        manageItems.find((item) => item.id === selectedItemId) || null
    );

    const isTitleLocked = $derived(
        activeTab === "manage" &&
            Boolean(selectedItem) &&
            Number(selectedItem?.likeCount || 0) > 0
    );

    const sanitizedDesignInfo = $derived.by(() => {
        if (!open || mode !== "design" || !rawDesignPreset) {
            return {
                preset: null as any,
                bytes: 0,
                kbLabel: "0.0",
                oversize: false,
                stripped: { hasJsBg: false, hasHtmlWidget: false, hasExternalImage: false },
            };
        }
        try {
            const stripped = detectStrippedPresetFeatures(rawDesignPreset);
            const preset = sanitizeDesignPresetForSharing(rawDesignPreset);
            const jsonStr = JSON.stringify(preset);
            const bytes = new TextEncoder().encode(jsonStr).length;
            return {
                preset,
                bytes,
                kbLabel: (bytes / 1024).toFixed(1),
                oversize: bytes > PRESET_MAX_BYTES,
                stripped,
            };
        } catch {
            return {
                preset: null,
                bytes: 0,
                kbLabel: "0.0",
                oversize: false,
                stripped: { hasJsBg: false, hasHtmlWidget: false, hasExternalImage: false },
            };
        }
    });

    const chosenDesignJsOption = $derived(
        availableJsAreas.find((opt) => opt.area === selectedJsArea) ||
            availableJsAreas[0] ||
            null
    );

    const activeJsOption = $derived(
        mode === "js" ? singleJsTarget : chosenDesignJsOption
    );

    const activeJsValidation = $derived.by(() => {
        const shouldCheck =
            mode === "js" || (mode === "design" && activeTab === "create" && includeCustomJs);
        if (!shouldCheck) return { valid: true as const };
        return validateCustomJsForSharing(activeJsOption?.code || "");
    });

    function areaLabel(area: JsArea | string | undefined): string {
        if (area === "header") {
            return t("admin.theme.share_area_header", { default: "헤더 (Header)" });
        }
        if (area === "footer") {
            return t("admin.theme.share_area_footer", { default: "푸터 (Footer)" });
        }
        return t("admin.theme.share_area_body", { default: "본문/배경 (Body)" });
    }

    function categoryLabel(cat: string): string {
        const labels: Record<string, string> = {
            minimal: t("admin.theme.share_cat_minimal", { default: "Minimal (미니멀)" }),
            magazine: t("admin.theme.share_cat_magazine", { default: "Magazine (매거진)" }),
            dark: t("admin.theme.share_cat_dark", { default: "Dark (다크)" }),
            portfolio: t("admin.theme.share_cat_portfolio", { default: "Portfolio (포트폴리오)" }),
            tech: t("admin.theme.share_cat_tech", { default: "Tech (기술/개발)" }),
            creative: t("admin.theme.share_cat_creative", { default: "Creative (크리에이티브)" }),
        };
        return labels[cat] || cat;
    }

    function resetForOpen() {
        activeTab = "create";
        title = "";
        description = "";
        category = "minimal";
        tagsInput = "";
        includeCustomJs = false;
        selectedJsArea = availableJsAreas[0]?.area || "body";
        previewBgColor = singleJsTarget?.previewBgColor || "#0f172a";
        manageItems = [];
        selectedItemId = "";
        partialJsResult = null;
        statusNotice = null;
        isSubmitting = false;
        isLoadingList = false;
        isDeleting = false;
    }

    $effect(() => {
        if (open && !wasOpen) {
            wasOpen = true;
            untrack(() => resetForOpen());
        } else if (!open && wasOpen) {
            wasOpen = false;
        }
    });

    async function loadExistingItems() {
        isLoadingList = true;
        statusNotice = null;
        try {
            const res = await fetch(
                `/api/share-to-designs?type=${mode}&lang=${encodeURIComponent(uiLang)}`
            );
            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.success) {
                statusNotice = {
                    type: "error",
                    status: res.status,
                    code: data?.code,
                    text:
                        data?.message ||
                        t("admin.theme.share_err_generic", {
                            default:
                                "디자인 플랫폼과의 통신 중 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
                        }),
                };
                manageItems = [];
                return;
            }
            manageItems = Array.isArray(data.items) ? data.items : [];
            if (selectedItemId && !manageItems.some((it) => it.id === selectedItemId)) {
                selectedItemId = "";
            }
        } catch {
            statusNotice = {
                type: "error",
                status: 502,
                text: t("admin.theme.share_err_generic", {
                    default:
                        "디자인 플랫폼과의 통신 중 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
                }),
            };
        } finally {
            isLoadingList = false;
        }
    }

    function switchTab(nextTab: "create" | "manage") {
        if (isSubmitting || isDeleting) return;
        activeTab = nextTab;
        statusNotice = null;
        if (nextTab === "manage") {
            loadExistingItems();
        } else {
            selectedItemId = "";
        }
    }

    function selectManageItem(item: ExistingShareItem) {
        selectedItemId = item.id;
        title = item.title || "";
        description = item.description || "";
        if (mode === "design" && item.category && DESIGN_SHARE_CATEGORIES.includes(item.category as any)) {
            category = item.category;
        }
        tagsInput = Array.isArray(item.tags) ? item.tags.join(", ") : "";
        if (mode === "js") {
            previewBgColor =
                (item.previewBgColor || singleJsTarget?.previewBgColor || "#0f172a").slice(0, 60);
        }
        statusNotice = null;
    }

    function buildJsPayload(customTitle?: string) {
        const target = activeJsOption;
        if (!target) return null;
        const resolvedTitle = (customTitle ?? title).trim().slice(0, 200);
        const resolvedBg = (
            mode === "js" ? previewBgColor : target.previewBgColor || "#0f172a"
        )
            .trim()
            .slice(0, 60) || "#0f172a";

        return {
            title: resolvedTitle,
            description: description.trim().slice(0, 1000),
            target_area: target.area,
            js_code: target.code.trim(),
            js_config: target.config || {},
            preview_bg_color: resolvedBg,
            tags: normalizedTags,
        };
    }

    function buildDesignPayload(relatedJsId?: string | null) {
        const payload: Record<string, any> = {
            title: title.trim(),
            description: description.trim().slice(0, 1000),
            category,
            tags: normalizedTags,
            lang: uiLang,
            skbe_version: "3.0",
            preset: sanitizedDesignInfo.preset,
        };
        if (relatedJsId) {
            payload.related_js_id = relatedJsId;
        }
        return payload;
    }

    function validateClientInputs(): string | null {
        const effectiveTitle = isTitleLocked
            ? String(selectedItem?.title || title).trim()
            : title.trim();

        if (effectiveTitle.length < 2 || effectiveTitle.length > 200) {
            return t("admin.theme.share_err_title_len", {
                default: "제목은 2자 이상 200자 이하로 입력해 주세요.",
            });
        }
        if (description.trim().length > 1000) {
            return t("admin.theme.share_err_desc_len", {
                default: "설명은 최대 1,000자까지 입력할 수 있습니다.",
            });
        }

        if (mode === "design") {
            if (!sanitizedDesignInfo.preset) {
                return t("admin.theme.share_err_preset_empty", {
                    default: "공유할 디자인 프리셋 데이터를 생성하지 못했습니다.",
                });
            }
            if (sanitizedDesignInfo.oversize) {
                return t("admin.theme.slot_share_size_warning", {
                    size: sanitizedDesignInfo.kbLabel,
                    default: `⚠️ 공유용 프리셋 파일 크기(${sanitizedDesignInfo.kbLabel}KB)가 디자인 플랫폼 권장 상한(64KB)을 초과합니다.`,
                });
            }
            if (activeTab === "create" && includeCustomJs && !partialJsResult) {
                if (!chosenDesignJsOption) {
                    return t("admin.theme.share_err_js_missing", {
                        default: "연결할 커스텀 JS 영역을 찾을 수 없습니다.",
                    });
                }
                const check = validateCustomJsForSharing(chosenDesignJsOption.code);
                if (!check.valid) return check.message || "커스텀 JS 검증 실패";
            }
        } else {
            const check = validateCustomJsForSharing(singleJsTarget?.code || "");
            if (!check.valid) return check.message || "커스텀 JS 검증 실패";
        }

        return null;
    }

    function applyErrorResponse(status: number, data: any) {
        const code = data?.code;
        if (code === "NOT_FOUND" || status === 404) {
            if (activeTab === "manage") {
                loadExistingItems();
            }
        }
        if (data?.partialJsResult?.id) {
            partialJsResult = {
                id: String(data.partialJsResult.id),
                url: String(data.partialJsResult.url || ""),
            };
        }
        statusNotice = {
            type: "error",
            status,
            code,
            forbiddenKeyword: data?.forbiddenKeyword,
            text:
                data?.message ||
                t("admin.theme.share_err_generic", {
                    default:
                        "디자인 플랫폼과의 통신 중 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
                }),
        };
    }

    async function handleCreateSubmit() {
        const clientErr = validateClientInputs();
        if (clientErr) {
            statusNotice = { type: "error", text: clientErr };
            return;
        }

        isSubmitting = true;
        statusNotice = null;
        try {
            let body: Record<string, any>;
            if (mode === "design") {
                if (includeCustomJs && partialJsResult?.id) {
                    body = {
                        mode: "design",
                        lang: uiLang,
                        designPayload: buildDesignPayload(partialJsResult.id),
                    };
                } else if (includeCustomJs && chosenDesignJsOption) {
                    const jsTitle = `${title.trim()} (${areaLabel(chosenDesignJsOption.area)} JS)`.slice(
                        0,
                        200
                    );
                    body = {
                        mode: "both",
                        lang: uiLang,
                        jsPayload: buildJsPayload(jsTitle),
                        designPayload: buildDesignPayload(),
                    };
                } else {
                    body = {
                        mode: "design",
                        lang: uiLang,
                        designPayload: buildDesignPayload(),
                    };
                }
            } else {
                body = {
                    mode: "js",
                    lang: uiLang,
                    jsPayload: buildJsPayload(),
                };
            }

            const res = await fetch("/api/share-to-designs", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.success) {
                applyErrorResponse(res.status, data);
                return;
            }

            const linkedJsUrl = data?.jsResult?.url || partialJsResult?.url || "";
            partialJsResult = null;
            statusNotice = {
                type: "success",
                code: data.code,
                url: data.url,
                secondaryUrl: linkedJsUrl || undefined,
                text:
                    data.message ||
                    t("admin.theme.share_success_create", {
                        default: "디자인 플랫폼에 성공적으로 공유되었습니다.",
                    }),
            };
        } catch {
            statusNotice = {
                type: "error",
                status: 502,
                text: t("admin.theme.share_err_generic", {
                    default:
                        "디자인 플랫폼과의 통신 중 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
                }),
            };
        } finally {
            isSubmitting = false;
        }
    }

    async function handleUpdateSubmit() {
        if (!selectedItem) {
            statusNotice = {
                type: "error",
                text: t("admin.theme.share_err_select_item", {
                    default: "수정할 기존 공유 글을 먼저 선택해 주세요.",
                }),
            };
            return;
        }

        const clientErr = validateClientInputs();
        if (clientErr) {
            statusNotice = { type: "error", text: clientErr };
            return;
        }

        isSubmitting = true;
        statusNotice = null;
        try {
            const payload =
                mode === "design"
                    ? {
                          ...buildDesignPayload(selectedItem.relatedJsId || undefined),
                          title: isTitleLocked ? selectedItem.title : title.trim(),
                      }
                    : {
                          ...buildJsPayload(isTitleLocked ? selectedItem.title : title.trim()),
                      };

            const res = await fetch("/api/share-to-designs", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    type: mode,
                    id: selectedItem.id,
                    lang: uiLang,
                    payload,
                }),
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.success) {
                applyErrorResponse(res.status, data);
                return;
            }

            manageItems = manageItems.map((it) =>
                it.id === selectedItem.id
                    ? {
                          ...it,
                          title: payload.title,
                          description: payload.description,
                          category: payload.category ?? it.category,
                          tags: payload.tags,
                          url: data.url || it.url,
                          updatedAt: new Date().toISOString(),
                      }
                    : it
            );

            statusNotice = {
                type: "success",
                code: data.code,
                url: data.url || selectedItem.url,
                text:
                    data.message ||
                    t("admin.theme.share_success_update", {
                        default: "선택한 공유 게시물이 업데이트되었습니다.",
                    }),
            };
        } catch {
            statusNotice = {
                type: "error",
                status: 502,
                text: t("admin.theme.share_err_generic", {
                    default:
                        "디자인 플랫폼과의 통신 중 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
                }),
            };
        } finally {
            isSubmitting = false;
        }
    }

    async function handleDeleteItem(item: ExistingShareItem) {
        const confirmed = confirm(
            t("admin.theme.share_delete_confirm", {
                title: item.title,
                default: `'${item.title}' 게시물을 디자인 플랫폼에서 삭제하시겠습니까?`,
            })
        );
        if (!confirmed) return;

        isDeleting = true;
        statusNotice = null;
        try {
            const res = await fetch(
                `/api/share-to-designs?type=${mode}&id=${encodeURIComponent(item.id)}&lang=${encodeURIComponent(uiLang)}`,
                { method: "DELETE" }
            );
            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.success) {
                applyErrorResponse(res.status, data);
                return;
            }

            manageItems = manageItems.filter((it) => it.id !== item.id);
            if (selectedItemId === item.id) {
                selectedItemId = "";
                title = "";
                description = "";
                tagsInput = "";
            }
            statusNotice = {
                type: "success",
                code: data.code,
                text:
                    data.message ||
                    t("admin.theme.share_success_delete", {
                        default: "공유 게시물이 삭제되었습니다.",
                    }),
            };
        } catch {
            statusNotice = {
                type: "error",
                status: 502,
                text: t("admin.theme.share_err_generic", {
                    default:
                        "디자인 플랫폼과의 통신 중 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
                }),
            };
        } finally {
            isDeleting = false;
        }
    }

    function handleBackdropClick() {
        if (isSubmitting || isDeleting) return;
        onClose();
    }

    function handleKeydown(e: KeyboardEvent) {
        if (open && e.key === "Escape" && !isSubmitting && !isDeleting) {
            onClose();
        }
    }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
    <div class="share-modal-overlay" onclick={handleBackdropClick} role="presentation">
        <div
            class="share-modal-dialog"
            onclick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
        >
            <div class="share-modal-header">
                <div class="share-modal-title-wrap">
                    {#if mode === "design"}
                        <Globe size={18} class="text-emerald-600 flex-shrink-0" />
                        <h3>
                            {t("admin.theme.share_modal_design_title", {
                                default: "디자인 플랫폼에 프리셋 공유",
                            })}
                        </h3>
                        {#if slotName}
                            <span class="share-slot-pill">{slotName}</span>
                        {/if}
                    {:else}
                        <Sparkles size={18} class="text-indigo-600 flex-shrink-0" />
                        <h3>
                            {t("admin.theme.share_modal_js_title", {
                                default: "디자인 플랫폼에 커스텀 JS 공유",
                            })}
                        </h3>
                        {#if singleJsTarget}
                            <span class="share-slot-pill">{areaLabel(singleJsTarget.area)}</span>
                        {/if}
                    {/if}
                </div>
                <button
                    type="button"
                    class="share-close-btn"
                    onclick={handleBackdropClick}
                    disabled={isSubmitting || isDeleting}
                    aria-label="Close"
                >
                    <X size={18} />
                </button>
            </div>

            <div class="share-modal-body">
                <!-- 통합 API Key 연동 안내 배너 -->
                <div class="share-hub-banner">
                    <KeyRound size={16} class="text-blue-600 flex-shrink-0 mt-0.5" />
                    <div class="text-xs leading-relaxed text-slate-700">
                        <strong class="block text-slate-900 mb-0.5">
                            {t("admin.theme.share_hub_banner_title", {
                                default: "통합 API Key 연동 안내",
                            })}
                        </strong>
                        <span>
                            {t("admin.theme.share_hub_banner_desc1", {
                                default:
                                    "Blog Hub (hub.sveltekitblog.com)에서 발급받은 통합 API Key 1개로 별도 로그인 없이 디자인·커스텀 JS 공유를 모두 이용할 수 있습니다.",
                            })}
                        </span>
                        <br />
                        <span class="text-[11px] text-slate-500">
                            {t("admin.theme.share_hub_banner_desc2", {
                                default:
                                    "일일 공유 한도를 높이거나 웹에서 직접 관리·댓글을 작성하려면 디자인 플랫폼(designs.sveltekitblog.com)에 소셜 로그인 후 API Key를 연동해 주세요. (선택 사항)",
                            })}
                        </span>
                    </div>
                </div>

                <!-- 2탭 네비게이션 -->
                <div class="share-tabs">
                    <button
                        type="button"
                        class="share-tab-btn"
                        class:active={activeTab === "create"}
                        onclick={() => switchTab("create")}
                    >
                        <Sparkles size={14} />
                        {t("admin.theme.share_tab_create", { default: "✨ 새로 공유" })}
                    </button>
                    <button
                        type="button"
                        class="share-tab-btn"
                        class:active={activeTab === "manage"}
                        onclick={() => switchTab("manage")}
                    >
                        <RefreshCw size={14} />
                        {t("admin.theme.share_tab_manage", { default: "🔄 기존 공유 글 수정 / 삭제" })}
                    </button>
                </div>

                <!-- 결과 / 에러 알림 배너 -->
                {#if statusNotice}
                    <div
                        class="share-notice {statusNotice.type === 'success'
                            ? 'share-notice-success'
                            : 'share-notice-error'}"
                    >
                        <div class="flex items-start gap-2">
                            {#if statusNotice.type === "success"}
                                <CheckCircle2 size={16} class="flex-shrink-0 mt-0.5" />
                            {:else}
                                <AlertTriangle size={16} class="flex-shrink-0 mt-0.5" />
                            {/if}
                            <div class="flex-1 text-xs leading-relaxed">
                                <p class="font-semibold m-0">{statusNotice.text}</p>
                                {#if statusNotice.forbiddenKeyword}
                                    <p class="mt-1 mb-0 text-[11px]">
                                        {t("admin.theme.share_forbidden_keyword", {
                                            keyword: statusNotice.forbiddenKeyword,
                                            default: `감지된 제한 구문: ${statusNotice.forbiddenKeyword}`,
                                        })}
                                    </p>
                                {/if}
                                <div class="flex flex-wrap gap-2 mt-2">
                                    {#if statusNotice.url}
                                        <a
                                            href={statusNotice.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            class="share-inline-link share-link-primary"
                                        >
                                            <span>
                                                {t("admin.theme.share_view_post_btn", {
                                                    default: "공유된 페이지 보러 가기",
                                                })}
                                            </span>
                                            <ExternalLink size={12} />
                                        </a>
                                    {/if}
                                    {#if statusNotice.secondaryUrl}
                                        <a
                                            href={statusNotice.secondaryUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            class="share-inline-link share-link-secondary"
                                        >
                                            <span>
                                                {t("admin.theme.share_view_js_btn", {
                                                    default: "연결된 커스텀 JS 보기",
                                                })}
                                            </span>
                                            <ExternalLink size={12} />
                                        </a>
                                    {/if}
                                    {#if statusNotice.status === 401 || statusNotice.code === "UNAUTHORIZED"}
                                        <a
                                            href="https://hub.sveltekitblog.com"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            class="share-inline-link share-link-warn"
                                        >
                                            <span>
                                                {t("admin.theme.share_get_hub_key_btn", {
                                                    default: "Blog Hub에서 키 발급받기",
                                                })}
                                            </span>
                                            <ExternalLink size={12} />
                                        </a>
                                    {/if}
                                    {#if statusNotice.code === "RATE_LIMITED" || statusNotice.code === "SITE_SUSPENDED"}
                                        <a
                                            href="https://designs.sveltekitblog.com"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            class="share-inline-link share-link-secondary"
                                        >
                                            <span>
                                                {t("admin.theme.share_open_designs_btn", {
                                                    default: "디자인 플랫폼에서 소셜 연동하기",
                                                })}
                                            </span>
                                            <ExternalLink size={12} />
                                        </a>
                                    {/if}
                                </div>
                            </div>
                        </div>
                    </div>
                {/if}

                <!-- 기존 글 수정/삭제 목록 -->
                {#if activeTab === "manage"}
                    <div class="share-manage-box">
                        <div class="flex items-center justify-between mb-2">
                            <span class="text-xs font-bold text-slate-700">
                                {t("admin.theme.share_existing_list_title", {
                                    default: "내 사이트가 공유한 목록",
                                })}
                            </span>
                            <button
                                type="button"
                                class="share-refresh-btn"
                                onclick={loadExistingItems}
                                disabled={isLoadingList || isDeleting}
                            >
                                <RefreshCw size={12} class={isLoadingList ? "animate-spin" : ""} />
                                {t("admin.common.refresh", { default: "새로고침" })}
                            </button>
                        </div>

                        {#if isLoadingList}
                            <div class="text-xs text-slate-500 py-4 text-center">
                                {t("admin.theme.share_loading_list", {
                                    default: "공유 목록을 불러오는 중입니다...",
                                })}
                            </div>
                        {:else if manageItems.length === 0}
                            <div class="text-xs text-slate-500 py-4 text-center">
                                {t("admin.theme.share_empty_list", {
                                    default: "아직 공유된 게시물이 없습니다.",
                                })}
                            </div>
                        {:else}
                            <div class="share-item-list">
                                {#each manageItems as item (item.id)}
                                    <div
                                        class="share-item-row"
                                        class:selected={selectedItemId === item.id}
                                    >
                                        <button
                                            type="button"
                                            class="share-item-select"
                                            onclick={() => selectManageItem(item)}
                                        >
                                            <div class="flex items-center gap-1.5 flex-wrap">
                                                <span class="font-semibold text-xs text-slate-800">
                                                    {item.title}
                                                </span>
                                                {#if Number(item.likeCount || 0) > 0}
                                                    <span class="share-like-badge">
                                                        ♥ {item.likeCount}
                                                    </span>
                                                {/if}
                                            </div>
                                            <div class="text-[11px] text-slate-500 mt-0.5 flex gap-2 flex-wrap">
                                                {#if item.category}
                                                    <span>{item.category}</span>
                                                {/if}
                                                {#if item.targetArea}
                                                    <span>{item.targetArea}</span>
                                                {/if}
                                                <span>↓ {item.downloadCount || 0}</span>
                                                <span>👁 {item.viewCount || 0}</span>
                                            </div>
                                        </button>
                                        <div class="flex items-center gap-1 flex-shrink-0">
                                            {#if item.url}
                                                <a
                                                    href={item.url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    class="share-icon-action"
                                                    title={t("admin.theme.share_view_post_btn", {
                                                        default: "공유된 페이지 보러 가기",
                                                    })}
                                                >
                                                    <ExternalLink size={14} />
                                                </a>
                                            {/if}
                                            <button
                                                type="button"
                                                class="share-icon-action danger"
                                                onclick={() => handleDeleteItem(item)}
                                                disabled={isDeleting || isSubmitting}
                                                title={t("admin.common.delete", { default: "삭제" })}
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    </div>
                                {/each}
                            </div>
                        {/if}
                    </div>
                {/if}

                <!-- 입력 폼 (신규 탭 또는 수정 탭에서 대상 선택 시) -->
                {#if activeTab === "create" || selectedItem}
                    <div class="share-form">
                        <div class="share-field">
                            <label class="share-label" for="share-title-input">
                                {t("admin.theme.share_field_title", { default: "제목 (필수, 2~200자)" })}
                                {#if isTitleLocked}
                                    <span class="share-lock-pill">
                                        <Lock size={11} />
                                        {t("admin.theme.share_title_locked_badge", {
                                            default: "추천 1회 이상 · 제목 고정",
                                        })}
                                    </span>
                                {/if}
                            </label>
                            <input
                                id="share-title-input"
                                type="text"
                                class="share-input"
                                bind:value={title}
                                maxlength={200}
                                readonly={isTitleLocked}
                                placeholder={t("admin.theme.share_title_placeholder", {
                                    default: "예: 다크 글래스모피즘 2단 기술 블로그 테마",
                                })}
                            />
                            {#if isTitleLocked}
                                <p class="share-hint text-amber-700">
                                    {t("admin.theme.share_title_locked_hint", {
                                        default:
                                            "추천을 1개 이상 받은 게시물은 어뷰징 방지를 위해 제목을 변경할 수 없습니다.",
                                    })}
                                </p>
                            {/if}
                        </div>

                        <div class="share-field">
                            <label class="share-label" for="share-desc-input">
                                {t("admin.theme.share_field_desc", { default: "설명 (선택, 최대 1,000자)" })}
                            </label>
                            <textarea
                                id="share-desc-input"
                                class="share-textarea"
                                rows={3}
                                bind:value={description}
                                maxlength={1000}
                                placeholder={t("admin.theme.share_desc_placeholder", {
                                    default: "외부 URL이나 홍보 문구 없이 디자인 특징을 간단히 소개해 주세요.",
                                })}
                            ></textarea>
                        </div>

                        {#if mode === "design"}
                            <div class="share-field-row">
                                <div class="share-field">
                                    <label class="share-label" for="share-cat-select">
                                        {t("admin.theme.share_field_category", { default: "카테고리 (필수)" })}
                                    </label>
                                    <select id="share-cat-select" class="share-select" bind:value={category}>
                                        {#each DESIGN_SHARE_CATEGORIES as cat}
                                            <option value={cat}>{categoryLabel(cat)}</option>
                                        {/each}
                                    </select>
                                </div>
                                <div class="share-field">
                                    <label class="share-label" for="share-tags-input">
                                        {t("admin.theme.share_field_tags", {
                                            default: "태그 (쉼표 구분, 최대 8개)",
                                        })}
                                        <span class="text-slate-400 font-normal">
                                            ({normalizedTags.length}/8)
                                        </span>
                                    </label>
                                    <input
                                        id="share-tags-input"
                                        type="text"
                                        class="share-input"
                                        bind:value={tagsInput}
                                        placeholder="dark, minimal, 2-column"
                                    />
                                </div>
                            </div>

                            <!-- 프리셋 정제 및 크기 정보 -->
                            <div class="share-meta-box">
                                <div class="flex items-center justify-between text-xs">
                                    <span class="font-semibold text-slate-700">
                                        {t("admin.theme.share_preset_size_label", {
                                            default: "정제된 프리셋 용량",
                                        })}
                                    </span>
                                    <span
                                        class="font-mono font-bold {sanitizedDesignInfo.oversize
                                            ? 'text-red-600'
                                            : 'text-emerald-700'}"
                                    >
                                        {sanitizedDesignInfo.kbLabel} KB / 64.0 KB
                                    </span>
                                </div>
                                {#if sanitizedDesignInfo.stripped.hasJsBg || sanitizedDesignInfo.stripped.hasHtmlWidget || sanitizedDesignInfo.stripped.hasExternalImage}
                                    <p class="text-[11px] text-slate-500 mt-1 mb-0 leading-snug">
                                        {t("admin.theme.share_sanitized_note", {
                                            default:
                                                "※ 공유 시 개인 정보 보호를 위해 HTML 위젯·외부 배경 이미지·인라인 JS 코드는 프리셋 본문에서 자동 제거됩니다.",
                                        })}
                                    </p>
                                {/if}
                            </div>

                            <!-- 디자인 + 커스텀 JS 동시 공유 옵션 (신규 탭 & JS 존재 시만) -->
                            {#if activeTab === "create" && availableJsAreas.length > 0}
                                <div class="share-js-attach-box">
                                    <label class="flex items-start gap-2 cursor-pointer select-none">
                                        <input
                                            type="checkbox"
                                            class="mt-0.5 rounded border-slate-300"
                                            bind:checked={includeCustomJs}
                                        />
                                        <span class="text-xs leading-snug text-slate-700">
                                            <strong class="block text-slate-900">
                                                {t("admin.theme.share_include_js_label", {
                                                    default: "배경 커스텀 JS도 함께 공유 및 연결",
                                                })}
                                            </strong>
                                            <span class="text-[11px] text-slate-500">
                                                {t("admin.theme.share_include_js_hint", {
                                                    default:
                                                        "먼저 커스텀 JS 게시물을 생성한 뒤 이 디자인에 자동 연결합니다. (대표 1개 영역 연결 가능)",
                                                })}
                                            </span>
                                        </span>
                                    </label>

                                    {#if includeCustomJs}
                                        {#if availableJsAreas.length > 1}
                                            <div class="mt-2.5 pl-6 flex flex-wrap gap-2">
                                                {#each availableJsAreas as opt (opt.area)}
                                                    <label class="share-radio-chip">
                                                        <input
                                                            type="radio"
                                                            name="share_js_area"
                                                            value={opt.area}
                                                            bind:group={selectedJsArea}
                                                        />
                                                        <span>{areaLabel(opt.area)}</span>
                                                    </label>
                                                {/each}
                                            </div>
                                        {/if}

                                        {#if !activeJsValidation.valid}
                                            <p class="text-[11px] text-red-600 mt-2 mb-0 pl-6">
                                                ⚠️ {activeJsValidation.message}
                                            </p>
                                        {/if}

                                        {#if partialJsResult}
                                            <div class="mt-2 ml-6 p-2 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-800 flex items-center justify-between gap-2">
                                                <span>
                                                    {t("admin.theme.share_partial_js_notice", {
                                                        default:
                                                            "커스텀 JS는 이미 업로드되었습니다. 재시도 시 디자인만 이어서 등록합니다.",
                                                    })}
                                                </span>
                                                <button
                                                    type="button"
                                                    class="underline text-amber-900 flex-shrink-0"
                                                    onclick={() => { partialJsResult = null; }}
                                                >
                                                    {t("admin.common.reset", { default: "초기화" })}
                                                </button>
                                            </div>
                                        {/if}
                                    {/if}
                                </div>
                            {/if}
                        {:else}
                            <!-- 커스텀 JS 단독 공유 필드 -->
                            <div class="share-field-row">
                                <div class="share-field">
                                    <label class="share-label" for="share-tags-js-input">
                                        {t("admin.theme.share_field_tags", {
                                            default: "태그 (쉼표 구분, 최대 8개)",
                                        })}
                                        <span class="text-slate-400 font-normal">
                                            ({normalizedTags.length}/8)
                                        </span>
                                    </label>
                                    <input
                                        id="share-tags-js-input"
                                        type="text"
                                        class="share-input"
                                        bind:value={tagsInput}
                                        placeholder="canvas, wave, neon"
                                    />
                                </div>
                                <div class="share-field">
                                    <label class="share-label" for="share-bgcolor-input">
                                        {t("admin.theme.share_field_preview_bg", {
                                            default: "미리보기 배경색",
                                        })}
                                    </label>
                                    <input
                                        id="share-bgcolor-input"
                                        type="text"
                                        class="share-input font-mono"
                                        bind:value={previewBgColor}
                                        maxlength={60}
                                        placeholder="#0f172a"
                                    />
                                </div>
                            </div>

                            <div class="share-meta-box">
                                <div class="flex items-center justify-between text-xs">
                                    <span class="font-semibold text-slate-700">
                                        {t("admin.theme.share_js_validation_label", {
                                            default: "Canvas 2D 샌드박스 검증",
                                        })}
                                    </span>
                                    {#if activeJsValidation.valid}
                                        <span class="text-emerald-700 font-semibold">
                                            ✓ {t("admin.theme.share_js_valid_ok", { default: "전송 가능" })}
                                        </span>
                                    {:else}
                                        <span class="text-red-600 font-semibold">
                                            ✕ {t("admin.theme.share_js_valid_fail", { default: "확인 필요" })}
                                        </span>
                                    {/if}
                                </div>
                                {#if !activeJsValidation.valid}
                                    <p class="text-[11px] text-red-600 mt-1 mb-0">
                                        {activeJsValidation.message}
                                    </p>
                                {/if}
                            </div>
                        {/if}
                    </div>
                {/if}
            </div>

            <div class="share-modal-footer">
                <button
                    type="button"
                    class="share-btn-cancel"
                    onclick={handleBackdropClick}
                    disabled={isSubmitting || isDeleting}
                >
                    {t("admin.common.close", { default: "닫기" })}
                </button>
                {#if activeTab === "create"}
                    <button
                        type="button"
                        class="share-btn-submit"
                        onclick={handleCreateSubmit}
                        disabled={isSubmitting || !activeJsValidation.valid || (mode === "design" && sanitizedDesignInfo.oversize)}
                    >
                        <Send size={14} />
                        <span>
                            {isSubmitting
                                ? t("admin.theme.share_submitting", { default: "공유 중..." })
                                : t("admin.theme.share_submit_new", { default: "디자인 플랫폼에 공유" })}
                        </span>
                    </button>
                {:else if selectedItem}
                    <button
                        type="button"
                        class="share-btn-submit"
                        onclick={handleUpdateSubmit}
                        disabled={isSubmitting || isDeleting || !activeJsValidation.valid || (mode === "design" && sanitizedDesignInfo.oversize)}
                    >
                        <RefreshCw size={14} class={isSubmitting ? "animate-spin" : ""} />
                        <span>
                            {isSubmitting
                                ? t("admin.theme.share_updating", { default: "업데이트 중..." })
                                : t("admin.theme.share_submit_update", { default: "선택한 글 업데이트" })}
                        </span>
                    </button>
                {/if}
            </div>
        </div>
    </div>
{/if}

<style>
    .share-modal-overlay {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.55);
        backdrop-filter: blur(2px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 1rem;
        z-index: 1000;
    }

    .share-modal-dialog {
        width: 100%;
        max-width: 640px;
        max-height: 90vh;
        background: #ffffff;
        border-radius: 14px;
        border: 1px solid #e2e8f0;
        box-shadow: 0 24px 48px -12px rgba(15, 23, 42, 0.25);
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }

    .share-modal-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0.9rem 1.25rem;
        border-bottom: 1px solid #e2e8f0;
        background: #f8fafc;
    }

    .share-modal-title-wrap {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        min-width: 0;
        flex-wrap: wrap;
    }

    .share-modal-title-wrap h3 {
        margin: 0;
        font-size: 1rem;
        font-weight: 700;
        color: #0f172a;
    }

    .share-slot-pill {
        font-size: 0.72rem;
        font-weight: 600;
        padding: 0.15rem 0.5rem;
        border-radius: 999px;
        background: #e2e8f0;
        color: #334155;
    }

    .share-close-btn {
        background: transparent;
        border: none;
        color: #64748b;
        cursor: pointer;
        padding: 0.25rem;
        border-radius: 6px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
    }

    .share-close-btn:hover {
        background: #e2e8f0;
        color: #0f172a;
    }

    .share-modal-body {
        padding: 1rem 1.25rem;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 0.85rem;
    }

    .share-hub-banner {
        display: flex;
        align-items: flex-start;
        gap: 0.6rem;
        padding: 0.75rem 0.9rem;
        border-radius: 10px;
        background: #eff6ff;
        border: 1px solid #bfdbfe;
    }

    .share-tabs {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.4rem;
        padding: 0.25rem;
        background: #f1f5f9;
        border-radius: 10px;
    }

    .share-tab-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 0.35rem;
        padding: 0.5rem 0.75rem;
        border-radius: 8px;
        border: none;
        background: transparent;
        color: #475569;
        font-size: 0.8rem;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.15s ease;
    }

    .share-tab-btn.active {
        background: #ffffff;
        color: #0f172a;
        box-shadow: 0 1px 3px rgba(15, 23, 42, 0.1);
    }

    .share-notice {
        padding: 0.75rem 0.9rem;
        border-radius: 10px;
        border: 1px solid transparent;
    }

    .share-notice-success {
        background: #ecfdf5;
        border-color: #a7f3d0;
        color: #065f46;
    }

    .share-notice-error {
        background: #fef2f2;
        border-color: #fecaca;
        color: #991b1b;
    }

    .share-inline-link {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        padding: 0.3rem 0.65rem;
        border-radius: 6px;
        font-size: 0.75rem;
        font-weight: 600;
        text-decoration: none;
    }

    .share-link-primary {
        background: #059669;
        color: #ffffff;
    }

    .share-link-secondary {
        background: #3b82f6;
        color: #ffffff;
    }

    .share-link-warn {
        background: #d97706;
        color: #ffffff;
    }

    .share-manage-box {
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        padding: 0.75rem;
        background: #f8fafc;
    }

    .share-refresh-btn {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        font-size: 0.75rem;
        font-weight: 600;
        color: #475569;
        background: #ffffff;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        padding: 0.25rem 0.55rem;
        cursor: pointer;
    }

    .share-item-list {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
        max-height: 180px;
        overflow-y: auto;
    }

    .share-item-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        padding: 0.45rem 0.6rem;
        border-radius: 8px;
        background: #ffffff;
        border: 1px solid #e2e8f0;
    }

    .share-item-row.selected {
        border-color: #3b82f6;
        background: #eff6ff;
    }

    .share-item-select {
        flex: 1;
        text-align: left;
        background: transparent;
        border: none;
        padding: 0;
        cursor: pointer;
        min-width: 0;
    }

    .share-like-badge {
        font-size: 0.68rem;
        font-weight: 700;
        padding: 0.05rem 0.4rem;
        border-radius: 999px;
        background: #ffe4e6;
        color: #be123c;
    }

    .share-icon-action {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        border-radius: 6px;
        border: 1px solid #e2e8f0;
        background: #ffffff;
        color: #475569;
        cursor: pointer;
        text-decoration: none;
    }

    .share-icon-action.danger:hover {
        background: #fee2e2;
        border-color: #fca5a5;
        color: #b91c1c;
    }

    .share-form {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .share-field {
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
    }

    .share-field-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.75rem;
    }

    .share-label {
        font-size: 0.78rem;
        font-weight: 700;
        color: #334155;
        display: flex;
        align-items: center;
        gap: 0.4rem;
        flex-wrap: wrap;
    }

    .share-lock-pill {
        display: inline-flex;
        align-items: center;
        gap: 0.2rem;
        font-size: 0.68rem;
        padding: 0.1rem 0.45rem;
        border-radius: 999px;
        background: #fef3c7;
        color: #92400e;
    }

    .share-input,
    .share-select,
    .share-textarea {
        width: 100%;
        padding: 0.5rem 0.7rem;
        font-size: 0.85rem;
        border-radius: 8px;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #0f172a;
        box-sizing: border-box;
    }

    .share-input[readonly] {
        background: #f1f5f9;
        color: #64748b;
        cursor: not-allowed;
    }

    .share-hint {
        margin: 0;
        font-size: 0.72rem;
    }

    .share-meta-box,
    .share-js-attach-box {
        padding: 0.7rem 0.85rem;
        border-radius: 10px;
        border: 1px solid #e2e8f0;
        background: #f8fafc;
    }

    .share-radio-chip {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 0.75rem;
        font-weight: 600;
        padding: 0.3rem 0.6rem;
        border-radius: 999px;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #334155;
        cursor: pointer;
    }

    .share-modal-footer {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 0.5rem;
        padding: 0.85rem 1.25rem;
        border-top: 1px solid #e2e8f0;
        background: #f8fafc;
    }

    .share-btn-cancel {
        padding: 0.5rem 1rem;
        border-radius: 8px;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #475569;
        font-size: 0.85rem;
        font-weight: 600;
        cursor: pointer;
    }

    .share-btn-submit {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.5rem 1.15rem;
        border-radius: 8px;
        border: none;
        background: #059669;
        color: #ffffff;
        font-size: 0.85rem;
        font-weight: 600;
        cursor: pointer;
    }

    .share-btn-submit:disabled,
    .share-btn-cancel:disabled {
        opacity: 0.55;
        cursor: not-allowed;
    }

    @media (max-width: 600px) {
        .share-field-row {
            grid-template-columns: 1fr;
        }
    }
</style>
