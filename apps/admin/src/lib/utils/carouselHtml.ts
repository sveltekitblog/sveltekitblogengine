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

export interface CarouselSlide {
    src: string;
    alt?: string;
    originalUrl?: string | null;
    caption?: string | null;
    linkUrl?: string | null;
    linkTarget?: string | null;
}

export function escapeHtmlAttr(val: string): string {
    return val
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

export function unescapeHtmlAttr(val: string): string {
    return val
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
}

export function escapeHtmlText(val: string): string {
    return val
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

export function sanitizeHref(raw: string | null | undefined): string | null {
    if (!raw || typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (
        trimmed.startsWith("https://") ||
        trimmed.startsWith("http://") ||
        (trimmed.startsWith("/") && !trimmed.startsWith("//"))
    ) {
        return trimmed;
    }
    return null;
}

export function buildCarouselHtml(
    slides: CarouselSlide[],
    options?: { caption?: string | null; align?: string | null },
): string {
    if (!Array.isArray(slides) || slides.length === 0) return "";

    const cleanCaption = typeof options?.caption === "string" ? options.caption.trim() : "";
    const captionAttr = cleanCaption ? ` data-caption="${escapeHtmlAttr(cleanCaption)}"` : "";

    const lines = slides
        .filter((s) => s && typeof s.src === "string" && s.src.trim().length > 0)
        .map((slide) => {
            const src = escapeHtmlAttr(slide.src.trim());
            const alt = escapeHtmlAttr((slide.alt || "").trim());
            const origAttr = slide.originalUrl?.trim()
                ? ` data-original="${escapeHtmlAttr(slide.originalUrl.trim())}"`
                : "";
            const capAttr = slide.caption?.trim()
                ? ` data-caption="${escapeHtmlAttr(slide.caption.trim())}"`
                : "";
            const imgTag = `<img src="${src}" alt="${alt}"${origAttr}${capAttr} />`;

            const safeHref = sanitizeHref(slide.linkUrl);
            if (safeHref) {
                const targetAttr =
                    slide.linkTarget === "_blank"
                        ? ' target="_blank" rel="noopener noreferrer"'
                        : "";
                return `<a href="${escapeHtmlAttr(safeHref)}"${targetAttr}>${imgTag}</a>`;
            }
            return imgTag;
        });

    if (lines.length === 0) return "";

    return `<div class="skbe-carousel" data-skbe-carousel="true" data-align="center"${captionAttr}>\n${lines.join("\n")}\n</div>`;
}

function extractSlideFromImg(
    img: HTMLImageElement,
    anchor?: HTMLAnchorElement | null,
): CarouselSlide | null {
    const src = img.getAttribute("src")?.trim();
    if (!src) return null;

    const linkUrl = anchor ? sanitizeHref(anchor.getAttribute("href")) : null;
    const linkTarget = linkUrl && anchor ? anchor.getAttribute("target") || null : null;

    return {
        src,
        alt: img.getAttribute("alt") || "",
        originalUrl: img.getAttribute("data-original") || null,
        caption: img.getAttribute("data-caption") || "",
        linkUrl,
        linkTarget,
    };
}

export function parseCarouselElement(el: HTMLElement): {
    slides: CarouselSlide[];
    caption: string;
    align: string;
} {
    const slides: CarouselSlide[] = [];

    for (const child of Array.from(el.children)) {
        if (child.tagName === "IMG") {
            const slide = extractSlideFromImg(child as HTMLImageElement, null);
            if (slide) slides.push(slide);
        } else if (child.tagName === "A") {
            const anchor = child as HTMLAnchorElement;
            const img = anchor.querySelector("img");
            if (img) {
                const slide = extractSlideFromImg(img, anchor);
                if (slide) slides.push(slide);
            }
        } else if (child.tagName === "P") {
            for (const sub of Array.from(child.children)) {
                if (sub.tagName === "A") {
                    const anchor = sub as HTMLAnchorElement;
                    const img = anchor.querySelector("img");
                    if (img) {
                        const slide = extractSlideFromImg(img, anchor);
                        if (slide) slides.push(slide);
                    }
                } else if (sub.tagName === "IMG") {
                    const slide = extractSlideFromImg(sub as HTMLImageElement, null);
                    if (slide) slides.push(slide);
                }
            }
        }
    }

    return {
        slides,
        caption: el.getAttribute("data-caption") || "",
        align: "center",
    };
}

export function extractContentImageUrls(
    raw: string | null | undefined,
    contentType: string = "html",
): string[] {
    if (!raw || typeof raw !== "string") return [];
    const urls: string[] = [];
    const seen = new Set<string>();

    const addUrl = (candidate: string | undefined | null) => {
        if (!candidate) return;
        const clean = unescapeHtmlAttr(candidate.trim());
        if (clean && !seen.has(clean)) {
            seen.add(clean);
            urls.push(clean);
        }
    };

    if (contentType === "markdown") {
        const parts = raw.split(/^---\s*$/m);
        const body = parts.length >= 3 ? parts.slice(2).join("---") : raw;
        const mdAndImgRegex =
            /!\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)|<img[^>]+src=["']([^"']+)["']/gi;
        let match: RegExpExecArray | null;
        while ((match = mdAndImgRegex.exec(body)) !== null) {
            addUrl(match[1] || match[2]);
        }
        return urls;
    }

    const htmlImgRegex = /<img[^>]+src=["']([^"']+)["']/gi;
    let match: RegExpExecArray | null;
    while ((match = htmlImgRegex.exec(raw)) !== null) {
        addUrl(match[1]);
    }
    return urls;
}

export function resolveFeaturedImage(
    requested: unknown,
    htmlContent: string,
    fallbackFirst: string | undefined,
): string {
    const req = typeof requested === "string" ? requested.trim() : "";
    if (req) {
        const allUrls = extractContentImageUrls(htmlContent, "html");
        if (allUrls.includes(req)) {
            return req;
        }
    }
    return fallbackFirst || "";
}
