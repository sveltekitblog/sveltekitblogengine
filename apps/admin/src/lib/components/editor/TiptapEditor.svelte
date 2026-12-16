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
    import { onMount, onDestroy } from "svelte";
    import { t } from "$lib/i18n.svelte";
    import {
        Bold,
        Italic,
        Strikethrough,
        Code,
        Heading,
        AlignLeft,
        AlignCenter,
        AlignRight,
        AlignJustify,
        List,
        ListOrdered,
        FileCode,
        Link as LinkIcon,
        Image as ImageIcon,
        Youtube as YoutubeIcon,
        Minus,
        Quote,
        Type,
        Highlighter,
        CaseSensitive,
        ChevronDown,
        Upload as UploadIcon,
        Paperclip,
    } from "lucide-svelte";
    import { NodeSelection, TextSelection } from "@tiptap/pm/state";
    import ImageUploadModal from "$lib/components/editor/ImageUploadModal.svelte";
    import ImageEditModal from "$lib/components/editor/ImageEditModal.svelte";
    import CarouselEditModal from "$lib/components/editor/CarouselEditModal.svelte";
    import FileUploadModal from "$lib/components/editor/FileUploadModal.svelte";
    import type { CarouselSlide } from "$lib/utils/carouselHtml";
    import { createImageCarouselExtension } from "$lib/components/editor/extensions/imageCarousel";
    import {
        createFrameCaptionBar,
        isMediaFrameControlEvent,
    } from "$lib/components/editor/extensions/mediaFrameHelper";

    // Props
    interface Props {
        content?: string;
        category?: string;
        slug?: string;
        lang: string;
        saveOriginal?: boolean;
        featuredImage?: string;
        placeholder?: string;
        onUploadedKeys?: (keys: string[]) => void;
        onDirty?: () => void;
    }

    let {
        content = $bindable(""),
        category = $bindable("uncategorized"),
        slug = $bindable("new-post"),
        lang,
        saveOriginal = $bindable(false),
        featuredImage = $bindable(""),
        placeholder = "",
        onUploadedKeys,
        onDirty,
    }: Props = $props();

    const textColors = [
        "#000000",
        "#4B5563",
        "#EF4444",
        "#F59E0B",
        "#10B981",
        "#3B82F6",
        "#6366F1",
        "#8B5CF6",
    ];
    const highlightColors = [
        "#FDE047",
        "#BBF7D0",
        "#CFFAFE",
        "#FBCFE8",
        "#FFEDD5",
        "#DDD6FE",
    ];

    let editor = $state.raw<any>(null);
    let editorElement: HTMLElement;
    let lastInjectedHtml = "";
    let showImageModal = $state(false);
    let showFileModal = $state(false);
    let imageCounter = $state(0);

    // Image edit modal state
    let showImageEditModal = $state(false);
    let editingImage = $state<{
        pos: number;
        src: string;
        caption: string;
        alignment: string;
        linkUrl?: string;
        linkTargetBlank?: boolean;
    }>({ pos: 0, src: "", caption: "", alignment: "center", linkUrl: "", linkTargetBlank: false });

    // Carousel edit modal state
    let showCarouselEditModal = $state(false);
    let editingCarousel = $state<{
        pos: number;
        slides: CarouselSlide[];
        caption: string;
    }>({ pos: 0, slides: [], caption: "" });

    let activeColorPalette = $state<
        "text" | "highlight" | "heading" | "fontSize" | null
    >(null);

    const fontSizes = [
        "12px",
        "14px",
        "16px",
        "18px",
        "20px",
        "24px",
        "30px",
        "36px",
    ];
    const headingLevels = [2, 3, 4, 5, 6];

    function togglePalette(
        palette: "text" | "highlight" | "heading" | "fontSize",
    ) {
        activeColorPalette = activeColorPalette === palette ? null : palette;
    }

    function selectColor(color: string, isHighlight = false) {
        if (isHighlight) {
            editor?.chain().focus().setHighlight({ color }).run();
        } else {
            editor?.chain().focus().setColor(color).run();
        }
        activeColorPalette = null;
    }

    function selectFontSize(size: string | null) {
        let chain = editor?.chain().focus();
        if (!size) {
            chain.unsetFontSize().run();
        } else {
            if (editor?.isActive("heading")) {
                chain = chain.setParagraph();
            }
            chain.setFontSize(size).run();
        }
        activeColorPalette = null;
    }

    function selectHeading(level: number) {
        let chain = editor?.chain().focus();
        if (level === 0) {
            chain.setParagraph();
        } else {
            chain.unsetFontSize().toggleHeading({ level: level as any });
        }
        chain.run();
        activeColorPalette = null;
    }

    onMount(async () => {
        const [
            { Editor, Extension },
            { default: StarterKit },
            { default: Image },
            { default: Placeholder },
            { default: TextAlign },
            { TextStyle },
            { default: Color },
            { default: Highlight },
            { default: Youtube },
        ] = await Promise.all([
            import("@tiptap/core"),
            import("@tiptap/starter-kit"),
            import("@tiptap/extension-image"),
            import("@tiptap/extension-placeholder"),
            import("@tiptap/extension-text-align"),
            import("@tiptap/extension-text-style"),
            import("@tiptap/extension-color"),
            import("@tiptap/extension-highlight"),
            import("@tiptap/extension-youtube"),
        ]);

        const FontSize = TextStyle.extend({
            addAttributes() {
                return {
                    ...this.parent?.(),
                    fontSize: {
                        default: null,
                        parseHTML: (element) =>
                            element.style.fontSize.replace(/['\"]+/g, ""),
                        renderHTML: (attributes) => {
                            if (!attributes.fontSize) {
                                return {};
                            }
                            return {
                                style: `font-size: ${attributes.fontSize}`,
                            };
                        },
                    },
                };
            },
            addCommands() {
                return {
                    ...this.parent?.(),
                    setFontSize:
                        (fontSize: string) =>
                        ({ chain }: { chain: any }) => {
                            return chain()
                                .setMark("textStyle", { fontSize })
                                .run();
                        },
                    unsetFontSize:
                        () =>
                        ({ chain }: { chain: any }) => {
                            return chain()
                                .setMark("textStyle", { fontSize: null })
                                .removeEmptyTextStyle()
                                .run();
                        },
                } as any;
            },
        });

        // Extend Image to preserve data-original, data-align, and data-caption attributes
        // addNodeView() provides visual caption/alignment in the editor
        // renderHTML provides the <img> tag for getHTML() serialization
        const CustomImage = Image.extend({
            addAttributes() {
                return {
                    ...this.parent?.(),
                    "data-original": {
                        default: null,
                        parseHTML: (element) =>
                            element.getAttribute("data-original"),
                        renderHTML: (attributes) => {
                            if (!attributes["data-original"]) return {};
                            return {
                                "data-original": attributes["data-original"],
                            };
                        },
                    },
                    "data-align": {
                        default: null,
                        parseHTML: (element) =>
                            element.getAttribute("data-align"),
                        renderHTML: (attributes) => {
                            if (!attributes["data-align"]) return {};
                            return { "data-align": attributes["data-align"] };
                        },
                    },
                    "data-caption": {
                        default: null,
                        parseHTML: (element) =>
                            element.getAttribute("data-caption"),
                        renderHTML: (attributes) => {
                            if (!attributes["data-caption"]) return {};
                            return {
                                "data-caption": attributes["data-caption"],
                            };
                        },
                    },
                    "data-link-url": {
                        default: null,
                        parseHTML: (element) =>
                            element.getAttribute("data-link-url"),
                        renderHTML: (attributes) => {
                            if (!attributes["data-link-url"]) return {};
                            return {
                                "data-link-url": attributes["data-link-url"],
                            };
                        },
                    },
                    "data-link-target": {
                        default: null,
                        parseHTML: (element) =>
                            element.getAttribute("data-link-target"),
                        renderHTML: (attributes) => {
                            if (!attributes["data-link-target"]) return {};
                            return {
                                "data-link-target": attributes["data-link-target"],
                            };
                        },
                    },
                };
            },
            addNodeView() {
                return ({
                    node,
                    getPos,
                    editor: nodeEditor,
                }: {
                    node: any;
                    getPos: () => number | undefined;
                    editor: any;
                }) => {
                    let currentNode = node;

                    const wrapper = document.createElement("div");
                    wrapper.classList.add(
                        "skbe-media-frame",
                        "skbe-media-frame--single",
                    );
                    wrapper.dataset.align =
                        currentNode.attrs["data-align"] || "center";

                    const toolbar = document.createElement("div");
                    toolbar.classList.add("skbe-frame-toolbar");

                    const linkBadge = document.createElement("span");
                    linkBadge.classList.add("skbe-frame-badge", "is-link");
                    linkBadge.textContent = "🔗";

                    const featuredBtn = document.createElement("button");
                    featuredBtn.type = "button";
                    featuredBtn.classList.add("skbe-frame-btn", "skbe-frame-featured-btn");
                    featuredBtn.addEventListener("click", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        toggleFeaturedImage(currentNode.attrs.src || "");
                    });

                    const editBtn = document.createElement("button");
                    editBtn.type = "button";
                    editBtn.classList.add("skbe-frame-btn");
                    editBtn.textContent = `⚙️ ${t("admin.editor.frame_edit", { default: "설정" })}`;
                    editBtn.addEventListener("click", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const pos = getPos();
                        if (typeof pos !== "number") return;
                        const innerNode =
                            nodeEditor?.state?.doc?.nodeAt(pos) || currentNode;
                        openImageEditModal({
                            pos,
                            src: innerNode.attrs.src || "",
                            caption: innerNode.attrs["data-caption"] || "",
                            alignment: innerNode.attrs["data-align"] || "center",
                            linkUrl: innerNode.attrs["data-link-url"] || "",
                            linkTargetBlank:
                                innerNode.attrs["data-link-target"] === "_blank",
                        });
                    });

                    const deleteBtn = document.createElement("button");
                    deleteBtn.type = "button";
                    deleteBtn.classList.add("skbe-frame-btn", "is-danger");
                    deleteBtn.textContent = `🗑️ ${t("admin.editor.frame_delete", { default: "삭제" })}`;
                    deleteBtn.addEventListener("click", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const pos = getPos();
                        if (typeof pos !== "number") return;
                        const innerNode =
                            nodeEditor?.state?.doc?.nodeAt(pos) || currentNode;
                        if (
                            confirm(
                                t("admin.editor.confirm_delete", {
                                    default:
                                        "이미지를 삭제하시겠습니까?\n서버에서도 삭제됩니다.",
                                }),
                            )
                        ) {
                            deleteSingleImageAt(
                                pos,
                                innerNode.attrs.src || "",
                                innerNode.attrs["data-original"] || null,
                            );
                        }
                    });

                    toolbar.appendChild(linkBadge);
                    toolbar.appendChild(featuredBtn);
                    toolbar.appendChild(editBtn);
                    toolbar.appendChild(deleteBtn);
                    wrapper.appendChild(toolbar);

                    const stage = document.createElement("div");
                    stage.classList.add("skbe-single-editor-stage");
                    const img = document.createElement("img");
                    stage.appendChild(img);
                    stage.addEventListener("dblclick", (e) => {
                        if (isMediaFrameControlEvent(e)) return;
                        e.preventDefault();
                        e.stopPropagation();
                        const pos = getPos();
                        if (typeof pos !== "number") return;
                        const innerNode =
                            nodeEditor?.state?.doc?.nodeAt(pos) || currentNode;
                        openImageEditModal({
                            pos,
                            src: innerNode.attrs.src || "",
                            caption: innerNode.attrs["data-caption"] || "",
                            alignment: innerNode.attrs["data-align"] || "center",
                            linkUrl: innerNode.attrs["data-link-url"] || "",
                            linkTargetBlank:
                                innerNode.attrs["data-link-target"] === "_blank",
                        });
                    });
                    wrapper.appendChild(stage);

                    const captionBar = createFrameCaptionBar({
                        initialCaption: currentNode.attrs["data-caption"] || "",
                        placeholder: t("admin.editor.inline_caption_placeholder", {
                            default: "이미지 설명 입력 (선택사항)",
                        }),
                        emptyAttrValue: null,
                        captionAttrName: "data-caption",
                        editor: nodeEditor,
                        getPos,
                        getLatestNode: () => currentNode,
                    });
                    wrapper.appendChild(captionBar.dom);

                    const syncVisuals = () => {
                        wrapper.dataset.align =
                            currentNode.attrs["data-align"] || "center";
                        const srcVal = currentNode.attrs.src || "";
                        img.src = srcVal;
                        if (currentNode.attrs.alt) {
                            img.alt = currentNode.attrs.alt;
                        } else {
                            img.removeAttribute("alt");
                        }
                        featuredBtn.dataset.src = srcVal;
                        const isFeat = Boolean(
                            srcVal && (featuredImage || "").trim() === srcVal,
                        );
                        featuredBtn.classList.toggle("is-featured", isFeat);
                        featuredBtn.textContent = isFeat
                            ? `⭐ ${t("admin.editor.featured_active", { default: "대표" })}`
                            : `☆ ${t("admin.editor.featured_set", { default: "대표" })}`;

                        const linkUrl =
                            currentNode.attrs["data-link-url"] || "";
                        if (linkUrl) {
                            linkBadge.style.display = "inline-flex";
                            linkBadge.title = linkUrl;
                        } else {
                            linkBadge.style.display = "none";
                        }
                    };

                    syncVisuals();

                    return {
                        dom: wrapper,
                        update(updatedNode: any) {
                            if (updatedNode.type !== currentNode.type) {
                                return false;
                            }
                            currentNode = updatedNode;
                            syncVisuals();
                            captionBar.syncCaption(
                                updatedNode.attrs["data-caption"] || "",
                            );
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

        const ImageCarousel = createImageCarouselExtension({
            onOpenEdit: (info) => openCarouselEditModal(info),
            onDeleteRequest: (pos, slides) => {
                if (
                    confirm(
                        t("admin.editor.carousel_confirm_delete", {
                            default:
                                "캐러셀과 포함된 모든 이미지를 삭제하시겠습니까?\n서버에서도 삭제됩니다.",
                        }),
                    )
                ) {
                    deleteCarouselAt(pos, slides);
                }
            },
            getFeaturedImage: () => (featuredImage || "").trim(),
            onToggleFeatured: (src) => toggleFeaturedImage(src),
            featuredLabel: t("admin.editor.featured_set", { default: "대표" }),
            featuredActiveLabel: t("admin.editor.featured_active", { default: "대표" }),
            captionPlaceholder: t(
                "admin.editor.carousel_inline_caption_placeholder",
                { default: "캐러셀 설명 입력 (선택사항)" },
            ),
            editLabel: t("admin.editor.frame_edit", { default: "설정" }),
            deleteLabel: t("admin.editor.frame_delete", { default: "삭제" }),
        });

        // 미디어 프레임 바로 다음 문단 맨 앞에서 Backspace 시 2단계 선택 안전장치
        const MediaFrameKeymap = Extension.create({
            name: "mediaFrameKeymap",
            addKeyboardShortcuts() {
                return {
                    Backspace: ({ editor: keyEditor }: { editor: any }) => {
                        const { state } = keyEditor;
                        const { selection } = state;
                        if (!selection.empty) return false;

                        const resolvedFrom = selection.$from;
                        if (!resolvedFrom.parent.isTextblock || resolvedFrom.parentOffset !== 0) {
                            return false;
                        }
                        if (resolvedFrom.depth !== 1) return false;

                        const idx = resolvedFrom.index(0);
                        if (idx <= 0) return false;

                        const prevNode = state.doc.child(idx - 1);
                        if (
                            prevNode.type.name !== "image" &&
                            prevNode.type.name !== "imageCarousel"
                        ) {
                            return false;
                        }

                        const blockStart = resolvedFrom.before(1);
                        const blockEnd = resolvedFrom.after(1);
                        const prevPos = blockStart - prevNode.nodeSize;
                        const tr = state.tr;

                        // 프레임과 다음 본문 사이 빈 문단에서 Backspace 시 빈 줄만 정리
                        if (resolvedFrom.parent.content.size === 0) {
                            const nextNode =
                                blockEnd < state.doc.content.size
                                    ? state.doc.nodeAt(blockEnd)
                                    : null;
                            if (nextNode && nextNode.isTextblock) {
                                tr.delete(blockStart, blockEnd);
                                tr.setSelection(
                                    TextSelection.create(tr.doc, blockStart + 1),
                                );
                                keyEditor.view.dispatch(tr.scrollIntoView());
                                return true;
                            }
                        }

                        // 그 외 경우 즉시 삭제하지 않고 앞선 미디어 프레임을 1단계 선택
                        tr.setSelection(NodeSelection.create(tr.doc, prevPos));
                        keyEditor.view.dispatch(tr.scrollIntoView());
                        return true;
                    },
                };
            },
        });

        editor = new Editor({
            element: editorElement,
            extensions: [
                StarterKit.configure({
                    heading: {
                        levels: [2, 3, 4, 5, 6],
                    },
                    link: {
                        openOnClick: false,
                    },
                }),
                ImageCarousel,
                CustomImage.configure({
                    inline: false,
                    allowBase64: true,
                }),
                // Placeholder.configure({
                //     placeholder,
                // }),
                TextAlign.configure({
                    types: ["heading", "paragraph", "image"],
                }),
                Youtube.configure({
                    width: 840,
                    height: 480,
                    HTMLAttributes: {
                        class: 'w-full aspect-video rounded-lg shadow-lg',
                    },
                }),
                FontSize,
                Color,
                Highlight.configure({ multicolor: true }),
                MediaFrameKeymap,
            ],
            content: preprocessHtmlForEditor(content),
            editorProps: {
                attributes: {
                    class: "prose max-w-none focus:outline-none min-h-[400px] p-4",
                },
            },
            onUpdate: ({ editor }: { editor: any }) => {
                const newHtml = postprocessHtmlFromEditor(editor.getHTML());
                lastInjectedHtml = preprocessHtmlForEditor(newHtml);
                content = newHtml;
                onDirty?.();
            },
        });

        // Sync content if it was set before editor initialized
        if (content && editor) {
            const cleanContent = preprocessHtmlForEditor(content);
            if (cleanContent !== lastInjectedHtml && editor.getHTML() !== cleanContent) {
                lastInjectedHtml = cleanContent;
                editor.commands.setContent(cleanContent, { emitUpdate: false });
            }
        }
    });

    // 외부 content Prop의 반응형 변화(비동기 데이터 로딩 및 탭 전환)를 감지하여 에디터에 반영
    $effect(() => {
        if (editor && content !== undefined) {
            const cleanContent = preprocessHtmlForEditor(content);
            if (cleanContent !== lastInjectedHtml && editor.getHTML() !== cleanContent) {
                lastInjectedHtml = cleanContent;
                editor.commands.setContent(cleanContent, { emitUpdate: false });
            }
        }
    });

    // Close dropdowns on outside click
    $effect(() => {
        if (activeColorPalette) {
            const handleOutsideClick = (event: MouseEvent) => {
                const target = event.target as HTMLElement;
                if (!target.closest(".color-popover-container")) {
                    activeColorPalette = null;
                }
            };
            window.addEventListener("click", handleOutsideClick);
            return () =>
                window.removeEventListener("click", handleOutsideClick);
        }
    });

    function toggleFeaturedImage(src: string) {
        const clean = (src || "").trim();
        if (!clean) return;
        featuredImage = (featuredImage || "").trim() === clean ? "" : clean;
    }

    function syncFeaturedButtons() {
        if (!editorElement) return;
        const feat = (featuredImage || "").trim();
        const activeText = `⭐ ${t("admin.editor.featured_active", { default: "대표" })}`;
        const idleText = `☆ ${t("admin.editor.featured_set", { default: "대표" })}`;
        const buttons = editorElement.querySelectorAll<HTMLButtonElement>(
            ".skbe-frame-featured-btn",
        );
        buttons.forEach((btn) => {
            const btnSrc = (btn.dataset.src || "").trim();
            const isFeat = Boolean(feat && btnSrc && btnSrc === feat);
            btn.classList.toggle("is-featured", isFeat);
            btn.textContent = isFeat ? activeText : idleText;
        });
    }

    $effect(() => {
        const _feat = featuredImage;
        const _editor = editor;
        if (_editor) {
            syncFeaturedButtons();
        }
    });

    onDestroy(() => {
        if (editor) {
            editor.destroy();
        }
    });

    // Image Upload Logic
    function calculateImageCount() {
        let count = 0;
        let maxNum = 0;
        const scanSrc = (src: unknown) => {
            if (typeof src !== "string") return;
            const match = src.match(/-(\d{3,})\.[a-z0-9]+(?:[?#]|$)/i);
            if (match) {
                const num = parseInt(match[1], 10);
                if (!isNaN(num) && num > maxNum) {
                    maxNum = num;
                }
            }
        };
        if (editor) {
            editor.state.doc.descendants((node: any) => {
                if (node.type.name === "image") {
                    count++;
                    scanSrc(node.attrs?.src);
                } else if (node.type.name === "imageCarousel") {
                    const slides = Array.isArray(node.attrs?.slides)
                        ? node.attrs.slides
                        : [];
                    count += slides.length;
                    slides.forEach((s: any) => scanSrc(s?.src));
                }
                return true;
            });
        }
        return Math.max(count, maxNum) + 1;
    }

    function openImageModal() {
        imageCounter = calculateImageCount();
        showImageModal = true;
    }

    function insertBlockNodesCleanly(nodesToInsert: Array<Record<string, any>>) {
        if (!editor || nodesToInsert.length === 0) return;

        const { state } = editor;
        const resolvedFrom = state.selection.$from;
        const pmNodes = nodesToInsert.map((spec) => state.schema.nodeFromJSON(spec));

        if (
            resolvedFrom.depth === 1 &&
            resolvedFrom.parent.type.name === "paragraph" &&
            resolvedFrom.parent.content.size === 0
        ) {
            const from = resolvedFrom.before(1);
            const to = resolvedFrom.after(1);
            const tr = state.tr.replaceWith(from, to, pmNodes);
            const insertedSize = pmNodes.reduce((acc, n) => acc + n.nodeSize, 0);
            const afterPos = from + insertedSize;
            const afterNode = tr.doc.nodeAt(afterPos);

            if (!afterNode || !afterNode.isTextblock) {
                const paragraphType = state.schema.nodes.paragraph;
                if (paragraphType) {
                    tr.insert(afterPos, paragraphType.create());
                }
            }

            if (tr.doc.nodeAt(afterPos)?.isTextblock) {
                tr.setSelection(TextSelection.create(tr.doc, afterPos + 1));
            }
            editor.view.dispatch(tr.scrollIntoView());
            editor.view.focus();
            return;
        }

        editor.chain().focus().insertContent(nodesToInsert).run();
    }

    function handleImageInsert(
        imagesData: Array<{
            url: string;
            originalUrl?: string | null;
            alt?: string;
            caption?: string | null;
            linkUrl?: string | null;
            linkTargetBlank?: boolean;
        }>,
        caption: string,
        alignment: string,
        linkConfig?: { url: string; targetBlank: boolean } | null,
        insertMode: "single" | "carousel" = "single",
    ) {
        if (!editor || imagesData.length === 0) return;

        if (insertMode === "carousel" && imagesData.length >= 2) {
            const slides: CarouselSlide[] = imagesData.map((img) => {
                const rawLink = img.linkUrl !== undefined ? img.linkUrl : linkConfig?.url;
                const cleanLink = rawLink && rawLink.trim() ? rawLink.trim() : null;
                const isBlank =
                    img.linkUrl !== undefined
                        ? Boolean(img.linkTargetBlank)
                        : Boolean(linkConfig?.targetBlank);
                return {
                    src: img.url,
                    alt: img.alt || "",
                    originalUrl: img.originalUrl || null,
                    caption: img.caption !== undefined ? (img.caption || null) : (caption || null),
                    linkUrl: cleanLink,
                    linkTarget: cleanLink && isBlank ? "_blank" : null,
                };
            });

            insertBlockNodesCleanly([
                {
                    type: "imageCarousel",
                    attrs: {
                        slides,
                        caption: "",
                        align: "center",
                    },
                },
            ]);
            return;
        }

        const imageNodes = imagesData.map((img) => ({
            type: "image",
            attrs: {
                src: img.url,
                alt: img.alt || "",
                "data-original": img.originalUrl || null,
                "data-align": alignment || "center",
                "data-caption": caption || null,
                "data-link-url": linkConfig?.url || null,
                "data-link-target":
                    linkConfig?.url && linkConfig?.targetBlank ? "_blank" : null,
            },
        }));

        insertBlockNodesCleanly(imageNodes);
    }

    function handleFileInsert(fileData: { url: string; name: string; size: number }) {
        if (editor) {
            const formattedSize = formatSize(fileData.size);
            const fileHtml = `
                <a href="${fileData.url}" download="${fileData.name}" target="_blank" rel="noopener" class="file-attachment-card" data-file-size="${formattedSize}">
                    <span class="file-icon">📎</span>
                    <span class="file-details">
                        <span class="file-name">${fileData.name}</span>
                        <span class="file-size">${formattedSize}</span>
                    </span>
                    <span class="download-badge">Download</span>
                </a>
            `;
            editor.chain().focus().insertContent(fileHtml).run();
            editor.chain().focus().enter().run();
        }
    }

    function formatSize(bytes: number): string {
        if (bytes === 0) return "0 B";
        const k = 1024;
        const sizes = ["B", "KB", "MB"];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
    }

    // Image Edit Modal Logic
    function openImageEditModal(info: {
        pos: number;
        src: string;
        caption: string;
        alignment: string;
        linkUrl?: string;
        linkTargetBlank?: boolean;
    }) {
        editingImage = info;
        showImageEditModal = true;
    }

    function handleImageEditSave(
        caption: string,
        alignment: string,
        linkConfig?: { url: string; targetBlank: boolean } | null,
    ) {
        if (!editor) return;
        const pos = editingImage.pos;
        const node = editor.state.doc.nodeAt(pos);
        if (!node) return;

        // 이미지 노드 속성(캡션, 정렬 및 링크 정보)을 원자적으로 일괄 업데이트
        editor
            .chain()
            .focus()
            .command(({ tr }: { tr: any }) => {
                tr.setNodeMarkup(pos, undefined, {
                    ...node.attrs,
                    "data-caption": caption || null,
                    "data-align": alignment,
                    "data-link-url": linkConfig && linkConfig.url ? linkConfig.url : null,
                    "data-link-target": linkConfig && linkConfig.url && linkConfig.targetBlank ? "_blank" : null,
                });
                return true;
            })
            .run();

        showImageEditModal = false;
    }

    async function deleteMediaUrlsFromServer(urls: Array<string | null | undefined>) {
        const keySet = new Set<string>();
        for (const rawUrl of urls) {
            if (!rawUrl || typeof rawUrl !== "string") continue;
            const keyMatch = rawUrl.match(/\/images\/(.+)$/);
            if (!keyMatch) continue;
            const key = keyMatch[1];
            keySet.add(key);
            if (key.includes("/desktop/")) {
                keySet.add(key.replace("/desktop/", "/mobile/"));
                keySet.add(key.replace("/desktop/", "/thumbnail/"));
                keySet.add(key.replace("/desktop/", "/original/"));
            }
        }
        if (keySet.size === 0) return;

        try {
            await fetch("/api/media", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ keys: Array.from(keySet) }),
            });
        } catch (e) {
            console.error("이미지 서버 삭제 실패:", e);
        }
    }

    async function deleteSingleImageAt(
        pos: number,
        src: string,
        originalUrl?: string | null,
    ) {
        if (!editor) return;
        if (src && (featuredImage || "").trim() === src.trim()) {
            featuredImage = "";
        }
        await deleteMediaUrlsFromServer([src, originalUrl]);

        editor
            .chain()
            .focus()
            .command(({ tr }: { tr: any }) => {
                const node = tr.doc.nodeAt(pos);
                if (node) tr.delete(pos, pos + node.nodeSize);
                return true;
            })
            .run();
    }

    async function handleImageDelete() {
        await deleteSingleImageAt(editingImage.pos, editingImage.src);
        showImageEditModal = false;
    }

    function openCarouselEditModal(info: {
        pos: number;
        slides: CarouselSlide[];
        caption: string;
    }) {
        editingCarousel = info;
        showCarouselEditModal = true;
    }

    async function handleCarouselEditSave(
        updatedSlides: CarouselSlide[],
        updatedCaption: string,
        removedSlides: CarouselSlide[],
    ) {
        if (!editor) return;
        const pos = editingCarousel.pos;
        const node = editor.state.doc.nodeAt(pos);
        if (!node) return;

        if (removedSlides.length > 0) {
            const currFeat = (featuredImage || "").trim();
            if (currFeat && removedSlides.some((s) => s.src === currFeat)) {
                featuredImage = "";
            }
            const urlsToDelete = removedSlides.flatMap((s) => [s.src, s.originalUrl]);
            await deleteMediaUrlsFromServer(urlsToDelete);
        }

        editor
            .chain()
            .focus()
            .command(({ tr }: { tr: any }) => {
                tr.setNodeMarkup(pos, undefined, {
                    ...node.attrs,
                    slides: updatedSlides,
                    caption: updatedCaption,
                    align: "center",
                });
                return true;
            })
            .run();

        showCarouselEditModal = false;
    }

    async function deleteCarouselAt(pos: number, slides: CarouselSlide[]) {
        if (!editor) return;
        const currFeat = (featuredImage || "").trim();
        if (currFeat && (slides || []).some((s) => s.src === currFeat)) {
            featuredImage = "";
        }
        const urlsToDelete = (slides || []).flatMap((s) => [s.src, s.originalUrl]);
        await deleteMediaUrlsFromServer(urlsToDelete);

        editor
            .chain()
            .focus()
            .command(({ tr }: { tr: any }) => {
                const node = tr.doc.nodeAt(pos);
                if (node) tr.delete(pos, pos + node.nodeSize);
                return true;
            })
            .run();
    }

    async function handleCarouselDeleteAll(allSlides: CarouselSlide[]) {
        await deleteCarouselAt(editingCarousel.pos, allSlides);
        showCarouselEditModal = false;
    }

    function insertImage() {
        const url = prompt(t('admin.editor.prompt_image_url', { default: "이미지 URL을 입력하세요:" }));
        if (url) {
            const caption = prompt(t('admin.editor.prompt_image_caption', { default: "이미지 설명을 입력하세요 (선택사항):" }));
            if (editor) {
                insertBlockNodesCleanly([
                    {
                        type: "image",
                        attrs: {
                            src: url,
                            "data-align": "center",
                            "data-caption": caption || null,
                        },
                    },
                ]);
            }
        }
    }

    function insertLink() {
        const url = prompt(t('admin.editor.prompt_link_url', { default: "링크 URL을 입력하세요:" }));
        if (url && editor) {
            editor.chain().focus().setLink({ href: url }).run();
        }
    }

    function insertYouTube() {
        const url = prompt(t('admin.editor.prompt_youtube_url', { default: "YouTube URL을 입력하세요:" }));
        if (url && editor) {
            editor.chain().focus().setYoutubeVideo({ src: url }).run();
        }
    }

    // Tiptap 내부용: <a><img /></a> 구조를 <img data-link-url=".." /> 형태로 변환 (캐러셀 내부 제외)
    function preprocessHtmlForEditor(html: string): string {
        if (!html) return "";
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, "text/html");

        const imageLinks = doc.querySelectorAll("a[href] img");
        imageLinks.forEach((img) => {
            if (img.closest("[data-skbe-carousel]")) return;
            const anchor = img.closest("a");
            if (anchor) {
                img.setAttribute("data-link-url", anchor.getAttribute("href") || "");
                const target = anchor.getAttribute("target");
                if (target) {
                    img.setAttribute("data-link-target", target);
                } else {
                    img.removeAttribute("data-link-target");
                }
                anchor.replaceWith(img);
            }
        });
        return doc.body.innerHTML;
    }

    // DB 저장용: <img data-link-url=".." /> 구조를 <a><img /></a> 형태로 래핑 (캐러셀 내부 제외)
    function postprocessHtmlFromEditor(html: string): string {
        if (!html) return "";
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, "text/html");

        const images = doc.querySelectorAll("img[data-link-url]");
        images.forEach((img) => {
            if (img.closest("[data-skbe-carousel]")) return;
            const linkUrl = img.getAttribute("data-link-url");
            if (linkUrl) {
                const anchor = doc.createElement("a");
                anchor.setAttribute("href", linkUrl);
                const target = img.getAttribute("data-link-target");
                if (target) {
                    anchor.setAttribute("target", target);
                    anchor.setAttribute("rel", "noopener noreferrer");
                }
                img.replaceWith(anchor);
                anchor.appendChild(img);
            }
        });
        return doc.body.innerHTML;
    }
</script>

<div class="tiptap-editor">
    <!-- Editor Toolbar -->
    <div class="editor-toolbar sticky-toolbar">
        <!-- 텍스트 편집 -->
        <div class="toolbar-group">
            <button
                type="button"
                onclick={() => editor?.chain().focus().toggleBold().run()}
                class:active={editor?.isActive("bold")}
                title={t('admin.editor.tooltip_bold', { default: "굵게" })}
            >
                <Bold size={18} />
            </button>
            <button
                type="button"
                onclick={() => editor?.chain().focus().toggleItalic().run()}
                class:active={editor?.isActive("italic")}
                title={t('admin.editor.tooltip_italic', { default: "기울임" })}
            >
                <Italic size={18} />
            </button>
            <button
                type="button"
                onclick={() => editor?.chain().focus().toggleStrike().run()}
                class:active={editor?.isActive("strike")}
                title={t('admin.editor.tooltip_strike', { default: "취소선" })}
            >
                <Strikethrough size={18} />
            </button>
            <button
                type="button"
                onclick={() => editor?.chain().focus().toggleCode().run()}
                class:active={editor?.isActive("code")}
                title={t('admin.editor.tooltip_code', { default: "인라인 코드" })}
            >
                <Code size={18} />
            </button>
        </div>

        <!-- 제목 -->
        <div class="toolbar-group">
            <div class="color-popover-container">
                <button
                    type="button"
                    onclick={() => togglePalette("heading")}
                    class:active={activeColorPalette === "heading" ||
                        editor?.isActive("heading")}
                    title={t('admin.editor.tooltip_heading', { default: "제목" })}
                    class="dropdown-button"
                >
                    <Heading size={18} />
                    <ChevronDown size={12} />
                </button>
                {#if activeColorPalette === "heading"}
                    <div class="color-popover dropdown-popover">
                        {#each headingLevels as level}
                            <button
                                type="button"
                                class="dropdown-item"
                                class:active={editor?.isActive("heading", {
                                    level,
                                })}
                                onclick={() => selectHeading(level)}
                            >
                                Heading {level}
                            </button>
                        {/each}
                        <button
                            type="button"
                            class="dropdown-item"
                            onclick={() => selectHeading(0)}
                        >
                            {t('admin.editor.heading_normal', { default: "본문 (Normal)" })}
                        </button>
                    </div>
                {/if}
            </div>
        </div>

        <!-- 글자 크기 -->
        <div class="toolbar-group">
            <div class="color-popover-container">
                <button
                    type="button"
                    onclick={() => togglePalette("fontSize")}
                    class:active={activeColorPalette === "fontSize"}
                    title={t('admin.theme.font_size', { default: "글자 크기" })}
                    class="dropdown-button"
                >
                    <CaseSensitive size={18} />
                    <ChevronDown size={12} />
                </button>
                {#if activeColorPalette === "fontSize"}
                    <div class="color-popover dropdown-popover">
                        {#each fontSizes as size}
                            <button
                                type="button"
                                class="dropdown-item"
                                onclick={() => selectFontSize(size)}
                                style="font-size: {size}"
                            >
                                {size}
                            </button>
                        {/each}
                        <button
                            type="button"
                            class="dropdown-item"
                            onclick={() => selectFontSize("")}
                        >
                            {t('admin.editor.font_size_reset', { default: "초기화" })}
                        </button>
                    </div>
                {/if}
            </div>
        </div>

        <!-- 정렬 -->
        <div class="toolbar-group">
            <button
                type="button"
                onclick={() =>
                    editor?.chain().focus().setTextAlign("left").run()}
                class:active={editor?.isActive({ textAlign: "left" })}
                title={t('admin.editor.tooltip_align_left', { default: "왼쪽 정렬" })}
            >
                <AlignLeft size={18} />
            </button>
            <button
                type="button"
                onclick={() =>
                    editor?.chain().focus().setTextAlign("center").run()}
                class:active={editor?.isActive({ textAlign: "center" })}
                title={t('admin.editor.tooltip_align_center', { default: "가운데 정렬" })}
            >
                <AlignCenter size={18} />
            </button>
            <button
                type="button"
                onclick={() =>
                    editor?.chain().focus().setTextAlign("right").run()}
                class:active={editor?.isActive({ textAlign: "right" })}
                title={t('admin.editor.tooltip_align_right', { default: "오른쪽 정렬" })}
            >
                <AlignRight size={18} />
            </button>
            <button
                type="button"
                onclick={() =>
                    editor?.chain().focus().setTextAlign("justify").run()}
                class:active={editor?.isActive({ textAlign: "justify" })}
                title={t('admin.editor.tooltip_align_justify', { default: "양쪽 정렬" })}
            >
                <AlignJustify size={18} />
            </button>
        </div>

        <!-- 색상/강조 -->
        <div class="toolbar-group">
            <div class="color-popover-container">
                <button
                    type="button"
                    class="color-button main"
                    class:active={activeColorPalette === "text"}
                    onclick={() => togglePalette("text")}
                    title={t('admin.theme.text_color', { default: "글자 색상" })}
                >
                    <Type size={18} />
                    <div
                        class="color-indicator"
                        style="background: {editor?.getAttributes('textStyle')
                            .color || '#000'}"
                    ></div>
                </button>
                {#if activeColorPalette === "text"}
                    <div class="color-popover">
                        <div class="swatches">
                            {#each textColors as color}
                                <button
                                    type="button"
                                    class="swatch"
                                    style="background: {color}"
                                    onclick={() => selectColor(color)}
                                    title={color}
                                ></button>
                            {/each}
                        </div>
                        <label class="custom-color-label">
                            <input
                                type="color"
                                oninput={(e) =>
                                    selectColor(
                                        (e.target as HTMLInputElement).value,
                                    )}
                            />
                            <span>{t('admin.editor.custom_color', { default: "직접 선택" })}</span>
                        </label>
                    </div>
                {/if}
            </div>
            <div class="color-popover-container">
                <button
                    type="button"
                    class="color-button main"
                    class:active={activeColorPalette === "highlight"}
                    onclick={() => togglePalette("highlight")}
                    title={t('admin.editor.tooltip_highlight', { default: "배경 강조" })}
                >
                    <Highlighter size={16} />
                    <div
                        class="color-indicator"
                        style="background: {editor?.getAttributes('highlight')
                            .color || '#fde047'}"
                    ></div>
                </button>
                {#if activeColorPalette === "highlight"}
                    <div class="color-popover">
                        <div class="swatches">
                            {#each highlightColors as color}
                                <button
                                    type="button"
                                    class="swatch"
                                    style="background: {color}"
                                    onclick={() => selectColor(color, true)}
                                    title={color}
                                ></button>
                            {/each}
                        </div>
                        <label class="custom-color-label">
                            <input
                                type="color"
                                oninput={(e) =>
                                    selectColor(
                                        (e.target as HTMLInputElement).value,
                                        true,
                                    )}
                            />
                            <span>{t('admin.editor.custom_color', { default: "직접 선택" })}</span>
                        </label>
                    </div>
                {/if}
            </div>
        </div>

        <!-- 목록 -->
        <div class="toolbar-group">
            <button
                type="button"
                onclick={() => editor?.chain().focus().toggleBulletList().run()}
                class:active={editor?.isActive("bulletList")}
                title={t('admin.editor.tooltip_bullet_list', { default: "글머리 기호" })}
            >
                <List size={18} />
            </button>
            <button
                type="button"
                onclick={() =>
                    editor?.chain().focus().toggleOrderedList().run()}
                class:active={editor?.isActive("orderedList")}
                title={t('admin.editor.tooltip_ordered_list', { default: "번호 매기기" })}
            >
                <ListOrdered size={18} />
            </button>
            <button
                type="button"
                onclick={() => editor?.chain().focus().toggleCodeBlock().run()}
                class:active={editor?.isActive("codeBlock")}
                title={t('admin.editor.tooltip_code_block', { default: "코드 블록" })}
            >
                <FileCode size={18} />
            </button>
        </div>

        <!-- 링크 -->
        <div class="toolbar-group">
            <span class="group-label">{t('admin.editor.group_media_link', { default: "링크/미디어" })}</span>
            <button type="button" onclick={insertLink} title={t('admin.editor.tooltip_text_link', { default: "텍스트 링크" })} >
                <LinkIcon size={18} />
            </button>
            <button
                type="button"
                onclick={openImageModal}
                title={t('admin.editor.tooltip_image_upload', { default: "이미지 업로드" })}
            >
                <UploadIcon size={18} />
            </button>
            <button
                type="button"
                onclick={() => (showFileModal = true)}
                title={t('admin.editor.tooltip_file_upload', { default: "파일 첨부" })}
            >
                <Paperclip size={18} />
            </button>

            <button type="button" onclick={insertImage} title={t('admin.editor.tooltip_image_url', { default: "이미지 URL 삽입" })} >
                <ImageIcon size={18} />
            </button>
            <button type="button" onclick={insertYouTube} title={t('admin.editor.tooltip_youtube', { default: "YouTube 삽입" })} >
                <YoutubeIcon size={18} />
            </button>
        </div>

        <!-- 기타 -->
        <div class="toolbar-group">
            <button
                type="button"
                onclick={() =>
                    editor?.chain().focus().setHorizontalRule().run()}
                title={t('admin.editor.tooltip_hr', { default: "구분선" })}
            >
                <Minus size={18} />
            </button>
            <button
                type="button"
                onclick={() => editor?.chain().focus().toggleBlockquote().run()}
                class:active={editor?.isActive("blockquote")}
                title={t('admin.editor.tooltip_quote', { default: "인용" })}
            >
                <Quote size={18} />
            </button>
        </div>
    </div>

    <div bind:this={editorElement}></div>

    <ImageUploadModal
        bind:isOpen={showImageModal}
        category={category || "general"}
        slug={slug || "new-post"}
        {lang}
        imageCounter={imageCounter}
        defaultTargetBlank={true}
        onClose={() => (showImageModal = false)}
        onInsert={handleImageInsert}
        {onUploadedKeys}
    />

    <FileUploadModal
        bind:isOpen={showFileModal}
        {slug}
        onClose={() => (showFileModal = false)}
        onInsert={handleFileInsert}
        {onUploadedKeys}
    />

    <ImageEditModal
        bind:isOpen={showImageEditModal}
        currentSrc={editingImage.src}
        currentCaption={editingImage.caption}
        currentAlignment={editingImage.alignment}
        currentLinkUrl={editingImage.linkUrl}
        currentLinkTargetBlank={editingImage.linkTargetBlank}
        onSave={handleImageEditSave}
        onDelete={handleImageDelete}
        onClose={() => (showImageEditModal = false)}
    />

    <CarouselEditModal
        bind:isOpen={showCarouselEditModal}
        slides={editingCarousel.slides}
        caption={editingCarousel.caption}
        onSave={handleCarouselEditSave}
        onDeleteAll={handleCarouselDeleteAll}
        onClose={() => (showCarouselEditModal = false)}
    />
</div>

<style>
    .tiptap-editor {
        display: flex;
        flex-direction: column;
        background: white;
        border-radius: 0.5rem;
        border: 1px solid #e5e7eb;
    }

    .sticky-toolbar {
        position: sticky;
        top: 0;
        z-index: 50;
        background: #f9fafb;
    }

    .editor-toolbar {
        padding: 0.75rem;
        border-bottom: 1px solid #e5e7eb;
        background: #f9fafb;
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        align-items: center;
        border-radius: 0.5rem 0.5rem 0 0;
    }

    .toolbar-group {
        display: flex;
        gap: 0.25rem;
        align-items: center;
        padding: 0.25rem;
        border-right: 1px solid #e5e7eb;
    }

    .toolbar-group:last-child {
        border-right: none;
    }

    .toolbar-group button {
        padding: 0.375rem;
        border: none;
        background: transparent;
        cursor: pointer;
        border-radius: 4px;
        transition: all 0.15s;
        display: flex;
        align-items: center;
        justify-content: center;
        color: #374151;
    }

    .toolbar-group button:hover {
        background: #e5e7eb;
    }

    .toolbar-group button.active {
        background: #dbeafe;
        color: #2563eb;
    }

    .group-label {
        font-size: 0.75rem;
        color: #6b7280;
        margin-right: 0.25rem;
        font-weight: 500;
    }

    .color-popover-container {
        position: relative;
    }

    .color-button {
        position: relative;
        padding: 0.375rem !important;
    }

    .color-indicator {
        position: absolute;
        bottom: 2px;
        left: 50%;
        transform: translateX(-50%);
        width: 14px;
        height: 3px;
        border-radius: 2px;
    }

    .color-popover {
        position: absolute;
        top: calc(100% + 4px);
        left: 0;
        background: white;
        border: 1px solid #e5e7eb;
        border-radius: 8px;
        padding: 0.75rem;
        box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1);
        z-index: 50;
        min-width: 200px;
    }

    .dropdown-popover {
        min-width: 180px;
    }

    .dropdown-button {
        display: flex !important;
        align-items: center;
        gap: 4px;
    }

    .dropdown-item {
        width: 100%;
        padding: 0.5rem 0.75rem !important;
        text-align: left;
        border-radius: 4px;
        background: transparent !important;
        margin-bottom: 2px;
    }

    .dropdown-item:hover {
        background: #f3f4f6 !important;
    }

    .dropdown-item.active {
        background: #dbeafe !important;
        color: #2563eb;
    }

    .swatches {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 0.5rem;
        margin-bottom: 0.75rem;
    }

    .swatch {
        width: 32px;
        height: 32px;
        border-radius: 4px;
        border: 2px solid #e5e7eb;
        cursor: pointer;
        transition: transform 0.15s;
        padding: 0 !important;
    }

    .swatch:hover {
        transform: scale(1.1);
        border-color: #3b82f6;
    }

    .custom-color-label {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        cursor: pointer;
        font-size: 0.875rem;
        color: #374151;
    }

    .custom-color-label input[type="color"] {
        width: 32px;
        height: 32px;
        border: none;
        cursor: pointer;
        border-radius: 4px;
    }

    :global(.tiptap-editor .ProseMirror) {
        outline: none;
        min-height: 400px;
        max-height: calc(100vh - 250px);
        overflow-y: auto;
    }

    :global(.tiptap-editor .ProseMirror p.is-editor-empty:first-child::before) {
        color: #9ca3af;
        content: attr(data-placeholder);
        float: left;
        height: 0;
        pointer-events: none;
    }

    :global(.tiptap-editor .ProseMirror img) {
        max-width: 100%;
        border-radius: 4px;
    }

    /* 통합 미디어 프레임 (단일 이미지 & 캐러셀 공용) */
    :global(.ProseMirror .skbe-media-frame) {
        position: relative;
        display: flex;
        flex-direction: column;
        width: fit-content;
        max-width: 100%;
        margin: 1.15rem auto;
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        background: #ffffff;
        overflow: hidden;
        transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    :global(.ProseMirror .skbe-media-frame--single[data-align="left"]) {
        margin-left: 0;
        margin-right: auto;
    }
    :global(.ProseMirror .skbe-media-frame--single[data-align="right"]) {
        margin-left: auto;
        margin-right: 0;
    }
    :global(.ProseMirror .skbe-media-frame--carousel) {
        width: 100%;
    }
    :global(.ProseMirror .skbe-media-frame.ProseMirror-selectednode) {
        border-color: #2563eb;
        box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.22);
    }

    :global(.ProseMirror .skbe-frame-toolbar) {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 0.35rem;
        padding: 0.35rem 0.5rem;
        background: #f8fafc;
        border-bottom: 1px solid #e2e8f0;
    }
    :global(.ProseMirror .skbe-frame-badge) {
        display: inline-flex;
        align-items: center;
        padding: 0.125rem 0.45rem;
        border-radius: 9999px;
        background: #e2e8f0;
        color: #334155;
        font-size: 0.72rem;
        font-weight: 700;
        line-height: 1.3;
        font-variant-numeric: tabular-nums;
        margin-right: auto;
    }
    :global(.ProseMirror .skbe-frame-badge.is-link) {
        margin-right: 0;
        background: #dbeafe;
        color: #1d4ed8;
    }
    :global(.ProseMirror .skbe-frame-btn) {
        padding: 0.2rem 0.5rem;
        font-size: 0.74rem;
        font-weight: 600;
        line-height: 1.3;
        border-radius: 5px;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #334155;
        cursor: pointer;
    }
    :global(.ProseMirror .skbe-frame-btn:hover) {
        background: #f1f5f9;
    }
    :global(.ProseMirror .skbe-frame-btn.is-featured) {
        background: #fef3c7;
        border-color: #f59e0b;
        color: #b45309;
    }
    :global(.ProseMirror .skbe-frame-btn.is-danger) {
        border-color: #fecaca;
        color: #dc2626;
    }
    :global(.ProseMirror .skbe-frame-btn.is-danger:hover) {
        background: #fef2f2;
    }

    :global(.ProseMirror .skbe-single-editor-stage) {
        display: flex;
        justify-content: center;
        background: #f8fafc;
    }
    :global(.ProseMirror .skbe-single-editor-stage img) {
        max-width: 100%;
        height: auto;
        display: block;
        margin: 0 !important;
        border-radius: 0;
    }

    :global(.ProseMirror .skbe-carousel-editor-stage) {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        width: fit-content;
        max-width: 100%;
        margin: 0 auto;
        background: transparent;
    }
    :global(.ProseMirror .skbe-carousel-editor-img) {
        display: block;
        max-width: 100%;
        max-height: 440px;
        width: auto;
        height: auto;
        object-fit: contain;
        margin: 0 !important;
        border-radius: 0;
    }
    :global(.ProseMirror .skbe-editor-nav-btn) {
        position: absolute;
        top: 50%;
        transform: translateY(-50%);
        z-index: 2;
        width: 34px;
        height: 34px;
        border-radius: 9999px;
        border: 1px solid rgba(255, 255, 255, 0.22);
        background: rgba(15, 23, 42, 0.3);
        color: #ffffff;
        backdrop-filter: blur(4px);
        font-size: 0.8rem;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background-color 0.18s ease;
    }
    :global(.ProseMirror .skbe-editor-nav-btn:hover) {
        background: rgba(15, 23, 42, 0.68);
    }
    :global(.ProseMirror .skbe-editor-nav-btn.is-prev) {
        left: 10px;
    }
    :global(.ProseMirror .skbe-editor-nav-btn.is-next) {
        right: 10px;
    }
    :global(.ProseMirror .skbe-editor-dots) {
        position: absolute;
        bottom: 10px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 2;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 9px;
        border-radius: 9999px;
        background: rgba(15, 23, 42, 0.3);
        backdrop-filter: blur(4px);
    }
    :global(.ProseMirror .skbe-editor-dot) {
        width: 7px;
        height: 7px;
        padding: 0;
        border: none;
        border-radius: 9999px;
        background: rgba(255, 255, 255, 0.5);
        cursor: pointer;
    }
    :global(.ProseMirror .skbe-editor-dot.is-active) {
        background: #ffffff;
        transform: scale(1.25);
    }

    :global(.ProseMirror .skbe-frame-caption-bar) {
        padding: 0.4rem 0.65rem;
        background: #ffffff;
        border-top: 1px solid #f1f5f9;
    }
    :global(.ProseMirror .skbe-frame-caption-input) {
        display: block;
        width: 100%;
        border: 1px solid transparent;
        border-radius: 5px;
        background: transparent;
        color: #475569;
        font-family: inherit;
        font-size: 0.84rem;
        font-weight: 500;
        line-height: 1.45;
        text-align: center;
        padding: 0.25rem 0.4rem;
        resize: none;
        overflow: hidden;
        outline: none;
        box-sizing: border-box;
    }
    :global(.ProseMirror .skbe-frame-caption-input::placeholder) {
        color: #94a3b8;
        font-weight: 400;
    }
    :global(.ProseMirror .skbe-frame-caption-input:focus) {
        background: #f8fafc;
        border-color: #cbd5e1;
    }
</style>
