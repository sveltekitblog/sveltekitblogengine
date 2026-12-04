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
    import type { PageData } from "./$types";
    import { enhance } from "$app/forms";
    import { Save, Plus, Trash2, Globe, AlertCircle } from "lucide-svelte";
    import Categoryi18nManager from "$lib/components/settings/Categoryi18nManager.svelte";
    import DictionaryEditor from "$lib/components/settings/DictionaryEditor.svelte";
    import { t } from "$lib/i18n.svelte";

    let { data } = $props<{ data: PageData }>();
    let languages = $derived(data.languages);
    let categories = $derived(data.categories);
    let ui_dictionary = $derived(data.ui_dictionary);

    let isAdding = $state(false);
</script>

<div class="header">
    <h1><Globe size={32} /> {t("admin.lang.title")}</h1>
    <p>{t("admin.lang.subtitle")}</p>
</div>

<div class="card">
    <div class="flex justify-between items-center mb-4">
        <h2>{t("admin.lang.list_title")}</h2>
        <div class="flex gap-2">
            <form method="POST" action="?/forceSync" use:enhance={() => {
                return async ({ result }) => {
                    if (result.type === 'success') {
                        alert(t('admin.languages.sync_success_alert'));
                    } else if (result.type === 'failure') {
                        alert(t('admin.languages.sync_fail_alert'));
                    } else if (result.type === 'error') {
                        alert(t('admin.languages.sync_fail_alert') + ': ' + result.error.message);
                    }
                };
            }}>
                <button type="submit" class="btn warning flex items-center gap-1.5" title={t("admin.languages.force_sync_tooltip")}>
                    <span>🔄</span>
                    {t("admin.languages.force_sync_btn")}
                </button>
            </form>
            <button class="btn primary" onclick={() => (isAdding = !isAdding)}>
                <Plus size={16} />
                {t("admin.lang.add_btn")}
            </button>
        </div>
    </div>

    {#if isAdding}
        <div class="edit-box fade-in">
            <h3>{t("admin.lang.add_form_title")}</h3>
            <form method="POST" action="?/save" use:enhance>
                <input type="hidden" name="action" value="add" />
                <div class="form-grid">
                    <div class="form-group">
                        <label>{t("admin.lang.code_label")}</label>
                        <input
                            type="text"
                            name="code"
                            required
                            placeholder={t("admin.lang.code_placeholder")}
                        />
                    </div>
                    <div class="form-group">
                        <label>{t("admin.lang.name_label")}</label>
                        <input type="text" name="name" required />
                    </div>
                    <div class="form-group check">
                        <label>
                            <input
                                type="checkbox"
                                name="is_default"
                                value="true"
                            />
                            {t("admin.lang.set_default")}
                        </label>
                    </div>
                </div>
                <div class="actions mt-4">
                    <button
                        type="button"
                        class="btn text"
                        onclick={() => (isAdding = false)}
                        >{t("admin.common.cancel")}</button
                    >
                    <button type="submit" class="btn primary"
                        ><Save size={16} /> {t("admin.lang.add_submit")}</button
                    >
                </div>
            </form>
        </div>
    {/if}

    <div class="lang-list">
        {#each languages as lang}
            <div class="lang-item">
                <form
                    method="POST"
                    action="?/save"
                    use:enhance
                    class="flex-form"
                >
                    <input type="hidden" name="action" value="update" />
                    <input type="hidden" name="code" value={lang.code} />
                    <div class="lang-card-top">
                        <div class="lang-info">
                            <span class="lang-code font-mono">{lang.code}</span>
                            {#if lang.is_default}
                                <span class="badge">{t("admin.lang.default_badge")}</span>
                            {/if}
                        </div>
                        <div class="lang-actions">
                            <button
                                type="submit"
                                class="btn icon"
                                title={t("admin.lang.save_title")}
                                ><Save size={16} /></button
                            >
                        </div>
                    </div>
                    <div class="lang-fields">
                        <input
                            type="text"
                            name="name"
                            bind:value={lang.name}
                            aria-label={t("admin.lang.name_label")}
                            required
                        />
                        <label class="default-check" title={t("admin.lang.field_default")}>
                            <input
                                type="checkbox"
                                name="is_default"
                                value="true"
                                checked={lang.is_default === 1}
                                disabled={lang.is_default === 1}
                            />
                            <span>{t("admin.lang.default_badge")}</span>
                        </label>
                    </div>
                </form>
                <form method="POST" action="?/save" use:enhance class="delete-form">
                    <input type="hidden" name="action" value="delete" />
                    <input type="hidden" name="code" value={lang.code} />
                    <button
                        type="submit"
                        class="btn icon danger"
                        title={t("admin.lang.delete_title")}
                        disabled={lang.is_default === 1}
                        onclick={(e) => {
                            if (!confirm(t("admin.lang.delete_confirm")))
                                e.preventDefault();
                        }}
                    >
                        <Trash2 size={16} />
                    </button>
                </form>
            </div>
        {/each}
        {#if languages.length === 0}
            <div
                class="p-8 text-center text-slate-500 bg-slate-50 border border-slate-200 rounded-lg"
            >
                {t("admin.lang.empty")}
            </div>
        {/if}
    </div>
    <p class="fallback-dict-notice">
        <AlertCircle size={14} />
        <span>{t("admin.lang.fallback_dict_notice", { default: "미번역 안내 문구는 하단 UI 텍스트 사전(blog.mismatch.warning)에서 통합 관리됩니다." })}</span>
    </p>
</div>

<Categoryi18nManager {languages} {categories} />
<DictionaryEditor {languages} {ui_dictionary} />

<style>
    .header {
        margin-bottom: 2rem;
    }
    .header h1 {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        margin: 0 0 0.5rem 0;
        color: #1e293b;
    }
    .header p {
        color: #64748b;
        margin: 0;
    }

    .card {
        background: white;
        border-radius: 0.75rem;
        border: 1px solid #e2e8f0;
        padding: 1.5rem;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    }
    h2 {
        font-size: 1.25rem;
        margin: 0;
        color: #0f172a;
    }
    h3 {
        font-size: 1.1rem;
        margin: 0 0 1rem 0;
        color: #334155;
    }

    .edit-box {
        background: #f8fafc;
        border: 1px dashed #cbd5e1;
        border-radius: 0.5rem;
        padding: 1.5rem;
        margin-bottom: 2rem;
    }
    .fade-in {
        animation: fadeIn 0.3s ease-out;
    }
    @keyframes fadeIn {
        from {
            opacity: 0;
            transform: translateY(-5px);
        }
        to {
            opacity: 1;
            transform: translateY(0);
        }
    }

    .form-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 1rem;
    }
    .form-group label {
        display: block;
        font-size: 0.875rem;
        font-weight: 500;
        color: #475569;
        margin-bottom: 0.5rem;
    }
    .form-group input[type="text"] {
        width: 100%;
        padding: 0.6rem;
        border: 1px solid #cbd5e1;
        border-radius: 0.375rem;
    }
    .form-group input[type="text"]:focus {
        outline: 2px solid #3b82f6;
        border-color: transparent;
    }
    .form-group.check label {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        cursor: pointer;
        user-select: none;
    }

    .lang-list {
        display: flex;
        flex-direction: column;
        gap: 1rem;
    }
    .lang-item {
        display: flex;
        align-items: stretch;
        justify-content: space-between;
        gap: 1rem;
        padding: 1rem;
        background: #fff;
        border: 1px solid #e2e8f0;
        border-radius: 0.5rem;
        transition: border-color 0.2s;
    }
    .lang-item:hover {
        border-color: #cbd5e1;
    }
    .flex-form {
        display: flex;
        align-items: center;
        gap: 1.5rem;
        flex: 1;
    }
    .lang-info {
        width: 90px;
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-items: center;
        gap: 0.4rem;
        border-right: 1px solid #e2e8f0;
        padding-right: 1rem;
    }
    .lang-code {
        font-weight: 700;
        font-size: 1.25rem;
        color: #0f172a;
        text-transform: uppercase;
        letter-spacing: 0.05em;
    }
    .badge {
        background: #3b82f6;
        color: white;
        padding: 0.2rem 0.5rem;
        border-radius: 999px;
        font-size: 0.7rem;
        font-weight: 600;
        white-space: nowrap;
    }

    .lang-fields {
        display: flex;
        gap: 1rem;
        flex: 1;
        align-items: flex-end;
    }
    .lang-fields input[type="text"] {
        padding: 0.6rem;
        border: 1px solid #cbd5e1;
        border-radius: 0.375rem;
        background: #f8fafc;
        transition: all 0.2s;
    }
    .lang-fields input[type="text"]:focus {
        background: #fff;
        border-color: #3b82f6;
        outline: none;
        box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.1);
    }
    .lang-fields input[type="text"]:disabled {
        background: #e2e8f0;
        color: #94a3b8;
        cursor: not-allowed;
    }
    .lang-fields input[type="checkbox"] {
        width: 1.1rem;
        height: 1.1rem;
        cursor: pointer;
    }
    .lang-fields input[type="checkbox"]:disabled {
        cursor: not-allowed;
        opacity: 0.5;
    }

    .lang-actions {
        display: flex;
        align-items: flex-end;
        padding-bottom: 0.2rem;
    }

    .btn {
        padding: 0.5rem 1rem;
        border-radius: 0.375rem;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        cursor: pointer;
        border: none;
        font-size: 0.875rem;
        transition: all 0.2s;
    }
    .btn.primary {
        background: #10b981;
        color: white;
    }
    .btn.primary:hover {
        background: #059669;
        transform: translateY(-1px);
    }
    .btn.primary:active {
        transform: translateY(0);
    }
    .btn.text {
        background: transparent;
        color: #475569;
    }
    .btn.text:hover {
        background: #f1f5f9;
        color: #0f172a;
    }
    .btn.icon {
        padding: 0.6rem;
        background: #f1f5f9;
        color: #475569;
        border-radius: 0.375rem;
    }
    .btn.icon:hover {
        background: #e2e8f0;
        color: #0f172a;
    }
    .btn.icon:disabled {
        opacity: 0.4;
        cursor: not-allowed;
    }
    .btn.icon.danger {
        color: #ef4444;
        background: #fef2f2;
    }
    .btn.icon.danger:hover:not(:disabled) {
        background: #fee2e2;
        color: #b91c1c;
    }
    .mt-4 {
        margin-top: 1rem;
    }
    .flex {
        display: flex;
    }
    .justify-between {
        justify-content: space-between;
    }
    .items-center {
        align-items: center;
    }
    .mb-4 {
        margin-bottom: 1rem;
    }
    .font-mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas,
            monospace;
    }
    .gap-2 {
        gap: 0.5rem;
    }
    .btn.warning {
        background: #f59e0b;
        color: white;
    }
    .btn.warning:hover {
        background: #d97706;
        transform: translateY(-1px);
    }
    .btn.warning:active {
        transform: translateY(0);
    }

    /* === SKBE Admin 3-Theme & Typography Unification === */
    .header h1 {
        font-size: var(--adm-fs-h1);
        color: var(--adm-text);
    }
    .header p {
        font-size: var(--adm-fs-body);
        color: var(--adm-text-muted);
    }
    .card,
    .lang-item {
        background: var(--adm-surface);
        border-color: var(--adm-border);
        color: var(--adm-text);
    }
    .lang-item:hover {
        border-color: var(--adm-border-strong);
    }
    h2 {
        font-size: var(--adm-fs-h2);
        color: var(--adm-text);
    }
    h3 {
        font-size: var(--adm-fs-h3);
        color: var(--adm-text);
    }
    .edit-box {
        background: var(--adm-surface-alt);
        border-color: var(--adm-border-strong);
    }
    .form-group label {
        font-size: var(--adm-fs-sm);
        color: var(--adm-text);
    }
    .form-group input[type="text"],
    .lang-fields input[type="text"] {
        background: var(--adm-surface-alt);
        border-color: var(--adm-border-strong);
        color: var(--adm-text);
        font-size: var(--adm-fs-body);
    }
    .form-group input[type="text"]:focus,
    .lang-fields input[type="text"]:focus {
        background: var(--adm-surface);
        border-color: var(--adm-accent);
        outline-color: var(--adm-accent);
        box-shadow: 0 0 0 2px var(--adm-accent-soft);
    }
    .lang-fields input[type="text"]:disabled {
        background: var(--adm-surface-hover);
        color: var(--adm-text-subtle);
    }
    .lang-info {
        border-right-color: var(--adm-border);
    }
    .lang-code {
        font-size: var(--adm-fs-h2);
        color: var(--adm-text);
    }
    .badge {
        background: var(--adm-accent);
        color: var(--adm-accent-fg);
        font-size: var(--adm-fs-xs);
    }
    .btn {
        font-size: var(--adm-fs-sm);
    }
    .btn.primary {
        background: var(--adm-accent);
        color: var(--adm-accent-fg);
    }
    .btn.primary:hover {
        background: var(--adm-accent-hover);
    }
    .btn.text {
        color: var(--adm-text-muted);
    }
    .btn.text:hover,
    .btn.icon:hover {
        background: var(--adm-surface-hover);
        color: var(--adm-text);
    }
    .btn.icon {
        background: var(--adm-surface-alt);
        color: var(--adm-text-muted);
    }
    .btn.icon.danger {
        background: rgba(239, 68, 68, 0.12);
        color: #ef4444;
    }
    .btn.icon.danger:hover:not(:disabled) {
        background: rgba(239, 68, 68, 0.2);
    }

    /* === Compact 2-Row Language Card Grid & Fallback Notice === */
    .lang-list {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
        gap: 0.75rem;
    }
    .lang-item {
        position: relative;
        display: flex;
        flex-direction: column;
        padding: 0.85rem 0.95rem;
        gap: 0;
    }
    .flex-form {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: 0.65rem;
        width: 100%;
    }
    .lang-card-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
    }
    .lang-info {
        width: auto;
        flex-direction: row;
        align-items: center;
        justify-content: flex-start;
        gap: 0.5rem;
        border-right: none;
        padding-right: 0;
    }
    .lang-code {
        font-size: 1rem;
        line-height: 1;
    }
    .lang-actions {
        display: flex;
        align-items: center;
        padding-bottom: 0;
        margin-right: 2.35rem;
    }
    .delete-form {
        position: absolute;
        top: 0.85rem;
        right: 0.95rem;
        display: flex;
        align-items: center;
    }
    .lang-item .btn.icon {
        padding: 0.45rem;
    }
    .lang-fields {
        display: flex;
        align-items: center;
        gap: 0.65rem;
        min-width: 0;
    }
    .lang-fields input[type="text"] {
        flex: 1;
        min-width: 0;
        padding: 0.45rem 0.65rem;
    }
    .default-check {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        flex-shrink: 0;
        font-size: var(--adm-fs-xs);
        font-weight: 500;
        color: var(--adm-text-muted);
        white-space: nowrap;
        cursor: pointer;
        user-select: none;
        text-transform: none;
    }
    .default-check input[type="checkbox"] {
        width: 0.95rem;
        height: 0.95rem;
        margin: 0;
        accent-color: var(--adm-accent);
    }
    .fallback-dict-notice {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        margin: 0.9rem 0 0 0;
        font-size: var(--adm-fs-xs);
        color: var(--adm-text-muted);
    }
</style>
