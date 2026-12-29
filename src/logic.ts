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

export type BlockKind = 'text' | 'h1' | 'h2' | 'h3' | 'todo' | 'quote' | 'bullet';

const BLOCK_PREFIX: Record<BlockKind, string> = {
	text: '', h1: '# ', h2: '## ', h3: '### ', todo: '- [ ] ', quote: '> ', bullet: '- ',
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

/** Convert one line to another block kind, keeping its indentation. */
export function convertBlockLine(line: string, kind: BlockKind): string {
	const indent = /^(\s*)/.exec(line)?.[1] ?? '';
	const body = stripBlockMarker(line).trimStart();
	return indent + BLOCK_PREFIX[kind] + body;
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

export function blockRange(lines: readonly string[], lineIndex: number): [number, number] {
	const line = lines[lineIndex] ?? '';
	if (!line.trim()) return [lineIndex, lineIndex];
	// Inside a fenced code / math block: the whole fence is one block,
	// never a slice of it (deleting half a fence corrupts the note).
	const fence = /^\s*(```|~~~|\$\$)/.exec(line)?.[1];
	if (fence || isInsideFence(lines, lineIndex)) {
		return fenceRange(lines, lineIndex);
	}
	if (SINGLE_LINE.test(line) || isBlockBoundary(line)) return [lineIndex, lineIndex];
	let start = lineIndex;
	let end = lineIndex;
	const joinable = (text: string): boolean => !!text.trim()
		&& !SINGLE_LINE.test(text) && !isBlockBoundary(text);
	while (start > 0 && joinable(lines[start - 1] ?? '')) start--;
	while (end < lines.length - 1 && joinable(lines[end + 1] ?? '')) end++;
	return [start, end];
}

function isInsideFence(lines: readonly string[], lineIndex: number): boolean {
	let open: string | null = null;
	for (let i = 0; i < lineIndex; i++) {
		const marker = /^\s*(```|~~~|\$\$)/.exec(lines[i] ?? '')?.[1];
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
		const found = /^\s*(```|~~~|\$\$)/.exec(lines[i] ?? '')?.[1];
		if (found) { start = i; marker = found; break; }
	}
	if (!marker) return [lineIndex, lineIndex];
	for (let i = start + 1; i < lines.length; i++) {
		if ((lines[i] ?? '').trimStart().startsWith(marker)) return [start, i];
	}
	return [start, lines.length - 1];
}

/** Convert every non-blank line of a block (headings: first line only,
 * the rest keep their text — a heading cannot span lines). */
export function convertBlockLines(
	lines: readonly string[], kind: BlockKind,
): string[] {
	if (kind === 'h1' || kind === 'h2' || kind === 'h3') {
		return lines.map((line, i) => (i === 0 ? convertBlockLine(line, kind) : line));
	}
	return lines.map((line) => (line.trim() ? convertBlockLine(line, kind) : line));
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

// ─── Relative date colouring ─────────────────────────────────────────

export type RelativeDateBucket =
	| 'overdue' | 'today' | 'tomorrow' | 'soon' | 'future' | 'past';

/** Property names that read as deadlines: only these go red when
 * past. A created/modified date in the past is normal, not overdue. */
const DUE_KEYS = new Set([
	'due', 'deadline', 'due date', 'duedate', 'due_date', 'target date', 'expires',
	'expiry', '截止', '截止日期', '截止时间', '到期', '到期日', '到期时间', '期限', '締切', '期限日',
]);

export function isDueKey(key: string): boolean {
	return DUE_KEYS.has(key.trim().toLowerCase());
}

/** Parse a rendered date/datetime value (ISO-ish, as Obsidian and
 * Bases render them). Returns null for anything else — relative
 * text like "tomorrow" is left uncoloured rather than guessed. */
export function parseDateValue(text: string): Date | null {
	const value = text.trim();
	// ISO (2026-12-29) and Obsidian's locale rendering (12/29/2026).
	const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
	const mdy = iso ? null
		: /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/i.exec(value);
	if (!iso && !mdy) return null;
	const y = iso ? iso[1] : mdy?.[3];
	const mo = iso ? iso[2] : mdy?.[1];
	const d = iso ? iso[3] : mdy?.[2];
	const h = iso ? iso[4] : mdy?.[4];
	const mi = iso ? iso[5] : mdy?.[5];
	const s = iso ? iso[6] : mdy?.[6];
	const date = new Date(
		Number(y), Number(mo) - 1, Number(d),
		Number(h ?? 0), Number(mi ?? 0), Number(s ?? 0),
	);
	// Reject overflow dates the constructor silently rolls over.
	if (date.getFullYear() !== Number(y)
		|| date.getMonth() !== Number(mo) - 1
		|| date.getDate() !== Number(d)) return null;
	return date;
}

/** Bucket a date relative to today (local calendar days). */
export function relativeDateBucket(
	date: Date, now: Date, isDue: boolean,
): RelativeDateBucket {
	const day = (value: Date): number => Date.UTC(
		value.getFullYear(), value.getMonth(), value.getDate(),
	) / 86400000;
	const diff = day(date) - day(now);
	// Only deadlines enter the urgency scale; a created/modified
	// date being today or past is normal, never an alarm.
	if (!isDue) return diff < 0 ? 'past' : 'future';
	if (diff < 0) return 'overdue';
	if (diff === 0) return 'today';
	if (diff === 1) return 'tomorrow';
	if (diff <= 7) return 'soon';
	return 'future';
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
