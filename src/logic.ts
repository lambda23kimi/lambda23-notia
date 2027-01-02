// Pure logic, free of Obsidian imports so it can be unit-tested:
// semantic pill colours, cover/icon value validation, block transforms.

// The .ts extension is required by the node --experimental-strip-types
// test runner, which resolves relative imports literally.
import {
	GENERATED_COVER_PREFIX, parseGeneratedCover, serializeGeneratedCover,
} from './cover-gen.ts';
import type { CoverGenParams } from './cover-gen.ts';

export type PillColor =
	| 'gray' | 'brown' | 'orange' | 'yellow' | 'green'
	| 'blue' | 'purple' | 'pink' | 'red';

export const PILL_COLORS: readonly PillColor[] = [
	'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red',
];

/** Normalise a property value for matching: trim, lower-case, collapse space. */
export function normalizeValue(value: string): string {
	return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

// Notion's own status/priority semantics, in the languages the corpus
// uses. Keys are normalised values; anything unlisted falls back to a
// stable hash so the same value always wears the same colour.
const SEMANTIC: Record<string, PillColor> = {
	// status: done family
	done: 'green', complete: 'green', completed: 'green', finished: 'green',
	shipped: 'green', resolved: 'green', '已完成': 'green', '完成': 'green',
	'完了': 'green', '済み': 'green',
	// status: in progress family
	'in progress': 'blue', 'in-progress': 'blue', doing: 'blue',
	working: 'blue', '进行中': 'blue', '处理中': 'blue', '進行中': 'blue',
	// status: not started family
	'not started': 'gray', todo: 'gray', 'to do': 'gray', backlog: 'gray',
	pending: 'gray', '未开始': 'gray', '待办': 'gray', '未着手': 'gray',
	// status: blocked / cancelled
	blocked: 'red', '阻塞': 'red', '受阻': 'red',
	cancelled: 'brown', canceled: 'brown', '已取消': 'brown', '取消': 'brown',
	// review / waiting
	'in review': 'purple', review: 'purple', '评审中': 'purple', '审核中': 'purple',
	waiting: 'yellow', '等待中': 'yellow', '挂起': 'yellow',
	'待处理': 'gray', '草稿': 'gray', '已归档': 'brown', '归档': 'brown',
	'已发布': 'green', '发布': 'green', '进行': 'blue',
	// empty group / no value: Bases labels the empty group "None"
	// (localised variants included) — it must stay quiet grey,
	// never hash into a colour that reads as a real status.
	none: 'gray', empty: 'gray', '无': 'gray', 'なし': 'gray',
	'없음': 'gray', 'ninguno': 'gray', 'aucun': 'gray', 'keine': 'gray',
	// priority
	urgent: 'red', critical: 'red', '紧急': 'red', '最高': 'red',
	high: 'orange', '高': 'orange', '高优先级': 'orange',
	medium: 'yellow', normal: 'yellow', '中': 'yellow', '中优先级': 'yellow',
	low: 'gray', '低': 'gray', '低优先级': 'gray',
};

/** Stable FNV-1a hash of a string, as an unsigned 32-bit integer. */
export function hashString(text: string): number {
	let hash = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		hash ^= text.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return hash >>> 0;
}

/**
 * Colour for a select/multi-select value. Known status/priority words
 * get their Notion semantic colour; everything else hashes into the
 * palette (gray excluded, so unknown values still look intentional).
 */
/** Key for a user-chosen pill colour: property + normalised value. */
export function pillColorKey(property: string, value: string): string {
	return `${property.trim().toLowerCase()}\u0000${normalizeValue(value)}`;
}

/** User override first, then the automatic semantic/hash colour. */
export function resolvePillColor(
	overrides: Record<string, PillColor> | undefined,
	property: string, value: string,
): PillColor {
	const override = overrides?.[pillColorKey(property, value)];
	return override && PILL_COLORS.includes(override)
		? override : pillColorForValue(value);
}

/** Drop hand-edited junk from stored overrides. */
export function sanitizePillColors(
	raw: unknown,
): Record<string, PillColor> {
	if (!raw || typeof raw !== 'object') return {};
	const out: Record<string, PillColor> = {};
	for (const [key, value] of Object.entries(raw)) {
		if (typeof value === 'string'
			&& (PILL_COLORS as readonly string[]).includes(value)) {
			out[key] = value as PillColor;
		}
	}
	return out;
}

export function pillColorForValue(value: string): PillColor {
	const key = normalizeValue(value);
	if (!key) return 'gray';
	const semantic = SEMANTIC[key];
	if (semantic) return semantic;
	const palette = PILL_COLORS.slice(1);
	return palette[hashString(key) % palette.length] ?? 'gray';
}

/**
 * True when a value is a known status/priority word. The Bases list
 * view exposes values without property names, so only semantic
 * values may be pill-ified there — owner names stay plain text.
 */
export function isSemanticValue(value: string): boolean {
	return normalizeValue(value) in SEMANTIC;
}

/** First visible character of a title, for the Bases list icon chip. */
export function listInitial(title: string): string {
	const trimmed = title.trim();
	if (!trimmed) return '·';
	const first = [...trimmed][0] ?? '·';
	return /[a-z]/i.test(first) ? first.toUpperCase() : first;
}

/** Property keys that read as Notion select properties. */
const SELECT_KEYS = new Set([
	'status', 'priority', 'state', 'stage', 'severity', 'category',
	'categories', 'type', 'phase', 'level', '状态', '优先级', '分类', '类别',
	'进度', '阶段', '流程', 'progress', 'workflow',
]);

/** System properties that must never be coloured as select pills. */
const SYSTEM_KEYS = new Set([
	'cssclasses', 'cssclass', 'tags', 'aliases', 'cover', 'banner',
	'coverimage', 'bannerimage', 'icon', 'pageicon', 'emoji',
	'created', 'modified', 'date', 'due', 'publish', 'permalink',
]);

export function isSystemKey(key: string): boolean {
	return SYSTEM_KEYS.has(key.trim().toLowerCase());
}

/** Compatible frontmatter keys, in read-priority order. The hidden-row
 * set and the read set are the same list, so nothing renders twice. */
export const COVER_KEYS = ['cover', 'banner', 'coverImage', 'bannerImage'] as const;
export const ICON_KEYS = ['icon', 'pageIcon', 'emoji'] as const;

/** First present key + value from frontmatter (case-insensitive keys,
 * because Obsidian lower-cases data-property-key in the DOM). */
export function pickField(
	frontmatter: Record<string, unknown> | undefined,
	keys: readonly string[],
): { key: string; value: unknown } | null {
	if (!frontmatter) return null;
	for (const key of keys) {
		if (frontmatter[key] !== undefined && frontmatter[key] !== null
			&& frontmatter[key] !== '') {
			return { key, value: frontmatter[key] };
		}
	}
	const lower = new Map(Object.keys(frontmatter).map((k) => [k.toLowerCase(), k]));
	for (const key of keys) {
		const actual = lower.get(key.toLowerCase());
		if (actual && frontmatter[actual] !== '') {
			return { key: actual, value: frontmatter[actual] };
		}
	}
	return null;
}

/** Built-in cover presets: soft gradients plus quiet patterns.
 * Stored as plain frontmatter text (e.g. `cover: gradient-dawn`);
 * uninstalling leaves harmless text. All are CSS backgrounds, so
 * they cost no network, no files, and render identically offline.
 * Palette rule: light, low-saturation, no hard stops — the cover
 * sits behind a title and must never fight it. */
export const COVER_GRADIENTS: Record<string, string> = {
	'gradient-dawn': 'linear-gradient(120deg,#f2ddae 0%,#eec3ac 55%,#e3a7b4 100%)',
	'gradient-ocean': 'linear-gradient(120deg,#bfe0ea 0%,#a9c4e8 100%)',
	'gradient-forest': 'linear-gradient(120deg,#c4ddb2 0%,#9fc6ab 100%)',
	'gradient-dusk': 'linear-gradient(120deg,#a9b2dd 0%,#b3a4cc 100%)',
	'gradient-sand': 'linear-gradient(120deg,#f0e7d8 0%,#ddc9a8 100%)',
	'gradient-slate': 'linear-gradient(120deg,#c3ccd8 0%,#93a1b0 100%)',
	'gradient-rose': 'linear-gradient(120deg,#f6d9dc 0%,#eeb9c6 100%)',
	'gradient-mint': 'linear-gradient(120deg,#d3ecdd 0%,#a8d8c2 100%)',
	'gradient-sky': 'linear-gradient(180deg,#d8ecf7 0%,#aecfe8 100%)',
	'gradient-lilac': 'linear-gradient(120deg,#e3dcf2 0%,#c3b6e0 100%)',
	'gradient-peach': 'linear-gradient(120deg,#f9e2c8 0%,#f2c4a0 100%)',
	'gradient-mono': 'linear-gradient(120deg,#ececec 0%,#cfcfcf 100%)',
	'gradient-night': 'linear-gradient(120deg,#3a4356 0%,#232936 100%)',
	'pattern-dots': 'radial-gradient(circle at 1px 1px,rgba(90,80,60,.22) 1px,transparent 0) 0 0/18px 18px,#f3efe6',
	'pattern-grid': 'linear-gradient(rgba(90,80,60,.14) 1px,transparent 1px) 0 0/100% 22px,linear-gradient(90deg,rgba(90,80,60,.14) 1px,transparent 1px) 0 0/22px 100%,#f5f2ea',
	'pattern-diagonal': 'repeating-linear-gradient(45deg,#eef0ea 0 14px,#e2e6dc 14px 28px)',
	'pattern-waves': 'radial-gradient(circle at 50% 120%,#b9d4e4 0 38%,transparent 39%),radial-gradient(circle at 85% 130%,#9fc2da 0 34%,transparent 35%),linear-gradient(180deg,#e8f2f8,#d5e7f2)',
	'pattern-hills': 'radial-gradient(ellipse 90% 70% at 15% 115%,#b7d3ae 0 55%,transparent 56%),radial-gradient(ellipse 80% 65% at 85% 120%,#93bd8f 0 55%,transparent 56%),linear-gradient(180deg,#eef5e9,#dcead4)',
	'pattern-sun': 'radial-gradient(circle at 82% 30%,#f4c97e 0 9%,rgba(244,201,126,.35) 10% 16%,transparent 17%),linear-gradient(180deg,#f7ecd8,#f0dcc0)',
};

export function isSelectKey(key: string): boolean {
	return SELECT_KEYS.has(key.trim().toLowerCase());
}

// ─── Cover / icon values ─────────────────────────────────────────────

export type CoverValue =
	| { kind: 'url'; url: string }
	| { kind: 'vault'; path: string }
	| { kind: 'gradient'; token: string; css: string }
	| { kind: 'generated'; params: CoverGenParams; value: string }
	| { kind: 'invalid' };

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;

/**
 * Validate a frontmatter `cover:` value. Only http(s) URLs and vault
 * image paths (optionally written as [[wikilink]] or ![embed]) pass;
 * other schemes (file:, javascript:, data:) are rejected outright.
 */
export function parseCoverValue(raw: unknown): CoverValue {
	if (typeof raw !== 'string') return { kind: 'invalid' };
	let value = raw.trim();
	if (!value) return { kind: 'invalid' };
	const gradient = COVER_GRADIENTS[value.toLowerCase()];
	if (gradient) return { kind: 'gradient', token: value.toLowerCase(), css: gradient };
	// Parametric generated cover: one parameter string, re-rendered
	// locally as SVG. Strict whitelist parsing lives in cover-gen;
	// anything outside it is invalid, never repaired into markup.
	if (value.toLowerCase().startsWith(GENERATED_COVER_PREFIX)) {
		const params = parseGeneratedCover(
			GENERATED_COVER_PREFIX + value.slice(GENERATED_COVER_PREFIX.length),
		);
		if (!params) return { kind: 'invalid' };
		return {
			kind: 'generated', params,
			value: serializeGeneratedCover(params),
		};
	}
	const wiki = /^!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(value);
	if (wiki?.[1]) value = wiki[1].trim();
	if (/^https?:\/\//i.test(value)) {
		try {
			const url = new URL(value);
			if (url.protocol === 'http:' || url.protocol === 'https:') {
				return { kind: 'url', url: url.toString() };
			}
		} catch {
			return { kind: 'invalid' };
		}
		return { kind: 'invalid' };
	}
	if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return { kind: 'invalid' };
	if (value.includes('..')) return { kind: 'invalid' };
	if (!IMAGE_EXT.test(value)) return { kind: 'invalid' };
	return { kind: 'vault', path: value.replace(/^\//, '') };
}

export type IconValue =
	| { kind: 'text'; text: string }
	| { kind: 'url'; url: string }
	| { kind: 'vault'; path: string }
	| { kind: 'invalid' };

/** Validate a frontmatter `icon:` value: short text/emoji or an image. */
export function parseIconValue(raw: unknown): IconValue {
	if (typeof raw !== 'string') return { kind: 'invalid' };
	const value = raw.trim();
	if (!value) return { kind: 'invalid' };
	const cover = parseCoverValue(value);
	if (cover.kind === 'url' || cover.kind === 'vault') return cover;
	// Emoji / short text only — a sentence is not an icon.
	if ([...value].length > 4) return { kind: 'invalid' };
	if (/\s/.test(value)) return { kind: 'invalid' };
	if (/[<>&"']/.test(value)) return { kind: 'invalid' };
	return { kind: 'text', text: value };
}

// ─── Block transforms (pure text in, text out) ───────────────────────

export type BlockKind =
	| 'text' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
	| 'todo' | 'quote' | 'bullet'
	| 'ordered' | 'code' | 'math' | 'divider';

const BLOCK_PREFIX: Partial<Record<BlockKind, string>> = {
	text: '', h1: '# ', h2: '## ', h3: '### ', h4: '#### ',
	h5: '##### ', h6: '###### ', todo: '- [ ] ', quote: '> ', bullet: '- ',
};

/** Strip an existing block marker (heading/list/quote/task) from a line. */
export function stripBlockMarker(line: string): string {
	return line
		.replace(/^(\s*)#{1,6}\s+/, '$1')
		.replace(/^(\s*)>\s?/, '$1')
		.replace(/^(\s*)[-*+]\s+\[[ xX]\]\s+/, '$1')
		.replace(/^(\s*)[-*+]\s+/, '$1')
		.replace(/^(\s*)\d+[.)]\s+/, '$1');
}

/** Convert one line to another block kind, keeping its indentation.
 * Whole-block kinds (code/math/divider/ordered) go through
 * convertBlockLines; here they degrade to plain text. */
export function convertBlockLine(line: string, kind: BlockKind): string {
	const indent = /^(\s*)/.exec(line)?.[1] ?? '';
	const body = stripBlockMarker(line).trimStart();
	return indent + (BLOCK_PREFIX[kind] ?? '') + body;
}

/**
 * Find the block (paragraph-ish run of non-blank lines) containing
 * `lineIndex`. Headings and list items are single-line blocks, like
 * Notion. Returns inclusive [start, end] line indexes.
 */
const SINGLE_LINE = /^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s)/;
/** Lines that bound a block: fences, tables, quotes, math, rules. */
export function isBlockBoundary(line: string): boolean {
	return /^\s*(```|~~~|\$\$|\||>|---+\s*$|\*\*\*+\s*$)/.test(line);
}

/** Opening/closing fence marker. Single-line `$$x^2$$` is ordinary math
 * content, not an opener that runs to EOF (Obsidian supports it). */
function fenceMarker(line: string): '```' | '~~~' | '$$' | null {
	const code = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
	if (code) return code.startsWith('`') ? '```' : '~~~';
	const trimmed = line.trim();
	if (trimmed === '$$') return '$$';
	if (trimmed.startsWith('$$') && !trimmed.endsWith('$$')) return '$$';
	return null;
}

/** Setext heading underline (`Title` over `===` / `---`). */
const SETEXT_UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/;

export function isSetextUnderline(line: string): boolean {
	return SETEXT_UNDERLINE.test(line);
}

export function blockRange(lines: readonly string[], lineIndex: number): [number, number] {
	const line = lines[lineIndex] ?? '';
	if (!line.trim()) return [lineIndex, lineIndex];
	// Inside a fenced code / math block: the whole fence is one block,
	// never a slice of it (deleting half a fence corrupts the note).
	const fence = fenceMarker(line);
	if (fence || isInsideFence(lines, lineIndex)) {
		return fenceRange(lines, lineIndex);
	}
	const joinable = (text: string): boolean => !!text.trim()
		&& !SINGLE_LINE.test(text) && !isBlockBoundary(text)
		&& !isSetextUnderline(text);
	// Indented code is not paragraph text, so a divider under it
	// stays a divider instead of becoming a setext underline.
	const setextTitle = (text: string): boolean => joinable(text)
		&& !/^(?: {4}|\t)/.test(text);
	// A setext underline belongs to the paragraph above it: together
	// they are one heading, not a paragraph plus a divider.
	if (isSetextUnderline(line) && lineIndex > 0
		&& setextTitle(lines[lineIndex - 1] ?? '')) {
		let start = lineIndex - 1;
		while (start > 0 && setextTitle(lines[start - 1] ?? '')) start--;
		return [start, lineIndex];
	}
	if (SINGLE_LINE.test(line) || isBlockBoundary(line)) return [lineIndex, lineIndex];
	let start = lineIndex;
	let end = lineIndex;
	while (start > 0 && joinable(lines[start - 1] ?? '')) start--;
	while (end < lines.length - 1 && joinable(lines[end + 1] ?? '')) end++;
	if (end < lines.length - 1 && isSetextUnderline(lines[end + 1] ?? '')
		&& setextTitle(lines[start] ?? '')) end++;
	return [start, end];
}

/**
 * Heading anchor text for a block (ATX `# Title` or setext), sanitised
 * for a `#subpath`, or null when the block is not a heading or the
 * sanitised text is empty (callers fall back to a block id).
 */
export function headingAnchorText(blockLines: readonly string[]): string | null {
	const first = blockLines[0] ?? '';
	let raw: string | null = null;
	const atx = /^ {0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(first);
	if (atx && blockLines.length === 1) {
		raw = atx[1] ?? '';
	} else if (blockLines.length >= 2
		&& isSetextUnderline(blockLines[blockLines.length - 1] ?? '')) {
		raw = blockLines.slice(0, -1).join(' ');
	}
	if (raw === null) return null;
	// Same illegal-character scrub the reference copy-block-link
	// plugin applies before generating a heading link.
	const anchor = raw
		.replace(/[!"#$%&()*+,.:;<=>?@^`{|}~/[\]\\]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	return anchor || null;
}

/**
 * Obsidian expects the block id on its own line after a blank line
 * for quotes/callouts, code, tables, multi-line math, rules and
 * setext headings; paragraphs, list items and embeds keep it inline.
 */
export function blockIdOnOwnLine(blockLines: readonly string[]): boolean {
	const first = blockLines[0] ?? '';
	const firstNonBlank = blockLines.find((line) => line.trim()) ?? '';
	if (/^\s*>/.test(firstNonBlank)) return true;
	if (/^\s*(```|~~~)/.test(firstNonBlank)) return true;
	if (/^\s*\|/.test(firstNonBlank)) return true;
	// GFM table without a leading pipe: header row plus delimiter row.
	const delimiter = blockLines[1] ?? '';
	if (first.includes('|')
		&& /^\s*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?\s*$/
			.test(delimiter)) return true;
	if (/^\s*<!--/.test(firstNonBlank)) return true;
	if (/^\s*\$\$/.test(firstNonBlank)) return true;
	if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(first.trim())) return true;
	if (blockLines.length >= 2
		&& isSetextUnderline(blockLines[blockLines.length - 1] ?? '')) return true;
	return false;
}

function isInsideFence(lines: readonly string[], lineIndex: number): boolean {
	let open: string | null = null;
	for (let i = 0; i < lineIndex; i++) {
		const marker = fenceMarker(lines[i] ?? '');
		if (!marker) continue;
		if (open === null) open = marker;
		else if (open === marker) open = null;
	}
	return open !== null;
}

function fenceRange(lines: readonly string[], lineIndex: number): [number, number] {
	let start = lineIndex;
	let marker: string | null = null;
	for (let i = lineIndex; i >= 0; i--) {
		const found = fenceMarker(lines[i] ?? '');
		if (found) { start = i; marker = found; break; }
	}
	if (!marker) return [lineIndex, lineIndex];
	for (let i = start + 1; i < lines.length; i++) {
		const candidate = lines[i] ?? '';
		if (marker === '$$') {
			if (candidate.trim() === '$$') return [start, i];
		} else if (fenceMarker(candidate) === marker) {
			return [start, i];
		}
	}
	// Unclosed display math should not swallow the rest of the note.
	return marker === '$$' ? [start, start] : [start, lines.length - 1];
}

const CALLOUT_HEAD = /^(\s*>\s*)\[!([A-Za-z]+)\]([+-]?)[ \t]?(.*)$/;
const FENCE_LINE = /^\s*(```|~~~)/;
const DIVIDER_LINE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;

/** Body lines of a block with its container removed: callout/quote
 * `>` prefixes, code/math fences. A divider has no body. Other
 * blocks pass through unchanged (markers are stripped per line by
 * the caller). */
export function unwrapBlockLines(lines: readonly string[]): string[] {
	const first = lines.find((line) => line.trim()) ?? '';
	if (lines.length === 1 && DIVIDER_LINE.test(first)) return [''];
	if (FENCE_LINE.test(first)) {
		const body = lines.slice(lines.indexOf(first) + 1);
		if (body.length && FENCE_LINE.test(body[body.length - 1] ?? '')) {
			body.pop();
		}
		return body.length ? body : [''];
	}
	if (first.trim().startsWith('$$')) {
		const joined = lines.join('\n').trim();
		// Only a block that is entirely display math unwraps;
		// `$$x$$ and words` is a paragraph with inline math.
		if (joined.endsWith('$$') && joined.length >= 4) {
			const inner = joined.slice(2, -2);
			return inner.trim()
				? inner.replace(/^\n|\n$/g, '').split('\n') : [''];
		}
		return [...lines];
	}
	// Setext heading: the underline is the marker, not content.
	if (lines.length >= 2
		&& isSetextUnderline(lines[lines.length - 1] ?? '')
		&& (lines[0] ?? '').trim()
		&& !/^\s*>/.test(lines[0] ?? '')) {
		return lines.slice(0, -1);
	}
	const nonBlank = lines.filter((line) => line.trim());
	if (nonBlank.length && nonBlank.every((line) => /^\s*>/.test(line))) {
		const head = CALLOUT_HEAD.exec(lines[0] ?? '');
		const body = lines.slice(head ? 1 : 0)
			.map((line) => line.replace(/^\s*>\s?/, ''));
		const title = head?.[4]?.trim() ?? '';
		// A custom callout title is content too; keep it as the
		// first body line so converting away loses nothing.
		if (title) body.unshift(title);
		return body.length ? body : [''];
	}
	return [...lines];
}

/** Is this block a fenced code/math container whose body lines are
 * literal content (markers inside are text, not structure)? */
function fencedKind(lines: readonly string[]): 'code' | 'math' | null {
	const first = lines.find((line) => line.trim()) ?? '';
	if (FENCE_LINE.test(first)) return 'code';
	const joined = lines.join('\n').trim();
	if (joined.startsWith('$$') && joined.endsWith('$$')
		&& joined.length >= 4) return 'math';
	return null;
}

/** Convert every non-blank line of a block (headings: first line only,
 * the rest keep their text — a heading cannot span lines). */
/** The block kind a menu should mark as current, or null. */
export function blockKindOf(lines: string[]): BlockKind | null {
	const first = lines.find((line) => line.trim()) ?? '';
	if (!first.trim()) return null;
	if (/^\s*(```|~~~)/.test(first)) return 'code';
	if (lines.length === 1
		&& /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(first)) return 'divider';
	if (first.trim() === '$$') return 'math';
	const heading = /^\s*(#{1,6})\s+/.exec(first);
	if (heading) {
		const level = (heading[1] ?? '').length;
		return `h${level}` as BlockKind;
	}
	if (/^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]\s/.test(first)) return 'todo';
	if (/^\s*\d+[.)]\s+/.test(first)) return 'ordered';
	if (/^\s*[-*+]\s+/.test(first)) return 'bullet';
	if (/^\s*>/.test(first)) return 'quote';
	return 'text';
}

export function convertBlockLines(
	lines: readonly string[], kind: BlockKind,
): string[] {
	if (kind === 'divider') return ['---'];
	const source = fencedKind(lines);
	// Converting a code/math block to itself is a no-op, so the
	// language tag and literal content survive untouched.
	if (source && source === kind) return [...lines];
	const body = unwrapBlockLines(lines);
	// Fenced bodies are literal: `# comment` inside code is text,
	// so prefixes are added without stripping markers first.
	const literal = source !== null;
	if (kind === 'code' || kind === 'math') {
		const fence = kind === 'code' ? '```' : '$$';
		const inner = literal
			? body : body.map((line) => stripBlockMarker(line));
		return [fence, ...(inner.length ? inner : ['']), fence];
	}
	if (kind.startsWith('h') && kind.length === 2) {
		const prefix = BLOCK_PREFIX[kind] ?? '';
		return body.map((line, i) => {
			if (i > 0) return line;
			return literal ? prefix + line : convertBlockLine(line, kind);
		});
	}
	if (kind === 'ordered') {
		// Numbering restarts per indent level: nested items count
		// among themselves, not across the whole block.
		const counters = new Map<string, number>();
		return body.map((line) => {
			if (!line.trim()) return line;
			const indent = /^(\s*)/.exec(line)?.[1] ?? '';
			for (const key of [...counters.keys()]) {
				if (key.length > indent.length) counters.delete(key);
			}
			const n = (counters.get(indent) ?? 0) + 1;
			counters.set(indent, n);
			const text = literal
				? line.trimStart()
				: stripBlockMarker(line).trimStart();
			return `${indent}${n}. ${text}`;
		});
	}
	if (kind === 'quote') {
		return body.map((line) => {
			if (!line.trim()) return '>';
			return literal ? `> ${line}` : convertBlockLine(line, kind);
		});
	}
	if (literal) {
		const prefix = BLOCK_PREFIX[kind] ?? '';
		return body.map((line) => (line.trim() ? prefix + line : line));
	}
	return body.map((line) => (line.trim() ? convertBlockLine(line, kind) : line));
}

// ─── Callouts (Obsidian's official types) ────────────────────────────

/** The 13 primary callout types Obsidian ships, with the icon the
 * app itself uses and the aliases that resolve to the same type. */
export const CALLOUT_TYPES = [
	{ id: 'note', icon: 'pencil', aliases: [] },
	{ id: 'abstract', icon: 'clipboard-list', aliases: ['summary', 'tldr'] },
	{ id: 'info', icon: 'info', aliases: [] },
	{ id: 'todo', icon: 'check-circle-2', aliases: [] },
	{ id: 'tip', icon: 'flame', aliases: ['hint', 'important'] },
	{ id: 'success', icon: 'check', aliases: ['check', 'done'] },
	{ id: 'question', icon: 'help-circle', aliases: ['help', 'faq'] },
	{ id: 'warning', icon: 'alert-triangle', aliases: ['caution', 'attention'] },
	{ id: 'failure', icon: 'x', aliases: ['fail', 'missing'] },
	{ id: 'danger', icon: 'zap', aliases: ['error'] },
	{ id: 'bug', icon: 'bug', aliases: [] },
	{ id: 'example', icon: 'list', aliases: [] },
	{ id: 'quote', icon: 'quote', aliases: ['cite'] },
] as const;

export type CalloutType = (typeof CALLOUT_TYPES)[number]['id'];

/** Primary callout type of a block (aliases resolved), or null. */
export function calloutTypeOf(lines: readonly string[]): CalloutType | null {
	const head = CALLOUT_HEAD.exec(lines[0] ?? '');
	if (!head) return null;
	const raw = (head[2] ?? '').toLowerCase();
	for (const type of CALLOUT_TYPES) {
		if (type.id === raw
			|| (type.aliases as readonly string[]).includes(raw)) {
			return type.id;
		}
	}
	return null;
}

/** Turn a block into a callout of the given type. An existing
 * callout only changes its type token — title, fold state and body
 * stay exactly as they were. */
export function convertToCallout(
	lines: readonly string[], type: CalloutType,
): string[] {
	const head = CALLOUT_HEAD.exec(lines[0] ?? '');
	if (head) {
		const title = head[4] ?? '';
		return [
			`${head[1]}[!${type}]${head[3]}${title ? ` ${title}` : ''}`,
			...lines.slice(1),
		];
	}
	// Body structure survives: a list inside a quote stays a list
	// inside the callout, code stays literal. Only a heading
	// marker comes off — it becomes the callout's first line.
	const body = unwrapBlockLines(lines)
		.map((line) => line.replace(/^(\s*)#{1,6}\s+/, '$1'));
	const quoted = body.map((line) => (line.trim() ? `> ${line}` : '>'));
	return [`> [!${type}]`, ...(quoted.length ? quoted : ['>'])];
}

// ─── Block colour (text / background) ────────────────────────────────

export const BLOCK_COLORS = [
	'gray', 'brown', 'orange', 'yellow', 'green',
	'blue', 'purple', 'pink', 'red',
] as const;

export type BlockColor = (typeof BLOCK_COLORS)[number];
export type ColorDimension = 'text' | 'background';

const COLOR_SPAN = /^<span class="([^"]*)">([\s\S]*)<\/span>$/;
const LINE_PREFIX =
	/^(\s*(?:#{1,6}[ \t]+|>[ \t]?(?:\[![A-Za-z]+\][+-]?[ \t]?)?|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+)?)([\s\S]*)$/;

function parseColorSpan(body: string): {
	text: BlockColor | null; background: BlockColor | null; inner: string;
} {
	const match = COLOR_SPAN.exec(body.trim());
	if (!match) return { text: null, background: null, inner: body };
	const classes = (match[1] ?? '').split(/\s+/);
	const pick = (prefix: string): BlockColor | null => {
		const found = classes.find((cls) => cls.startsWith(prefix))
			?.slice(prefix.length);
		return (BLOCK_COLORS as readonly string[]).includes(found ?? '')
			? found as BlockColor : null;
	};
	const text = pick('notia-tc-');
	const background = pick('notia-bg-');
	// Only our own colour spans are unwrapped; foreign HTML stays.
	if (!text && !background) return { text: null, background: null, inner: body };
	if (classes.some((cls) =>
		!cls.startsWith('notia-tc-') && !cls.startsWith('notia-bg-'))) {
		return { text: null, background: null, inner: body };
	}
	return { text, background, inner: match[2] ?? '' };
}

/** Colour currently applied to a block in one dimension, if any. */
export function blockColorOf(
	lines: readonly string[], dimension: ColorDimension,
): BlockColor | null {
	for (const line of lines) {
		const body = LINE_PREFIX.exec(line)?.[2] ?? '';
		const parsed = parseColorSpan(body);
		const value = dimension === 'text' ? parsed.text : parsed.background;
		if (value) return value;
	}
	return null;
}

/** Can this block be coloured without breaking its construct?
 * Fences, math, dividers, tables, embeds and raw HTML cannot. */
export function blockColorable(lines: readonly string[]): boolean {
	const first = lines.find((line) => line.trim()) ?? '';
	if (!first.trim()) return false;
	const tableLike = /^\s*\|/.test(first)
		|| (first.includes('|') && lines.length > 1
			&& /^\s*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?\s*$/
				.test(lines[1] ?? ''));
	return !FENCE_LINE.test(first)
		&& !first.trim().startsWith('$$')
		&& !(lines.length === 1 && DIVIDER_LINE.test(first))
		&& !tableLike
		&& !/^\s*!\[/.test(first)
		// Raw HTML is out, but our own colour span must stay
		// colourable so it can be changed and cleared.
		&& !(/^\s*</.test(first)
			&& !/^\s*<span class="notia-(?:tc|bg)-/.test(first));
}

/** Apply (or clear, with null) a text/background colour on every
 * content line of a block. The other dimension is preserved, and
 * the colour lives in one span class pair so clearing restores the
 * exact original Markdown. Fence/divider lines are left alone. */
export function applyBlockColor(
	lines: readonly string[],
	dimension: ColorDimension,
	color: BlockColor | null,
): string[] {
	if (!blockColorable(lines)) return [...lines];
	return lines.map((line) => {
		if (!line.trim() || FENCE_LINE.test(line)
			|| DIVIDER_LINE.test(line) || line.trim() === '$$') {
			return line;
		}
		const parts = LINE_PREFIX.exec(line);
		if (!parts) return line;
		const prefix = parts[1] ?? '';
		// A trailing block id stays outside the span: inside, it
		// stops being a block id and existing links silently break.
		// Extract it before parsing so an already-coloured line
		// (span + id) still parses and clears exactly.
		let rawBody = parts[2] ?? '';
		let suffix = '';
		const idMatch = /(?:^|[ \t])(\^[A-Za-z0-9-]+)[ \t]*$/.exec(rawBody);
		if (idMatch?.[1] && rawBody.trim() !== idMatch[1]) {
			suffix = ` ${idMatch[1]}`;
			rawBody = rawBody.slice(0, idMatch.index).trimEnd();
		}
		const parsed = parseColorSpan(rawBody);
		if (!parsed.inner.trim()) return line;
		const inner = parsed.inner;
		if (!inner.trim()) return line;
		const text = dimension === 'text' ? color : parsed.text;
		const background = dimension === 'background'
			? color : parsed.background;
		if (!text && !background) return prefix + inner + suffix;
		const classes = [
			text ? `notia-tc-${text}` : '',
			background ? `notia-bg-${background}` : '',
		].filter(Boolean).join(' ');
		return `${prefix}<span class="${classes}">${inner}</span>${suffix}`;
	});
}

/** Insert a fresh empty paragraph directly above/below a block,
 * reusing an existing blank separator instead of stacking blanks.
 * Returns the new lines and the caret line (the empty paragraph). */
/**
 * Insert a divider below the block ending at `endLine`, keeping the
 * block itself untouched. Blank separators are added only where the
 * neighbouring line is not already blank.
 */
export function insertDividerBelow(
	lines: readonly string[], endLine: number,
): string[] {
	const next = lines[endLine + 1];
	const insert = next === undefined
		? ['', '---', '']
		: next.trim() ? ['', '---', ''] : ['', '---'];
	return [
		...lines.slice(0, endLine + 1),
		...insert,
		...lines.slice(endLine + 1),
	];
}

export function insertBlankBlock(
	lines: readonly string[], start: number, end: number,
	where: 'above' | 'below',
): { lines: string[]; caretLine: number } {
	if (where === 'above') {
		// Existing blank separator above: it becomes the gap above
		// the new paragraph, so only caret + gap below are added.
		if (start === 0 || !(lines[start - 1] ?? '').trim()) {
			return {
				lines: [...lines.slice(0, start), '', '', ...lines.slice(start)],
				caretLine: start,
			};
		}
		return {
			lines: [...lines.slice(0, start), '', '', '', ...lines.slice(start)],
			caretLine: start + 1,
		};
	}
	if (end + 1 >= lines.length) {
		return {
			lines: [...lines.slice(0, end + 1), '', ''],
			caretLine: end + 2,
		};
	}
	if (!(lines[end + 1] ?? '').trim()) {
		return {
			lines: [...lines.slice(0, end + 2), '', '', ...lines.slice(end + 2)],
			caretLine: end + 2,
		};
	}
	return {
		lines: [...lines.slice(0, end + 1), '', '', '', ...lines.slice(end + 1)],
		caretLine: end + 2,
	};
}

/**
 * Move the block [start,end] past its neighbour block (skipping the
 * blank separator). Returns the new line array, or null at the edges.
 * Pure, so undo is just the inverse editor transaction.
 */
export function moveBlockLines(
	lines: readonly string[], start: number, end: number, direction: -1 | 1,
): string[] | null {
	const block = lines.slice(start, end + 1);
	if (direction === 1) {
		let next = end + 1;
		while (next < lines.length && !(lines[next] ?? '').trim()) next++;
		if (next >= lines.length) return null;
		const [, nextEnd] = blockRange(lines, next);
		const neighbour = lines.slice(next, nextEnd + 1);
		return [
			...lines.slice(0, start), ...neighbour, '', ...block,
			...lines.slice(nextEnd + 1),
		];
	}
	let prev = start - 1;
	while (prev >= 0 && !(lines[prev] ?? '').trim()) prev--;
	if (prev < 0) return null;
	const [prevStart] = blockRange(lines, prev);
	const neighbour = lines.slice(prevStart, prev + 1);
	return [
		...lines.slice(0, prevStart), ...block, '', ...neighbour,
		...lines.slice(end + 1),
	];
}

// ─── Block drag & drop (pure document model) ─────────────────────────

export type DragWhere = 'before' | 'after' | 'inside';

export interface DragBlockNode {
	start: number;
	end: number;
	/** Indentation of the first line, in columns (tab stops of 4). */
	indent: number;
	indentText: string;
	isList: boolean;
	parent: number | null;
	children: number[];
}

const LIST_LINE = /^([ \t]*)([-*+]|\d+[.)])(?:[ \t]+|$)/;
const HR_LINE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;

function leadingIndent(text: string): { text: string; cols: number } {
	const textIndent = /^[ \t]*/.exec(text)?.[0] ?? '';
	let cols = 0;
	for (const ch of textIndent) {
		cols = ch === '\t' ? cols + 4 - (cols % 4) : cols + 1;
	}
	return { text: textIndent, cols };
}

function topLevelBlockEnd(lines: readonly string[], index: number): number {
	const line = lines[index] ?? '';
	if (HR_LINE.test(line)) return index;
	if (/^\s*\|/.test(line)) {
		let end = index;
		while (end + 1 < lines.length && /^\s*\|/.test(lines[end + 1] ?? '')) end++;
		return end;
	}
	if (/^\s*>/.test(line)) {
		let end = index;
		// Blockquotes/callouts accept lazy continuation lines until a
		// blank or another top-level block starts.
		while (end + 1 < lines.length) {
			const next = lines[end + 1] ?? '';
			if (!next.trim()) break;
			if (/^\s*>/.test(next)) { end++; continue; }
			if (isBlockBoundary(next) || LIST_LINE.test(next)
				|| HR_LINE.test(next) || fenceMarker(next) !== null
				|| /^\s*#{1,6}\s/.test(next)) break;
			end++;
		}
		return end;
	}
	return blockRange(lines, index)[1];
}

/**
 * Parse a markdown document into draggable blocks: top-level blocks
 * (paragraph, heading, fence, table, quote/callout) plus nested list
 * items. List items own their indented content and children, matching
 * how Obsidian/Outliner move a whole item subtree.
 */
export function buildDragBlocks(lines: readonly string[]): DragBlockNode[] {
	const blocks: DragBlockNode[] = [];
	let index = 0;
	// Skip YAML frontmatter: it is not an editor block.
	if ((lines[0] ?? '').trim() === '---') {
		for (let j = 1; j < lines.length; j++) {
			if ((lines[j] ?? '').trim() === '---') { index = j + 1; break; }
		}
	}
	const stack: number[] = [];
	let blankSince = false;
	const extendStack = (line: number): void => {
		for (const idx of stack) blocks[idx]!.end = line;
	};
	while (index < lines.length) {
		const raw = lines[index] ?? '';
		if (!raw.trim()) {
			blankSince = true;
			index++;
			continue;
		}
		const indent = leadingIndent(raw);
		const hr = HR_LINE.test(raw);
		const listMatch = hr ? null : LIST_LINE.exec(raw);
		const top = stack.length ? blocks[stack[stack.length - 1]!]! : null;
		const insideList = !!top && indent.cols > top.indent;
		const lazyAllowed = !listMatch && !blankSince && !hr
			&& !isBlockBoundary(raw) && !/^\s*#{1,6}\s/.test(raw);
		let lazyAncestor = -1;
		if (lazyAllowed) {
			for (let i = stack.length - 1; i >= 0; i--) {
				if (blocks[stack[i]!]!.indent === indent.cols) {
					lazyAncestor = i;
					break;
				}
			}
		}
		if (listMatch) {
			while (stack.length
				&& blocks[stack[stack.length - 1]!]!.indent >= indent.cols) {
				stack.pop();
			}
			const parent = stack.length ? stack[stack.length - 1]! : null;
			const idx = blocks.length;
			blocks.push({
				start: index, end: index, indent: indent.cols,
				indentText: indent.text, isList: true,
				parent, children: [],
			});
			if (parent !== null) blocks[parent]!.children.push(idx);
			for (const anc of stack) blocks[anc]!.end = index;
			stack.push(idx);
			blankSince = false;
			index++;
			continue;
		}
		if (lazyAncestor >= 0) {
			stack.length = lazyAncestor + 1;
			extendStack(index);
			blankSince = false;
			index++;
			continue;
		}
		if (insideList) {
			if (fenceMarker(raw) !== null) {
				const end = blockRange(lines, index)[1];
				extendStack(end);
				index = end + 1;
				blankSince = false;
				continue;
			}
			extendStack(index);
			blankSince = false;
			index++;
			continue;
		}
		stack.length = 0;
		let end = topLevelBlockEnd(lines, index);
		// A standalone block id after a blank line belongs to the block
		// above it (Obsidian's syntax for quotes, callouts, tables,
		// code and math). Keep it in the node so drag / move / delete
		// carry the id along instead of stranding it at the old spot.
		let idScan = end + 1;
		let sawBlank = false;
		while (idScan < lines.length && !(lines[idScan] ?? '').trim()) {
			sawBlank = true;
			idScan++;
		}
		if (sawBlank && idScan < lines.length
			&& /^\^[A-Za-z0-9-]+$/.test((lines[idScan] ?? '').trim())) {
			end = idScan;
		}
		blocks.push({
			start: index, end, indent: indent.cols,
			indentText: indent.text, isList: false,
			parent: null, children: [],
		});
		blankSince = false;
		index = end + 1;
	}
	return blocks;
}

/** Deepest draggable block containing `lineIndex` (0-based). */
export function dragBlockAt(
	blocks: readonly DragBlockNode[], lineIndex: number,
): DragBlockNode | null {
	let best: DragBlockNode | null = null;
	for (const node of blocks) {
		if (lineIndex < node.start || lineIndex > node.end) continue;
		if (!best
			|| (node.end - node.start) < (best.end - best.start)
			|| (node.start > best.start
				&& (node.end - node.start) === (best.end - best.start))) {
			best = node;
		}
	}
	return best;
}

function childIndent(indentText: string, indentUnit: string): string {
	// A tab after spaces can add less than a full tab stop; use spaces
	// when the parent already ends in spaces (same rule as Outliner).
	return indentText.endsWith(' ')
		? indentUnit.replace(/\t/g, '    ')
		: indentUnit;
}

function stripIndentColumns(lead: string, cols: number): string {
	let i = 0;
	let col = 0;
	while (i < lead.length && col < cols) {
		if (lead[i] === '\t') {
			const next = col + 4 - (col % 4);
			if (next <= cols) { col = next; i++; }
			else return ' '.repeat(next - cols) + lead.slice(i + 1);
		} else {
			col++;
			i++;
		}
	}
	return lead.slice(i);
}

function reindentLines(
	sourceLines: readonly string[],
	sourceIndentText: string,
	sourceIndentCols: number,
	newIndent: string,
	isList: boolean,
): string[] {
	// Non-list blocks keep their exact whitespace (indented code blocks
	// and code-fence bodies must not lose tabs/indentation).
	if (!isList) return sourceLines.slice();
	return sourceLines.map((line) => {
		if (!line.trim()) return '';
		const lead = /^[ \t]*/.exec(line)?.[0] ?? '';
		let rest: string;
		if (sourceIndentText && lead.startsWith(sourceIndentText)) {
			rest = lead.slice(sourceIndentText.length);
		} else {
			rest = stripIndentColumns(lead, sourceIndentCols);
		}
		// A tab after spaces is ambiguous in Markdown lists; use spaces
		// when the new parent already ends with spaces.
		if (newIndent.endsWith(' ')) rest = rest.replace(/\t/g, '    ');
		return newIndent + rest + line.slice(lead.length);
	});
}

/**
 * Move `source` to before/after/inside `target`. Returns the new line
 * array (possibly equal to the input for a no-op), or null for an
 * invalid/self-descendant move. Pure; the caller diffs old/new lines.
 */
export function moveBlockTo(
	lines: readonly string[],
	source: DragBlockNode,
	target: DragBlockNode,
	where: DragWhere,
	indentUnit = '\t',
): string[] | null {
	if (source.start < 0 || source.end >= lines.length) return null;
	if (target.start < 0 || target.end >= lines.length) return null;
	const isSelf = target.start === source.start && target.end === source.end;
	if (isSelf) return where === 'inside' ? null : lines.slice();
	// Never drop into the source itself or one of its descendants.
	if (target.start >= source.start && target.start <= source.end) return null;
	if (where === 'inside' && (!target.isList || !source.isList)) return null;
	if (!source.isList && target.indent > 0) return null;

	const sourceLines = lines.slice(source.start, source.end + 1);
	let newIndent: string;
	if (source.isList) {
		newIndent = where === 'inside'
			? target.indentText + childIndent(target.indentText, indentUnit)
			: target.indentText;
	} else {
		newIndent = '';
	}
	const moved = reindentLines(
		sourceLines, source.indentText, source.indent, newIndent, source.isList,
	);

	const removed = new Array<boolean>(lines.length).fill(false);
	for (let i = source.start; i <= source.end; i++) removed[i] = true;
	const remaining = lines.filter((_, i) => !removed[i]);
	const seam = source.start;
	let extraRemoved = -1;
	// Collapse a blank seam so moving leaves no double / stray blank.
	if (seam === 0) {
		if (remaining.length && !(remaining[0] ?? '').trim() && seam <= lines.length) {
			const original = source.end + 1;
			if (original < lines.length && !(lines[original] ?? '').trim()) {
				remaining.shift();
				extraRemoved = original;
			}
		}
	} else if (seam >= remaining.length) {
		const original = source.start - 1;
		if (original >= 0 && !(lines[original] ?? '').trim()) {
			remaining.pop();
			extraRemoved = original;
		}
	} else if (!(remaining[seam - 1] ?? '').trim()
		&& !(remaining[seam] ?? '').trim()) {
		const original = source.end + 1;
		if (original < lines.length && !(lines[original] ?? '').trim()) {
			remaining.splice(seam, 1);
			extraRemoved = original;
		}
	}
	const mapPos = (p: number): number => {
		let count = 0;
		for (let i = 0; i < p; i++) {
			if (!removed[i] && i !== extraRemoved) count++;
		}
		return count;
	};
	let insertPos = where === 'before' ? target.start : target.end + 1;
	if (insertPos < 0) insertPos = 0;
	if (insertPos > lines.length) insertPos = lines.length;
	const at = mapPos(insertPos);
	const seamBeforeInsert = mapPos(source.start);
	const needsBlank = !source.isList || !target.isList;
	// A loose list keeps one blank line between its items. Detect that
	// from the gap next to the target (same-indent sibling after a blank
	// line), so moving into / within a loose list preserves the spacing
	// while tight lists stay tight.
	let targetLoose = false;
	if (source.isList && target.isList && where !== 'inside') {
		const gapHasSibling = (from: number, step: 1 | -1): boolean => {
			let i = from;
			if (i < 0 || i >= lines.length) return false;
			if ((lines[i] ?? '').trim()) return false;
			while (i >= 0 && i < lines.length && !(lines[i] ?? '').trim()) {
				i += step;
			}
			if (i < 0 || i >= lines.length) return false;
			const text = lines[i] ?? '';
			const match = LIST_LINE.exec(text);
			return !!match && leadingIndent(text).cols === target.indent
				&& /^\s*\d+[.)](?:[ \t]|$)/.test(text)
					=== /^\s*\d+[.)](?:[ \t]|$)/.test(lines[target.start] ?? '');
		};
		targetLoose = gapHasSibling(target.end + 1, 1)
			|| gapHasSibling(target.start - 1, -1);
	}
	const block = moved.slice();
	if (needsBlank) {
		const beforeLine = remaining[at - 1];
		const afterLine = remaining[at];
		if (beforeLine !== undefined && beforeLine.trim() !== '') block.unshift('');
		if (afterLine !== undefined && afterLine.trim() !== '') block.push('');
	} else if (targetLoose) {
		const beforeLine = remaining[at - 1];
		const afterLine = remaining[at];
		if (beforeLine !== undefined && beforeLine.trim() !== '') block.unshift('');
		if (afterLine !== undefined && afterLine.trim() !== '') block.push('');
	}
	remaining.splice(at, 0, ...block);
	const leadingBlank = block[0] === '' ? 1 : 0;
	const movedStart = at + leadingBlank;
	const movedEnd = movedStart + moved.length - 1;
	const seamFinal = seamBeforeInsert + (at <= seamBeforeInsert ? block.length : 0);
	const sourceKind: 'ordered' | 'unordered' | 'block' = !source.isList
		? 'block'
		: /^[ \t]*\d+[.)](?:[ \t]|$)/.test(lines[source.start] ?? '')
			? 'ordered' : 'unordered';
	renumberAffectedLists(remaining, sourceKind, movedStart, movedEnd, seamFinal);
	return remaining;
}

/** Renumber ordered-list siblings only in the sibling groups touched by
 * this move: the group the moved block landed in and the groups next to
 * the gap the source left behind. A run stops at a non-list block and
 * at a change of list kind (ordered ↔ bullet/task), so moving task
 * items never renumbers an unrelated ordered list and custom starts
 * stay untouched elsewhere. */
function renumberAffectedLists(
	lines: string[],
	sourceKind: 'ordered' | 'unordered' | 'block',
	movedStart: number,
	movedEnd: number,
	seam: number,
): void {
	const blocks = buildDragBlocks(lines);
	if (!blocks.length) return;
	const isOrderedLine = (line: string): boolean =>
		/^[ \t]*\d+[.)](?:[ \t]|$)/.test(line);
	interface Run { ordered: boolean; nodes: number[] }
	const runs: Run[] = [];
	const runOf = new Map<number, number>();
	const addRuns = (indices: readonly number[]): void => {
		let nodes: number[] = [];
		let ordered: boolean | null = null;
		const flush = (): void => {
			if (!nodes.length) return;
			const id = runs.length;
			runs.push({ ordered: ordered === true, nodes });
			for (const idx of nodes) runOf.set(idx, id);
		};
		for (const idx of indices) {
			const node = blocks[idx]!;
			const kind = isOrderedLine(lines[node.start] ?? '');
			if (ordered !== null && kind !== ordered) {
				flush();
				nodes = [];
			}
			ordered = kind;
			nodes.push(idx);
		}
		flush();
	};
	// Root runs: a non-list block ends the run.
	let root: number[] = [];
	for (let idx = 0; idx < blocks.length; idx++) {
		const node = blocks[idx]!;
		if (node.parent !== null) continue;
		if (!node.isList) {
			if (root.length) { addRuns(root); root = []; }
			continue;
		}
		root.push(idx);
	}
	if (root.length) addRuns(root);
	// Nested runs: each parent's children in order.
	const seenParents = new Set<number>();
	for (const node of blocks) {
		if (node.parent === null || seenParents.has(node.parent)) continue;
		seenParents.add(node.parent);
		addRuns(blocks[node.parent]!.children);
	}

	const affected = new Set<number>();
	const addRun = (idx: number | null | undefined): boolean => {
		if (idx == null || idx < 0) return false;
		const rid = runOf.get(idx);
		if (rid === undefined) return false;
		affected.add(rid);
		return runs[rid]!.ordered;
	};
	const nodeOrdered = (idx: number): boolean => {
		const rid = runOf.get(idx);
		return rid !== undefined && runs[rid]!.ordered;
	};
	// Root blocks in document order (preorder skips nested items).
	const rootOrder: number[] = [];
	for (let idx = 0; idx < blocks.length; idx++) {
		if (blocks[idx]!.parent === null) rootOrder.push(idx);
	}
	const neighboursOf = (idx: number): [number | null, number | null] => {
		const node = blocks[idx]!;
		if (node.parent !== null) {
			const siblings = blocks[node.parent]!.children;
			const pos = siblings.indexOf(idx);
			return [siblings[pos - 1] ?? null, siblings[pos + 1] ?? null];
		}
		const pos = rootOrder.indexOf(idx);
		return [rootOrder[pos - 1] ?? null, rootOrder[pos + 1] ?? null];
	};
	const addIfSplit = (prev: number | null, next: number | null): void => {
		const pOrdered = prev !== null && nodeOrdered(prev);
		const nOrdered = next !== null && nodeOrdered(next);
		if (pOrdered && nOrdered) {
			addRun(prev);
			addRun(next);
		}
	};

	// 1) The moved block(s).
	let movedRoot: number | null = null;
	for (let idx = 0; idx < blocks.length; idx++) {
		const node = blocks[idx]!;
		if (!node.isList) continue;
		if (node.start < movedStart || node.start > movedEnd) continue;
		const parent = node.parent !== null ? blocks[node.parent]! : null;
		const insideParent = !!parent && parent.start >= movedStart
			&& parent.end <= movedEnd;
		if (!insideParent) { movedRoot = idx; break; }
	}
	if (movedRoot !== null) {
		const ordered = addRun(movedRoot);
		// An unordered item dropped between two ordered runs splits
		// the run it was inserted into; both sides restart at 1.
		if (!ordered) {
			const [prev, next] = neighboursOf(movedRoot);
			addIfSplit(prev, next);
		}
	} else {
		// A non-list block landed here: ordered runs on both sides were
		// split apart by it.
		const touched = rootOrder.find((idx) => {
			const node = blocks[idx]!;
			return node.start >= movedStart && node.end <= movedEnd;
		});
		if (touched !== undefined) {
			const [prev, next] = neighboursOf(touched);
			addIfSplit(prev, next);
		}
	}

	// 2) The gap the source left behind.
	const nearestNonBlank = (from: number, step: 1 | -1): number => {
		let i = Math.min(Math.max(from, 0), lines.length - 1);
		if (step === 1 && from >= lines.length) i = lines.length - 1;
		while (i >= 0 && i < lines.length) {
			if ((lines[i] ?? '').trim()) return i;
			i += step;
		}
		return -1;
	};
	const nodeAtLine = (lineIdx: number): number | null => {
		let best = -1;
		for (let idx = 0; idx < blocks.length; idx++) {
			const node = blocks[idx]!;
			if (!node.isList || node.start > lineIdx || node.end < lineIdx) continue;
			if (best < 0 || node.indent > blocks[best]!.indent) best = idx;
		}
		if (best < 0) return null;
		const node = blocks[best]!;
		// The line before the gap can be the parent whose first child
		// was removed: target the child run around the seam, not the
		// parent's unrelated sibling run.
		if (node.start === lineIdx && node.children.length
			&& lineIdx < seam && node.end >= seam) {
			const before = [...node.children].reverse()
				.find((c) => blocks[c]!.start < seam);
			const after = node.children.find((c) => blocks[c]!.start >= seam);
			return after ?? before ?? best;
		}
		return best;
	};
	const beforeNode = seam > 0
		? nodeAtLine(nearestNonBlank(seam - 1, -1)) : null;
	const afterNode = seam < lines.length
		? nodeAtLine(nearestNonBlank(seam, 1)) : null;
	if (sourceKind === 'ordered') {
		// Removing an ordered item shrinks / closes its ordered run.
		addRun(beforeNode);
		addRun(afterNode);
	} else {
		// Removing an unordered / non-list item only matters when it
		// was separating two ordered runs: they now merge.
		addIfSplit(beforeNode, afterNode);
	}

	for (const rid of affected) {
		const run = runs[rid]!;
		if (!run.ordered) continue;
		let next = 1;
		for (const idx of run.nodes) {
			const node = blocks[idx]!;
			const line = lines[node.start] ?? '';
			const match = /^([ \t]*)(\d+)([.)])(?=[ \t]|$)/.exec(line);
			if (!match) continue;
			const head = match[1] ?? '';
			const digits = match[2] ?? '';
			const replacement = String(next++);
			if (replacement !== digits) {
				lines[node.start] = head + replacement
					+ line.slice(head.length + digits.length);
			}
		}
	}
}

/** Remove a trailing block-id marker (inline ` ^id` or a standalone
 * `^id` line after a blank line) from copied block content. */
export function stripBlockId(text: string): string {
	const lines = text.split('\n');
	let last = lines.length - 1;
	while (last > 0 && !(lines[last] ?? '').trim()
		&& /^\^[A-Za-z0-9-]+\s*$/.test((lines[last - 1] ?? '').trim())) {
		last--;
	}
	if (last >= 0 && /^\^[A-Za-z0-9-]+\s*$/.test((lines[last] ?? '').trim())) {
		lines.length = last;
		while (lines.length && !(lines[lines.length - 1] ?? '').trim()) lines.pop();
		return lines.join('\n');
	}
	if (last >= 0) {
		lines[last] = (lines[last] ?? '')
			.replace(/[ \t]+\^[A-Za-z0-9-]+[ \t]*$/, '');
	}
	return lines.join('\n');
}

/**
 * Move the block containing `lineIndex` one sibling step up or down.
 * Uses the same block tree and reindent/blank/renumber rules as drag
 * and drop, so headings, quotes, callouts, embeds, code, tables,
 * math and nested list items all move as one unit. Returns null at
 * the edge of the sibling group.
 */
export function moveBlockStep(
	lines: readonly string[],
	lineIndex: number,
	direction: -1 | 1,
	indentUnit = '\t',
): string[] | null {
	const blocks = buildDragBlocks(lines);
	let nodeIdx = -1;
	for (let i = 0; i < blocks.length; i++) {
		const node = blocks[i]!;
		if (lineIndex >= node.start && lineIndex <= node.end) {
			if (nodeIdx < 0 || node.indent > blocks[nodeIdx]!.indent) nodeIdx = i;
		}
	}
	if (nodeIdx < 0) return null;
	const node = blocks[nodeIdx]!;
	let neighborIdx: number | null = null;
	if (node.isList && node.parent !== null) {
		const siblings = blocks[node.parent]!.children;
		const pos = siblings.indexOf(nodeIdx);
		neighborIdx = siblings[pos + direction] ?? null;
	} else {
		const rootOrder: number[] = [];
		for (let i = 0; i < blocks.length; i++) {
			if (blocks[i]!.parent === null) rootOrder.push(i);
		}
		const pos = rootOrder.indexOf(nodeIdx);
		neighborIdx = rootOrder[pos + direction] ?? null;
	}
	if (neighborIdx === null) return null;
	const neighbor = blocks[neighborIdx]!;
	const moved = moveBlockTo(
		lines, node, neighbor, direction === -1 ? 'before' : 'after', indentUnit,
	);
	if (!moved) return null;
	return moved.join('\n') === lines.join('\n') ? null : moved;
}

export interface TextEdit {
	from: number;
	to: number;
	insert: string;
}

/**
 * Smallest single edit turning `oldText` into `newText` (common
 * prefix/suffix trimmed), or null when they are identical. Applying
 * the edit to `oldText` always yields exactly `newText`, including
 * when the line count changes — callers must diff whole texts, never
 * align old/new lines by index (a move that inserts a blank line
 * would truncate the tail).
 */
export function minimalTextEdit(
	oldText: string, newText: string,
): TextEdit | null {
	if (oldText === newText) return null;
	let start = 0;
	const minLen = Math.min(oldText.length, newText.length);
	while (start < minLen
		&& oldText.charCodeAt(start) === newText.charCodeAt(start)) start++;
	let oldEnd = oldText.length;
	let newEnd = newText.length;
	while (oldEnd > start && newEnd > start
		&& oldText.charCodeAt(oldEnd - 1) === newText.charCodeAt(newEnd - 1)) {
		oldEnd--;
		newEnd--;
	}
	// Never split a surrogate pair at either edge of the edit.
	const isLow = (text: string, i: number): boolean => {
		const code = text.charCodeAt(i);
		return code >= 0xdc00 && code <= 0xdfff;
	};
	if (start > 0 && (isLow(oldText, start) || isLow(newText, start))) start--;
	if ((oldEnd < oldText.length && isLow(oldText, oldEnd))
		|| (newEnd < newText.length && isLow(newText, newEnd))) {
		oldEnd++;
		newEnd++;
	}
	return { from: start, to: oldEnd, insert: newText.slice(start, newEnd) };
}

// ─── Slash-menu trigger (pure, unit-tested) ──────────────────────────

export interface SlashTrigger { query: string; slashIndex: number }

/**
 * Decide whether the text before the caret should open the block
 * slash menu. Only at line start (after an optional list/quote
 * prefix) or right after Chinese sentence punctuation. Never
 * mid-sentence, in a table row, or inside inline code.
 */
export function slashTrigger(beforeCursor: string): SlashTrigger | null {
	if (/^\s*\|/.test(beforeCursor)) return null; // table row
	const match = /\/([^\s/]*)$/.exec(beforeCursor);
	if (!match) return null;
	const slashIndex = beforeCursor.length - (match[0]?.length ?? 0);
	const prefix = beforeCursor.slice(0, slashIndex);
	// Inline code: an odd number of backticks before the slash.
	if ((prefix.match(/`/g) ?? []).length % 2 === 1) return null;
	const lineStart = /^\s*(>\s*)?([-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)?$/.test(prefix);
	const afterCjkPunct = /[。！？；：、]$/.test(prefix);
	if (!lineStart && !afterCjkPunct) return null;
	return { query: match[1] ?? '', slashIndex };
}

/** True when lineIndex sits inside a fenced code/math block. */
export function isInFencedBlock(lines: readonly string[], lineIndex: number): boolean {
	return isInsideFence(lines, lineIndex);
}

/**
 * Colour for a tag, hashed by name across all nine pastel colours
 * (gray included — Notion tags use the full palette). The same tag
 * wears the same colour in properties, Bases and running text.
 */
export function tagColorForName(name: string): PillColor {
	const key = normalizeValue(name.replace(/^#+/, ''));
	if (!key) return 'gray';
	return PILL_COLORS[hashString(key) % PILL_COLORS.length] ?? 'gray';
}

// ─── Bases list columns ──────────────────────────────────────────────

export type ListColumn = 'title' | 'status' | 'date' | 'tags' | 'meta';

export interface ListPropertyShape {
	isTitle: boolean;
	hasDate: boolean;
	hasTag: boolean;
	isSemantic: boolean;
}

/**
 * Classify one Bases list property so the row can lay out as aligned
 * columns (title flexes, status/date get fixed widths, tags yield).
 * List values carry no property name, so classification is by shape:
 * the internal link is the title, a date value is the date, tag
 * elements are tags, and a known status/priority word is the status.
 */
export function classifyListProperty(shape: ListPropertyShape): ListColumn {
	if (shape.isTitle) return 'title';
	if (shape.hasTag) return 'tags';
	if (shape.hasDate) return 'date';
	if (shape.isSemantic) return 'status';
	return 'meta';
}

/**
 * Resolve columns for every rendered row at once. An empty value has
 * no shape of its own — an empty status, an empty tag list and a
 * custom status word all classify as 'meta' on their own row, which
 * collapsed that row's track and knocked every later column out of
 * alignment. The same property sits at the same index in every row,
 * so a column takes the strongest classification any row gives it
 * (title > tags > date > status > meta) and empty rows keep the
 * track reserved.
 */
export function resolveListColumns(
	rows: readonly (readonly ListPropertyShape[])[],
): ListColumn[][] {
	const rank: Record<ListColumn, number> = {
		title: 4, tags: 3, date: 2, status: 1, meta: 0,
	};
	const consensus: ListColumn[] = [];
	for (const row of rows) {
		row.forEach((shape, index) => {
			const column = classifyListProperty(shape);
			const current = consensus[index];
			if (!current || rank[column] > rank[current]) {
				consensus[index] = column;
			}
		});
	}
	return rows.map((row) => row.map((shape, index) => {
		const own = classifyListProperty(shape);
		const agreed = consensus[index] ?? own;
		return rank[agreed] > rank[own] ? agreed : own;
	}));
}

/**
 * The agreed column track across rows. The app omits empty
 * properties from a list row entirely (no element at all), so a
 * fully-empty row renders title-only and its tracks collapse;
 * the caller pads missing indexes with placeholders wearing
 * these column classes.
 */
export function consensusListColumns(
	columns: readonly (readonly ListColumn[])[],
): ListColumn[] {
	const rank: Record<ListColumn, number> = {
		title: 4, tags: 3, date: 2, status: 1, meta: 0,
	};
	const consensus: ListColumn[] = [];
	for (const row of columns) {
		row.forEach((column, index) => {
			const current = consensus[index];
			if (!current || rank[column] > rank[current]) {
				consensus[index] = column;
			}
		});
	}
	return consensus;
}

// ─── Empty property values ───────────────────────────────────────────

export interface EmptyValueShape {
	text: string;
	inputValues: readonly string[];
	hasPill: boolean;
	hasChecked: boolean;
	/** A native placeholder ("Empty") already renders in the value
	 * position — our own label must not duplicate it. */
	hasNativePlaceholder: boolean;
}

/**
 * True only when a property value is genuinely empty AND nothing
 * native already says so. A filled number input has no text content
 * (the value lives on the input), so input values count as filled;
 * that miss painted a ghost "Empty" beside count=42.
 */
export function isEmptyPropertyValue(shape: EmptyValueShape): boolean {
	if (shape.hasNativePlaceholder) return false;
	if (shape.text.trim()) return false;
	if (shape.inputValues.some((value) => value.trim() !== '')) return false;
	if (shape.hasPill || shape.hasChecked) return false;
	return true;
}

// ─── Cover reposition ────────────────────────────────────────────────

/** Frontmatter keys that may carry a cover's vertical position, in
 * read-priority order. We write `coverPosition` (0–100 percent, the
 * Notion model); the rest are read for compatibility with Banners
 * (`banner_y`, 0–1 or percent) and Note Banners (`banner-pos`,
 * -100 bottom … 100 top). */
export const COVER_POSITION_KEYS = [
	'coverPosition', 'cover_y', 'banner_y', 'banner-pos',
] as const;

function clampPercent(value: number): number {
	return Math.min(100, Math.max(0, value));
}

/** Cover vertical position as an object-position percentage:
 * 0 shows the top of the image, 100 the bottom, 50 (default) centre. */
export function parseCoverPosition(
	frontmatter: Record<string, unknown> | undefined,
): number {
	const picked = pickField(frontmatter, COVER_POSITION_KEYS);
	if (!picked) return 50;
	const raw = typeof picked.value === 'string'
		? Number.parseFloat(picked.value) : picked.value;
	if (typeof raw !== 'number' || !Number.isFinite(raw)) return 50;
	const key = picked.key.toLowerCase();
	if (key === 'banner-pos') return clampPercent((100 - raw) / 2);
	// banner_y / cover_y are 0–1 fractions in Banners, but some
	// writers store percent; a value above 1 can only be percent.
	if (key.endsWith('_y') && raw <= 1) return clampPercent(raw * 100);
	return clampPercent(raw);
}

/**
 * New position after dragging the cover image by dyPx. The image
 * follows the pointer: dragging down reveals the top, so the
 * percentage falls. overflowPx is how much taller the rendered
 * image is than the cover strip; no overflow means no movement.
 */
export function coverPositionAfterDrag(
	startPercent: number, dyPx: number, overflowPx: number,
): number {
	if (!(overflowPx > 0)) return clampPercent(startPercent);
	return clampPercent(startPercent - (dyPx / overflowPx) * 100);
}

/**
 * One file-type glyph everywhere (file tree, bookmarks, tab bar,
 * search/backlink rows): a .base or .canvas must not wear the
 * plain-page file-text glyph, and neither may a PDF, image, audio
 * or video file. Names are Obsidian/Lucide icon ids for setIcon.
 * Markdown pages keep file-text (their page icon, when set, wins
 * over this fallback in the caller).
 */
export function fileTypeIconName(extension: string): string {
	const ext = extension.toLowerCase().replace(/^\./, '');
	if (ext === 'base') return 'database';
	if (ext === 'canvas') return 'layout-dashboard';
	if (ext === 'pdf') return 'book-open';
	if (/^(png|jpe?g|gif|webp|svg|avif|bmp|ico|tiff?|heic|heif)$/.test(ext)) {
		return 'file-image';
	}
	if (/^(mp3|wav|ogg|oga|m4a|flac|aac|opus|weba)$/.test(ext)) {
		return 'file-audio';
	}
	if (/^(mp4|mov|webm|mkv|avi|m4v|ogv)$/.test(ext)) return 'file-video';
	if (/^(zip|rar|7z|tar|gz|bz2|xz)$/.test(ext)) return 'file-archive';
	if (ext === 'json' || ext === 'jsonc') return 'file-json';
	if (/^(csv|tsv|xls|xlsx|ods|numbers)$/.test(ext)) {
		return 'file-spreadsheet';
	}
	// Not 'presentation': Obsidian's icon set aliases that id to the
	// plain monitor glyph, so decks read as displays. monitor-play
	// (screen + play triangle) is the deck glyph that exists.
	if (/^(ppt|pptx|odp|key)$/.test(ext)) return 'monitor-play';
	if (/^(js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|c|cpp|h|hpp|cs|php|swift|kt|sh|bash|zsh|html|css|scss|xml|ya?ml|toml|sql)$/.test(ext)) {
		return 'file-code';
	}
	if (/^(md|markdown|txt|rtf|doc|docx|odt|pages)$/.test(ext)) {
		return 'file-text';
	}
	return 'file';
}

// ─── Cover main colour (top-of-page tint) ────────────────────────────
// The area above the cover (properties, breadcrumb rows) used to sit
// on plain page white, cut off from the cover below it. The plugin
// now maps the cover's main colour into that zone as a soft gradient
// (2026-12-29). These helpers are pure so the colour maths is
// unit-tested; sampling an actual image happens in main.ts.

export interface Rgb { r: number; g: number; b: number }

/** Parse #rgb / #rrggbb (with or without '#'). Null when malformed. */
export function parseHexColor(text: string): Rgb | null {
	const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim());
	if (!m) return null;
	let hex = m[1] as string;
	if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
	const n = parseInt(hex, 16);
	return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbCss(c: Rgb): string {
	const ch = (v: number) => Math.round(Math.min(255, Math.max(0, v)));
	return `rgb(${ch(c.r)}, ${ch(c.g)}, ${ch(c.b)})`;
}

/** Weighted mix: t=0 → a, t=1 → b. */
export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
	const k = Math.min(1, Math.max(0, t));
	return {
		r: a.r + (b.r - a.r) * k,
		g: a.g + (b.g - a.g) * k,
		b: a.b + (b.b - a.b) * k,
	};
}

/**
 * Main colour of a CSS gradient/pattern preset: average of every
 * hex colour in the value. Pattern presets carry a pale ground
 * colour last, which is exactly the tone the tint wants.
 */
export function gradientMainColor(css: string): Rgb | null {
	const found = css.match(/#[0-9a-f]{3,6}\b/gi) ?? [];
	const colors = found
		.map((h) => parseHexColor(h))
		.filter((c): c is Rgb => c !== null);
	if (!colors.length) return null;
	const sum = colors.reduce(
		(acc, c) => ({ r: acc.r + c.r, g: acc.g + c.g, b: acc.b + c.b }),
		{ r: 0, g: 0, b: 0 },
	);
	return {
		r: sum.r / colors.length,
		g: sum.g / colors.length,
		b: sum.b / colors.length,
	};
}

/**
 * Dominant colour of sampled pixels (RGBA quads, e.g. from a small
 * canvas). Pixels are bucketed coarsely (4 bits/channel) and the
 * winning bucket is scored by count weighted toward saturation, so
 * a pink hillside beats the pale sky it sits under; near-white and
 * near-black pixels are down-weighted for the same reason. Returns
 * the winning bucket's average colour, or null for empty input.
 */
export function dominantColor(pixels: ArrayLike<number>): Rgb | null {
	const buckets = new Map<number, {
		score: number; r: number; g: number; b: number; n: number;
	}>();
	for (let i = 0; i + 3 < pixels.length; i += 4) {
		const a = pixels[i + 3] as number;
		if (a < 128) continue;
		const r = pixels[i] as number;
		const g = pixels[i + 1] as number;
		const b = pixels[i + 2] as number;
		const max = Math.max(r, g, b);
		const min = Math.min(r, g, b);
		const sat = max === 0 ? 0 : (max - min) / max;
		const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
		// Pale sky / deep shadow still count, just less than colour.
		const weight = (0.35 + sat) * (lum > 0.92 || lum < 0.06 ? 0.35 : 1);
		const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
		const bucket = buckets.get(key)
			?? { score: 0, r: 0, g: 0, b: 0, n: 0 };
		bucket.score += weight;
		bucket.r += r; bucket.g += g; bucket.b += b; bucket.n += 1;
		buckets.set(key, bucket);
	}
	let best: { score: number; r: number; g: number; b: number; n: number }
		| null = null;
	for (const bucket of buckets.values()) {
		if (!best || bucket.score > best.score) best = bucket;
	}
	if (!best) return null;
	return { r: best.r / best.n, g: best.g / best.n, b: best.b / best.n };
}

/** Compare dotted numeric versions ("0.6.0" vs "0.5.30").
 * Returns -1, 0 or 1. Non-numeric parts count as 0. */
export function compareVersions(a: string, b: string): number {
	const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
	const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
	for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
		const d = (pa[i] ?? 0) - (pb[i] ?? 0);
		if (d !== 0) return d < 0 ? -1 : 1;
	}
	return 0;
}
