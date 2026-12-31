// Parametric cover generator, free of Obsidian imports so it can be
// unit-tested. A cover is stored in frontmatter as one parameter
// string (`cover: "notia-cover:style=hills;palette=warm;seed=…"`)
// and re-generated locally as an SVG data URI on every render —
// zero image files, zero network. Same seed, same cover, forever.
//
// Parsing is a strict whitelist: unknown keys, unknown enum values,
// malformed colours/booleans/numbers and broken percent-encoding
// are rejected outright; in-range syntax with out-of-range numbers
// is clamped, and over-long text is truncated. Nothing from the
// parameter string reaches the SVG unescaped, so a hand-edited or
// hostile frontmatter value cannot inject markup.

import { drawExtraCover } from './cover-extra.ts';

export const LEGACY_COVER_STYLES = [
	'hills', 'waves', 'contour', 'arch', 'night', 'ridge', 'flow',
	'dots', 'blobs', 'gradient', 'grid', 'bauhaus', 'plaid', 'terrazzo',
] as const;
export const COVER_SOLID_STYLES = [
	'solid-flat', 'solid-paper', 'solid-grain',
] as const;
export const COVER_GRADIENT_STYLES = [
	'grad-linear', 'grad-radial', 'grad-aurora', 'grad-beam',
] as const;
export const COVER_MIX_STYLES = [
	'mix-split', 'mix-blocks', 'mix-bands', 'mix-overlap',
] as const;
export const COVER_NEW_GENERATED_STYLES = [
	'layers', 'horizon', 'atlas', 'louver', 'fold', 'riso',
	'brutal', 'collage', 'skyline', 'grove',
] as const;
export const COVER_STYLES = [
	...LEGACY_COVER_STYLES,
	...COVER_SOLID_STYLES,
	...COVER_GRADIENT_STYLES,
	...COVER_MIX_STYLES,
	...COVER_NEW_GENERATED_STYLES,
] as const;
export type CoverStyle = (typeof COVER_STYLES)[number];
export type CoverStyleFamily = 'solid' | 'gradient' | 'mix' | 'generate';

/** Which cover-picker family a style belongs to. Legacy landscape /
 * pattern styles are all part of the generative family. */
export function coverStyleFamily(style: CoverStyle): CoverStyleFamily {
	if ((COVER_SOLID_STYLES as readonly string[]).includes(style)) return 'solid';
	if ((COVER_GRADIENT_STYLES as readonly string[]).includes(style)) return 'gradient';
	if ((COVER_MIX_STYLES as readonly string[]).includes(style)) return 'mix';
	return 'generate';
}

/** Only the landscape / celestial styles carry a sun/moon disc;
 * dragging the preview moves that disc for these, and the whole
 * pattern for every other draggable style. */
export function coverStyleHasOrb(style: CoverStyle): boolean {
	return style === 'hills' || style === 'night' || style === 'skyline';
}

export interface CoverPalette {
	id: string;
	bg: string;
	ink: string;
	/** Five stops, light → deep, plus a pale tint last. */
	c: [string, string, string, string, string];
}

export const COVER_PALETTES: readonly CoverPalette[] = [
	{ id: 'warm', bg: '#f6ecdc', ink: '#3a2c1e', c: ['#e8a15c', '#d96f32', '#b34a24', '#7a3b2e', '#f2c894'] },
	{ id: 'mist', bg: '#e8efec', ink: '#22332e', c: ['#a8c3b8', '#6f9a8a', '#3f7263', '#24473d', '#d3e2da'] },
	{ id: 'sea', bg: '#e6eef6', ink: '#1d3049', c: ['#9dbfdd', '#5b8cc0', '#2f5f94', '#1c3d63', '#c9dcee'] },
	{ id: 'matcha', bg: '#eef0dd', ink: '#33381f', c: ['#c3cc8e', '#93a95c', '#5f7a35', '#3d5222', '#dde3ba'] },
	{ id: 'sakura', bg: '#f9ecec', ink: '#47262c', c: ['#f0b8c0', '#e08a99', '#c2546b', '#8c3549', '#f7d6da'] },
	{ id: 'night', bg: '#141c2e', ink: '#e8edf7', c: ['#33477a', '#4a6db3', '#7ea0d8', '#c8d7f2', '#24335a'] },
	{ id: 'terra', bg: '#f3e4d8', ink: '#402a1c', c: ['#dfa878', '#c4743f', '#9a4e28', '#68341c', '#eec9a8'] },
	{ id: 'lemon', bg: '#f7f3d9', ink: '#3d3a17', c: ['#ecd95e', '#d9b93a', '#a8b83e', '#5f7a35', '#f4e9a8'] },
	{ id: 'grape', bg: '#efe9f5', ink: '#33224a', c: ['#bda6dd', '#8f6fc4', '#62449c', '#3f2a6b', '#d9cdee'] },
	{ id: 'ink', bg: '#eeeeec', ink: '#232323', c: ['#bdbdb8', '#8a8a85', '#555550', '#2c2c2a', '#d8d8d3'] },
	{ id: 'mint', bg: '#e2f2ec', ink: '#173a30', c: ['#8fd4bb', '#4db894', '#1f8a68', '#11604a', '#c2e8d9'] },
	{ id: 'dusk', bg: '#2a2138', ink: '#f2e9f5', c: ['#5a4478', '#9a5f8c', '#d98a7a', '#f2c48d', '#3d2f57'] },
];
export type CoverPaletteId = (typeof COVER_PALETTES)[number]['id'];

export const COVER_RATIOS = [
	{ id: 'cover', r: 2.5 },
	{ id: 'wide', r: 3 },
	{ id: '169', r: 16 / 9 },
	{ id: '43', r: 4 / 3 },
	{ id: '11', r: 1 },
] as const;
export type CoverRatio = (typeof COVER_RATIOS)[number]['id'];

export const COVER_FONTS = [
	{ id: 'sans', css: "-apple-system,'PingFang SC','Microsoft YaHei',sans-serif" },
	{ id: 'serif', css: "'Songti SC','STSong','SimSun',serif" },
	{ id: 'mono', css: "ui-monospace,'SF Mono',Menlo,monospace" },
] as const;
export type CoverFont = (typeof COVER_FONTS)[number]['id'];

export type CoverTitlePos = 'bl' | 'tl' | 'c' | 'br' | 'none';
export type CoverTitleColor = 'auto' | 'white' | 'dark' | 'accent';

export interface CustomPalette {
	bg: string;
	main: string;
	accent: string;
}

export interface CoverGenParams {
	style: CoverStyle;
	/** Palette id, or 'custom' with `custom` colours set. */
	palette: string;
	custom: CustomPalette | null;
	seed: string;
	density: number; // 1–10
	amp: number; // 0–100, undulation
	scale: number; // 50–180 (%)
	shiftX: number; // -50–50
	shiftY: number; // -50–50
	ratio: CoverRatio;
	radius: number; // 0–60
	grain: boolean;
	vignette: boolean;
	orb: boolean; // sun / moon
	/** Sun/moon centre in percent of the banner; -1 = auto. */
	orbX: number; // -1 or 0–100
	orbY: number; // -1 or 0–100
	pos: CoverTitlePos;
	font: CoverFont;
	tcolor: CoverTitleColor;
	tsize: number; // 28–120
	tspace: number; // -2–16
	pill: boolean; // title backing plate
	shadow: boolean;
	/** Solid-colour fill (hex) for the solid-* styles. */
	color: string;
	/** Number of colours mixed by the mix-* styles (2 or 3). */
	colors: 2 | 3;
	title: string;
	sub: string;
}

export const DEFAULT_COVER_PARAMS: CoverGenParams = {
	style: 'hills', palette: 'warm', custom: null, seed: 'lambda23',
	density: 5, amp: 55, scale: 100, shiftX: 0, shiftY: 0,
	ratio: 'cover', radius: 18, grain: false, vignette: false, orb: true,
	orbX: -1, orbY: -1,
	pos: 'none', font: 'sans', tcolor: 'auto',
	tsize: 64, tspace: 2, pill: false, shadow: true,
	color: '#d96f32', colors: 3,
	title: '', sub: '',
};

export const GENERATED_COVER_PREFIX = 'notia-cover:';

const HEX = /^#[0-9a-f]{6}$/i;
const INT = /^-?\d{1,9}$/;

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function truncate(text: string, max: number): string {
	return [...text].slice(0, max).join('');
}

function isOneOf<T extends string>(
	value: string, list: readonly T[],
): value is T {
	return (list as readonly string[]).includes(value);
}

/**
 * Clamp/truncate a params object into the legal ranges. Enum fields
 * fall back to the default when unknown — this is for params built
 * by the UI; untrusted strings go through parseGeneratedCover,
 * which rejects instead of repairing.
 */
export function clampCoverParams(params: CoverGenParams): CoverGenParams {
	const p: CoverGenParams = { ...params };
	if (!isOneOf(p.style, COVER_STYLES)) p.style = DEFAULT_COVER_PARAMS.style;
	if (!COVER_PALETTES.some((pal) => pal.id === p.palette)
		&& p.palette !== 'custom') {
		p.palette = DEFAULT_COVER_PARAMS.palette;
		p.custom = null;
	}
	if (p.palette === 'custom') {
		const custom = p.custom;
		if (!custom || !HEX.test(custom.bg) || !HEX.test(custom.main)
			|| !HEX.test(custom.accent)) {
			p.palette = DEFAULT_COVER_PARAMS.palette;
			p.custom = null;
		} else {
			p.custom = {
				bg: custom.bg.toLowerCase(),
				main: custom.main.toLowerCase(),
				accent: custom.accent.toLowerCase(),
			};
		}
	} else {
		p.custom = null;
	}
	p.seed = truncate(String(p.seed ?? ''), 64) || '0';
	p.density = clamp(Math.round(p.density) || 5, 1, 10);
	p.amp = clamp(Math.round(p.amp) || 0, 0, 100);
	p.scale = clamp(Math.round(p.scale) || 100, 50, 180);
	p.shiftX = clamp(Math.round(p.shiftX) || 0, -50, 50);
	p.shiftY = clamp(Math.round(p.shiftY) || 0, -50, 50);
	if (!COVER_RATIOS.some((r) => r.id === p.ratio)) p.ratio = 'cover';
	p.radius = clamp(Math.round(p.radius) || 0, 0, 60);
	p.grain = !!p.grain;
	p.vignette = !!p.vignette;
	p.orb = !!p.orb;
	for (const key of ['orbX', 'orbY'] as const) {
		const value = Number(p[key]);
		p[key] = Number.isFinite(value)
			? clamp(Math.round(value), -1, 100) : -1;
	}
	if (!isOneOf(p.pos, ['bl', 'tl', 'c', 'br', 'none'] as const)) p.pos = 'none';
	if (!COVER_FONTS.some((f) => f.id === p.font)) p.font = 'sans';
	if (!isOneOf(p.tcolor, ['auto', 'white', 'dark', 'accent'] as const)) {
		p.tcolor = 'auto';
	}
	p.tsize = clamp(Math.round(p.tsize) || 64, 28, 120);
	p.tspace = clamp(Math.round(p.tspace) || 0, -2, 16);
	p.pill = !!p.pill;
	p.shadow = !!p.shadow;
	p.color = typeof p.color === 'string' && HEX.test(p.color)
		? p.color.toLowerCase() : DEFAULT_COVER_PARAMS.color;
	p.colors = Number(p.colors) === 2 ? 2 : 3;
	p.title = truncate(String(p.title ?? '').trim(), 40);
	p.sub = truncate(String(p.sub ?? '').trim(), 60);
	return p;
}

/** Canonical parameter string for frontmatter. */
export function serializeGeneratedCover(params: CoverGenParams): string {
	const p = clampCoverParams(params);
	const palette = p.palette === 'custom' && p.custom
		? `custom:${p.custom.bg},${p.custom.main},${p.custom.accent}`
		: p.palette;
	const parts = [
		`style=${p.style}`,
		`palette=${palette}`,
		`seed=${encodeURIComponent(p.seed)}`,
		`density=${p.density}`,
		`amp=${p.amp}`,
		`scale=${p.scale}`,
		`x=${p.shiftX}`,
		`y=${p.shiftY}`,
		`ratio=${p.ratio}`,
		`radius=${p.radius}`,
		`grain=${p.grain ? 1 : 0}`,
		`vignette=${p.vignette ? 1 : 0}`,
		`orb=${p.orb ? 1 : 0}`,
		...(p.orbX >= 0 ? [`orbX=${p.orbX}`] : []),
		...(p.orbY >= 0 ? [`orbY=${p.orbY}`] : []),
		`pos=${p.pos}`,
		`font=${p.font}`,
		`tcolor=${p.tcolor}`,
		`tsize=${p.tsize}`,
		`tspace=${p.tspace}`,
		`pill=${p.pill ? 1 : 0}`,
		`shadow=${p.shadow ? 1 : 0}`,
		...(p.style.startsWith('solid-') ? [`color=${p.color}`] : []),
		...(p.style.startsWith('mix-') ? [`colors=${p.colors}`] : []),
	];
	if (p.title) parts.push(`title=${encodeURIComponent(p.title)}`);
	if (p.sub) parts.push(`sub=${encodeURIComponent(p.sub)}`);
	return GENERATED_COVER_PREFIX + parts.join(';');
}

/**
 * Parse a `notia-cover:…` parameter string. Returns null for
 * anything outside the whitelist — unknown/duplicate keys, unknown
 * enum values, non-integer numbers, non-0/1 booleans, malformed
 * colours or percent-encoding, control characters. Missing keys
 * take defaults so a hand-written short string still works;
 * out-of-range numbers are clamped, long text truncated.
 */
export function parseGeneratedCover(value: string): CoverGenParams | null {
	if (!value.startsWith(GENERATED_COVER_PREFIX)) return null;
	const body = value.slice(GENERATED_COVER_PREFIX.length);
	if (!body || body.length > 2000) return null;
	const p: CoverGenParams = { ...DEFAULT_COVER_PARAMS };
	const seen = new Set<string>();
	const intField = (
		raw: string, min: number, max: number,
	): number | null => (INT.test(raw)
		? clamp(Number.parseInt(raw, 10), min, max)
		: null);
	const boolField = (raw: string): boolean | null => (
		raw === '1' ? true : raw === '0' ? false : null);
	const textField = (raw: string, max: number): string | null => {
		let decoded: string;
		try {
			decoded = decodeURIComponent(raw);
		} catch {
			return null;
		}
		for (let i = 0; i < decoded.length; i++) {
			const code = decoded.charCodeAt(i);
			if (code < 0x20 || code === 0x7f) return null;
		}
		return truncate(decoded, max);
	};
	for (const part of body.split(';')) {
		const eq = part.indexOf('=');
		if (eq <= 0) return null;
		const key = part.slice(0, eq);
		const raw = part.slice(eq + 1);
		if (seen.has(key)) return null;
		seen.add(key);
		switch (key) {
			case 'style':
				if (!isOneOf(raw, COVER_STYLES)) return null;
				p.style = raw;
				break;
			case 'palette': {
				if (raw.startsWith('custom:')) {
					const colours = raw.slice('custom:'.length).split(',');
					if (colours.length !== 3
						|| !colours.every((c) => HEX.test(c))) return null;
					p.palette = 'custom';
					p.custom = {
						bg: (colours[0] ?? '').toLowerCase(),
						main: (colours[1] ?? '').toLowerCase(),
						accent: (colours[2] ?? '').toLowerCase(),
					};
				} else if (COVER_PALETTES.some((pal) => pal.id === raw)) {
					p.palette = raw;
					p.custom = null;
				} else {
					return null;
				}
				break;
			}
			case 'seed': {
				const seed = textField(raw, 64);
				if (seed === null || !seed) return null;
				p.seed = seed;
				break;
			}
			case 'density': case 'amp': case 'scale': case 'x': case 'y':
			case 'radius': case 'tsize': case 'tspace':
			case 'orbX': case 'orbY': {
				const ranges: Record<string, [number, number, keyof CoverGenParams]> = {
					density: [1, 10, 'density'], amp: [0, 100, 'amp'],
					scale: [50, 180, 'scale'], x: [-50, 50, 'shiftX'],
					y: [-50, 50, 'shiftY'], radius: [0, 60, 'radius'],
					tsize: [28, 120, 'tsize'], tspace: [-2, 16, 'tspace'],
					orbX: [-1, 100, 'orbX'], orbY: [-1, 100, 'orbY'],
				};
				const range = ranges[key];
				if (!range) return null;
				const num = intField(raw, range[0], range[1]);
				if (num === null) return null;
				(p[range[2]] as number) = num;
				break;
			}
			case 'color':
				if (!HEX.test(raw)) return null;
				p.color = raw.toLowerCase();
				break;
			case 'colors':
				if (raw !== '2' && raw !== '3') return null;
				p.colors = raw === '2' ? 2 : 3;
				break;
			case 'ratio':
				if (!COVER_RATIOS.some((r) => r.id === raw)) return null;
				p.ratio = raw as CoverRatio;
				break;
			case 'grain': case 'vignette': case 'orb':
			case 'pill': case 'shadow': {
				const bool = boolField(raw);
				if (bool === null) return null;
				p[key] = bool;
				break;
			}
			case 'pos':
				if (!isOneOf(raw, ['bl', 'tl', 'c', 'br', 'none'] as const)) {
					return null;
				}
				p.pos = raw;
				break;
			case 'font':
				if (!COVER_FONTS.some((f) => f.id === raw)) return null;
				p.font = raw as CoverFont;
				break;
			case 'tcolor':
				if (!isOneOf(raw, ['auto', 'white', 'dark', 'accent'] as const)) {
					return null;
				}
				p.tcolor = raw;
				break;
			case 'title': case 'sub': {
				const text = textField(raw, key === 'title' ? 40 : 60);
				if (text === null) return null;
				p[key] = text.trim();
				break;
			}
			default:
				return null;
		}
	}
	// A hand-written string with a title but no position means
	// "show it" (bottom-left); an explicit pos=none stays off.
	if ((p.title || p.sub) && !seen.has('pos')) p.pos = 'bl';
	return clampCoverParams(p);
}

// ─── Colour helpers ──────────────────────────────────────────────────

function hexRgb(hex: string): [number, number, number] {
	return [
		Number.parseInt(hex.slice(1, 3), 16),
		Number.parseInt(hex.slice(3, 5), 16),
		Number.parseInt(hex.slice(5, 7), 16),
	];
}

function rgbHex(r: number, g: number, b: number): string {
	const f = (v: number): string => {
		const clamped = Math.max(0, Math.min(255, Math.round(v)));
		return (clamped < 16 ? '0' : '') + clamped.toString(16);
	};
	return `#${f(r)}${f(g)}${f(b)}`;
}

function mix(a: string, b: string, t: number): string {
	const A = hexRgb(a);
	const B = hexRgb(b);
	return rgbHex(
		A[0] + (B[0] - A[0]) * t,
		A[1] + (B[1] - A[1]) * t,
		A[2] + (B[2] - A[2]) * t,
	);
}

function luminance(hex: string): number {
	const c = hexRgb(hex);
	return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
}

/** The palette a params object resolves to (custom colours derived). */
export function resolvePalette(params: CoverGenParams): CoverPalette {
	const p = clampCoverParams(params);
	if (p.palette === 'custom' && p.custom) {
		const { bg, main, accent } = p.custom;
		return {
			id: 'custom',
			bg,
			ink: luminance(bg) < 0.45 ? '#f2f2f0' : '#2b2b28',
			c: [
				mix(main, bg, 0.45), main, mix(main, accent, 0.45),
				accent, mix(main, bg, 0.72),
			],
		};
	}
	return COVER_PALETTES.find((pal) => pal.id === p.palette)
		?? COVER_PALETTES[0] as CoverPalette;
}

// ─── Deterministic RNG ───────────────────────────────────────────────

function hashSeed(text: string): number {
	let hash = 2166136261;
	for (let i = 0; i < text.length; i++) {
		hash ^= text.charCodeAt(i);
		hash = Math.imul(hash, 16777619);
	}
	return hash >>> 0;
}

function mulberry(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a |= 0;
		a = a + 0x6D2B79F5 | 0;
		let t = Math.imul(a ^ a >>> 15, 1 | a);
		t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	};
}


function n(value: number): number {
	return Math.round(value * 10) / 10;
}

type Point = [number, number];

/** Catmull-Rom → cubic Bézier smooth path through points. */
function smooth(pts: Point[]): string {
	if (pts.length < 3) {
		return 'M' + pts.map((p) => `${n(p[0])},${n(p[1])}`).join(' L');
	}
	let d = `M${n(pts[0]?.[0] ?? 0)},${n(pts[0]?.[1] ?? 0)}`;
	for (let i = 0; i < pts.length - 1; i++) {
		const p0 = pts[Math.max(0, i - 1)] as Point;
		const p1 = pts[i] as Point;
		const p2 = pts[i + 1] as Point;
		const p3 = pts[Math.min(pts.length - 1, i + 2)] as Point;
		const c1x = p1[0] + (p2[0] - p0[0]) / 6;
		const c1y = p1[1] + (p2[1] - p0[1]) / 6;
		const c2x = p2[0] - (p3[0] - p1[0]) / 6;
		const c2y = p2[1] - (p3[1] - p1[1]) / 6;
		d += ` C${n(c1x)},${n(c1y)} ${n(c2x)},${n(c2y)} ${n(p2[0])},${n(p2[1])}`;
	}
	return d;
}

/**
 * Place the sun/moon disc inside the common visible band of the
 * 5:1 banner and the page cover's real crops (narrow split pane to
 * wide single pane), so a moved orb never disappears or leaves the
 * SVG frame. The halo is soft-edged and bounded by the same margin.
 */
function orbPlacement(
	x: number, y: number, coreR: number, haloMul: number,
	W: number, H: number, orbX = -1, orbY = -1,
): { x: number; y: number; r: number; outer: number } {
	const r = clamp(coreR, 8, H * 0.24);
	// Keep the disc inside the intersection of the real page-cover
	// crops: down to ~400px-wide split panes (x) and a right sidebar
	// hidden (~7:1, y), so a dragged orb cannot disappear on the page.
	const xMin = W * 0.28 + r;
	const xMax = W * 0.72 - r;
	const yMin = H * 0.14 + r;
	const yMax = H * 0.86 - r;
	const wantX = orbX >= 0 ? W * orbX / 100 : x;
	const wantY = orbY >= 0 ? H * orbY / 100 : y;
	return {
		x: clamp(wantX, xMin, xMax),
		y: clamp(wantY, yMin, yMax),
		r,
		outer: r * haloMul,
	};
}

// ─── Style generators: inner SVG markup ──────────────────────────────

function generateInner(
	p: CoverGenParams, palette: CoverPalette,
	rng: () => number, W: number, H: number,
): string {
	const extra = drawExtraCover(p, palette, rng, W, H);
	if (extra !== null) return extra;
	const c = palette.c;
	const amp = p.amp / 100;
	const dens = p.density;
	const sc = p.scale / 100;
	// Full ±50 range maps linearly onto the shift budget, so drags and
	// arrow keys keep moving the pattern all the way to the limit.
	const ox = clamp(p.shiftX, -50, 50) / 50 * (W * 0.1);
	const oy = clamp(p.shiftY, -50, 50) / 50 * (H * 0.12);
	const R = (a: number, b: number): number => a + rng() * (b - a);
	let out = '';
	if (p.style === 'hills' || p.style === 'waves') {
		const layers = 2 + dens;
		for (let i = 0; i < layers; i++) {
			const t = i / (layers - 1 || 1);
			const baseY = H * (0.34 + 0.62 * t) + oy;
			const a = H * (0.05 + 0.16 * amp) * (1 - t * 0.35);
			const pts: Point[] = [];
			const steps = p.style === 'waves' ? 26 : 8;
			const ph1 = R(0, 6.28);
			const ph2 = R(0, 6.28);
			const f1 = R(1.2, 2.4) * sc;
			const f2 = R(3, 5) * sc;
			for (let j = 0; j <= steps; j++) {
				const x = -W * 0.05 + (W * 1.1) * j / steps;
				const y = p.style === 'waves'
					? baseY + Math.sin(j / steps * 6.28 * f1 + ph1) * a * 0.55
						+ Math.sin(j / steps * 6.28 * f2 + ph2) * a * 0.25
					: baseY - Math.abs(Math.sin(j / steps * 3.14 * f1 + ph1)) * a
						- rng() * a * 0.35;
				pts.push([x + ox * (1 - t), y]);
			}
			const col = mix(c[4], c[3], Math.pow(t, 0.8));
			out += `<path d="${smooth(pts)} L${n(W * 1.05)},${n(H + 4)} L${n(-W * 0.05)},${n(H + 4)} Z" fill="${col}"/>`;
			if (p.style === 'waves' && i % 2 === 0) {
				// Thin pale crest line riding the top of every other wave.
				out += `<path d="${smooth(pts)}" fill="none" stroke="${mix(col, c[4], 0.55)}" stroke-width="${n(1.2 + 0.6 * sc)}" opacity="0.5"/>`;
			}
		}
		if (p.style === 'hills' && p.orb) {
			const o = orbPlacement(
				W * R(0.54, 0.65) + ox * 0.4, H * R(0.34, 0.44) + oy * 0.4,
				H * R(0.18, 0.26) * sc, 1.45, W, H, p.orbX, p.orbY,
			);
			out += `<defs><radialGradient id="oh"><stop offset="0.55" stop-color="${c[4]}" stop-opacity="0.55"/><stop offset="1" stop-color="${c[4]}" stop-opacity="0"/></radialGradient></defs>`;
			out += `<circle cx="${n(o.x)}" cy="${n(o.y)}" r="${n(o.outer)}" fill="url(#oh)"/>`;
			out += `<circle cx="${n(o.x)}" cy="${n(o.y)}" r="${n(o.r)}" fill="${c[1]}"/>`;
		}
	} else if (p.style === 'contour') {
		const cx = W * R(0.32, 0.68) + ox;
		const cy = H * R(0.35, 0.65) + oy;
		const rings = 4 + dens * 2;
		const wob: number[] = [];
		for (let i = 0; i < 10; i++) wob.push(R(0.72, 1.28));
		// A smaller secondary formation gives the map depth and keeps
		// the geometry from reading as one centred bullseye.
		const cx2 = clamp(
			cx + W * R(0.18, 0.26), W * 0.12, W * 0.88,
		) + ox * 0.3;
		const cy2 = clamp(cy + H * R(-0.22, 0.22), H * 0.22, H * 0.78);
		const rings2 = 3 + Math.round(dens * 0.7);
		for (let i = rings2; i >= 1; i--) {
			const rad = (H * 0.045) * i * sc * (0.7 + amp * 0.5);
			const pts: Point[] = [];
			for (let j = 0; j < 22; j++) {
				const ang = j / 22 * 6.283;
				const w = (wob[(j + 3) % 10] ?? 1)
					* (1 + 0.1 * Math.sin(ang * 2 + i * 0.5));
				pts.push([
					cx2 + Math.cos(ang) * rad * 1.5 * w,
					cy2 + Math.sin(ang) * rad * w,
				]);
			}
			pts.push([...(pts[0] as Point)]);
			out += `<path d="${smooth(pts)}" fill="none" stroke="${mix(c[1], c[4], i / (rings2 + 1))}" stroke-width="${n(1.2 + (i % 3 === 0 ? 1 : 0))}" opacity="0.55"/>`;
		}
		for (let i = rings; i >= 1; i--) {
			const rad = (H * 0.085) * i * sc * (0.7 + amp * 0.6);
			const pts: Point[] = [];
			for (let j = 0; j < 28; j++) {
				const ang = j / 28 * 6.283;
				const w = (wob[j % 10] ?? 1)
					* (1 + 0.12 * Math.sin(ang * 3 + i * 0.35));
				pts.push([
					cx + Math.cos(ang) * rad * 1.55 * w,
					cy + Math.sin(ang) * rad * w,
				]);
			}
			pts.push([...(pts[0] as Point)]);
			const col = mix(c[0], c[3], i / rings);
			out += `<path d="${smooth(pts)}" fill="none" stroke="${col}" stroke-width="${n(2.2 + (i % 4 === 0 ? 2.4 : 0))}"/>`;
		}
	} else if (p.style === 'arch') {
		const count = 2 + Math.round(dens * 0.7);
		const aw = W * 0.16 * sc;
		const ah = H * 1.05;
		const startX = W / 2 + ox;
		for (let i = count - 1; i >= 0; i--) {
			const w = aw * (1 + i * 0.85);
			const h = Math.min(
				ah * (0.55 + i * 0.16) * (0.8 + amp * 0.45), H * 0.9,
			);
			const x = startX - w / 2;
			const y = clamp(H - h + oy * 0.35, H * 0.08, H * 0.4);
			const col = mix(c[4], c[2], i / (count - 1 || 1));
			out += `<path d="M${n(x)},${n(H + 2)} L${n(x)},${n(y + w / 2)} A${n(w / 2)},${n(w / 2)} 0 0 1 ${n(x + w)},${n(y + w / 2)} L${n(x + w)},${n(H + 2)} Z" fill="${col}"/>`;
		}
		out += `<rect x="0" y="${n(H * 0.9)}" width="${W}" height="${n(H * 0.1)}" fill="${mix(c[3], palette.bg, 0.25)}" opacity="0.5"/>`;
	} else if (p.style === 'night') {
		const darkBg = luminance(palette.bg) < 0.45
			? palette.bg : mix(palette.ink, '#000000', 0.35);
		out += `<rect width="${W}" height="${H}" fill="${darkBg}"/>`;
		out += '<defs><radialGradient id="ng" cx="72%" cy="18%" r="80%">'
			+ `<stop offset="0%" stop-color="${c[2]}" stop-opacity="0.5"/>`
			+ `<stop offset="100%" stop-color="${c[2]}" stop-opacity="0"/></radialGradient></defs>`
			+ `<rect width="${W}" height="${H}" fill="url(#ng)"/>`;
		const stars = dens * 45;
		for (let i = 0; i < stars; i++) {
			const sx = rng() * W;
			const sy = Math.pow(rng(), 1.4) * H * 0.85;
			const sr = R(0.8, 2.6) * sc;
			out += `<circle cx="${n(sx)}" cy="${n(sy)}" r="${n(sr)}" fill="#ffffff" opacity="${n(R(0.3, 1))}"/>`;
			if (rng() < 0.06) {
				out += `<path d="M${n(sx - sr * 4)},${n(sy)} H${n(sx + sr * 4)} M${n(sx)},${n(sy - sr * 4)} V${n(sy + sr * 4)}" stroke="#fff" stroke-width="1" opacity="0.7"/>`;
			}
		}
		for (let i = 0; i < 3; i++) {
			const pts: Point[] = [];
			const base = H * (0.72 + i * 0.11) + oy;
			for (let j = 0; j <= 8; j++) {
				pts.push([
					-W * 0.05 + W * 1.1 * j / 8,
					base - Math.abs(Math.sin(j * 1.3 + i * 2 + R(0, 1))) * H * 0.14 * amp
						- rng() * H * 0.04,
				]);
			}
			out += `<path d="${smooth(pts)} L${n(W * 1.05)},${n(H + 4)} L${n(-W * 0.05)},${n(H + 4)} Z" fill="${mix(darkBg, '#000000', 0.25 + i * 0.25)}"/>`;
		}
		for (let i = 0; i < 2; i++) {
			if (rng() > 0.55) continue;
			const sx = W * R(0.12, 0.88);
			const sy = H * R(0.08, 0.38);
			const len = H * R(0.16, 0.28);
			const ang = R(0.25, 0.55);
			out += `<line x1="${n(sx)}" y1="${n(sy)}" x2="${n(sx - Math.cos(ang) * len)}" y2="${n(sy + Math.sin(ang) * len)}" stroke="#fff" stroke-width="${n(1.2 + sc)}" stroke-linecap="round" opacity="0.26"/>`;
		}
		if (p.orb) {
			const o = orbPlacement(
				W * R(0.54, 0.65) + ox * 0.4, H * R(0.36, 0.46) + oy * 0.4,
				H * R(0.15, 0.20) * sc, 1.5, W, H, p.orbX, p.orbY,
			);
			const mx = o.x, my = o.y, mr = o.r;
			out += `<defs><radialGradient id="mh"><stop offset="0.5" stop-color="#ffffff" stop-opacity="0.16"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs>`;
			out += `<circle cx="${n(mx)}" cy="${n(my)}" r="${n(o.outer)}" fill="url(#mh)"/>`;
			out += `<circle cx="${n(mx)}" cy="${n(my)}" r="${n(mr)}" fill="#f5efdd"/>`;
			out += `<circle cx="${n(mx + mr * 0.42)}" cy="${n(my - mr * 0.3)}" r="${n(mr * 0.85)}" fill="${darkBg}"/>`;
		}
	} else if (p.style === 'ridge') {
		const lines = 3 + dens;
		for (let i = 0; i < lines; i++) {
			const t = i / (lines - 1 || 1);
			const baseY = H * (0.3 + 0.62 * t) + oy;
			const pts: Point[] = [];
			const peaks = 5 + Math.round(sc * 4);
			for (let j = 0; j <= peaks; j++) {
				const px = -W * 0.12 + W * 1.24 * j / peaks + ox * 0.7;
				const py = baseY
					- (j % 2 ? R(0.4, 1) : R(0, 0.25)) * H * 0.3 * amp * (1 - t * 0.4);
				pts.push([px, py]);
			}
			const col = mix(c[0], c[3], t);
			out += '<path d="M'
				+ pts.map((pt) => `${n(pt[0])},${n(pt[1])}`).join(' L')
				+ ` L${n(W * 1.14)},${n(H + 4)} L${n(-W * 0.14)},${n(H + 4)} Z" fill="${col}" fill-opacity="${n(0.16 + t * 0.5)}" stroke="${col}" stroke-width="2.4" stroke-linejoin="round"/>`;
		}
	} else if (p.style === 'flow') {
		const fl = 6 + dens * 3;
		const baseAng = R(-0.5, 0.5);
		const ph = R(0, 6.28);
		// Two broad translucent ribbons carry the stream; the fine
		// lines ride over them.
		for (let b = 0; b < 2; b++) {
			const t = 0.3 + b * 0.4;
			const pts: Point[] = [];
			for (let j = 0; j <= 24; j++) {
				const fx = -W * 0.05 + W * 1.1 * j / 24;
				const fy = H * t
					+ Math.sin(j / 24 * 6.28 * (0.9 * sc) + ph + t * 3.2 + b)
						* H * 0.14 * amp
					+ (fx - W / 2) * baseAng * 0.35 + oy;
				pts.push([fx + ox * 0.4, fy]);
			}
			out += `<path d="${smooth(pts)}" fill="none" stroke="${mix(c[0], c[2], b)}" stroke-width="${n(H * (0.16 + 0.1 * amp))}" stroke-linecap="round" opacity="0.15"/>`;
		}
		for (let i = 0; i < fl; i++) {
			const t = i / (fl - 1 || 1);
			const pts: Point[] = [];
			for (let j = 0; j <= 24; j++) {
				const fx = -W * 0.05 + W * 1.1 * j / 24;
				const fy = H * t
					+ Math.sin(j / 24 * 6.28 * (1.2 * sc) + ph + t * 3.2) * H * 0.16 * amp
					+ (fx - W / 2) * baseAng * 0.35 + oy;
				pts.push([fx + ox * 0.4, fy]);
			}
			const col = mix(c[0], c[3], t);
			out += `<path d="${smooth(pts)}" fill="none" stroke="${col}" stroke-width="${n(2.5 + (i % 5 === 0 ? 4.5 : 0))}" stroke-linecap="round" opacity="${n(0.55 + t * 0.45)}"/>`;
		}
	} else if (p.style === 'dots') {
		const gap = Math.max(26, 92 - dens * 7) / sc;
		const ph = R(0, 6.28);
		const fx = R(1.0, 1.6);
		const fy = R(0.9, 1.5);
		const ang = R(-0.55, 0.55);
		const ca = Math.cos(ang);
		const sa = Math.sin(ang);
		for (let yy = gap / 2; yy < H + gap; yy += gap) {
			for (let xx = gap / 2; xx < W + gap; xx += gap) {
				const dx = xx + ox;
				const dy = yy + oy;
				const band = (dx / W) * ca + (dy / H) * sa * 0.5;
				const ripple = Math.sin((dy / H) * 6.28 * fy + ph) * 0.14 * amp;
				const g = 0.5 + 0.5 * Math.sin(
					band * 6.28 * fx + ripple + ph * 0.25,
				);
				const r = gap * 0.46 * Math.pow(g, 1.35);
				if (r < 1) continue;
				out += `<circle cx="${n(dx)}" cy="${n(dy)}" r="${n(r)}" fill="${mix(c[4], c[2], g)}"/>`;
			}
		}
	} else if (p.style === 'blobs') {
		const blur = Math.max(22, H * 0.13);
		out += `<defs><filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${n(blur)}"/></filter></defs>`;
		const nb = 4 + Math.round(dens * 0.8);
		const cols = [c[4], c[0], c[1], c[2], c[0], c[3], c[1], c[4]] as string[];
		out += '<g filter="url(#soft)">';
		for (let i = 0; i < nb; i++) {
			const bx = W * R(-0.06, 1.06) + ox;
			const by = H * R(-0.22, 1.22) + oy;
			const br = H * R(0.22, 0.46) * sc * (0.62 + amp * 0.68);
			const rx = br * R(1.7, 3.1);
			const ry = br * R(0.55, 0.95);
			const rot = R(-26, 26);
			const col = cols[i % cols.length] as string;
			out += `<ellipse cx="${n(bx)}" cy="${n(by)}" rx="${n(rx)}" ry="${n(ry)}" fill="${col}" opacity="${n(R(0.45, 0.72))}" transform="rotate(${n(rot)} ${n(bx)} ${n(by)})"/>`;
		}
		out += '</g>';
	} else if (p.style === 'gradient') {
		const baseAng = R(35, 145);
		const stops: [number, string][] = [
			[0, c[4]], [0.34, c[0]], [0.66, c[1]], [1, c[3]],
		];
		out += `<defs><linearGradient id="lg" gradientTransform="rotate(${n(baseAng)} 0.5 0.5)">`
			+ stops.map(([at, col]) =>
				`<stop offset="${Math.round(at * 100)}%" stop-color="${col}"/>`).join('')
			+ '</linearGradient></defs>'
			+ `<rect width="${W}" height="${H}" fill="url(#lg)"/>`;
		const bands = 2 + Math.round(dens * 0.4);
		for (let i = 0; i < bands; i++) {
			const ang = R(-42, 42);
			const bw = W * R(0.22, 0.44) * sc * (0.75 + amp * 0.55);
			const cx = W * R(0.1, 0.9) + ox;
			const cy = H * R(0.05, 0.95) + oy;
			const col = i % 3 === 0 ? c[4] : (i % 3 === 1 ? c[0] : c[3]);
			const op = (i % 2 === 0 ? R(0.34, 0.5) : R(0.14, 0.24))
				* (0.72 + amp * 0.45);
			out += `<defs><linearGradient id="gb${i}" x1="0" y1="0" x2="1" y2="0">`
				+ `<stop offset="0" stop-color="${col}" stop-opacity="0"/>`
				+ `<stop offset="0.5" stop-color="${col}" stop-opacity="${n(op)}"/>`
				+ `<stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>`
				+ `<g transform="rotate(${n(ang)} ${n(cx)} ${n(cy)})">`
				+ `<rect x="${n(cx - bw / 2)}" y="${n(-H)}" width="${n(bw)}" height="${n(H * 3)}" fill="url(#gb${i})"/>`
				+ '</g>';
		}
	} else if (p.style === 'grid') {
		// 5:1 banner keeps the base cell; 16:9 thumbs scale cells with
		// height so they read as the same paper grid, not confetti.
		const gap = Math.max(30, 110 - dens * 9) / sc
			* Math.max(1, H / 360);
		const lineCol = mix(palette.bg, palette.ink, 0.16);
		for (let gx = gap; gx < W; gx += gap) {
			out += `<line x1="${n(gx)}" y1="0" x2="${n(gx)}" y2="${H}" stroke="${lineCol}" stroke-width="1.4"/>`;
		}
		for (let gy = gap; gy < H; gy += gap) {
			out += `<line x1="0" y1="${n(gy)}" x2="${W}" y2="${n(gy)}" stroke="${lineCol}" stroke-width="1.4"/>`;
		}
		const shapes = 3 + Math.round(dens * 0.8);
		for (let i = 0; i < shapes; i++) {
			const sz = Math.min(
				gap * R(0.9, 2.2) * sc * (0.6 + amp * 0.7), H * 0.42,
			);
			const px = clamp(
				Math.round(R(1, Math.max(2, W / gap - 1))) * gap + ox * 0.5,
				W * 0.08 + sz / 2, W * 0.92 - sz / 2,
			);
			const py = clamp(
				Math.round(R(1, Math.max(2, H / gap - 1))) * gap + oy * 0.5,
				H * 0.2 + sz / 2, H * 0.8 - sz / 2,
			);
			const kind = Math.floor(rng() * 5);
			const col = c[Math.floor(rng() * 4)] as string;
			if (kind === 0) {
				const rot = [0, 90, 180, 270][Math.floor(rng() * 4)] ?? 0;
				out += `<path d="M${n(px)},${n(py - sz / 2)} L${n(px + sz / 2)},${n(py + sz / 2)} L${n(px - sz / 2)},${n(py + sz / 2)} Z" fill="${col}" transform="rotate(${rot} ${n(px)} ${n(py)})"/>`;
			} else if (kind === 1) {
				out += `<rect x="${n(px - sz / 2)}" y="${n(py - sz / 2)}" width="${n(sz)}" height="${n(sz)}" rx="${n(sz * 0.08)}" fill="${col}"/>`;
			} else if (kind === 2) {
				out += `<path d="M${n(px - sz / 2)},${n(py + sz / 2)} A${n(sz / 2)},${n(sz / 2)} 0 0 1 ${n(px + sz / 2)},${n(py + sz / 2)} Z" fill="${col}"/>`;
			} else if (kind === 3) {
				out += `<path d="M${n(px - sz / 3)},${n(py)} H${n(px + sz / 3)} M${n(px)},${n(py - sz / 3)} V${n(py + sz / 3)}" stroke="${col}" stroke-width="${n(Math.max(3, sz * 0.09))}" stroke-linecap="round"/>`;
			} else {
				const bh = Math.max(2.5, sz * 0.12);
				for (let k = 0; k < 3; k++) {
					const bw = sz * (k === 1 ? 0.62 : 0.86);
					out += `<rect x="${n(px - bw / 2)}" y="${n(py - sz * 0.3 + k * sz * 0.3)}" width="${n(bw)}" height="${n(bh)}" rx="${n(bh / 2)}" fill="${col}"/>`;
				}
			}
		}
	} else if (p.style === 'bauhaus') {
		const cellH = H / 3;
		const cols = Math.max(1, Math.round(W / (cellH * sc)));
		const cellW = W / cols;
		const u = Math.min(cellW, cellH) * Math.min(0.92, 0.68 + amp * 0.3);
		out += `<g transform="translate(${n(ox * 0.6)} ${n(oy * 0.6)})">`;
		for (let i = 0; i < cols; i++) {
			for (let j = 0; j < 3; j++) {
				if (rng() < 0.34 - dens * 0.02) continue;
				const cxp = i * cellW + cellW / 2;
				const cyp = j * cellH + cellH / 2;
				const kind = Math.floor(rng() * 5);
				const col = c[Math.floor(rng() * 4)] as string;
				const rot = [0, 90, 180, 270][Math.floor(rng() * 4)] ?? 0;
				let g = `<g transform="rotate(${rot} ${n(cxp)} ${n(cyp)})">`;
				if (kind === 0) {
					// Quarter-disc wedge anchored at the lower-left corner.
					g += `<path d="M${n(cxp - u * 0.44)},${n(cyp + u * 0.44)} L${n(cxp - u * 0.44)},${n(cyp - u * 0.44)} A${n(u * 0.88)},${n(u * 0.88)} 0 0 1 ${n(cxp + u * 0.44)},${n(cyp + u * 0.44)} Z" fill="${col}"/>`;
				} else if (kind === 1) {
					g += `<path d="M${n(cxp - u * 0.44)},${n(cyp + u * 0.22)} A${n(u * 0.44)},${n(u * 0.44)} 0 0 1 ${n(cxp + u * 0.44)},${n(cyp + u * 0.22)} Z" fill="${col}"/>`;
				} else if (kind === 2) {
					for (let k = 0; k < 3; k++) {
						g += `<rect x="${n(cxp - u * 0.42)}" y="${n(cyp - u * 0.44 + k * u * 0.32)}" width="${n(u * 0.84)}" height="${n(u * 0.16)}" fill="${col}"/>`;
					}
				} else if (kind === 3) {
					g += `<path d="M${n(cxp)},${n(cyp - u * 0.46)} L${n(cxp + u * 0.46)},${n(cyp + u * 0.44)} L${n(cxp - u * 0.46)},${n(cyp + u * 0.44)} Z" fill="${col}"/>`;
				} else {
					g += `<rect x="${n(cxp - u * 0.38)}" y="${n(cyp - u * 0.38)}" width="${n(u * 0.76)}" height="${n(u * 0.76)}" fill="${col}"/>`
						+ `<rect x="${n(cxp - u * 0.16)}" y="${n(cyp - u * 0.16)}" width="${n(u * 0.32)}" height="${n(u * 0.32)}" fill="${palette.bg}"/>`;
				}
				out += g + '</g>';
			}
		}
		out += '</g>';
	} else if (p.style === 'plaid') {
		const bandCols = Math.max(4, Math.round(
			(3 + dens * 0.4) * (W / 900) / sc,
		));
		const bandRows = Math.max(3, Math.round(
			(2.2 + dens * 0.35) * (H / 400) / sc,
		));
		const vw = W / bandCols;
		const hh = H / bandRows;
		// Overscan one band per side so shiftX/shiftY never expose an
		// unpatterned strip at the canvas edge.
		for (let i = -2; i <= bandCols + 1; i++) {
			const cx = (i + 0.5) * vw + ox;
			const bw = vw * R(0.28, 0.62) * (0.8 + amp * 0.3);
			const ci = (((i + Math.floor(rng() * 2)) % 4) + 4) % 4;
			const col = c[ci] as string;
			out += `<rect x="${n(cx - bw / 2)}" y="${n(-H)}" width="${n(bw)}" height="${n(H * 3)}" fill="${col}" opacity="${n(R(0.16, 0.34))}"/>`;
			out += `<line x1="${n(cx)}" y1="${n(-H)}" x2="${n(cx)}" y2="${n(H * 2)}" stroke="${col}" stroke-width="${n(Math.max(1.2, W * 0.0028 * sc))}" opacity="0.4"/>`;
		}
		for (let j = -2; j <= bandRows + 1; j++) {
			const cy = (j + 0.5) * hh + oy;
			const bh = hh * R(0.28, 0.62) * (0.8 + amp * 0.3);
			const cj = (((j + 1 + Math.floor(rng() * 2)) % 4) + 4) % 4;
			const col = c[cj] as string;
			out += `<rect x="${n(-W)}" y="${n(cy - bh / 2)}" width="${n(W * 3)}" height="${n(bh)}" fill="${col}" opacity="${n(R(0.14, 0.3))}"/>`;
			out += `<line x1="${n(-W)}" y1="${n(cy)}" x2="${n(W * 2)}" y2="${n(cy)}" stroke="${col}" stroke-width="${n(Math.max(1.2, H * 0.01 * sc))}" opacity="0.36"/>`;
		}
	} else if (p.style === 'terrazzo') {
		const area = (W * H) / (COVER_BANNER_WIDTH * COVER_BANNER_HEIGHT);
		const count = Math.round(
			(18 + dens * 7) * Math.pow(Math.max(0.4, area), 0.8),
		);
		for (let i = 0; i < count; i++) {
			const x = clamp(
				W * R(-0.01, 1.01) + ox, W * 0.02, W * 0.98,
			);
			const y = clamp(
				H * R(0.05, 0.95) + oy, H * 0.06, H * 0.94,
			);
			const size = H * R(0.028, 0.072) * sc * (0.72 + amp * 0.55);
			const rot = R(0, 360);
			const col = c[Math.floor(rng() * 4)] as string;
			const kind = Math.floor(rng() * 3);
			const a = size;
			out += `<g transform="rotate(${n(rot)} ${n(x)} ${n(y)})" opacity="${n(R(0.72, 0.95))}">`;
			if (kind === 0) {
				out += `<polygon points="${n(x)},${n(y - a)} ${n(x + a * 0.9)},${n(y + a * 0.72)} ${n(x - a * 0.86)},${n(y + a * 0.62)}" fill="${col}"/>`;
			} else if (kind === 1) {
				out += `<polygon points="${n(x - a)},${n(y - a * 0.55)} ${n(x + a * 0.9)},${n(y - a * 0.72)} ${n(x + a)},${n(y + a * 0.62)} ${n(x - a * 0.82)},${n(y + a * 0.78)}" fill="${col}"/>`;
			} else {
				out += `<polygon points="${n(x - a * 1.05)},${n(y + a * 0.45)} ${n(x - a * 0.25)},${n(y - a * 0.66)} ${n(x + a * 1.05)},${n(y - a * 0.3)} ${n(x + a * 0.62)},${n(y + a * 0.7)}" fill="${col}"/>`;
			}
			out += '</g>';
		}
	}
	return out;
}

/** Banner canvas: generated covers are drawn for the wide page-cover
 * strip (5:1), matching the page header so the preview is what the
 * page shows and nothing important is cropped away. */
export const COVER_BANNER_WIDTH = 1500;
export const COVER_BANNER_HEIGHT = 300;
const COVER_THUMB_HEIGHT = 844;

function renderCoverSvg(p: CoverGenParams, W: number, H: number): string {
	const palette = resolvePalette(p);
	const rng = mulberry(hashSeed(`${p.seed}|${p.style}`));
	const inner = generateInner(p, palette, rng, W, H);
	const bg = p.style === 'night'
		? '' : `<rect width="${W}" height="${H}" fill="${palette.bg}"/>`;
	let extras = '';
	if (p.vignette) {
		extras += '<defs><radialGradient id="vg" cx="50%" cy="46%" r="78%">'
			+ '<stop offset="62%" stop-color="#000" stop-opacity="0"/>'
			+ '<stop offset="100%" stop-color="#000" stop-opacity="0.26"/></radialGradient></defs>'
			+ `<rect width="${W}" height="${H}" fill="url(#vg)"/>`;
	}
	if (p.grain) {
		extras += '<filter id="gr"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/>'
			+ '<feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.55 0"/></filter>'
			+ `<rect width="${W}" height="${H}" filter="url(#gr)" opacity="0.16"/>`;
	}
	// Corners are owned by the host container (page header is flush,
	// modal preview / thumbs round via CSS); baked corners would leak
	// the page background at the edges of an edge-to-edge cover.
	const clip = `<clipPath id="rc"><rect width="${W}" height="${H}"/></clipPath>`;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"`
		+ ` width="${W}" height="${H}" role="img"><defs>${clip}</defs>`
		+ `<g clip-path="url(#rc)">${bg}${inner}${extras}</g></svg>`;
}

/** Generate the banner cover SVG (1500×300, 5:1). Legacy ratio/title
 * parameters in stored covers are accepted but no longer alter the
 * banner shape or paint text over the page's inline title. */
export function generateCoverSvg(params: CoverGenParams): string {
	return renderCoverSvg(
		clampCoverParams(params), COVER_BANNER_WIDTH, COVER_BANNER_HEIGHT,
	);
}

/** 16:9 thumbnail variant for the style picker. */
export function generateCoverThumbSvg(params: CoverGenParams): string {
	return renderCoverSvg(
		clampCoverParams(params), COVER_BANNER_WIDTH, COVER_THUMB_HEIGHT,
	);
}

/** 16:9 thumbnail as an <img>-ready data URI. */
export function coverThumbDataUri(params: CoverGenParams): string {
	return 'data:image/svg+xml,' + encodeURIComponent(generateCoverThumbSvg(params));
}

/** Lightweight 16:9 swatch for the curve/size option rows. */
export function coverSwatchDataUri(params: CoverGenParams): string {
	return 'data:image/svg+xml,' + encodeURIComponent(
		renderCoverSvg(clampCoverParams(params), 750, 422),
	);
}

/** SVG as an <img>-ready data URI. Generated locally; no network. */
export function coverSvgDataUri(params: CoverGenParams): string {
	return 'data:image/svg+xml,' + encodeURIComponent(generateCoverSvg(params));
}
