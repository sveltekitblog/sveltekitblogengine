/**
 * Copyright (C) 2026 SvelteKit Blog Engine
 *
 * Shared Marked parser configured with GFM, line breaks, and
 * a CommonMark CJK strong-emphasis inline extension so `**...**`
 * immediately followed by Korean/Japanese particles after punctuation
 * (e.g. `**"..."**입니다`, `**...)**과`) renders cleanly as <strong>.
 */

import { Marked, type TokenizerAndRendererExtension } from 'marked';

const cjkStrongExtension: TokenizerAndRendererExtension = {
    name: 'cjkStrong',
    level: 'inline',
    start(src: string) {
        return src.indexOf('**');
    },
    tokenizer(src: string) {
        const match = /^\*\*(?!\s)((?:[^*\n]|(?<!\*)\*(?!\*))+?)(?<!\s)\*\*/.exec(src);
        if (!match) return undefined;
        const raw = match[0];
        const inner = match[1];
        return {
            type: 'cjkStrong',
            raw,
            text: inner,
            tokens: this.lexer.inlineTokens(inner)
        };
    },
    renderer(token) {
        return `<strong>${this.parser.parseInline(token.tokens || [])}</strong>`;
    }
};

const adminMarked = new Marked({
    gfm: true,
    breaks: true
});

adminMarked.use({
    extensions: [cjkStrongExtension]
});

export function parseMarkdown(md: string): string {
    if (!md) return '';
    return adminMarked.parse(md) as string;
}
