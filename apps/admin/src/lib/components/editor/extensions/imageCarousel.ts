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

import { Node } from "@tiptap/core";
import {
    parseCarouselElement,
    sanitizeHref,
    type CarouselSlide,
} from "../../../utils/carouselHtml";
import {
    isMediaFrameControlEvent,
    moveCursorAfterFrame,
} from "./mediaFrameHelper";

export interface ImageCarouselExtensionOptions {
    onOpenEdit: (info: {
        pos: number;
        slides: CarouselSlide[];
        caption: string;
    }) => void;
    onDeleteRequest: (pos: number, slides: CarouselSlide[]) => void;
    getFeaturedImage: () => string;
    onToggleFeatured: (src: string) => void;
    featuredLabel: string;
    featuredActiveLabel: string;
    captionPlaceholder: string;
    editLabel: string;
    deleteLabel: string;
}

function getEffectiveSlideCaption(nodeObj: any, idx: number): string {
    const slides = Array.isArray(nodeObj?.attrs?.slides)
        ? (nodeObj.attrs.slides as CarouselSlide[])
        : [];
    const slideCap = slides[idx]?.caption;
    if (typeof slideCap === "string" && slideCap.length > 0) {
        return slideCap;
    }
    const legacy = nodeObj?.attrs?.caption;
    return typeof legacy === "string" ? legacy : "";
}

export function createImageCarouselExtension(
    options: ImageCarouselExtensionOptions,
) {
    return Node.create({
        name: "imageCarousel",
        group: "block",
        atom: true,
        selectable: true,
        draggable: true,
        priority: 1000,

        addAttributes() {
            return {
                slides: {
                    default: [] as CarouselSlide[],
                },
                caption: {
                    default: "",
                },
                align: {
                    default: "center",
                },
            };
        },

        parseHTML() {
            return [
                {
                    tag: "div[data-skbe-carousel]",
                    getAttrs: (dom) => {
                        if (!(dom instanceof HTMLElement)) return false;
                        const parsed = parseCarouselElement(dom);
                        if (parsed.slides.length === 0) return false;
                        return {
                            slides: parsed.slides,
                            caption: parsed.caption,
                            align: "center",
                        };
                    },
                },
            ];
        },

        renderHTML({ node }) {
            const slides = Array.isArray(node.attrs.slides)
                ? (node.attrs.slides as CarouselSlide[])
                : [];
            const legacyCaption =
                typeof node.attrs.caption === "string"
                    ? node.attrs.caption.trim()
                    : "";

            const children: any[] = [];
            for (const slide of slides) {
                if (!slide?.src) continue;
                const imgAttrs: Record<string, string> = {
                    src: slide.src,
                    alt: slide.alt || "",
                };
                if (slide.originalUrl) {
                    imgAttrs["data-original"] = slide.originalUrl;
                }
                if (typeof slide.caption === "string" && slide.caption.trim()) {
                    imgAttrs["data-caption"] = slide.caption.trim();
                }
                const imgSpec: any = ["img", imgAttrs];
                const safeHref = sanitizeHref(slide.linkUrl);
                if (safeHref) {
                    const anchorAttrs: Record<string, string> = {
                        href: safeHref,
                    };
                    if (slide.linkTarget === "_blank") {
                        anchorAttrs.target = "_blank";
                        anchorAttrs.rel = "noopener noreferrer";
                    }
                    children.push(["a", anchorAttrs, imgSpec]);
                } else {
                    children.push(imgSpec);
                }
            }

            const wrapperAttrs: Record<string, string> = {
                class: "skbe-carousel",
                "data-skbe-carousel": "true",
                "data-align": "center",
            };
            if (legacyCaption) {
                wrapperAttrs["data-caption"] = legacyCaption;
            }

            return ["div", wrapperAttrs, ...children];
        },

        addNodeView() {
            return ({ node, getPos, editor }: any) => {
                let currentNode = node;
                let activeIndex = 0;

                const wrapper = document.createElement("div");
                wrapper.classList.add(
                    "skbe-media-frame",
                    "skbe-media-frame--carousel",
                );
                wrapper.dataset.align = "center";

                // 상단 우측 컨트롤 바
                const toolbar = document.createElement("div");
                toolbar.classList.add("skbe-frame-toolbar");

                const counterBadge = document.createElement("span");
                counterBadge.classList.add("skbe-frame-badge");

                const linkBadge = document.createElement("span");
                linkBadge.classList.add("skbe-frame-badge", "is-link");
                linkBadge.textContent = "🔗";

                const featuredBtn = document.createElement("button");
                featuredBtn.type = "button";
                featuredBtn.classList.add("skbe-frame-btn", "skbe-frame-featured-btn");
                featuredBtn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const slides = Array.isArray(currentNode.attrs.slides)
                        ? (currentNode.attrs.slides as CarouselSlide[])
                        : [];
                    const currSlide = slides[activeIndex];
                    if (currSlide?.src) {
                        options.onToggleFeatured(currSlide.src);
                    }
                });

                const editBtn = document.createElement("button");
                editBtn.type = "button";
                editBtn.classList.add("skbe-frame-btn");
                editBtn.textContent = `⚙️ ${options.editLabel}`;
                editBtn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const pos = getPos();
                    if (typeof pos !== "number") return;
                    const docNode = editor?.state?.doc?.nodeAt(pos) || currentNode;
                    const slides = Array.isArray(docNode.attrs.slides)
                        ? (docNode.attrs.slides as CarouselSlide[])
                        : [];
                    options.onOpenEdit({
                        pos,
                        slides,
                        caption: docNode.attrs.caption || "",
                    });
                });

                const deleteBtn = document.createElement("button");
                deleteBtn.type = "button";
                deleteBtn.classList.add("skbe-frame-btn", "is-danger");
                deleteBtn.textContent = `🗑️ ${options.deleteLabel}`;
                deleteBtn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const pos = getPos();
                    if (typeof pos !== "number") return;
                    const docNode = editor?.state?.doc?.nodeAt(pos) || currentNode;
                    const slides = Array.isArray(docNode.attrs.slides)
                        ? (docNode.attrs.slides as CarouselSlide[])
                        : [];
                    options.onDeleteRequest(pos, slides);
                });

                toolbar.appendChild(counterBadge);
                toolbar.appendChild(linkBadge);
                toolbar.appendChild(featuredBtn);
                toolbar.appendChild(editBtn);
                toolbar.appendChild(deleteBtn);
                wrapper.appendChild(toolbar);

                // 중앙 캐러셀 미리보기 스테이지 (여백 없이 이미지 위 오버레이)
                const stage = document.createElement("div");
                stage.classList.add("skbe-carousel-editor-stage");

                const imgEl = document.createElement("img");
                imgEl.classList.add("skbe-carousel-editor-img");
                stage.appendChild(imgEl);

                const prevBtn = document.createElement("button");
                prevBtn.type = "button";
                prevBtn.classList.add("skbe-editor-nav-btn", "is-prev");
                prevBtn.textContent = "◀";
                prevBtn.setAttribute("aria-label", "Previous slide");

                const nextBtn = document.createElement("button");
                nextBtn.type = "button";
                nextBtn.classList.add("skbe-editor-nav-btn", "is-next");
                nextBtn.textContent = "▶";
                nextBtn.setAttribute("aria-label", "Next slide");

                const dotsEl = document.createElement("div");
                dotsEl.classList.add("skbe-editor-dots");

                stage.appendChild(prevBtn);
                stage.appendChild(nextBtn);
                stage.appendChild(dotsEl);
                stage.addEventListener("dblclick", (e) => {
                    if (isMediaFrameControlEvent(e)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const pos = getPos();
                    if (typeof pos !== "number") return;
                    const docNode = editor?.state?.doc?.nodeAt(pos) || currentNode;
                    const slides = Array.isArray(docNode.attrs.slides)
                        ? (docNode.attrs.slides as CarouselSlide[])
                        : [];
                    options.onOpenEdit({
                        pos,
                        slides,
                        caption: docNode.attrs.caption || "",
                    });
                });

                wrapper.appendChild(stage);

                // 하단 슬라이드별 인라인 평문 캡션 입력창
                const captionBar = document.createElement("div");
                captionBar.classList.add("skbe-frame-caption-bar");

                const textarea = document.createElement("textarea");
                textarea.rows = 1;
                textarea.classList.add("skbe-frame-caption-input");
                textarea.placeholder = `#1 ${options.captionPlaceholder}`;
                textarea.value = getEffectiveSlideCaption(currentNode, 0);
                textarea.setAttribute("aria-label", options.captionPlaceholder);
                captionBar.appendChild(textarea);
                wrapper.appendChild(captionBar);

                let isComposing = false;

                const autoGrow = () => {
                    textarea.style.height = "auto";
                    textarea.style.height = `${Math.max(24, textarea.scrollHeight)}px`;
                };

                const commitSlideCaption = (shouldTrim: boolean) => {
                    if (typeof getPos !== "function") return;
                    const pos = getPos();
                    if (typeof pos !== "number") return;

                    const docNode = editor?.state?.doc?.nodeAt(pos) || currentNode;
                    if (!docNode) return;

                    const slides = Array.isArray(docNode.attrs.slides)
                        ? (docNode.attrs.slides as CarouselSlide[])
                        : [];
                    if (slides.length === 0) return;

                    const targetIdx = Math.max(
                        0,
                        Math.min(slides.length - 1, activeIndex),
                    );

                    let raw = textarea.value;
                    if (shouldTrim) {
                        raw = raw.trim();
                        if (textarea.value !== raw) {
                            textarea.value = raw;
                            autoGrow();
                        }
                    }

                    const nextSlideCap = raw.length > 0 ? raw : null;
                    const legacyOuterCap =
                        typeof docNode.attrs.caption === "string"
                            ? docNode.attrs.caption
                            : "";
                    const currentEffective =
                        slides[targetIdx]?.caption ??
                        (legacyOuterCap || null);

                    if (
                        (slides[targetIdx]?.caption || null) === nextSlideCap &&
                        !legacyOuterCap
                    ) {
                        return;
                    }
                    if (currentEffective === nextSlideCap && !legacyOuterCap) {
                        return;
                    }

                    const nextSlides = slides.map((s, idx) => {
                        if (idx === targetIdx) {
                            return { ...s, caption: nextSlideCap };
                        }
                        // 레거시 공통 캡션이 있었던 경우, 다른 슬라이드에 기존 캡션을 보존 후 바깥 캡션 정리
                        if (legacyOuterCap && s.caption === undefined) {
                            return { ...s, caption: legacyOuterCap };
                        }
                        return s;
                    });

                    const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
                        ...docNode.attrs,
                        slides: nextSlides,
                        caption: "",
                    });
                    editor.view.dispatch(tr);
                };

                textarea.addEventListener("compositionstart", () => {
                    isComposing = true;
                });
                textarea.addEventListener("compositionend", () => {
                    isComposing = false;
                    autoGrow();
                    commitSlideCaption(false);
                });
                textarea.addEventListener("input", () => {
                    autoGrow();
                    if (!isComposing) {
                        commitSlideCaption(false);
                    }
                });
                textarea.addEventListener("blur", () => {
                    isComposing = false;
                    commitSlideCaption(true);
                });
                textarea.addEventListener("keydown", (e: KeyboardEvent) => {
                    if (
                        e.key === "Enter" &&
                        !e.shiftKey &&
                        !e.isComposing &&
                        !isComposing
                    ) {
                        e.preventDefault();
                        e.stopPropagation();
                        commitSlideCaption(true);
                        moveCursorAfterFrame(
                            editor,
                            getPos,
                            currentNode?.nodeSize || 1,
                        );
                    }
                });

                const renderStage = (forceCaptionSync: boolean) => {
                    const slides = Array.isArray(currentNode.attrs.slides)
                        ? (currentNode.attrs.slides as CarouselSlide[])
                        : [];
                    const total = slides.length;
                    if (total === 0) {
                        imgEl.removeAttribute("src");
                        counterBadge.textContent = "0 / 0";
                        linkBadge.style.display = "none";
                        featuredBtn.style.display = "none";
                        prevBtn.style.display = "none";
                        nextBtn.style.display = "none";
                        dotsEl.style.display = "none";
                        return;
                    }

                    activeIndex = ((activeIndex % total) + total) % total;
                    const activeSlide = slides[activeIndex];
                    imgEl.src = activeSlide.src || "";
                    imgEl.alt = activeSlide.alt || "";

                    featuredBtn.style.display = activeSlide.src ? "inline-flex" : "none";
                    featuredBtn.dataset.src = activeSlide.src || "";
                    const isFeatured = Boolean(
                        activeSlide.src &&
                            options.getFeaturedImage() === activeSlide.src,
                    );
                    featuredBtn.classList.toggle("is-featured", isFeatured);
                    featuredBtn.textContent = isFeatured
                        ? `⭐ ${options.featuredActiveLabel}`
                        : `☆ ${options.featuredLabel}`;

                    counterBadge.textContent = `${activeIndex + 1} / ${total}`;
                    if (activeSlide.linkUrl) {
                        linkBadge.style.display = "inline-flex";
                        linkBadge.title = activeSlide.linkUrl;
                    } else {
                        linkBadge.style.display = "none";
                    }

                    const showNav = total > 1;
                    prevBtn.style.display = showNav ? "flex" : "none";
                    nextBtn.style.display = showNav ? "flex" : "none";

                    dotsEl.innerHTML = "";
                    if (showNav) {
                        dotsEl.style.display = "inline-flex";
                        slides.forEach((_, idx) => {
                            const dot = document.createElement("button");
                            dot.type = "button";
                            dot.classList.add("skbe-editor-dot");
                            if (idx === activeIndex) {
                                dot.classList.add("is-active");
                            }
                            dot.setAttribute("aria-label", `Slide ${idx + 1}`);
                            dot.addEventListener("click", (e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                commitSlideCaption(true);
                                activeIndex = idx;
                                renderStage(true);
                            });
                            dotsEl.appendChild(dot);
                        });
                    } else {
                        dotsEl.style.display = "none";
                    }

                    textarea.placeholder = `#${activeIndex + 1} ${options.captionPlaceholder}`;
                    const nextCap = getEffectiveSlideCaption(
                        currentNode,
                        activeIndex,
                    );
                    if (
                        forceCaptionSync ||
                        (document.activeElement !== textarea &&
                            textarea.value !== nextCap)
                    ) {
                        textarea.value = nextCap;
                        autoGrow();
                    }
                };

                prevBtn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const slides = Array.isArray(currentNode.attrs.slides)
                        ? currentNode.attrs.slides
                        : [];
                    if (slides.length <= 1) return;
                    commitSlideCaption(true);
                    activeIndex = (activeIndex - 1 + slides.length) % slides.length;
                    renderStage(true);
                });

                nextBtn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const slides = Array.isArray(currentNode.attrs.slides)
                        ? currentNode.attrs.slides
                        : [];
                    if (slides.length <= 1) return;
                    commitSlideCaption(true);
                    activeIndex = (activeIndex + 1) % slides.length;
                    renderStage(true);
                });

                renderStage(true);
                requestAnimationFrame(() => autoGrow());

                return {
                    dom: wrapper,
                    update(updatedNode: any) {
                        if (updatedNode.type !== currentNode.type) {
                            return false;
                        }
                        currentNode = updatedNode;
                        renderStage(false);
                        return true;
                    },
                    stopEvent(event: Event) {
                        return isMediaFrameControlEvent(event);
                    },
                    ignoreMutation() {
                        return true;
                    },
                };
            };
        },
    });
}
