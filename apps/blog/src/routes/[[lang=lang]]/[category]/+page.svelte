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
    import PostListGrid from "$lib/components/PostListGrid.svelte";
    import SeoHead from "$lib/components/SeoHead.svelte";
    import ImageModal from "$lib/components/ImageModal.svelte";
    import { t } from "$lib/i18n";
    import { hydrateCarousels } from "$lib/utils/carouselHydrator";
    import "$lib/styles/carousel.css";

    let { data } = $props();
    const { seo, settings, lang } = $derived(data);

    let cmsContentEl: HTMLElement | undefined = $state();
    let modalOpen = $state(false);
    let modalImageUrl = $state("");
    let modalImageAlt = $state("");

    $effect(() => {
        const isCms = data.type !== 'category' && data.type !== 'custom_page';
        const _content = (data as any)?.page?.content;
        if (!isCms || !cmsContentEl || !_content) return;
        return hydrateCarousels(cmsContentEl);
    });

    function handleCmsClick(event: MouseEvent) {
        const target = event.target as HTMLElement;
        const isCarouselImg = Boolean(target.closest(".skbe-carousel"));
        if (
            target.tagName === "IMG" &&
            !target.closest("a[href]") &&
            (target.hasAttribute("data-original") || isCarouselImg)
        ) {
            const img = target as HTMLImageElement;
            modalImageUrl = img.getAttribute("data-original") || img.src;
            modalImageAlt = img.alt || "";
            modalOpen = true;
        }
    }
    
    // 카테고리 슬러그에 해당하는 실제 다국어 카테고리명 찾기
    const categoryName = $derived(
        data.categories?.find((c: any) => c.slug === data.category)?.name || data.category
    );
</script>

<SeoHead {seo} {settings} />


{#if data.type === 'category'}
    <div class="category-page">
        <header class="category-header">
            <h1>{$t("blog.categories.title_label", { default: "카테고리: " })}{categoryName}</h1>
        </header>

        <PostListGrid 
            {data} 
            posts={data.posts} 
            page={data.page} 
            hasNextPage={data.hasNextPage} 
            baseUrl="/{data.category}" 
            fallbackMessage={$t("blog.categories.empty_posts", { default: "해당 카테고리에 글이 없습니다." })}
        />
    </div>
{:else if data.type === 'custom_page'}
    <div class="custom-page-container w-full max-w-[var(--max-width,1200px)] mx-auto px-4 py-8">
        {@html data.page.htmlContent}
    </div>
{:else}
    <!-- 정적 페이지 (cms_page) 분기 -->
    <div class="cms-page-container w-full max-w-[var(--max-width,1200px)] mx-auto px-4 py-8">
        <div
            class="prose max-w-none cms-post-content"
            bind:this={cmsContentEl}
            onclick={handleCmsClick}
            role="presentation"
        >
            {@html data.page.content}
        </div>
    </div>
{/if}

<ImageModal
    bind:isOpen={modalOpen}
    bind:imageUrl={modalImageUrl}
    imageAlt={modalImageAlt}
/>

<style>
    .category-page {
        max-width: var(--max-width, 1200px);
        margin: 0 auto;
        padding: 0 1rem;
    }
    .category-header {
        margin-bottom: 2rem;
        padding-bottom: 1rem;
        border-bottom: 2px solid var(--primary-color);
    }
    .category-header h1 {
        font-size: 2rem;
        margin: 0;
        color: var(--text-color);
    }
    :global(.cms-post-content figure) {
        display: table;
        margin: 1.25rem auto;
        text-align: center;
    }
    :global(.cms-post-content figure img),
    :global(.cms-post-content .skbe-carousel img) {
        margin: 0;
    }
    :global(.cms-post-content figcaption) {
        display: table-caption;
        caption-side: bottom;
        margin-top: 0.45rem;
        font-size: 0.84rem !important;
        line-height: 1.45 !important;
        color: #9ca3af;
        font-weight: 500;
        text-align: center;
    }
    :global(.cms-post-content figure[data-align="left"]) {
        margin-left: 0;
        margin-right: auto;
    }
    :global(.cms-post-content figure[data-align="right"]) {
        margin-left: auto;
        margin-right: 0;
    }
</style>
