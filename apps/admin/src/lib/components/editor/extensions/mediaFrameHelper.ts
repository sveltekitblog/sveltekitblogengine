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

import { TextSelection } from "@tiptap/pm/state";

export function isMediaFrameControlEvent(event: Event): boolean {
    const target = event.target as HTMLElement | null;
    return Boolean(target && target.closest("textarea, button, a, input"));
}

export function moveCursorAfterFrame(
    editor: any,
    getPos: () => number | undefined,
    nodeSize: number,
) {
    if (!editor?.view || typeof getPos !== "function") return;
    const pos = getPos();
    if (typeof pos !== "number") return;

    const { state } = editor;
    const afterPos = pos + nodeSize;
    const tr = state.tr;
    const nextNode = tr.doc.nodeAt(afterPos);

    if (afterPos < tr.doc.content.size && nextNode && nextNode.isTextblock) {
        tr.setSelection(TextSelection.create(tr.doc, afterPos + 1));
    } else {
        const paragraphType = state.schema.nodes.paragraph;
        if (paragraphType) {
            tr.insert(afterPos, paragraphType.create());
            tr.setSelection(TextSelection.create(tr.doc, afterPos + 1));
        }
    }

    editor.view.dispatch(tr.scrollIntoView());
    editor.view.focus();
}

export interface FrameCaptionBarOptions {
    initialCaption: string;
    placeholder: string;
    emptyAttrValue: string | null;
    captionAttrName: string;
    editor: any;
    getPos: () => number | undefined;
    getLatestNode: () => any;
}

export function createFrameCaptionBar(options: FrameCaptionBarOptions) {
    const bar = document.createElement("div");
    bar.classList.add("skbe-frame-caption-bar");

    const textarea = document.createElement("textarea");
    textarea.rows = 1;
    textarea.classList.add("skbe-frame-caption-input");
    textarea.placeholder = options.placeholder;
    textarea.value = options.initialCaption || "";
    textarea.setAttribute("aria-label", options.placeholder);
    bar.appendChild(textarea);

    let isComposing = false;

    const autoGrow = () => {
        textarea.style.height = "auto";
        textarea.style.height = `${Math.max(24, textarea.scrollHeight)}px`;
    };

    const commitCaption = (shouldTrim: boolean) => {
        if (typeof options.getPos !== "function") return;
        const pos = options.getPos();
        if (typeof pos !== "number") return;

        const docNode = options.editor?.state?.doc?.nodeAt(pos) || options.getLatestNode();
        if (!docNode) return;

        let raw = textarea.value;
        if (shouldTrim) {
            raw = raw.trim();
            if (textarea.value !== raw) {
                textarea.value = raw;
                autoGrow();
            }
        }

        const nextAttr = raw.length > 0 ? raw : options.emptyAttrValue;
        const currentAttr = docNode.attrs?.[options.captionAttrName] ?? options.emptyAttrValue;
        if (currentAttr === nextAttr) return;

        const tr = options.editor.state.tr.setNodeMarkup(pos, undefined, {
            ...docNode.attrs,
            [options.captionAttrName]: nextAttr,
        });
        options.editor.view.dispatch(tr);
    };

    textarea.addEventListener("compositionstart", () => {
        isComposing = true;
    });

    textarea.addEventListener("compositionend", () => {
        isComposing = false;
        autoGrow();
        commitCaption(false);
    });

    textarea.addEventListener("input", () => {
        autoGrow();
        if (!isComposing) {
            commitCaption(false);
        }
    });

    textarea.addEventListener("blur", () => {
        isComposing = false;
        commitCaption(true);
    });

    textarea.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !isComposing) {
            e.preventDefault();
            e.stopPropagation();
            commitCaption(true);
            const latestNode = options.getLatestNode();
            moveCursorAfterFrame(options.editor, options.getPos, latestNode?.nodeSize || 1);
        }
    });

    requestAnimationFrame(() => autoGrow());

    return {
        dom: bar,
        textarea,
        syncCaption(nextValue: string) {
            const normalized = nextValue || "";
            if (document.activeElement !== textarea && textarea.value !== normalized) {
                textarea.value = normalized;
                autoGrow();
            }
        },
        autoGrow,
    };
}
