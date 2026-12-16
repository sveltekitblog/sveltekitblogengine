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
    import { onMount } from "svelte";
    import type { PageData } from "./$types";
    import {
        FolderOpen,
        Image,
        Film,
        Link,
        Trash2,
        RefreshCw,
        ChevronRight,
        Home,
        Info,
        ExternalLink,
        Edit2,
        AlertTriangle,
        Download,
        Upload,
        X,
        Settings,
        Save,
        CheckCircle,
        FileText,
    } from "lucide-svelte";
    import { backupImages, restoreImages, migratePostImageUrls } from "$lib/utils/backup";
    import { t } from "$lib/i18n.svelte";

    let { data } = $props<{ data: PageData }>();

    // Tab state
    let activeTab = $state<"r2" | "linked" | "orphans" | "danger" | "settings">("r2");

    // ── Linked Media (Lazy Load) State ────────────────────────────
    type LinkedMediaItem = {
        postId: string;
        postTitle: string;
        postSlug: string;
        type: 'image' | 'video' | 'iframe' | 'file';
        url: string;
        isInternal: boolean;
    };
    let linkedMedia = $state<LinkedMediaItem[]>([]);
    let linkedMediaLoading = $state(false);
    let linkedMediaLoaded = $state(false);
    let linkedMediaError = $state("");

    async function loadLinkedMedia(force = false) {
        if (linkedMediaLoading || (linkedMediaLoaded && !force)) return;
        linkedMediaLoading = true;
        linkedMediaError = "";
        try {
            const res = await fetch("/api/media/linked");
            const json = await res.json();
            if (!res.ok) {
                throw new Error(json.error || "Failed to load linked media");
            }
            linkedMedia = Array.isArray(json.linkedMedia) ? json.linkedMedia : [];
            linkedMediaLoaded = true;
        } catch (e: any) {
            linkedMediaError = e?.message || t('admin.media.linked.load_fail', { default: '링크된 미디어를 불러오지 못했습니다.' });
        } finally {
            linkedMediaLoading = false;
        }
    }

    // ── Orphan Media Scan / Cleanup State ─────────────────────────
    interface OrphanMediaItem {
        key: string;
        slug: string;
        variant: string;
        postExists?: boolean;
        size: number;
        uploaded: string;
        url: string;
        previewUrl: string;
    }
    let orphanScanning = $state(false);
    let orphanDeleting = $state(false);
    let orphanScannedOnce = $state(false);
    let orphanError = $state("");
    let orphanItems = $state<OrphanMediaItem[]>([]);
    let orphanStats = $state<{
        totalScanned: number;
        referencedCount: number;
        orphanCount: number;
        storageType: string;
        truncated: boolean;
    } | null>(null);
    let selectedOrphanKeys = $state<Set<string>>(new Set());

    // ── Storage Settings ──────────────────────────────────────────
    let storageSettings = $state<Record<string, string>>({});
    let settingsLoading = $state(false);
    let settingsSaving = $state(false);
    let settingsSaved = $state(false);

    async function loadStorageSettings() {
        settingsLoading = true;
        try {
            const res = await fetch("/api/storage-settings");
            if (res.ok) {
                const json = await res.json();
                storageSettings = json.settings || { storage_type: "r2" };
                if (storageSettings.imagekit_proxy_mode === undefined) {
                    storageSettings.imagekit_proxy_mode = "false";
                }
                if (storageSettings.r2_proxy_mode === undefined) {
                    storageSettings.r2_proxy_mode = "true";
                }
                if (storageSettings.supabase_proxy_mode === undefined) {
                    storageSettings.supabase_proxy_mode = "true";
                }
            }
        } catch (e) {
            console.error("Failed to load storage settings", e);
        } finally {
            settingsLoading = false;
        }
    }

    async function saveStorageSettings() {
        settingsSaving = true;
        settingsSaved = false;
        try {
            const res = await fetch("/api/storage-settings", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(storageSettings),
            });
            if (res.ok) {
                settingsSaved = true;
                setTimeout(() => (settingsSaved = false), 3000);
                // Reload media list with new storage type
                loadR2Contents("");
            } else {
                const err = await res.json();
                alert(t('admin.media.msg.save_fail') + err.error);
            }
        } catch (e: any) {
            alert(t('admin.media.msg.save_fail') + e.message);
        } finally {
            settingsSaving = false;
        }
    }

    // R2 Browser state
    let currentPath = $state("");
    let r2Objects = $state<any[]>([]);
    let r2Folders = $state<string[]>([]);
    let loading = $state(false);
    let selectedKeys = $state<Set<string>>(new Set());
    let storageListDisabled = $state(false); // true when storage type doesn't support listing (e.g. KV)
    let storageListDisabledReason = $state("");

    // Danger Zone state
    let purgeConfirmText = $state("");
    let purging = $state(false);

    // Backup/Restore State
    let showBackupModal = $state(false);
    let imageFileInput = $state<HTMLInputElement>();
    let mediaFileName = $state("");
    let isProcessingMedia = $state(false);
    let mediaProgress = $state(0);
    let mediaStatus = $state("");
    let purgeFirst = $state(false);
    let migrateUrls = $state(true);
    let isMigratingUrls = $state(false);

    $effect(() => {
        if (!showBackupModal) {
            mediaFileName = "";
            if (imageFileInput) imageFileInput.value = "";
        }
    });

    // Image Backup Handler
    async function handleImageBackup() {
        isProcessingMedia = true;
        mediaProgress = 0;
        mediaStatus = t('admin.media.modal.status_ready');

        try {
            await backupImages((percent, message) => {
                mediaProgress = percent;
                mediaStatus = message;
            });
            alert(t('admin.media.modal.success_backup'));
            showBackupModal = false;
        } catch (e: any) {
            console.error(e);
            mediaStatus = t('admin.media.modal.error_prefix') + e.message;
            alert(t('admin.media.msg.save_fail') + e.message);
        } finally {
            isProcessingMedia = false;
        }
    }

    onMount(() => {
        loadStorageSettings();
    });

    // Image Restore Handler
    async function handleImageRestore() {
        const file = imageFileInput?.files?.[0];
        if (!file) {
            alert(t('admin.media.modal.no_file'));
            return;
        }

        if (purgeFirst) {
            if (
                !confirm(t('admin.media.modal.restore_confirm'))
            )
                return;
        }

        isProcessingMedia = true;
        mediaProgress = 0;
        mediaStatus = t('admin.media.modal.status_ready');

        try {
            const result = await restoreImages(
                file,
                (percent, message) => {
                    mediaProgress = percent;
                    mediaStatus = message;
                },
                purgeFirst,
                migrateUrls,
            );

            let alertMsg = t('admin.media.modal.success_restore');
            if (result.updatedPosts && result.updatedPosts > 0) {
                alertMsg += '\n\n' + t('admin.media.tools.sync_urls_success', {
                    posts: String(result.updatedPosts),
                    images: String(result.replacedImages || 0)
                });
            }
            alert(alertMsg);

            if (imageFileInput) imageFileInput.value = "";
            mediaFileName = "";
            showBackupModal = false;
            loadR2Contents("");
        } catch (e: any) {
            console.error(e);
            mediaStatus = t('admin.media.modal.error_prefix') + e.message;
            alert(t('admin.media.msg.delete_fail') + e.message);
        } finally {
            isProcessingMedia = false;
        }
    }

    // Standalone Post Image URL Migration Handler
    async function handleMigrateUrls() {
        if (!confirm(t('admin.media.tools.sync_urls_confirm'))) return;
        isMigratingUrls = true;
        try {
            const res = await migratePostImageUrls();
            if (res.updatedPosts > 0) {
                alert(t('admin.media.tools.sync_urls_success', {
                    posts: String(res.updatedPosts),
                    images: String(res.replacedImages)
                }));
            } else {
                alert(t('admin.media.tools.sync_urls_none'));
            }
        } catch (e: any) {
            alert(t('admin.media.msg.save_fail') + e.message);
        } finally {
            isMigratingUrls = false;
        }
    }

    // Load storage contents
    async function loadR2Contents(prefix: string = "") {
        loading = true;
        try {
            const res = await fetch(
                `/api/media?prefix=${encodeURIComponent(prefix)}`,
            );
            const data = await res.json();
            if (res.ok) {
                if (data.disabled) {
                    // Storage type does not support listing (e.g. KV)
                    // Showing files would cause excessive Cloudflare Workers API calls
                    storageListDisabled = true;
                    storageListDisabledReason =
                        data.disabledReason || "listing_unsupported";
                    r2Objects = [];
                    r2Folders = [];
                } else {
                    storageListDisabled = false;
                    r2Objects = data.objects || [];
                    r2Folders = data.folders || [];
                }
            } else {
                alert(t('admin.media.msg.load_fail') + data.error);
            }
        } catch (e: any) {
            alert(t('admin.media.msg.load_fail') + e.message);
        } finally {
            loading = false;
        }
    }
    // ... (rest of existing functions) ...

    // Navigate to folder
    function navigateToFolder(folder: string) {
        currentPath = folder;
        selectedKeys.clear();
        loadR2Contents(folder);
    }

    // Navigate up
    function navigateUp() {
        const parts = currentPath.split("/").filter(Boolean);
        parts.pop();
        currentPath = parts.length > 0 ? parts.join("/") + "/" : "";
        selectedKeys.clear();
        loadR2Contents(currentPath);
    }

    // Toggle selection
    function toggleSelect(key: string) {
        if (selectedKeys.has(key)) {
            selectedKeys.delete(key);
        } else {
            selectedKeys.add(key);
        }
        selectedKeys = new Set(selectedKeys); // trigger reactivity
    }

    // Delete selected
    async function deleteSelected() {
        if (selectedKeys.size === 0) return;
        if (!confirm(t('admin.media.msg.delete_confirm', { count: selectedKeys.size.toString() }))) return;

        try {
            const res = await fetch("/api/media", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ keys: Array.from(selectedKeys) }),
            });
            if (res.ok) {
                alert(t('admin.media.msg.delete_success'));
                selectedKeys.clear();
                loadR2Contents(currentPath);
            } else {
                const data = await res.json();
                alert(t('admin.media.msg.delete_fail') + data.error);
            }
        } catch (e: any) {
            alert(t('admin.media.msg.delete_fail') + e.message);
        }
    }

    // Purge all media
    async function handlePurge() {
        if (purgeConfirmText !== "PURGE ALL MEDIA") return;
        if (
            !confirm(t('admin.media.danger.confirm_alert'))
        )
            return;

        purging = true;
        try {
            const res = await fetch("/api/media/purge", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "purge",
                    confirmText: purgeConfirmText,
                }),
            });

            const result = await res.json();

            if (res.ok) {
                alert(t('admin.media.danger.success_alert', { count: result.deletedCount.toString() }));
                purgeConfirmText = "";
                activeTab = "r2";
                loadR2Contents("");
            } else {
                alert(t('admin.media.msg.delete_fail') + result.error);
            }
        } catch (e: any) {
            alert(t('admin.media.msg.delete_fail') + e.message);
        } finally {
            purging = false;
        }
    }

    async function scanOrphanMedia() {
        orphanScanning = true;
        orphanError = "";
        try {
            const res = await fetch("/api/media/orphans");
            const json = await res.json();
            if (!res.ok) {
                throw new Error(json.details || json.error || "Scan failed");
            }
            orphanItems = Array.isArray(json.orphans) ? json.orphans : [];
            orphanStats = {
                totalScanned: Number(json.totalScanned) || 0,
                referencedCount: Number(json.referencedCount) || 0,
                orphanCount: Number(json.orphanCount) || 0,
                storageType: String(json.storageType || "kv"),
                truncated: Boolean(json.truncated),
            };
            selectedOrphanKeys = new Set(orphanItems.map((item) => item.key));
            orphanScannedOnce = true;
        } catch (e: any) {
            orphanError = (t('admin.media.orphans.scan_fail', { default: '고아 파일 스캔 실패: ' }) || '') + e.message;
        } finally {
            orphanScanning = false;
        }
    }

    function toggleOrphanSelect(key: string) {
        const next = new Set(selectedOrphanKeys);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        selectedOrphanKeys = next;
    }

    function toggleSelectAllOrphans() {
        if (orphanItems.length === 0) return;
        if (selectedOrphanKeys.size === orphanItems.length) {
            selectedOrphanKeys = new Set();
        } else {
            selectedOrphanKeys = new Set(orphanItems.map((item) => item.key));
        }
    }

    async function deleteSelectedOrphans() {
        if (selectedOrphanKeys.size === 0 || orphanDeleting) return;
        const selectedActiveItems = orphanItems.filter(
            (item) => selectedOrphanKeys.has(item.key) && item.postExists,
        );
        let msg = t('admin.media.orphans.confirm_delete', {
            count: String(selectedOrphanKeys.size),
            default: `선택한 ${selectedOrphanKeys.size}개의 미사용(고아) 파일을 스토리지에서 영구 삭제하시겠습니까?\n(삭제 직전 DB 참조 여부를 한 번 더 재검증합니다.)`,
        });
        if (selectedActiveItems.length > 0) {
            const activeSlugs = Array.from(
                new Set(selectedActiveItems.map((item) => item.slug).filter(Boolean)),
            ).join(", ");
            msg += t('admin.media.orphans.confirm_active_slug_note', {
                activeCount: String(selectedActiveItems.length),
                slugs: activeSlugs || "-",
                default: `\n\n⚠️ 이 중 ${selectedActiveItems.length}개는 현재 DB에 존재하는 글 슬러그(${activeSlugs || "-"}) 폴더의 미참조 파일입니다. 편집·작성 중인 이미지가 아닌지 확인하세요.`,
            });
        }
        if (!confirm(msg)) return;

        orphanDeleting = true;
        try {
            const keysToDelete = Array.from(selectedOrphanKeys);
            const res = await fetch("/api/media/orphans", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ keys: keysToDelete }),
            });
            const json = await res.json();
            if (!res.ok) {
                throw new Error(json.details || json.error || "Delete failed");
            }
            const deletedCount = Number(json.deleted) || 0;
            const skippedCount = Number(json.skippedReferenced) || 0;
            alert(
                t('admin.media.orphans.deleted_msg', {
                    deleted: String(deletedCount),
                    skipped: String(skippedCount),
                    default: `고아 파일 ${deletedCount}개를 삭제했습니다. (DB 참조 확인 보호: ${skippedCount}개)`,
                })
            );
            const deletedSet = new Set(keysToDelete);
            orphanItems = orphanItems.filter((item) => !deletedSet.has(item.key));
            selectedOrphanKeys = new Set();
            if (orphanStats) {
                orphanStats = {
                    ...orphanStats,
                    orphanCount: orphanItems.length,
                };
            }
        } catch (e: any) {
            alert(t('admin.media.msg.delete_fail') + e.message);
        } finally {
            orphanDeleting = false;
        }
    }

    // Format file size
    function formatSize(bytes: number): string {
        if (bytes < 1024) return bytes + " B";
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
        return (bytes / (1024 * 1024)).toFixed(2) + " MB";
    }

    // Get filename from key
    function getFilename(key: string): string {
        return key.split("/").pop() || key;
    }

    function isImageFile(key: string): boolean {
        const ext = key.split('.').pop()?.toLowerCase() ?? '';
        return ["webp", "png", "jpg", "jpeg", "gif", "svg", "avif"].includes(ext);
    }

    function getFileExtension(key: string): string {
        return key.split('.').pop()?.toUpperCase() ?? '';
    }

    // Initial load
    $effect(() => {
        if (activeTab === "r2") {
            loadR2Contents(currentPath);
        }
        if (activeTab === "settings") {
            loadStorageSettings();
        }
    });

    const storageNames: Record<string, string> = {
        kv: "KV",
        r2: "R2",
        imagekit: "ImageKit",
        supabase: "Supabase",
    };
    const displayStorageName = $derived(
        storageNames[
            storageSettings.storage_type || data.storageType || "r2"
        ] || t('admin.media.tab.settings'),
    );
</script>

<div class="media-container">
    <header class="page-header">
        <h1><Image size={24} /> {t('admin.media.title', { default: '미디어 관리' })} ({displayStorageName})</h1>
        <button class="btn-secondary" onclick={() => (showBackupModal = true)}>
            <Download size={16} /> {t('admin.media.backup', { default: '백업 / 복원' })}
        </button>
    </header>

    <!-- Info Section -->
    <section class="info-section">
        <div class="info-card">
            <Info size={16} />
            <div>
                <strong>{t('admin.media.bucket', { default: '버킷:' })}</strong>
                <code>{data.bucketInfo.name}</code>
            </div>
        </div>
        <div class="info-card">
            <FolderOpen size={16} />
            <div>
                <strong>{t('admin.media.structure', { default: '폴더 구조:' })}</strong>
                <code>{data.bucketInfo.folderStructure}</code>
                <span class="hint">({data.bucketInfo.variants.join(", ")})</span
                >
            </div>
        </div>
    </section>

    <!-- Tabs -->
    <nav class="tabs">
        <button
            class:active={activeTab === "r2"}
            onclick={() => (activeTab = "r2")}
        >
            <FolderOpen size={18} />
            {storageListDisabled ? t('admin.media.tab.disabled_files', { default: '업로드된 파일' }) : t('admin.media.tab.files', { default: '미디어' })}
        </button>
        <button
            class:active={activeTab === "linked"}
            onclick={() => {
                activeTab = "linked";
                loadLinkedMedia();
            }}
        >
            <Link size={18} /> {t('admin.media.tab.linked', { default: '링크된 미디어' })}
            {#if linkedMediaLoaded}
                ({linkedMedia.length})
            {/if}
        </button>
        <button
            class:active={activeTab === "orphans"}
            onclick={() => (activeTab = "orphans")}
        >
            <Trash2 size={18} /> {t('admin.media.tab.orphans', { default: '고아 미디어 정리' })}
            {#if orphanScannedOnce && orphanItems.length > 0}
                ({orphanItems.length})
            {/if}
        </button>
        <button
            class:active={activeTab === "settings"}
            onclick={() => (activeTab = "settings")}
        >
            <Settings size={18} /> {t('admin.media.tab.settings', { default: '저장소 설정' })}
        </button>
        <button
            class:active={activeTab === "danger"}
            class:danger-tab={true}
            onclick={() => (activeTab = "danger")}
        >
            <AlertTriangle size={18} /> {t('admin.media.tab.danger', { default: 'Danger Zone' })}
        </button>
    </nav>

    <!-- Tab Content -->
    <main class="tab-content">
        {#if activeTab === "r2"}
            <!-- R2 Browser -->
            <div class="r2-browser">
                <!-- Breadcrumb -->
                <div class="breadcrumb">
                    <button
                        onclick={() => navigateToFolder("")}
                        class="breadcrumb-item"
                    >
                        <Home size={14} />
                    </button>
                    {#each currentPath.split("/").filter(Boolean) as segment, i}
                        <ChevronRight size={14} />
                        <button
                            class="breadcrumb-item"
                            onclick={() => {
                                const path =
                                    currentPath
                                        .split("/")
                                        .slice(0, i + 1)
                                        .join("/") + "/";
                                navigateToFolder(path);
                            }}
                        >
                            {segment}
                        </button>
                    {/each}
                    <button
                        class="refresh-btn"
                        onclick={() => loadR2Contents(currentPath)}
                        disabled={loading}
                    >
                        <span class:spinning={loading}>
                            <RefreshCw size={14} />
                        </span>
                    </button>
                </div>

                <!-- KV 모드: 목록 비활성화 안내 배너 -->
                {#if storageListDisabled}
                    <div class="kv-disabled-banner">
                        <AlertTriangle size={20} />
                        <div>
                            <strong
                                >{t('admin.media.kv.banner_title')}</strong
                            >
                            <p>
                                {t('admin.media.kv.banner_p1')}
                            </p>
                            <p>
                                {t('admin.media.kv.banner_p2')}
                            </p>
                            <button
                                type="button"
                                class="kv-orphan-shortcut-btn"
                                onclick={() => (activeTab = "orphans")}
                            >
                                <Trash2 size={15} /> {t('admin.media.orphans.btn_go', { default: '고아 미디어 정리 탭으로 이동' })}
                            </button>
                        </div>
                    </div>
                {:else}
                    <!-- Folders -->
                    {#if r2Folders.length > 0}
                        <div class="folders-grid">
                            {#if currentPath}
                                <button
                                    class="folder-item"
                                    onclick={navigateUp}
                                >
                                    <FolderOpen size={32} />
                                    <span>..</span>
                                </button>
                            {/if}
                            {#each r2Folders as folder}
                                <button
                                    class="folder-item"
                                    onclick={() => navigateToFolder(folder)}
                                >
                                    <FolderOpen size={32} />
                                    <span
                                        >{folder
                                            .replace(currentPath, "")
                                            .replace("/", "")}</span
                                    >
                                </button>
                            {/each}
                        </div>
                    {/if}

                    <!-- Files -->
                    {#if r2Objects.length > 0}
                        <div class="files-grid">
                            {#each r2Objects as obj}
                                <div
                                    class="file-item"
                                    class:selected={selectedKeys.has(obj.key)}
                                    onclick={() => toggleSelect(obj.key)}
                                    onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') toggleSelect(obj.key); }}
                                    role="button"
                                    tabindex="0"
                                    aria-label={getFilename(obj.key)}
                                >
                                    <div class="file-preview">
                                        {#if isImageFile(obj.key)}
                                            <img
                                                src={obj.url}
                                                alt={getFilename(obj.key)}
                                                loading="lazy"
                                            />
                                        {:else}
                                            <div class="generic-file-preview">
                                                <FileText size={48} class="text-gray-400" />
                                                <span class="file-ext">{getFileExtension(obj.key)}</span>
                                            </div>
                                        {/if}
                                    </div>
                                    <div class="file-info">
                                        <span class="file-name"
                                            >{getFilename(obj.key)}</span
                                        >
                                        <span class="file-size"
                                            >{formatSize(obj.size)}</span
                                        >
                                    </div>
                                    <div class="select-checkbox">
                                        <input
                                            type="checkbox"
                                            checked={selectedKeys.has(obj.key)}
                                        />
                                    </div>
                                </div>
                            {/each}
                        </div>
                    {:else if !loading && r2Folders.length === 0}
                        <div class="empty-state">
                            <Image size={48} />
                            <p>{t('admin.media.r2.empty', { default: '이 폴더에 파일이 없습니다.' })}</p>
                        </div>
                    {/if}
                {/if}
                <!-- end KV disabled check -->

                <!-- Actions -->
                {#if selectedKeys.size > 0}
                    <div class="actions-bar">
                        <span>{selectedKeys.size}{t('admin.media.r2.selected_count', { default: '개 선택됨' })}</span>
                        <button class="btn-danger" onclick={deleteSelected}>
                            <Trash2 size={16} /> {t('admin.common.delete', { default: '삭제' })}
                        </button>
                    </div>
                {/if}
            </div>
        {:else if activeTab === "linked"}
            <!-- Linked Media -->
            <div class="linked-media">
                <div style="display: flex; justify-content: flex-end; margin-bottom: 0.75rem;">
                    <button
                        type="button"
                        class="sync-btn"
                        onclick={() => loadLinkedMedia(true)}
                        disabled={linkedMediaLoading}
                    >
                        <span class:spinning={linkedMediaLoading}><RefreshCw size={14} /></span>
                        {t('admin.common.refresh', { default: '새로고침' })}
                    </button>
                </div>

                {#if linkedMediaLoading && !linkedMediaLoaded}
                    <div class="settings-loading">
                        <RefreshCw size={20} /> {t('admin.common.loading', { default: '로딩 중...' })}
                    </div>
                {:else if linkedMediaError}
                    <div class="orphan-error-banner">
                        <AlertTriangle size={18} />
                        <span>{linkedMediaError}</span>
                    </div>
                {:else if linkedMedia.length === 0}
                    <div class="empty-state">
                        <Link size={48} />
                        <p>{t('admin.media.linked.empty', { default: '포스트에 링크된 미디어가 없습니다.' })}</p>
                    </div>
                {:else}
                    <table class="media-table">
                        <thead>
                            <tr>
                                <th>{t('admin.theme.widget_type_label', { default: '타입' })}</th>
                                <th>{t('admin.media.linked.col_url', { default: 'URL' })}</th>
                                <th>{t('admin.media.linked.col_post', { default: '포스트' })}</th>
                                <th>{t('admin.media.linked.col_source', { default: '구분' })}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {#each linkedMedia as media}
                                <tr>
                                    <td>
                                        {#if media.type === "image"}
                                            <Image size={16} />
                                        {:else if media.type === "video"}
                                            <Film size={16} />
                                        {:else if media.type === "file"}
                                            <FileText size={16} />
                                        {:else}
                                            <ExternalLink size={16} />
                                        {/if}
                                    </td>
                                    <td class="url-cell">
                                        <a
                                            href={media.url}
                                            target="_blank"
                                            rel="noopener"
                                        >
                                            {media.url.length > 60
                                                ? media.url.slice(0, 60) + "..."
                                                : media.url}
                                        </a>
                                    </td>
                                    <td>
                                        <a href="/posts/{media.postId}"
                                            >{media.postTitle}</a
                                        >
                                    </td>
                                    <td>
                                        <span
                                            class="badge"
                                            class:internal={media.isInternal}
                                        >
                                            {media.isInternal
                                                ? t('admin.media.linked.internal')
                                                : t('admin.media.linked.external')}
                                        </span>
                                    </td>
                                </tr>
                            {/each}
                        </tbody>
                    </table>
                {/if}
            </div>
        {:else if activeTab === "settings"}
            <!-- Storage Settings -->
            <div class="storage-settings">
                {#if settingsLoading}
                    <div class="settings-loading">
                        <RefreshCw size={20} /> {t('admin.common.loading')}
                    </div>
                {:else}
                    <div class="settings-section">
                        <h2>{t('admin.media.settings.title', { default: '저장소 유형 선택' })}</h2>
                        <p class="settings-desc">
                            {t('admin.media.settings.desc', { default: '이미지 파일을 저장할 저장소를 선택하세요. 변경 후 저장하면 즉시 적용됩니다.' })}
                        </p>
                        <div class="storage-type-cards">
                            {#each [
                                { id: "imagekit", label: "ImageKit CDN", desc: t('admin.media.settings.imagekit_desc'), icon: "🚀", recommended: true },
                                { id: "r2", label: "Cloudflare R2", desc: t('admin.media.settings.r2_desc'), icon: "☁️" },
                                { id: "supabase", label: "Supabase Storage", desc: t('admin.media.settings.supabase_desc'), icon: "🟢" },
                                { id: "kv", label: "Cloudflare KV", desc: t('admin.media.settings.kv_desc'), icon: "🗂️" }
                            ] as opt}
                                <button
                                    class="storage-card"
                                    class:selected={storageSettings[
                                        "storage_type"
                                    ] === opt.id}
                                    onclick={() =>
                                        (storageSettings = {
                                            ...storageSettings,
                                            storage_type: opt.id,
                                        })}
                                >
                                    {#if opt.recommended}
                                        <span class="recommended-badge">{t('admin.media.settings.badge_recommended')}</span>
                                    {/if}
                                    <span class="storage-icon">{opt.icon}</span>
                                    <strong>{opt.label}</strong>
                                    <span class="storage-card-desc"
                                        >{opt.desc}</span
                                    >
                                </button>
                            {/each}
                        </div>
                    </div>

                    <!-- ImageKit Settings -->
                    {#if storageSettings["storage_type"] === "imagekit"}
                        <div class="settings-section">
                            <h3>{t('admin.media.imagekit.title')}</h3>
                            <div class="settings-form">
                                <label>
                                    URL Endpoint
                                    <span class="field-hint"
                                        >예: https://ik.imagekit.io/your_id</span
                                    >
                                    <input
                                        type="url"
                                        placeholder="https://ik.imagekit.io/your_id"
                                        value={storageSettings[
                                            "imagekit_url_endpoint"
                                        ] || ""}
                                        oninput={(e) =>
                                            (storageSettings = {
                                                ...storageSettings,
                                                imagekit_url_endpoint: (
                                                    e.target as HTMLInputElement
                                                ).value,
                                            })}
                                    />
                                </label>
                                <label>
                                    Private API Key
                                    <span class="field-hint"
                                        >ImageKit 대시보드 → Developer Options →
                                        Private Key</span
                                    >
                                    <input
                                        type="password"
                                        placeholder="private_..."
                                        value={storageSettings[
                                            "imagekit_private_key"
                                        ] || ""}
                                        oninput={(e) =>
                                            (storageSettings = {
                                                ...storageSettings,
                                                imagekit_private_key: (
                                                    e.target as HTMLInputElement
                                                ).value,
                                            })}
                                    />
                                </label>
                                <div class="proxy-mode-field">
                                    <span class="proxy-label"
                                        >{t('admin.media.imagekit.serving_type')}</span
                                    >
                                    <div class="proxy-options">
                                        <label class="proxy-radio">
                                            <input
                                                type="radio"
                                                name="imagekit_proxy"
                                                value="false"
                                                checked={storageSettings[
                                                    "imagekit_proxy_mode"
                                                ] !== "true"}
                                                onchange={() =>
                                                    (storageSettings = {
                                                        ...storageSettings,
                                                        imagekit_proxy_mode:
                                                            "false",
                                                    })}
                                            />
                                            <span>
                                                <strong>{t('admin.media.imagekit.direct')}</strong>
                                                <small>{t('admin.media.imagekit.direct_desc')}</small>
                                            </span>
                                        </label>
                                        <label class="proxy-radio">
                                            <input
                                                type="radio"
                                                name="imagekit_proxy"
                                                value="true"
                                                checked={storageSettings[
                                                    "imagekit_proxy_mode"
                                                ] === "true"}
                                                onchange={() =>
                                                    (storageSettings = {
                                                        ...storageSettings,
                                                        imagekit_proxy_mode:
                                                            "true",
                                                    })}
                                            />
                                            <span>
                                                <strong>{t('admin.media.imagekit.proxy')}</strong>
                                                <small>{t('admin.media.imagekit.proxy_desc')}</small>
                                            </span>
                                        </label>
                                    </div>
                                </div>
                            </div>
                        </div>
                    {/if}

                    <!-- R2 Settings -->
                    {#if storageSettings["storage_type"] === "r2"}
                        <div class="settings-section">
                            <h3>{t('admin.media.r2.title')}</h3>
                            <div class="settings-form">
                                <div class="proxy-mode-field">
                                    <span class="proxy-label"
                                        >{t('admin.media.r2.serving_type')}</span
                                    >
                                    <div class="proxy-options">
                                        <label class="proxy-radio">
                                            <input
                                                type="radio"
                                                name="r2_proxy"
                                                value="true"
                                                checked={storageSettings[
                                                    "r2_proxy_mode"
                                                ] !== "false"}
                                                onchange={() =>
                                                    (storageSettings = {
                                                        ...storageSettings,
                                                        r2_proxy_mode: "true",
                                                    })}
                                            />
                                            <span>
                                                <strong>{t('admin.media.r2.proxy')}</strong>
                                                <small>{t('admin.media.r2.proxy_desc')}</small>
                                            </span>
                                        </label>
                                        <label class="proxy-radio">
                                            <input
                                                type="radio"
                                                name="r2_proxy"
                                                value="false"
                                                checked={storageSettings[
                                                    "r2_proxy_mode"
                                                ] === "false"}
                                                onchange={() =>
                                                    (storageSettings = {
                                                        ...storageSettings,
                                                        r2_proxy_mode: "false",
                                                    })}
                                            />
                                            <span>
                                                <strong>{t('admin.media.r2.direct')}</strong>
                                                <small>{t('admin.media.r2.direct_desc')}</small>
                                            </span>
                                        </label>
                                    </div>
                                </div>
                                <label>
                                    {t('admin.media.r2.public_url_label')}
                                    <span class="field-hint"
                                        >{t('admin.media.r2.public_url_hint')}</span
                                    >
                                    <input
                                        type="url"
                                        placeholder="https://pub-xxxx.r2.dev or https://media.mydomain.com"
                                        value={storageSettings[
                                            "r2_public_url"
                                        ] || ""}
                                        oninput={(e) =>
                                            (storageSettings = {
                                                ...storageSettings,
                                                r2_public_url: (
                                                    e.target as HTMLInputElement
                                                ).value,
                                            })}
                                    />
                                </label>
                            </div>
                        </div>
                    {/if}

                    <!-- Supabase Settings -->
                    {#if storageSettings["storage_type"] === "supabase"}
                        <div class="settings-section">
                            <h3>{t('admin.media.supabase.title')}</h3>
                            <div class="settings-form">
                                <label>
                                    Storage URL
                                    <span class="field-hint"
                                        >예:
                                        https://&lt;ref&gt;.supabase.co/storage/v1</span
                                    >
                                    <input
                                        type="url"
                                        placeholder="https://xxxx.supabase.co/storage/v1"
                                        value={storageSettings[
                                            "supabase_storage_url"
                                        ] || ""}
                                        oninput={(e) =>
                                            (storageSettings = {
                                                ...storageSettings,
                                                supabase_storage_url: (
                                                    e.target as HTMLInputElement
                                                ).value,
                                            })}
                                    />
                                </label>
                                <label>
                                    Service Role Key
                                    <span class="field-hint"
                                        >Supabase 대시보드 → Project Settings →
                                        API → service_role</span
                                    >
                                    <input
                                        type="password"
                                        placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                                        value={storageSettings[
                                            "supabase_storage_key"
                                        ] || ""}
                                        oninput={(e) =>
                                            (storageSettings = {
                                                ...storageSettings,
                                                supabase_storage_key: (
                                                    e.target as HTMLInputElement
                                                ).value,
                                            })}
                                    />
                                </label>
                                <label>
                                    {t('admin.media.supabase.bucket_label')}
                                    <span class="field-hint"
                                        >{t('admin.media.supabase.bucket_hint')}</span
                                    >
                                    <input
                                        type="text"
                                        placeholder="images"
                                        value={storageSettings[
                                            "supabase_storage_bucket"
                                        ] || ""}
                                        oninput={(e) =>
                                            (storageSettings = {
                                                ...storageSettings,
                                                supabase_storage_bucket: (
                                                    e.target as HTMLInputElement
                                                ).value,
                                            })}
                                    />
                                </label>
                                <div class="proxy-mode-field">
                                    <span class="proxy-label"
                                        >{t('admin.media.supabase.serving_type')}</span
                                    >
                                    <div class="proxy-options">
                                        <label class="proxy-radio">
                                            <input
                                                type="radio"
                                                name="supabase_proxy"
                                                value="true"
                                                checked={storageSettings[
                                                    "supabase_proxy_mode"
                                                ] !== "false"}
                                                onchange={() =>
                                                    (storageSettings = {
                                                        ...storageSettings,
                                                        supabase_proxy_mode: "true",
                                                    })}
                                            />
                                            <span>
                                                <strong>{t('admin.media.supabase.proxy')}</strong>
                                                <small>{t('admin.media.supabase.proxy_desc')}</small>
                                            </span>
                                        </label>
                                        <label class="proxy-radio">
                                            <input
                                                type="radio"
                                                name="supabase_proxy"
                                                value="false"
                                                checked={storageSettings[
                                                    "supabase_proxy_mode"
                                                ] === "false"}
                                                onchange={() =>
                                                    (storageSettings = {
                                                        ...storageSettings,
                                                        supabase_proxy_mode: "false",
                                                    })}
                                            />
                                            <span>
                                                <strong>{t('admin.media.supabase.direct')}</strong>
                                                <small>{t('admin.media.supabase.direct_desc')}</small>
                                            </span>
                                        </label>
                                    </div>
                                </div>
                            </div>
                        </div>
                    {/if}

                    <!-- KV Notice -->
                    {#if storageSettings["storage_type"] === "kv"}
                        <div class="kv-disabled-banner">
                            <AlertTriangle size={20} />
                            <div>
                                <strong>{t('admin.media.kv.notice_title')}</strong>
                                <p>
                                    {t('admin.media.kv.notice_desc')}
                                </p>
                                <p>
                                    {t('admin.media.kv.notice_hint')}
                                </p>
                                <p class="kv-proxy-note">
                                    {t('admin.media.kv.proxy_only_notice')}
                                </p>
                            </div>
                        </div>
                    {/if}

                    <div class="settings-actions">
                        <button
                            class="btn-primary save-btn"
                            onclick={saveStorageSettings}
                            disabled={settingsSaving}
                        >
                            {#if settingsSaving}
                                <RefreshCw size={16} /> {t('admin.settings.saving')}
                            {:else if settingsSaved}
                                <CheckCircle size={16} /> {t('admin.common.saved', { default: '저장됨' })}
                            {:else}
                                <Save size={16} /> {t('admin.common.save', { default: '설정 저장' })}
                            {/if}
                        </button>
                    </div>

                    <!-- Post URL Migration Tool -->
                    <div class="sync-tool-card">
                        <div class="sync-tool-header">
                            <RefreshCw size={18} />
                            <div>
                                <strong>{t('admin.media.tools.sync_urls_title')}</strong>
                                <p>{t('admin.media.tools.sync_urls_desc')}</p>
                            </div>
                        </div>
                        <button
                            type="button"
                            class="sync-btn"
                            onclick={handleMigrateUrls}
                            disabled={isMigratingUrls}
                        >
                            {#if isMigratingUrls}
                                <span class:spinning={true}><RefreshCw size={14} /></span> {t('blog.auth.processing', { default: '처리 중...' })}
                            {:else}
                                <RefreshCw size={14} /> {t('admin.media.tools.sync_urls_btn')}
                            {/if}
                        </button>
                    </div>
                {/if}
            </div>
        {:else if activeTab === "orphans"}
            <!-- Orphan Media Cleanup -->
            <div class="orphan-section">
                <div class="orphan-header-card">
                    <div class="orphan-header-text">
                        <h2>{t('admin.media.orphans.title', { default: '고아 미디어 스캔 및 정리 (posts/)' })}</h2>
                        <p>{t('admin.media.orphans.desc')}</p>
                        <p class="orphan-kv-hint">{t('admin.media.orphans.kv_hint')}</p>
                    </div>
                    <div class="orphan-header-actions">
                        <button
                            type="button"
                            class="sync-btn"
                            onclick={scanOrphanMedia}
                            disabled={orphanScanning || orphanDeleting}
                        >
                            {#if orphanScanning}
                                <span class:spinning={true}><RefreshCw size={15} /></span>
                                {t('admin.media.orphans.btn_scanning', { default: '스캔 중...' })}
                            {:else}
                                <RefreshCw size={15} />
                                {t('admin.media.orphans.btn_scan', { default: '고아 파일 스캔' })}
                            {/if}
                        </button>
                    </div>
                </div>

                {#if orphanError}
                    <div class="orphan-error-banner">
                        <AlertTriangle size={18} />
                        <span>{orphanError}</span>
                    </div>
                {/if}

                {#if orphanStats}
                    <div class="orphan-stats-grid">
                        <div class="orphan-stat-card">
                            <span class="stat-label">{t('admin.media.orphans.stat_scanned', { default: '전체 스캔 파일 (posts/)' })}</span>
                            <strong class="stat-value">{orphanStats.totalScanned}</strong>
                        </div>
                        <div class="orphan-stat-card">
                            <span class="stat-label">{t('admin.media.orphans.stat_referenced', { default: 'DB 보호 참조 키' })}</span>
                            <strong class="stat-value">{orphanStats.referencedCount}</strong>
                        </div>
                        <div class="orphan-stat-card highlight">
                            <span class="stat-label">{t('admin.media.orphans.stat_orphans', { default: '발견된 고아 파일' })}</span>
                            <strong class="stat-value">{orphanItems.length}</strong>
                        </div>
                    </div>

                    {#if orphanStats.truncated}
                        <div class="orphan-warn-banner">
                            <AlertTriangle size={18} />
                            <span>{t('admin.media.orphans.truncated_warn')}</span>
                        </div>
                    {/if}
                {/if}

                {#if !orphanScannedOnce}
                    <div class="empty-state">
                        <Trash2 size={44} />
                        <p>{t('admin.media.orphans.empty_before_scan', { default: '상단의 [고아 파일 스캔] 버튼을 눌러 미참조 파일 여부를 확인하세요.' })}</p>
                    </div>
                {:else if orphanItems.length === 0}
                    <div class="empty-state">
                        <CheckCircle size={44} />
                        <p>{t('admin.media.orphans.empty_clean', { default: '스캔 결과 미사용(고아) 파일이 발견되지 않았습니다.' })}</p>
                    </div>
                {:else}
                    <div class="orphan-toolbar">
                        <label class="orphan-select-all">
                            <input
                                type="checkbox"
                                checked={orphanItems.length > 0 && selectedOrphanKeys.size === orphanItems.length}
                                onchange={toggleSelectAllOrphans}
                            />
                            <span>{t('admin.media.orphans.select_all', { default: '전체 선택 / 해제' })} ({selectedOrphanKeys.size}/{orphanItems.length})</span>
                        </label>
                        <button
                            type="button"
                            class="btn-danger"
                            disabled={selectedOrphanKeys.size === 0 || orphanDeleting}
                            onclick={deleteSelectedOrphans}
                        >
                            <Trash2 size={16} />
                            {#if orphanDeleting}
                                {t('admin.media.orphans.btn_deleting', { default: '삭제 중...' })}
                            {:else}
                                {t('admin.media.orphans.btn_delete', { count: String(selectedOrphanKeys.size), default: `선택한 고아 파일 삭제 (${selectedOrphanKeys.size})` })}
                            {/if}
                        </button>
                    </div>

                    <table class="media-table">
                        <thead>
                            <tr>
                                <th class="col-check"></th>
                                <th>{t('admin.media.orphans.col_preview', { default: '미리보기' })}</th>
                                <th>{t('admin.media.orphans.col_key', { default: '스토리지 키' })}</th>
                                <th>{t('admin.media.orphans.col_variant', { default: '구분' })}</th>
                                <th>{t('admin.media.orphans.col_size', { default: '크기' })}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {#each orphanItems as item}
                                <tr>
                                    <td class="col-check">
                                        <input
                                            type="checkbox"
                                            checked={selectedOrphanKeys.has(item.key)}
                                            onchange={() => toggleOrphanSelect(item.key)}
                                        />
                                    </td>
                                    <td>
                                        {#if isImageFile(item.key)}
                                            <img
                                                src={item.previewUrl}
                                                alt={getFilename(item.key)}
                                                class="orphan-thumb"
                                                loading="lazy"
                                            />
                                        {:else}
                                            <span class="badge internal">{getFileExtension(item.key)}</span>
                                        {/if}
                                    </td>
                                    <td class="url-cell">
                                        <a href={item.previewUrl} target="_blank" rel="noopener noreferrer">{item.key}</a>
                                        {#if item.postExists}
                                            <span
                                                class="badge warn-slug"
                                                title={t('admin.media.orphans.active_slug_title', {
                                                    default: 'DB에 동일 슬러그의 글이 존재하지만 본문·대표이미지에서 참조되지 않는 파일입니다. 편집 중이거나 중복 업로드본인지 확인하세요.'
                                                })}
                                            >
                                                ⚠️ {t('admin.media.orphans.active_slug_badge', { default: '활성 글 슬러그 (미참조)' })}
                                            </span>
                                        {/if}
                                    </td>
                                    <td>
                                        <span class="badge">{item.variant}</span>
                                    </td>
                                    <td>
                                        {item.size > 0 ? formatSize(item.size) : '-'}
                                    </td>
                                </tr>
                            {/each}
                        </tbody>
                    </table>
                {/if}
            </div>
        {:else if activeTab === "danger"}
            <!-- Danger Zone -->
            <div class="danger-zone">
                <div class="danger-card">
                    <div class="danger-header">
                        <AlertTriangle size={24} />
                        <h2>{t('admin.media.danger.title')}</h2>
                    </div>
                    <p class="danger-desc">
                        {t('admin.media.danger.desc')}
                    </p>

                    <div class="confirmation-box">
                        <label for="purge-confirm">
                            {t('admin.media.danger.confirm_input', { code: 'PURGE ALL MEDIA' })}
                        </label>
                        <input
                            id="purge-confirm"
                            type="text"
                            bind:value={purgeConfirmText}
                            placeholder="PURGE ALL MEDIA"
                        />
                    </div>

                    <button
                        class="btn-purge"
                        disabled={purgeConfirmText !== "PURGE ALL MEDIA" ||
                            purging}
                        onclick={handlePurge}
                    >
                        {#if purging}
                            <span class:spinning={true}
                                ><RefreshCw size={16} /></span
                            > {t('admin.media.danger.purging')}
                        {:else}
                            <Trash2 size={16} /> {t('admin.media.danger.purge_btn')}
                        {/if}
                    </button>
                </div>
            </div>
        {/if}
    </main>

    <!-- Backup/Restore Modal -->
    {#if showBackupModal}
        <div
            class="modal-backdrop"
            onclick={() => (showBackupModal = false)}
            onkeydown={(e) => { if (e.key === 'Escape') showBackupModal = false; }}
            role="button"
            tabindex="-1"
            aria-label="Close Modal"
        >
            <div class="modal-container" onclick={(e) => e.stopPropagation()}>
                <div class="modal-header">
                    <h2>{t('admin.media.modal.title')}</h2>
                    <button
                        class="close-btn"
                        onclick={() => (showBackupModal = false)}
                        ><X size={20} /></button
                    >
                </div>

                <div class="modal-body">
                    <p class="text-sm text-gray-600 mb-4">
                        {t('admin.media.modal.desc')}
                    </p>

                    <div class="grid gap-4">
                        <!-- Backup -->
                        <div
                            class="p-4 bg-indigo-50 rounded-lg border border-indigo-100"
                        >
                            <h3
                                class="text-indigo-800 font-semibold mb-1 flex items-center gap-2"
                            >
                                <Download size={16} /> {t('admin.media.modal.backup_title')}
                            </h3>
                            <button
                                onclick={handleImageBackup}
                                disabled={isProcessingMedia}
                                class="w-full mt-2 py-2 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded font-medium disabled:bg-gray-400 video-btn"
                            >
                                {t('admin.media.modal.backup_btn')}
                            </button>
                        </div>

                        <!-- Restore -->
                        <div
                            class="p-4 bg-orange-50 rounded-lg border border-orange-100"
                        >
                            <h3
                                class="text-orange-800 font-semibold mb-1 flex items-center gap-2"
                            >
                                <Upload size={16} /> {t('admin.media.modal.restore_title')}
                            </h3>
                            <div class="mb-2 flex items-center gap-2">
                                <input
                                    type="checkbox"
                                    id="modalPurgeFirst"
                                    bind:checked={purgeFirst}
                                    class="w-4 h-4"
                                />
                                <label
                                    for="modalPurgeFirst"
                                    class="text-xs text-orange-800 font-medium cursor-pointer"
                                    >{t('admin.media.modal.restore_purge')}</label
                                >
                            </div>
                            <div class="mb-3 flex items-start gap-2">
                                <input
                                    type="checkbox"
                                    id="modalMigrateUrls"
                                    bind:checked={migrateUrls}
                                    class="w-4 h-4 mt-0.5"
                                />
                                <label
                                    for="modalMigrateUrls"
                                    class="text-xs text-orange-800 font-medium cursor-pointer"
                                >
                                    <span>{t('admin.media.modal.restore_migrate_urls')}</span>
                                    <span class="block text-[11px] text-orange-700/80 font-normal mt-0.5">
                                        {t('admin.media.modal.restore_migrate_hint')}
                                    </span>
                                </label>
                            </div>
                            <div class="flex flex-col gap-2 w-full">
                                <div class="flex gap-2 items-center">
                                    <!-- 숨겨진 네이티브 파일 입력 -->
                                    <input
                                        bind:this={imageFileInput}
                                        type="file"
                                        accept=".zip"
                                        style="display: none;"
                                        onchange={(e) => { mediaFileName = (e.currentTarget as HTMLInputElement).files?.[0]?.name || ''; }}
                                    />
                                    <!-- 커스텀 파일 선택 UI -->
                                    <div class="flex items-center gap-2 p-1 border border-dashed border-orange-200 rounded bg-orange-50/50 flex-1 min-w-0">
                                        <button
                                            type="button"
                                            class="text-xs py-1 px-2.5 rounded bg-orange-100 hover:bg-orange-200 text-orange-800 font-semibold cursor-pointer whitespace-nowrap"
                                            onclick={() => imageFileInput?.click()}
                                        >{t('admin.backup.browse', { default: '파일 선택' })}</button>
                                        <span class="text-xs text-orange-700 truncate flex-1 select-none">
                                            {mediaFileName || t('admin.backup.no_file', { default: '선택된 파일 없음' })}
                                        </span>
                                    </div>
                                    <button
                                        onclick={handleImageRestore}
                                        disabled={isProcessingMedia}
                                        class="py-1.5 px-3 bg-orange-600 hover:bg-orange-700 text-white rounded text-xs font-semibold disabled:bg-gray-400 whitespace-nowrap cursor-pointer"
                                    >
                                        {t('admin.theme.restore_btn')}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Progress -->
                    {#if isProcessingMedia}
                        <div class="mt-4 p-3 bg-gray-50 rounded border">
                            <div class="flex justify-between mb-1 text-xs">
                                <span>{mediaStatus}</span>
                                <span>{mediaProgress}%</span>
                            </div>
                            <div class="w-full bg-gray-200 rounded-full h-2">
                                <div
                                    class="bg-blue-600 h-2 rounded-full transition-all duration-300"
                                    style="width: {mediaProgress}%"
                                ></div>
                            </div>
                        </div>
                    {/if}
                </div>
            </div>
        </div>
    {/if}
</div>

<style>
    /* Storage Settings Tab */
    .storage-settings {
        padding: 1.5rem;
    }

    .settings-loading {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        color: #64748b;
        padding: 2rem;
    }

    .settings-section {
        margin-bottom: 2rem;
    }

    .settings-section h2 {
        font-size: 1.125rem;
        font-weight: 700;
        color: #1e293b;
        margin-bottom: 0.5rem;
    }

    .settings-section h3 {
        font-size: 0.95rem;
        font-weight: 700;
        color: #334155;
        margin-bottom: 1rem;
    }

    .settings-desc {
        font-size: 0.85rem;
        color: #64748b;
        margin-bottom: 1.25rem;
    }

    .storage-type-cards {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
        gap: 0.75rem;
        margin-bottom: 1.5rem;
    }

    .storage-card {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.4rem;
        padding: 1rem;
        background: #f8fafc;
        border: 2px solid #e2e8f0;
        border-radius: 0.75rem;
        cursor: pointer;
        text-align: left;
        transition:
            border-color 0.15s,
            background 0.15s;
    }

    .recommended-badge {
        position: absolute;
        top: -10px;
        right: 10px;
        background: linear-gradient(135deg, #f59e0b, #d97706);
        color: #fff;
        font-size: 0.65rem;
        font-weight: 700;
        padding: 0.15rem 0.55rem;
        border-radius: 9999px;
        box-shadow: 0 2px 4px rgba(217, 119, 6, 0.3);
        letter-spacing: 0.02em;
        white-space: nowrap;
    }

    .kv-proxy-note {
        font-size: 0.78rem;
        color: #b45309;
        margin-top: 0.5rem;
        font-weight: 500;
        line-height: 1.4;
    }

    .storage-card:hover {
        border-color: #94a3b8;
        background: #f1f5f9;
    }

    .storage-card.selected {
        border-color: #3b82f6;
        background: #eff6ff;
    }

    .storage-icon {
        font-size: 1.75rem;
        margin-bottom: 0.25rem;
    }

    .storage-card strong {
        font-size: 0.875rem;
        color: #1e293b;
    }

    .storage-card-desc {
        font-size: 0.75rem;
        color: #64748b;
        line-height: 1.4;
    }

    .settings-form {
        display: flex;
        flex-direction: column;
        gap: 1rem;
    }

    .settings-form label {
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
        font-size: 0.875rem;
        font-weight: 600;
        color: #374151;
    }

    .settings-form input {
        padding: 0.5rem 0.75rem;
        border: 1px solid #d1d5db;
        border-radius: 0.375rem;
        font-size: 0.875rem;
        background: #fff;
        transition: border-color 0.15s;
    }

    .settings-form input:focus {
        outline: none;
        border-color: #3b82f6;
        box-shadow: 0 0 0 2px #bfdbfe;
    }

    .field-hint {
        font-size: 0.75rem;
        color: #6b7280;
        font-weight: 400;
    }

    .proxy-mode-field {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
    }

    .proxy-label {
        font-size: 0.875rem;
        font-weight: 600;
        color: #374151;
    }

    .proxy-options {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
    }

    .proxy-radio {
        display: flex;
        align-items: flex-start;
        gap: 0.625rem;
        padding: 0.75rem 1rem;
        background: #f8fafc;
        border: 1.5px solid #e2e8f0;
        border-radius: 0.5rem;
        cursor: pointer;
        font-weight: 400;
        transition:
            border-color 0.15s,
            background 0.15s;
    }

    .proxy-radio:has(input:checked) {
        border-color: #3b82f6;
        background: #eff6ff;
    }

    .proxy-radio input[type="radio"] {
        margin-top: 0.2rem;
        accent-color: #3b82f6;
        flex-shrink: 0;
    }

    .proxy-radio span {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
    }

    .proxy-radio strong {
        font-size: 0.875rem;
        color: #1e293b;
    }

    .proxy-radio small {
        font-size: 0.75rem;
        color: #6b7280;
        line-height: 1.4;
    }

    .settings-actions {
        margin-top: 1.5rem;
    }

    .save-btn {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.625rem 1.5rem;
        background: #3b82f6;
        color: #fff;
        border: none;
        border-radius: 0.5rem;
        font-size: 0.875rem;
        font-weight: 600;
        cursor: pointer;
        transition: background 0.15s;
    }

    .save-btn:hover:not(:disabled) {
        background: #2563eb;
    }

    .save-btn:disabled {
        background: #93c5fd;
        cursor: not-allowed;
    }

    .sync-tool-card {
        margin-top: 2rem;
        padding: 1.25rem 1.5rem;
        background: #f8fafc;
        border: 1.5px dashed #cbd5e1;
        border-radius: 0.75rem;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1.25rem;
        flex-wrap: wrap;
    }

    .sync-tool-header {
        display: flex;
        align-items: flex-start;
        gap: 0.75rem;
        color: #3b82f6;
        flex: 1;
        min-width: 260px;
    }

    .sync-tool-header strong {
        display: block;
        font-size: 0.875rem;
        color: #1e293b;
        margin-bottom: 0.25rem;
    }

    .sync-tool-header p {
        font-size: 0.75rem;
        color: #64748b;
        line-height: 1.4;
        margin: 0;
    }

    .sync-btn {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.55rem 1rem;
        background: #3b82f6;
        color: #fff;
        border: none;
        border-radius: 0.5rem;
        font-size: 0.8rem;
        font-weight: 600;
        cursor: pointer;
        transition: background 0.15s;
        white-space: nowrap;
    }

    .sync-btn:hover:not(:disabled) {
        background: #2563eb;
    }

    .sync-btn:disabled {
        background: #94a3b8;
        cursor: not-allowed;
    }

    .kv-disabled-banner {
        display: flex;
        gap: 1rem;
        align-items: flex-start;
        padding: 1.25rem 1.5rem;
        background: #fffbeb;
        border: 1px solid #f59e0b;
        border-left: 4px solid #f59e0b;
        border-radius: 0.5rem;
        margin-bottom: 1.5rem;
        color: #78350f;
    }

    .kv-disabled-banner strong {
        display: block;
        font-size: 0.9rem;
        font-weight: 700;
        margin-bottom: 0.4rem;
    }

    .kv-disabled-banner p {
        font-size: 0.825rem;
        line-height: 1.5;
        margin: 0.2rem 0 0;
        color: #92400e;
    }

    .media-container {
        max-width: 1400px;
        margin: 0 auto;
        padding: 2rem;
    }

    .page-header {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        margin-bottom: 1.5rem;
    }

    .page-header h1 {
        font-size: 1.5rem;
        font-weight: 700;
        color: #1e293b;
        display: flex;
        align-items: center;
        gap: 0.5rem;
    }

    .info-section {
        display: flex;
        gap: 1rem;
        margin-bottom: 1.5rem;
        flex-wrap: wrap;
    }

    .info-card {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.75rem 1rem;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 0.5rem;
        font-size: 0.875rem;
    }

    .info-card code {
        background: #e2e8f0;
        padding: 0.125rem 0.5rem;
        border-radius: 0.25rem;
        font-family: monospace;
    }

    .info-card .hint {
        color: #64748b;
        font-size: 0.75rem;
    }

    .tabs {
        display: flex;
        gap: 0.5rem;
        border-bottom: 2px solid #e2e8f0;
        margin-bottom: 1.5rem;
    }

    .tabs button {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.75rem 1.25rem;
        background: none;
        border: none;
        font-size: 0.875rem;
        font-weight: 600;
        color: #64748b;
        cursor: pointer;
        border-bottom: 2px solid transparent;
        margin-bottom: -2px;
        transition: all 0.15s;
    }

    .tabs button:hover {
        color: #3b82f6;
    }

    .tabs button.active {
        color: #3b82f6;
        border-bottom-color: #3b82f6;
    }

    .breadcrumb {
        display: flex;
        align-items: center;
        gap: 0.25rem;
        padding: 0.75rem;
        background: #f8fafc;
        border-radius: 0.5rem;
        margin-bottom: 1rem;
    }

    .breadcrumb-item {
        background: none;
        border: none;
        padding: 0.25rem 0.5rem;
        font-size: 0.875rem;
        color: #3b82f6;
        cursor: pointer;
        border-radius: 0.25rem;
    }

    .breadcrumb-item:hover {
        background: #e2e8f0;
    }

    .refresh-btn {
        margin-left: auto;
        background: none;
        border: none;
        padding: 0.5rem;
        cursor: pointer;
        color: #64748b;
        border-radius: 0.25rem;
    }

    .refresh-btn:hover {
        background: #e2e8f0;
    }

    .folders-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
        gap: 1rem;
        margin-bottom: 1.5rem;
    }

    .folder-item {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.5rem;
        padding: 1rem;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 0.5rem;
        cursor: pointer;
        color: #f59e0b;
        transition: all 0.15s;
    }

    .folder-item:hover {
        background: #fef3c7;
        border-color: #f59e0b;
    }

    .folder-item span {
        font-size: 0.75rem;
        color: #1e293b;
        text-align: center;
        word-break: break-all;
    }

    .files-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
        gap: 1rem;
    }

    .file-item {
        position: relative;
        background: white;
        border: 2px solid #e2e8f0;
        border-radius: 0.5rem;
        overflow: hidden;
        cursor: pointer;
        transition: all 0.15s;
    }

    .file-item:hover {
        border-color: #3b82f6;
    }

    .file-item.selected {
        border-color: #3b82f6;
        background: #eff6ff;
    }

    .file-preview {
        aspect-ratio: 1;
        background: #f1f5f9;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
    }

    .file-preview img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }

    .generic-file-preview {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        height: 100%;
        width: 100%;
        background: #f8fafc;
        border-radius: 0.25rem;
        position: relative;
    }

    .generic-file-preview .file-ext {
        font-size: 0.75rem;
        font-weight: 700;
        color: #64748b;
        margin-top: 0.25rem;
        background: #e2e8f0;
        padding: 2px 6px;
        border-radius: 4px;
    }

    .file-info {
        padding: 0.5rem;
        display: flex;
        flex-direction: column;
        gap: 0.125rem;
    }

    .file-name {
        font-size: 0.75rem;
        color: #1e293b;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .file-size {
        font-size: 0.625rem;
        color: #64748b;
    }

    .select-checkbox {
        position: absolute;
        top: 0.5rem;
        right: 0.5rem;
    }

    .select-checkbox input {
        width: 1rem;
        height: 1rem;
        cursor: pointer;
    }

    .actions-bar {
        position: fixed;
        bottom: 2rem;
        left: 50%;
        transform: translateX(-50%);
        display: flex;
        align-items: center;
        gap: 1rem;
        padding: 0.75rem 1.5rem;
        background: #1e293b;
        color: white;
        border-radius: 0.75rem;
        box-shadow: 0 10px 25px rgba(0, 0, 0, 0.2);
    }

    .btn-danger {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.5rem 1rem;
        background: #ef4444;
        color: white;
        border: none;
        border-radius: 0.375rem;
        font-weight: 600;
        cursor: pointer;
    }

    .btn-danger:hover {
        background: #dc2626;
    }

    .empty-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 4rem;
        color: #94a3b8;
        gap: 1rem;
    }

    .media-table {
        width: 100%;
        border-collapse: collapse;
    }

    .media-table th,
    .media-table td {
        padding: 0.75rem;
        text-align: left;
        border-bottom: 1px solid #e2e8f0;
    }

    .media-table th {
        font-weight: 600;
        color: #64748b;
        font-size: 0.75rem;
        text-transform: uppercase;
    }

    .url-cell {
        max-width: 400px;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .url-cell a {
        color: #3b82f6;
        text-decoration: none;
        font-size: 0.875rem;
    }

    .url-cell a:hover {
        text-decoration: underline;
    }

    .badge {
        display: inline-block;
        padding: 0.25rem 0.5rem;
        font-size: 0.75rem;
        font-weight: 600;
        border-radius: 9999px;
        background: #fef3c7;
        color: #92400e;
    }

    .badge.internal {
        background: #dcfce7;
        color: #166534;
    }

    .badge.warn-slug {
        background: #fef3c7;
        color: #92400e;
        border: 1px solid #fcd34d;
        margin-left: 0.4rem;
        font-size: 0.7rem;
    }

    :global(.spinning) {
        animation: spin 1s linear infinite;
    }

    @keyframes spin {
        from {
            transform: rotate(0deg);
        }
        to {
            transform: rotate(360deg);
        }
    }

    .danger-tab {
        color: #ef4444 !important;
    }

    .danger-tab.active {
        border-bottom-color: #ef4444 !important;
        background: #fef2f2;
    }

    .danger-zone {
        display: flex;
        justify-content: center;
        padding-top: 2rem;
    }

    .danger-card {
        background: #fff;
        border: 1px solid #fee2e2;
        border-radius: 0.75rem;
        padding: 2rem;
        max-width: 600px;
        width: 100%;
        box-shadow: 0 4px 6px -1px rgba(239, 68, 68, 0.1);
    }

    .danger-header {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        color: #dc2626;
        margin-bottom: 1rem;
    }

    .danger-header h2 {
        font-size: 1.25rem;
        font-weight: 700;
        margin: 0;
    }

    .danger-desc {
        color: #64748b;
        margin-bottom: 2rem;
        line-height: 1.6;
    }

    .confirmation-box {
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        padding: 1.5rem;
        border-radius: 0.5rem;
        margin-bottom: 1.5rem;
    }

    .confirmation-box label {
        display: block;
        margin-bottom: 0.75rem;
        font-size: 0.875rem;
        color: #475569;
        font-weight: 500;
    }

    .confirmation-box input {
        width: 100%;
        padding: 0.75rem;
        border: 1px solid #cbd5e1;
        border-radius: 0.375rem;
        font-size: 1rem;
        font-family: monospace;
    }

    .confirmation-box input:focus {
        outline: none;
        border-color: #ef4444;
        box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.2);
    }

    .btn-purge {
        width: 100%;
        padding: 1rem;
        background: #ef4444;
        color: white;
        border: none;
        border-radius: 0.5rem;
        font-weight: 700;
        font-size: 1rem;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 0.5rem;
        transition: background 0.2s;
    }

    .btn-purge:hover:not(:disabled) {
        background: #dc2626;
    }

    .btn-purge:disabled {
        background: #fca5a5;
        cursor: not-allowed;
        opacity: 0.7;
    }

    /* Modal Styles */
    .modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.5);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 1000;
    }

    .modal-container {
        background: white;
        border-radius: 0.5rem;
        width: 100%;
        max-width: 500px;
        padding: 1.5rem;
        box-shadow: 0 10px 25px rgba(0, 0, 0, 0.2);
    }

    .modal-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 1rem;
    }

    .modal-header h2 {
        font-size: 1.25rem;
        font-weight: 700;
        margin: 0;
        color: #1e293b;
    }

    .close-btn {
        background: none;
        border: none;
        cursor: pointer;
        color: #64748b;
    }

    .btn-secondary {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.5rem 1rem;
        background: white;
        border: 1px solid #e2e8f0;
        border-radius: 0.375rem;
        font-weight: 600;
        color: #475569;
        cursor: pointer;
        margin-left: auto;
    }

    .btn-secondary:hover {
        background: #f8fafc;
        border-color: #cbd5e1;
    }

    /* === SKBE Admin 3-Theme & Typography Unification === */
    .page-header h1 {
        font-size: var(--adm-fs-h1);
        color: var(--adm-text);
    }
    .settings-section h2,
    .danger-header h2,
    .modal-header h2 {
        font-size: var(--adm-fs-h2);
        color: var(--adm-text);
    }
    .settings-section h3 {
        font-size: var(--adm-fs-h3);
        color: var(--adm-text);
    }
    .settings-desc,
    .settings-loading,
    .danger-desc,
    .empty-state {
        font-size: var(--adm-fs-body);
        color: var(--adm-text-muted);
    }
    .info-card,
    .breadcrumb,
    .storage-card,
    .proxy-radio,
    .sync-tool-card,
    .folder-item,
    .confirmation-box {
        background: var(--adm-surface-alt);
        border-color: var(--adm-border);
        color: var(--adm-text);
    }
    .info-card {
        font-size: var(--adm-fs-sm);
    }
    .info-card code,
    .generic-file-preview .file-ext {
        background: var(--adm-surface-hover);
        color: var(--adm-text-muted);
    }
    .info-card .hint,
    .storage-card-desc,
    .field-hint,
    .proxy-radio small,
    .sync-tool-header p,
    .folder-item span,
    .file-name {
        font-size: var(--adm-fs-xs);
        color: var(--adm-text-muted);
    }
    .folder-item span,
    .file-name {
        color: var(--adm-text);
    }
    .file-size {
        font-size: 0.68rem;
        color: var(--adm-text-subtle);
    }
    .tabs {
        border-bottom-color: var(--adm-border);
    }
    .tabs button {
        font-size: var(--adm-fs-body);
        color: var(--adm-text-muted);
    }
    .tabs button:hover,
    .tabs button.active {
        color: var(--adm-accent);
    }
    .tabs button.active {
        border-bottom-color: var(--adm-accent);
    }
    .danger-tab.active {
        background: rgba(239, 68, 68, 0.1);
    }
    .breadcrumb-item {
        font-size: var(--adm-fs-sm);
        color: var(--adm-accent);
    }
    .breadcrumb-item:hover,
    .refresh-btn:hover {
        background: var(--adm-surface-hover);
    }
    .refresh-btn,
    .close-btn {
        color: var(--adm-text-muted);
    }
    .close-btn:hover {
        color: var(--adm-text);
    }
    .storage-card:hover {
        border-color: var(--adm-border-strong);
        background: var(--adm-surface-hover);
    }
    .storage-card.selected,
    .proxy-radio:has(input:checked),
    .file-item.selected {
        border-color: var(--adm-accent);
        background: var(--adm-accent-soft);
    }
    .storage-card strong,
    .proxy-radio strong,
    .sync-tool-header strong,
    .settings-form label,
    .proxy-label,
    .confirmation-box label {
        font-size: var(--adm-fs-body);
        color: var(--adm-text);
    }
    .settings-form input,
    .confirmation-box input {
        background: var(--adm-surface);
        border-color: var(--adm-border-strong);
        color: var(--adm-text);
        font-size: var(--adm-fs-body);
    }
    .settings-form input:focus {
        border-color: var(--adm-accent);
        box-shadow: 0 0 0 2px var(--adm-accent-soft);
    }
    .proxy-radio input[type="radio"] {
        accent-color: var(--adm-accent);
    }
    .save-btn,
    .sync-btn {
        background: var(--adm-accent);
        color: var(--adm-accent-fg);
        font-size: var(--adm-fs-sm);
    }
    .save-btn:hover:not(:disabled),
    .sync-btn:hover:not(:disabled) {
        background: var(--adm-accent-hover);
    }
    .save-btn:disabled,
    .sync-btn:disabled {
        background: var(--adm-border-strong);
        color: var(--adm-text-subtle);
    }
    .sync-tool-header {
        color: var(--adm-accent);
    }
    .folder-item:hover {
        background: rgba(245, 158, 11, 0.12);
        border-color: #f59e0b;
    }
    .file-item,
    .modal-container {
        background: var(--adm-surface);
        border-color: var(--adm-border);
        color: var(--adm-text);
    }
    .file-item:hover {
        border-color: var(--adm-accent);
    }
    .file-preview,
    .generic-file-preview {
        background: var(--adm-surface-alt);
    }
    .media-table th,
    .media-table td {
        border-bottom-color: var(--adm-border);
        font-size: var(--adm-fs-body);
        color: var(--adm-text);
    }
    .media-table th {
        font-size: var(--adm-fs-xs);
        color: var(--adm-text-muted);
    }
    .url-cell a {
        color: var(--adm-accent);
        font-size: var(--adm-fs-sm);
    }
    .danger-card {
        background: var(--adm-surface);
        border-color: rgba(239, 68, 68, 0.3);
    }
    .btn-secondary {
        background: var(--adm-surface);
        border-color: var(--adm-border);
        color: var(--adm-text);
        font-size: var(--adm-fs-sm);
    }
    .btn-secondary:hover {
        background: var(--adm-surface-hover);
        border-color: var(--adm-border-strong);
    }
    .btn-danger,
    .btn-purge {
        font-size: var(--adm-fs-sm);
    }
    .kv-orphan-shortcut-btn {
        display: inline-flex;
        align-items: center;
        gap: 0.45rem;
        margin-top: 0.75rem;
        padding: 0.45rem 0.85rem;
        border-radius: 0.375rem;
        border: 1px solid var(--adm-border-strong);
        background: var(--adm-surface);
        color: var(--adm-text);
        font-size: var(--adm-fs-sm);
        font-weight: 600;
        cursor: pointer;
    }
    .kv-orphan-shortcut-btn:hover {
        border-color: var(--adm-accent);
        color: var(--adm-accent);
    }
    .orphan-section {
        display: flex;
        flex-direction: column;
        gap: 1rem;
    }
    .orphan-header-card {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: flex-start;
        gap: 1rem;
        padding: 1.25rem;
        border-radius: 0.5rem;
        border: 1px solid var(--adm-border);
        background: var(--adm-surface-alt);
    }
    .orphan-header-text {
        flex: 1 1 360px;
    }
    .orphan-header-text h2 {
        margin: 0 0 0.4rem 0;
        font-size: var(--adm-fs-h2);
        color: var(--adm-text);
    }
    .orphan-header-text p {
        margin: 0.25rem 0;
        font-size: var(--adm-fs-body);
        color: var(--adm-text-muted);
        line-height: 1.5;
    }
    .orphan-kv-hint {
        font-size: var(--adm-fs-xs) !important;
        color: var(--adm-text-subtle) !important;
    }
    .orphan-header-actions {
        display: flex;
        align-items: center;
        gap: 0.5rem;
    }
    .orphan-stats-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
        gap: 0.75rem;
    }
    .orphan-stat-card {
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
        padding: 0.9rem 1rem;
        border-radius: 0.5rem;
        border: 1px solid var(--adm-border);
        background: var(--adm-surface-alt);
    }
    .orphan-stat-card.highlight {
        border-color: var(--adm-accent);
        background: var(--adm-accent-soft);
    }
    .orphan-stat-card .stat-label {
        font-size: var(--adm-fs-xs);
        color: var(--adm-text-muted);
    }
    .orphan-stat-card .stat-value {
        font-size: 1.35rem;
        color: var(--adm-text);
    }
    .orphan-error-banner,
    .orphan-warn-banner {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        padding: 0.85rem 1rem;
        border-radius: 0.5rem;
        font-size: var(--adm-fs-sm);
    }
    .orphan-error-banner {
        border: 1px solid rgba(239, 68, 68, 0.35);
        background: rgba(239, 68, 68, 0.1);
        color: #ef4444;
    }
    .orphan-warn-banner {
        border: 1px solid rgba(245, 158, 11, 0.4);
        background: rgba(245, 158, 11, 0.1);
        color: #d97706;
    }
    .orphan-toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        padding: 0.75rem 1rem;
        border-radius: 0.5rem;
        border: 1px solid var(--adm-border);
        background: var(--adm-surface-alt);
    }
    .orphan-select-all {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        font-size: var(--adm-fs-sm);
        font-weight: 600;
        color: var(--adm-text);
        cursor: pointer;
    }
    .col-check {
        width: 36px;
        text-align: center;
    }
    .orphan-thumb {
        width: 56px;
        height: 32px;
        object-fit: cover;
        border-radius: 4px;
        border: 1px solid var(--adm-border);
        background: var(--adm-surface-alt);
    }
</style>
