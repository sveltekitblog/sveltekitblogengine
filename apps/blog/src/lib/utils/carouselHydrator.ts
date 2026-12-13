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

const PREV_SVG =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>';
const NEXT_SVG =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>';

function collectSlideNodes(carousel: HTMLElement): HTMLElement[] {
    const nodes: HTMLElement[] = [];
    for (const child of Array.from(carousel.children)) {
        if (child.tagName === "IMG") {
            nodes.push(child as HTMLElement);
        } else if (child.tagName === "A" && child.querySelector("img")) {
            nodes.push(child as HTMLElement);
        } else if (child.tagName === "P") {
            for (const sub of Array.from(child.children)) {
                if (
                    sub.tagName === "IMG" ||
                    (sub.tagName === "A" && sub.querySelector("img"))
                ) {
                    nodes.push(sub as HTMLElement);
                }
            }
        }
    }
    return nodes;
}

export function hydrateCarousels(
    root: HTMLElement | null | undefined,
): () => void {
    if (!root) return () => {};
    const cleanups: Array<() => void> = [];

    const carousels = root.querySelectorAll<HTMLElement>(
        ".skbe-carousel[data-skbe-carousel]",
    );

    carousels.forEach((carousel) => {
        if (carousel.dataset.carouselReady === "true") return;

        const slideContents = collectSlideNodes(carousel);
        if (slideContents.length === 0) return;

        carousel.dataset.carouselReady = "true";
        carousel.setAttribute("role", "region");
        carousel.setAttribute("aria-roledescription", "carousel");
        if (!carousel.getAttribute("aria-label")) {
            carousel.setAttribute("aria-label", "Image gallery");
        }
        carousel.tabIndex = 0;

        const legacyCaption = (carousel.getAttribute("data-caption") || "").trim();

        const viewport = document.createElement("div");
        viewport.className = "skbe-carousel-viewport";

        const track = document.createElement("div");
        track.className = "skbe-carousel-track";

        const slideImgs: Array<HTMLImageElement | null> = [];
        const slideCaptions: string[] = [];

        slideContents.forEach((node, idx) => {
            const slideEl = document.createElement("div");
            slideEl.className = "skbe-carousel-slide";

            const img =
                node.tagName === "IMG"
                    ? (node as HTMLImageElement)
                    : node.querySelector("img");
            if (img) {
                img.loading = idx === 0 ? "eager" : "lazy";
                img.decoding = "async";
                const slideCap = (img.getAttribute("data-caption") || "").trim();
                slideCaptions.push(slideCap || legacyCaption);
                slideImgs.push(img);
            } else {
                slideCaptions.push(legacyCaption);
                slideImgs.push(null);
            }

            slideEl.appendChild(node);
            track.appendChild(slideEl);
        });

        carousel.innerHTML = "";
        viewport.appendChild(track);
        carousel.appendChild(viewport);

        const total = slideContents.length;
        let activeIndex = 0;
        let scrollRaf = 0;
        let programmaticUntil = 0;
        let programmaticTarget = -1;

        let prevBtn: HTMLButtonElement | null = null;
        let nextBtn: HTMLButtonElement | null = null;
        let counterEl: HTMLSpanElement | null = null;
        let dotsWrap: HTMLDivElement | null = null;
        const dots: HTMLButtonElement[] = [];

        const captionEl = document.createElement("div");
        captionEl.className = "skbe-carousel-caption";
        captionEl.style.display = "none";
        carousel.appendChild(captionEl);

        const syncOverlayBounds = () => {
            const activeImg = slideImgs[activeIndex];
            if (!activeImg) return;
            const vpRect = viewport.getBoundingClientRect();
            const imgRect = activeImg.getBoundingClientRect();
            if (vpRect.width <= 0 || imgRect.width <= 0 || imgRect.height <= 0) {
                return;
            }

            const insetX =
                imgRect.width < vpRect.width - 4
                    ? Math.max(10, Math.round((vpRect.width - imgRect.width) / 2) + 10)
                    : 10;
            const insetTop =
                imgRect.height < vpRect.height - 4
                    ? Math.max(10, Math.round(imgRect.top - vpRect.top) + 10)
                    : 10;
            const insetBottom =
                imgRect.height < vpRect.height - 4
                    ? Math.max(10, Math.round(vpRect.bottom - imgRect.bottom) + 10)
                    : 10;

            if (prevBtn) prevBtn.style.left = `${insetX}px`;
            if (nextBtn) nextBtn.style.right = `${insetX}px`;
            if (counterEl) {
                counterEl.style.right = `${insetX}px`;
                counterEl.style.top = `${insetTop}px`;
            }
            if (dotsWrap) {
                dotsWrap.style.bottom = `${insetBottom}px`;
            }
        };

        const updateUi = () => {
            if (counterEl) counterEl.textContent = `${activeIndex + 1} / ${total}`;
            dots.forEach((dot, idx) => {
                dot.setAttribute(
                    "aria-current",
                    idx === activeIndex ? "true" : "false",
                );
            });
            const capText = slideCaptions[activeIndex] || "";
            captionEl.textContent = capText;
            captionEl.style.display = capText ? "" : "none";
            requestAnimationFrame(syncOverlayBounds);
        };

        const goTo = (index: number, behavior: ScrollBehavior = "smooth") => {
            const wrapped = ((index % total) + total) % total;
            activeIndex = wrapped;
            programmaticTarget = wrapped;
            programmaticUntil = Date.now() + 480;
            const width = track.clientWidth || viewport.clientWidth;
            track.scrollTo({ left: wrapped * width, behavior });
            updateUi();
        };

        if (total > 1) {
            prevBtn = document.createElement("button");
            prevBtn.type = "button";
            prevBtn.className = "skbe-carousel-btn skbe-carousel-prev";
            prevBtn.setAttribute("aria-label", "Previous slide");
            prevBtn.innerHTML = PREV_SVG;
            const onPrev = (e: MouseEvent) => {
                e.preventDefault();
                e.stopPropagation();
                goTo(activeIndex - 1);
            };
            prevBtn.addEventListener("click", onPrev);
            viewport.appendChild(prevBtn);

            nextBtn = document.createElement("button");
            nextBtn.type = "button";
            nextBtn.className = "skbe-carousel-btn skbe-carousel-next";
            nextBtn.setAttribute("aria-label", "Next slide");
            nextBtn.innerHTML = NEXT_SVG;
            const onNext = (e: MouseEvent) => {
                e.preventDefault();
                e.stopPropagation();
                goTo(activeIndex + 1);
            };
            nextBtn.addEventListener("click", onNext);
            viewport.appendChild(nextBtn);

            counterEl = document.createElement("span");
            counterEl.className = "skbe-carousel-counter";
            viewport.appendChild(counterEl);

            dotsWrap = document.createElement("div");
            dotsWrap.className = "skbe-carousel-dots";
            for (let i = 0; i < total; i++) {
                const dot = document.createElement("button");
                dot.type = "button";
                dot.className = "skbe-carousel-dot";
                dot.setAttribute("aria-label", `Slide ${i + 1}`);
                const onDot = (e: MouseEvent) => {
                    e.preventDefault();
                    e.stopPropagation();
                    goTo(i);
                };
                dot.addEventListener("click", onDot);
                dots.push(dot);
                dotsWrap.appendChild(dot);
                cleanups.push(() => dot.removeEventListener("click", onDot));
            }
            viewport.appendChild(dotsWrap);

            const onScroll = () => {
                if (scrollRaf) cancelAnimationFrame(scrollRaf);
                scrollRaf = requestAnimationFrame(() => {
                    const width = track.clientWidth;
                    if (width > 0) {
                        const idx = Math.round(track.scrollLeft / width);
                        if (Date.now() < programmaticUntil && idx !== programmaticTarget) {
                            return;
                        }
                        if (idx === programmaticTarget) {
                            programmaticUntil = 0;
                        }
                        if (idx !== activeIndex && idx >= 0 && idx < total) {
                            activeIndex = idx;
                            updateUi();
                        }
                    }
                });
            };
            track.addEventListener("scroll", onScroll, { passive: true });

            const onKeydown = (e: KeyboardEvent) => {
                if (e.key === "ArrowLeft") {
                    e.preventDefault();
                    goTo(activeIndex - 1);
                } else if (e.key === "ArrowRight") {
                    e.preventDefault();
                    goTo(activeIndex + 1);
                }
            };
            carousel.addEventListener("keydown", onKeydown);

            slideImgs.forEach((img) => {
                if (!img) return;
                const onLoad = () => syncOverlayBounds();
                img.addEventListener("load", onLoad);
                cleanups.push(() => img.removeEventListener("load", onLoad));
            });

            let resizeObserver: ResizeObserver | null = null;
            if (typeof ResizeObserver !== "undefined") {
                resizeObserver = new ResizeObserver(() => {
                    const width = track.clientWidth;
                    if (width > 0) {
                        track.scrollTo({
                            left: activeIndex * width,
                            behavior: "auto",
                        });
                    }
                    syncOverlayBounds();
                });
                resizeObserver.observe(viewport);
            }

            cleanups.push(() => {
                if (scrollRaf) cancelAnimationFrame(scrollRaf);
                prevBtn?.removeEventListener("click", onPrev);
                nextBtn?.removeEventListener("click", onNext);
                track.removeEventListener("scroll", onScroll);
                carousel.removeEventListener("keydown", onKeydown);
                resizeObserver?.disconnect();
            });
            updateUi();
        } else {
            updateUi();
        }
    });

    return () => {
        cleanups.forEach((fn) => fn());
    };
}
