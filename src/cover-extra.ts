// Extra parametric cover families (solid colours, gradients, 2–3 colour
// mixes) and additional generative motifs. Kept free of Obsidian
// imports; cover-gen.ts calls drawExtraCover() and wraps the markup
// into the common 5:1 banner / 16:9 thumbnail pipeline.

import type { CoverGenParams, CoverPalette } from './cover-gen';

/** Curated direct colour swatches for the solid-* styles (hex). */
export const COVER_SOLID_COLORS = [
	'#f6ecdc', '#d96f32', '#c4743f', '#7a3b2e', '#8c3549', '#e08a99',
	'#8f6fc4', '#1c3d63', '#5b8cc0', '#3f7263', '#93a95c', '#2c2c2a',
] as const;

type Pt = [number, number];
interface ExtraCtx {
	W: number;
	H: number;
	pal: CoverPalette;
	rng: () => number;
	shiftX: number;
	shiftY: number;
	scale: number;
	tune: number;
	orbX: number | null;
	orbY: number | null;
	orb: boolean;
}
interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

const CURVE_LEVELS = [15, 40, 65, 95] as const;
const SIZE_LEVELS = [65, 90, 120, 155] as const;
const NEW_SCALES = [0.75, 0.9, 1.05, 1.25] as const;

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}
function r1(value: number): number {
	return Math.round(value * 10) / 10;
}
function nearestLevel(levels: readonly number[], value: number): number {
	let best = 0;
	for (let i = 1; i < levels.length; i++) {
		if (Math.abs((levels[i] ?? 0) - value)
			< Math.abs((levels[best] ?? 0) - value)) best = i;
	}
	return best;
}
function hexRgb(hex: string): [number, number, number] {
	return [
		parseInt(hex.slice(1, 3), 16),
		parseInt(hex.slice(3, 5), 16),
		parseInt(hex.slice(5, 7), 16),
	];
}
function rgbHex(r: number, g: number, b: number): string {
	const f = (v: number): string => {
		const x = Math.max(0, Math.min(255, Math.round(v)));
		return (x < 16 ? '0' : '') + x.toString(16);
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
function smoothPath(pts: readonly Pt[]): string {
	if (pts.length < 3) {
		return 'M' + pts.map((p) => `${r1(p[0])},${r1(p[1])}`).join(' L');
	}
	const first = pts[0] as Pt;
	let d = `M${r1(first[0])},${r1(first[1])}`;
	for (let i = 0; i < pts.length - 1; i++) {
		const p0 = pts[Math.max(0, i - 1)] as Pt;
		const p1 = pts[i] as Pt;
		const p2 = pts[i + 1] as Pt;
		const p3 = pts[Math.min(pts.length - 1, i + 2)] as Pt;
		const c1x = p1[0] + (p2[0] - p0[0]) / 6;
		const c1y = p1[1] + (p2[1] - p0[1]) / 6;
		const c2x = p2[0] - (p3[0] - p1[0]) / 6;
		const c2y = p2[1] - (p3[1] - p1[1]) / 6;
		d += ` C${r1(c1x)},${r1(c1y)} ${r1(c2x)},${r1(c2y)} ${r1(p2[0])},${r1(p2[1])}`;
	}
	return d;
}
function closedSmooth(pts: readonly Pt[]): string {
	return smoothPath([...pts, pts[0] as Pt]) + ' Z';
}
function fillBelow(topPts: readonly Pt[], bottomY: number, W: number): string {
	return smoothPath(topPts)
		+ ` L${r1(W + 30)},${r1(bottomY)} L-30,${r1(bottomY)} Z`;
}

function orderedRamp(pal: CoverPalette): string[] {
	const c = pal.c;
	return luminance(pal.bg) < 0.45
		? [c[3], c[2], c[1], c[0], c[4]]
		: [c[4], c[0], c[1], c[2], c[3]];
}
export function coverPaletteRamp(pal: CoverPalette): string[] {
	return orderedRamp(pal);
}
export function coverMixColors(pal: CoverPalette, count: 2 | 3): string[] {
	return mixColors(pal, count);
}
function mixColors(pal: CoverPalette, count: 2 | 3): string[] {
	const r = orderedRamp(pal);
	return count === 2
		? [r[1] as string, r[3] as string]
		: [r[0] as string, r[2] as string, r[4] as string];
}
function stopXml(stops: ReadonlyArray<readonly [number, string, number?]>): string {
	return stops.map(([at, col, op]) =>
		`<stop offset="${r1(clamp(at, 0, 1) * 100)}%" stop-color="${col}"`
		+ (op == null ? '' : ` stop-opacity="${op}"`) + '/>').join('');
}

// ── Solid colours ───────────────────────────────────────────────────

function solidInner(color: string, style: string, W: number, H: number): string {
	const dark = luminance(color) < 0.45;
	const hi = dark ? 'rgba(255,255,255,.30)' : 'rgba(255,255,255,.55)';
	const lo = dark ? 'rgba(0,0,0,.35)' : 'rgba(0,0,0,.16)';
	let inner = `<rect width="${W}" height="${H}" fill="${color}"/>`;
	if (style === 'solid-paper') {
		inner += `<defs>
        <radialGradient id="spv" cx="50%" cy="42%" r="78%">
          <stop offset="0.55" stop-color="#000" stop-opacity="0"/>
          <stop offset="1" stop-color="#000" stop-opacity="${dark ? 0.18 : 0.1}"/>
        </radialGradient>
        <pattern id="spp" width="26" height="26" patternUnits="userSpaceOnUse">
          <path d="M0 7.5 Q6.5 5.5 13 7.5 T26 7.5" fill="none" stroke="${hi}" stroke-width="0.9" opacity="0.32"/>
          <path d="M0 19.5 Q7 17.5 13 19.5 T26 19.5" fill="none" stroke="${lo}" stroke-width="0.8" opacity="0.28"/>
          <path d="M7 0 Q6 13 7 26 M19 0 Q20 13 19 26" fill="none" stroke="${hi}" stroke-width="0.7" opacity="0.2"/>
        </pattern>
      </defs>
      <rect width="${W}" height="${H}" fill="url(#spp)"/>
      <rect width="${W}" height="${H}" fill="url(#spv)"/>`;
	} else if (style === 'solid-grain') {
		inner += `<defs>
        <pattern id="sgr" width="9" height="9" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="2" r="0.85" fill="${lo}" opacity="0.5"/>
          <circle cx="6.2" cy="1.2" r="0.65" fill="${hi}" opacity="0.55"/>
          <circle cx="4.2" cy="5.4" r="0.8" fill="${lo}" opacity="0.38"/>
          <circle cx="8" cy="7.3" r="0.7" fill="${hi}" opacity="0.5"/>
          <circle cx="1.2" cy="7.8" r="0.55" fill="${lo}" opacity="0.42"/>
        </pattern>
        <pattern id="sgr2" width="23" height="23" patternUnits="userSpaceOnUse">
          <circle cx="5" cy="6" r="1.3" fill="${hi}" opacity="0.26"/>
          <circle cx="16" cy="14" r="1.5" fill="${lo}" opacity="0.28"/>
          <circle cx="11" cy="21" r="1" fill="${lo}" opacity="0.22"/>
          <circle cx="20" cy="3" r="1.1" fill="${hi}" opacity="0.24"/>
        </pattern>
        <radialGradient id="sgv" cx="50%" cy="45%" r="80%">
          <stop offset="0.6" stop-color="#000" stop-opacity="0"/>
          <stop offset="1" stop-color="#000" stop-opacity="${dark ? 0.2 : 0.11}"/>
        </radialGradient>
      </defs>
      <rect width="${W}" height="${H}" fill="url(#sgr)"/>
      <rect width="${W}" height="${H}" fill="url(#sgr2)"/>
      <rect width="${W}" height="${H}" fill="url(#sgv)"/>`;
	}
	return inner;
}

// ── Gradients ───────────────────────────────────────────────────────

function gradientStops(
	colors: readonly string[], curve: number,
): Array<[number, string]> {
	if (curve <= 0) {
		const n = colors.length - 1;
		return colors.map((col, i) => [i / n, col]);
	}
	const widths = [0, 0.17, 0.085, 0.012] as const;
	const w = widths[clamp(curve, 1, 3)] as number;
	const n = colors.length;
	const out: Array<[number, string]> = [[0, colors[0] as string]];
	for (let i = 1; i < n; i++) {
		const b = i / n;
		out.push([clamp(b - w / 2, 0, 1), colors[i - 1] as string]);
		out.push([clamp(b + w / 2, 0, 1), colors[i] as string]);
	}
	out.push([1, colors[n - 1] as string]);
	return out;
}

function gradientInner(
	style: string, pal: CoverPalette, curve: number, size: number,
	sx: number, sy: number, rng: () => number, W: number, H: number,
): string {
	const ramp = orderedRamp(pal);
	if (style === 'grad-linear') {
		const deg = 44 + (rng() * 48 - 24) + sx * 76;
		const rad = deg * Math.PI / 180;
		const cx = W * 0.5;
		const cy = H * 0.5 + sy * H * 0.42 + (rng() * 0.1 - 0.05) * H;
		const span = Math.hypot(W, H)
			* ([0.58, 0.82, 1.04, 1.28][size] as number);
		const x1 = cx - Math.cos(rad) * span / 2;
		const y1 = cy - Math.sin(rad) * span / 2;
		const x2 = cx + Math.cos(rad) * span / 2;
		const y2 = cy + Math.sin(rad) * span / 2;
		const stops = gradientStops(ramp, curve);
		return `<defs><linearGradient id="gl" gradientUnits="userSpaceOnUse" x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}">${stopXml(stops)}</linearGradient></defs>
        <rect width="${W}" height="${H}" fill="url(#gl)"/>`;
	}
	if (style === 'grad-radial') {
		const cx = W * (0.5 + sx * 0.34) + (rng() * 0.14 - 0.07) * W;
		const cy = H * (0.5 + sy * 0.5) + (rng() * 0.12 - 0.06) * H;
		const R = Math.max(W, H)
			* ([0.38, 0.55, 0.73, 0.94][size] as number)
			* (0.86 + rng() * 0.28);
		const stops = gradientStops(ramp, curve);
		return `<defs><radialGradient id="gr" gradientUnits="userSpaceOnUse" cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(R)}">${stopXml(stops)}</radialGradient></defs>
        <rect width="${W}" height="${H}" fill="url(#gr)"/>`;
	}
	if (style === 'grad-aurora') {
		const baseStops: Array<[number, string]> = [
			[0, ramp[3] as string], [1, ramp[4] as string],
		];
		const n = [4, 5, 6, 5][curve] as number;
		const maxDim = Math.max(W, H);
		let defs = `<linearGradient id="ga0" x1="0" y1="0" x2="1" y2="1">${stopXml(baseStops)}</linearGradient>`;
		let blobs = '';
		const opa = [0.72, 0.78, 0.86, 0.95][curve] as number;
		const radiusScale = [1.25, 1.05, 0.88, 1.1][size] as number;
		const picks = [ramp[0], ramp[1], ramp[2], ramp[0], ramp[2]] as string[];
		for (let i = 0; i < n; i++) {
			const colPick = picks[i % 5] as string;
			const rx = maxDim * (0.34 + rng() * 0.25) * radiusScale;
			const ry = rx * (0.42 + rng() * 0.34);
			const px = W * (0.12 + rng() * 0.76) + sx * W * 0.16;
			const py = H * (0.2 + rng() * 0.6) + sy * H * 0.3;
			const rot = rng() * 180;
			defs += `<radialGradient id="ga${i + 1}" cx="50%" cy="50%" r="50%">
          <stop offset="0" stop-color="${colPick}" stop-opacity="${r1(opa)}"/>
          <stop offset="0.52" stop-color="${colPick}" stop-opacity="${r1(opa * 0.45)}"/>
          <stop offset="1" stop-color="${colPick}" stop-opacity="0"/></radialGradient>`;
			blobs += `<ellipse cx="${r1(px)}" cy="${r1(py)}" rx="${r1(rx)}" ry="${r1(ry)}" fill="url(#ga${i + 1})" transform="rotate(${r1(rot)} ${r1(px)} ${r1(py)})"/>`;
		}
		return `<defs>${defs}</defs><rect width="${W}" height="${H}" fill="url(#ga0)"/>${blobs}`;
	}
	// grad-beam
	const baseStops: Array<[number, string]> = [
		[0, ramp[3] as string], [0.55, ramp[2] as string],
		[1, ramp[4] as string],
	];
	const count = [4, 5, 6, 4][size] as number;
	const deg = -26 + (rng() * 22 - 11) + sx * 42;
	const widths = [0.62, 0.82, 1.02, 1.24][size] as number;
	const soft = [0.9, 0.68, 0.46, 0.06][curve] as number;
	const cols = [
		ramp[0], ramp[1], ramp[2], ramp[0], ramp[2], ramp[1],
	] as string[];
	let defs = `<linearGradient id="gb0" x1="0" y1="0" x2="1" y2="1">${stopXml(baseStops)}</linearGradient>`;
	let beams = '';
	for (let i = 0; i < count; i++) {
		const col = cols[i % cols.length] as string;
		const edge = clamp(0.05 + soft * 0.48, 0.04, 0.5);
		defs += `<linearGradient id="gb${i + 1}" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="${col}" stop-opacity="0"/>
          <stop offset="${r1(edge * 100)}%" stop-color="${col}" stop-opacity="${r1(0.62 + (i % 2) * 0.1)}"/>
          <stop offset="${r1((1 - edge) * 100)}%" stop-color="${col}" stop-opacity="${r1(0.62 + (i % 2) * 0.1)}"/>
          <stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient>`;
		const bw = Math.max(W, H) * (0.22 + rng() * 0.16) * widths;
		const cx = W * (-0.05 + (i + 0.5) / count * 1.12 + (rng() * 0.08 - 0.04)) + sx * W * 0.22;
		const cy = H * 0.5 + sy * H * 0.28 + (rng() * 0.1 - 0.05) * H;
		const bh = Math.hypot(W, H) * 1.8;
		beams += `<g transform="rotate(${r1(deg)} ${r1(cx)} ${r1(cy)})"><rect x="${r1(cx - bw / 2)}" y="${r1(cy - bh / 2)}" width="${r1(bw)}" height="${r1(bh)}" fill="url(#gb${i + 1})"/></g>`;
	}
	return `<defs>${defs}</defs><rect width="${W}" height="${H}" fill="url(#gb0)"/>${beams}`;
}

// ── 2–3 colour mixes ────────────────────────────────────────────────

function mixInner(
	style: string, pal: CoverPalette, count: 2 | 3, curve: number,
	size: number, sx: number, sy: number, rng: () => number,
	W: number, H: number,
): string {
	const cols = mixColors(pal, count);
	if (style === 'mix-split') {
		const bound = (idx: number, baseRatio: number): Pt[] => {
			const amp = ([0.022, 0.05, 0.085, 0.125][curve] as number) * W;
			const freq = 1.1 + rng() * 0.9 + idx * 0.3;
			const phase = rng() * Math.PI * 2;
			const slant = (rng() * 0.3 - 0.15) * H + sy * H * 0.12;
			const pts: Pt[] = [];
			const N = 10;
			for (let i = 0; i <= N; i++) {
				const u = i / N;
				const x = W * baseRatio + sx * W * 0.16 + slant * (u - 0.5)
					+ Math.sin(u * Math.PI * freq + phase) * amp
					+ Math.sin(u * Math.PI * freq * 2.1 + phase * 1.7) * amp * 0.35;
				pts.push([x, -20 + (H + 40) * u]);
			}
			return pts;
		};
		const bases = count === 2
			? [0.44 + (size - 1.5) * 0.085]
			: [0.28 + (size - 1.5) * 0.055, 0.64 + (size - 1.5) * 0.06];
		const bounds = bases.map((b, i) => bound(i, b));
		const firstBound = bounds[0] as Pt[];
		const leftPts: Pt[] = [[-30, -30], ...firstBound, [-30, H + 30]];
		if (count === 2) {
			return `<rect width="${W}" height="${H}" fill="${cols[1]}"/>`
				+ `<path d="${closedSmooth(leftPts)}" fill="${cols[0]}"/>`;
		}
		const secondBound = bounds[1] as Pt[];
		const midPts: Pt[] = [...firstBound, ...secondBound.slice().reverse()];
		return `<rect width="${W}" height="${H}" fill="${cols[2]}"/>`
			+ `<path d="${closedSmooth(midPts)}" fill="${cols[1]}"/>`
			+ `<path d="${closedSmooth(leftPts)}" fill="${cols[0]}"/>`;
	}
	if (style === 'mix-blocks') {
		const splits = ([2, 3, 3, 4][size] as number) + (count === 3 ? 1 : 0);
		const rects: Rect[] = [{ x: 0, y: 0, w: W, h: H }];
		for (let s = 0; s < splits; s++) {
			let bi = 0;
			let ba = -1;
			rects.forEach((r, i) => {
				const a = r.w * r.h;
				if (a > ba) { ba = a; bi = i; }
			});
			const r = rects.splice(bi, 1)[0] as Rect;
			const fallback = W >= H ? (s % 2 === 1) : (s % 2 === 0);
			const horiz = (r.w > r.h * 2.4)
				? (fallback && s > 0)
				: ((r.h > r.w * 2.4) ? !fallback : fallback);
			const bias = (horiz ? sy : sx) * 0.12 + (rng() * 0.2 - 0.1);
			const ratio = clamp(0.42 + (curve - 1.5) * 0.045 + bias, 0.24, 0.76);
			if (horiz) {
				const cut = r.y + r.h * ratio;
				rects.push({ x: r.x, y: r.y, w: r.w, h: cut - r.y });
				rects.push({ x: r.x, y: cut, w: r.w, h: r.y + r.h - cut });
			} else {
				const cut = r.x + r.w * ratio;
				rects.push({ x: r.x, y: r.y, w: cut - r.x, h: r.h });
				rects.push({ x: cut, y: r.y, w: r.x + r.w - cut, h: r.h });
			}
		}
		const assign: string[] = [];
		for (let i = 0; i < rects.length; i++) assign.push(cols[i % count] as string);
		for (let i = assign.length - 1; i > 0; i--) {
			if (rng() < 0.45) {
				const j = Math.floor(rng() * (i + 1));
				const tmp = assign[i] as string;
				assign[i] = assign[j] as string;
				assign[j] = tmp;
			}
		}
		return rects.map((r, i) =>
			`<rect x="${r1(r.x)}" y="${r1(r.y)}" width="${r1(r.w + 0.5)}" height="${r1(r.h + 0.5)}" fill="${assign[i]}"/>`).join('');
	}
	if (style === 'mix-bands') {
		const amp = ([0.04, 0.08, 0.13, 0.19][curve] as number) * H;
		const freq = 1.0 + rng() * 0.8;
		const phase = rng() * Math.PI * 2;
		const shiftYp = sy * H * 0.18;
		const baseRatios = count === 2
			? [0.44 + (size - 1.5) * 0.07]
			: [0.32 + (size - 1.5) * 0.06, 0.66 + (size - 1.5) * 0.06];
		let s = `<rect width="${W}" height="${H}" fill="${cols[0]}"/>`;
		for (let b = 1; b < count; b++) {
			const pts: Pt[] = [];
			const N = 14;
			for (let i = 0; i <= N; i++) {
				const u = i / N;
				const y = H * (baseRatios[b - 1] as number) + shiftYp
					+ Math.sin(u * Math.PI * 2 * freq + phase + b * 1.4 + sx * Math.PI * 1.3) * amp
					+ Math.sin(u * Math.PI * 2 * freq * 2 + phase * 0.7) * amp * 0.28;
				pts.push([-W * 0.05 + W * 1.1 * u + sx * W * 0.08, y]);
			}
			pts.push([W * 1.1, H + 30], [-W * 0.05, H + 30]);
			s += `<path d="${smoothPath(pts)} L${W * 1.1},${H + 30} L${-W * 0.05},${H + 30} Z" fill="${cols[b]}"/>`;
		}
		return s + `<rect width="${W}" height="${H}" fill="${pal.bg}" opacity="0.04"/>`;
	}
	// mix-overlap
	const dark = luminance(pal.bg) < 0.45;
	const blend = dark ? 'screen' : 'multiply';
	const rotBase = (rng() * 30 - 15) + (curve - 1.5) * 14;
	const sizeF = [0.66, 0.82, 0.98, 1.16][size] as number;
	let shapes = '';
	for (let i = 0; i < count; i++) {
		const cxp = W * (0.32 + i * 0.19) + (rng() * 0.12 - 0.06) * W + sx * W * 0.18;
		const cyp = H * (0.46 + (i % 2 ? 0.1 : -0.06)) + (rng() * 0.1 - 0.05) * H + sy * H * 0.28;
		const pw = W * (0.34 + rng() * 0.14) * sizeF;
		const ph = H * (0.62 + rng() * 0.28) * sizeF;
		const rot = rotBase + i * 26 + rng() * 10;
		shapes += `<rect x="${r1(cxp - pw / 2)}" y="${r1(cyp - ph / 2)}" width="${r1(pw)}" height="${r1(ph)}" fill="${cols[i % cols.length]}" opacity="0.78" transform="rotate(${r1(rot)} ${r1(cxp)} ${r1(cyp)})"/>`;
	}
	return `<g style="mix-blend-mode:${blend}">${shapes}</g>`
		+ `<rect width="${W}" height="${H}" fill="${pal.bg}" opacity="0.02"/>`;
}

// ── Additional generative motifs ────────────────────────────────────

function drawLayers(ctx: ExtraCtx): string {
	const { W, H, pal, rng, shiftX, shiftY, scale: sc, tune } = ctx;
	const c = pal.c;
	const ox = shiftX * W * 0.1;
	const oy = shiftY * H * 0.12;
	const layers = 5 + (tune > 0.66 ? 1 : 0) + (tune < 0.2 ? -1 : 0);
	let s = `<defs>
      <linearGradient id="lsky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${mix(pal.bg, '#ffffff', 0.45)}"/>
        <stop offset="0.55" stop-color="${mix(pal.bg, c[4], 0.35)}"/>
        <stop offset="1" stop-color="${mix(pal.bg, c[0], 0.28)}"/>
      </linearGradient>
      <linearGradient id="lmist" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${pal.bg}" stop-opacity="0"/>
        <stop offset="0.55" stop-color="${pal.bg}" stop-opacity="0.5"/>
        <stop offset="1" stop-color="${pal.bg}" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#lsky)"/>`;
	for (let i = 0; i < layers; i++) {
		const t = i / (layers - 1 || 1);
		const baseY = H * (0.48 + 0.5 * t) + oy * (0.35 + 0.3 * t);
		const peakH = H * (0.15 + 0.14 * t) * (0.7 + tune * 0.65)
			* (0.55 + 0.45 * sc) * (1.05 - t * 0.22);
		const pts: Pt[] = [];
		const n = 8 + (i % 2);
		const phase = rng() * Math.PI * 2;
		const freq = 1.5 + rng() * 1.1 + t * 0.5;
		for (let j = 0; j <= n; j++) {
			const u = j / n;
			const x = -W * 0.06 + W * 1.12 * u + ox * (0.35 + 0.45 * t);
			const peak = Math.pow(Math.abs(Math.sin(u * Math.PI * freq + phase)), 1.2);
			const alt = 0.4 + 0.6 * Math.abs(
				Math.sin(u * Math.PI * freq * 1.7 + phase * 1.3),
			);
			const y = baseY - peak * alt * peakH * (0.7 + 0.55 * rng());
			pts.push([x, y]);
		}
		const color = mix(mix(pal.bg, c[1], 0.22), c[3], Math.pow(t, 0.85));
		s += `<path d="${fillBelow(pts, H + 20, W)}" fill="${color}"/>`;
		s += `<path d="${smoothPath(pts)}" fill="none" stroke="${mix(color, '#ffffff', 0.24)}" stroke-width="${r1(Math.max(1, H * 0.004))}" opacity="0.38"/>`;
		if (i < layers - 1) {
			s += `<rect x="0" y="${r1(baseY - H * 0.07)}" width="${W}" height="${r1(H * 0.22)}" fill="url(#lmist)" opacity="0.6"/>`;
		}
	}
	s += `<rect x="0" y="${r1(H * 0.78)}" width="${W}" height="${r1(H * 0.22)}" fill="${mix(c[3], pal.ink, 0.18)}" opacity="0.24"/>`;
	return s;
}

function drawHorizon(ctx: ExtraCtx): string {
	const { W, H, pal, rng, shiftX, shiftY, scale: sc, tune } = ctx;
	const c = pal.c;
	const ox = shiftX * W * 0.1;
	const oy = shiftY * H * 0.12;
	const onLeft = rng() < 0.5;
	const peakU = (onLeft ? 0.26 : 0.56) + rng() * 0.16;
	const peakH = H * (0.36 + tune * 0.28) * (0.6 + 0.4 * sc);
	const baseY = H * 0.86 + oy * 0.4;
	let s = `<defs>
      <linearGradient id="hs" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${mix(pal.bg, '#ffffff', 0.5)}"/>
        <stop offset="0.68" stop-color="${pal.bg}"/>
        <stop offset="1" stop-color="${mix(pal.bg, c[4], 0.55)}"/>
      </linearGradient>
      <linearGradient id="hm" x1="0" y1="0" x2="0.2" y2="1">
        <stop offset="0" stop-color="${mix(c[1], '#ffffff', 0.2)}"/>
        <stop offset="0.55" stop-color="${c[1]}"/>
        <stop offset="1" stop-color="${mix(c[2], pal.ink, 0.18)}"/>
      </linearGradient>
      <linearGradient id="hm2" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${mix(c[4], pal.bg, 0.25)}"/>
        <stop offset="1" stop-color="${mix(c[3], c[2], 0.35)}"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#hs)"/>`;
	const n = 9;
	const pts: Pt[] = [];
	for (let j = 0; j <= n; j++) {
		const u = j / n;
		const x = -W * 0.03 + W * 1.06 * u + ox * 0.35;
		const d = u - peakU;
		const bell = Math.exp(-(d * d) / (2 * 0.18 * 0.18));
		const y = baseY - bell * peakH - Math.sin(u * 7 + rng() * 0.2) * H * 0.012;
		pts.push([x, y]);
	}
	s += `<path d="${fillBelow(pts, H + 20, W)}" fill="url(#hm)"/>`;
	const pts2: Pt[] = [];
	const peak2 = 1 - peakU + 0.1;
	for (let j = 0; j <= n; j++) {
		const u = j / n;
		const x = -W * 0.03 + W * 1.06 * u - ox * 0.2;
		const d = u - peak2;
		const bell = Math.exp(-(d * d) / (2 * 0.26 * 0.26));
		const y = H * 0.9 + oy * 0.3 - bell * H * (0.2 + tune * 0.13);
		pts2.push([x, y]);
	}
	s += `<path d="${fillBelow(pts2, H + 20, W)}" fill="url(#hm2)" opacity="0.96"/>`;
	s += `<line x1="-10" y1="${r1(H * 0.78 + oy * 0.3)}" x2="${W + 10}" y2="${r1(H * 0.78 + oy * 0.3)}" stroke="${mix(c[4], '#ffffff', 0.35)}" stroke-width="${r1(Math.max(1, H * 0.007))}" opacity="0.6"/>`;
	const tx = W * (0.1 + rng() * 0.08) + ox * 0.5;
	s += `<line x1="${r1(tx)}" y1="${r1(H * 0.27)}" x2="${r1(tx)}" y2="${r1(H * 0.52)}" stroke="${pal.ink}" stroke-opacity="0.42" stroke-width="${r1(Math.max(1, H * 0.005))}"/>`;
	s += `<rect x="${r1(tx + W * 0.014)}" y="${r1(H * 0.27)}" width="${r1(W * 0.045)}" height="${r1(Math.max(1, H * 0.006))}" fill="${pal.ink}" opacity="0.35"/>`;
	return s;
}

function drawAtlas(ctx: ExtraCtx): string {
	const { W, H, pal, rng, shiftX, shiftY, scale: sc, tune } = ctx;
	const c = pal.c;
	const ox = shiftX * W * 0.08;
	const oy = shiftY * H * 0.1;
	let s = `<rect width="${W}" height="${H}" fill="${pal.bg}"/>`;
	const lineCol = mix(pal.bg, pal.ink, 0.42);
	const mainCol = mix(pal.ink, c[3], 0.22);
	const accent = c[1];
	const clusters = [
		{ x: W * 0.3 + ox, y: H * 0.58 + oy, rr: H * 0.62, rings: 8, stretch: 1.55, tint: true },
		{ x: W * 0.68 + ox * 0.7, y: H * 0.4 + oy, rr: H * 0.4, rings: 6, stretch: 1.72, tint: false },
		{ x: W * 0.9 + ox, y: H * 0.74 + oy, rr: H * 0.34, rings: 5, stretch: 1.35, tint: false },
	];
	clusters.forEach((cl, k) => {
		const rings = Math.max(3, Math.round(cl.rings + (tune - 0.5) * 5));
		const rbase = (cl.rr / rings) * sc * 0.92;
		const wob: number[] = [];
		for (let i = 0; i < 8; i++) wob.push(0.78 + rng() * 0.44);
		const stack: Array<{ i: number; pts: Pt[] }> = [];
		for (let i = rings; i >= 1; i--) {
			const rad = rbase * i;
			const pts: Pt[] = [];
			for (let j = 0; j < 24; j++) {
				const a = (j / 24) * Math.PI * 2;
				const w = (wob[j % 8] as number) * (1 + 0.08 * Math.sin(a * 2 + i * 0.45 + k));
				pts.push([cl.x + Math.cos(a) * rad * cl.stretch * w, cl.y + Math.sin(a) * rad * w]);
			}
			stack.push({ i, pts });
		}
		if (cl.tint) {
			stack.slice(-4).forEach((r, q) => {
				s += `<path d="${closedSmooth(r.pts)}" fill="${c[0]}" opacity="${r1(0.09 + q * 0.045)}"/>`;
			});
			const innermost = stack[stack.length - 1];
			if (innermost) {
				s += `<path d="${closedSmooth(innermost.pts)}" fill="${c[1]}" opacity="0.13"/>`;
			}
		}
		stack.forEach(({ i, pts }) => {
			const isIndex = i % 4 === 0;
			const isAccent = k === 0 && i === Math.ceil(rings * 0.62);
			const stroke = isAccent ? accent : (isIndex ? mainCol : lineCol);
			const sw = isAccent
				? Math.max(1.8, H * 0.009)
				: (isIndex ? Math.max(1.2, H * 0.006) : Math.max(0.7, H * 0.0032));
			const op = isAccent ? 0.92 : (isIndex ? 0.78 : 0.58);
			s += `<path d="${closedSmooth(pts)}" fill="none" stroke="${stroke}" stroke-width="${r1(sw)}" opacity="${op}"/>`;
		});
	});
	const river: Pt[] = [];
	for (let i = 0; i <= 6; i++) {
		const u = i / 6;
		river.push([
			-W * 0.05 + W * 1.1 * u + ox * 0.5,
			H * (0.56 + 0.16 * Math.sin(u * 4.2 + rng() * 0.6)) + oy * 0.5,
		]);
	}
	s += `<path d="${smoothPath(river)}" fill="none" stroke="${mix(c[2], pal.ink, 0.12)}" stroke-width="${r1(Math.max(1.2, H * 0.007))}" opacity="0.45"/>`;
	return s;
}

function drawLouver(ctx: ExtraCtx): string {
	const { W, H, pal, rng, shiftX, shiftY, scale: sc, tune } = ctx;
	const c = pal.c;
	const ox = shiftX * W * 0.1;
	const oy = shiftY * H * 0.12;
	const N = Math.max(4, Math.round((7 + (1 - tune) * 6) / sc));
	const lean = (rng() * 0.16 - 0.08) * W + ox * 0.5;
	let s = `<defs>
      <linearGradient id="lvl" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${mix(c[4], '#ffffff', 0.25)}"/>
        <stop offset="0.45" stop-color="${c[4]}"/>
        <stop offset="0.8" stop-color="${c[0]}"/>
        <stop offset="1" stop-color="${c[1]}"/>
      </linearGradient>
      <linearGradient id="lvs" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${mix(pal.ink, c[3], 0.35)}" stop-opacity="0"/>
        <stop offset="0.55" stop-color="${mix(pal.ink, c[3], 0.35)}" stop-opacity="0.32"/>
        <stop offset="1" stop-color="${mix(pal.ink, c[3], 0.3)}" stop-opacity="0.62"/>
      </linearGradient>
      <clipPath id="lvclip"><rect width="${W}" height="${H}"/></clipPath>
    </defs><g clip-path="url(#lvclip)">
      <rect width="${W}" height="${H}" fill="url(#lvl)"/>`;
	const weights: number[] = [];
	for (let i = 0; i < N; i++) {
		const t = (i + 0.5) / N;
		weights.push((0.55 + 0.75 * Math.pow(Math.sin(Math.PI * t), 0.8)) * (0.8 + rng() * 0.35));
	}
	const total = weights.reduce((a, b) => a + b, 0);
	const gapFrac = 0.15 + (1 - tune) * 0.1;
	const span = W * 1.2;
	let cursor = -W * 0.1 + ox;
	for (let i = 0; i < N; i++) {
		const frac = (weights[i] as number) / total;
		const gap = span * frac * gapFrac;
		const w = span * frac * (1 - gapFrac) * 0.94;
		const t = i / (N - 1 || 1);
		const col = mix(c[3], c[2], Math.sin(Math.PI * t) * 0.75 + rng() * 0.12);
		const xTop = cursor + gap * 0.5;
		const xBot = xTop + lean * 0.3;
		s += `<polygon points="${r1(xTop)},-10 ${r1(xTop + w)},-10 ${r1(xBot + w)},${H + 10} ${r1(xBot)},${H + 10}" fill="${col}" opacity="0.94"/>`;
		s += `<line x1="${r1(xTop + w)}" y1="-10" x2="${r1(xBot + w)}" y2="${H + 10}" stroke="${mix(c[4], '#ffffff', 0.35)}" stroke-width="${r1(Math.max(1, H * 0.007))}" opacity="0.5"/>`;
		s += `<line x1="${r1(xTop)}" y1="-10" x2="${r1(xBot)}" y2="${H + 10}" stroke="${mix(pal.ink, c[3], 0.4)}" stroke-width="${r1(Math.max(1, H * 0.006))}" opacity="0.35"/>`;
		cursor += w + gap;
	}
	s += `<polygon points="${r1(W * 0.55 + ox)},${r1(-10 + oy)} ${r1(W * 0.95 + ox)},${r1(-10 + oy)} ${r1(W * 0.7 + ox)},${r1(H + 10 + oy)} ${r1(W * 0.38 + ox)},${r1(H + 10 + oy)}" fill="${mix(c[4], '#ffffff', 0.5)}" opacity="0.16"/>`;
	s += `<rect width="${W}" height="${H}" fill="url(#lvs)"/>`;
	s += '</g>';
	return s;
}

function drawFold(ctx: ExtraCtx): string {
	const { W, H, pal, rng, shiftX, shiftY, scale: sc, tune } = ctx;
	const c = pal.c;
	const ox = shiftX * W * 0.1;
	const oy = shiftY * H * 0.12;
	let s = `<defs><linearGradient id="fs" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${mix(pal.bg, '#ffffff', 0.35)}"/>
      <stop offset="1" stop-color="${mix(pal.bg, c[4], 0.45)}"/>
    </linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#fs)"/>`;
	const layer = (
		baseY: number, peakAmp: number, n: number,
		colLight: string, colDark: string, offset: number,
	): void => {
		const pts: Pt[] = [];
		for (let i = 0; i <= n; i++) {
			const u = i / n;
			const x = -W * 0.06 + W * 1.12 * u + offset;
			const zig = (i % 2 === 0 ? -1 : 1) * (0.35 + 0.4 * rng());
			pts.push([x, baseY - zig * peakAmp * sc * (0.65 + 0.4 * rng())]);
		}
		for (let i = 0; i < n; i++) {
			const a = pts[i] as Pt;
			const b = pts[i + 1] as Pt;
			const shade = i % 2 === 0;
			const d = `M${r1(a[0])},${r1(a[1])} L${r1(b[0])},${r1(b[1])} L${r1(b[0])},${H + 20} L${r1(a[0])},${H + 20} Z`;
			s += `<path d="${d}" fill="${shade ? colLight : colDark}"/>`;
			if (shade) {
				s += `<line x1="${r1(a[0])}" y1="${r1(a[1])}" x2="${r1(b[0])}" y2="${r1(b[1])}" stroke="${mix(c[4], '#ffffff', 0.4)}" stroke-width="${r1(Math.max(1, H * 0.004))}" opacity="0.55"/>`;
			}
		}
		s += `<path d="${smoothPath(pts)}" fill="none" stroke="${mix(c[4], '#ffffff', 0.35)}" stroke-width="${r1(Math.max(1, H * 0.004))}" opacity="0.45"/>`;
	};
	layer(H * 0.6 + oy * 0.4, H * 0.2, 6 + Math.round(tune * 4), mix(pal.bg, c[4], 0.35), mix(pal.bg, c[2], 0.35), -ox * 0.3);
	layer(H * 0.79 + oy * 0.3, H * 0.19, 5 + Math.round((1 - tune) * 2), mix(c[4], c[0], 0.55), mix(c[2], pal.ink, 0.12), ox * 0.2);
	layer(H * 1.02 + oy * 0.2, H * 0.15, 4, mix(c[1], pal.ink, 0.25), mix(c[3], pal.ink, 0.28), -ox * 0.1);
	s += `<polygon points="${r1(W * 0.55)},0 ${r1(W * 0.92)},0 ${r1(W * 0.62)},${H} ${r1(W * 0.25)},${H}" fill="${mix(c[4], '#ffffff', 0.55)}" opacity="0.11"/>`;
	s += `<line x1="${r1(W * 0.78 + ox)}" y1="${r1(H * 0.08)}" x2="${r1(W * 0.58 + ox)}" y2="${r1(H * 0.7)}" stroke="${pal.ink}" stroke-opacity="0.16" stroke-width="${r1(Math.max(1, H * 0.004))}"/>`;
	return s;
}

function drawRiso(ctx: ExtraCtx): string {
	const { W, H, pal, rng, shiftX, shiftY, scale: sc, tune } = ctx;
	const c = pal.c;
	const ox = shiftX * W * 0.09;
	const oy = shiftY * H * 0.12;
	const gap = H * (0.1 - 0.032 * tune) / (0.92 + 0.08 * sc);
	const ang = rng() * 0.7 - 0.35 + 0.28;
	const ph = rng() * Math.PI * 2;
	const colA = c[1];
	const colB = mix(c[2], pal.ink, 0.18);
	let s = `<defs><linearGradient id="rb" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${mix(pal.bg, c[4], 0.35)}"/>
      <stop offset="1" stop-color="${mix(pal.bg, c[0], 0.18)}"/>
    </linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#rb)"/>`;
	let dotsB = '';
	let dotsA = '';
	const offX = gap * 0.22;
	const offY = -gap * 0.16;
	const maxR = gap * 0.48 * (0.45 + 0.55 * sc);
	for (let yy = gap * 0.35; yy < H + gap; yy += gap) {
		for (let xx = gap * 0.35; xx < W + gap; xx += gap) {
			const nx = (xx + ox) / W;
			const ny = (yy + oy) / H;
			const u = nx * Math.cos(ang) + ny * Math.sin(ang) * 0.4;
			const a = clamp(0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 1.55 + ph), 0, 1);
			const b = clamp(0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 1.1 + ph + 2.1 + ny * 1.6), 0, 1);
			const rb = maxR * 0.82 * Math.pow(b, 1.25);
			if (rb > 0.7) dotsB += `<circle cx="${r1(xx + offX)}" cy="${r1(yy + offY)}" r="${r1(rb)}"/>`;
			const ra = maxR * Math.pow(a, 1.15);
			if (ra > 0.7) dotsA += `<circle cx="${r1(xx)}" cy="${r1(yy)}" r="${r1(ra)}"/>`;
		}
	}
	s += `<g fill="${colB}" opacity="0.62">${dotsB}</g>`;
	s += `<g fill="${colA}" opacity="0.86">${dotsA}</g>`;
	return s;
}

function drawBrutal(ctx: ExtraCtx): string {
	const { W, H, pal, rng, shiftX, shiftY, scale: sc, tune } = ctx;
	const c = pal.c;
	const ox = shiftX * W * 0.09;
	const oy = shiftY * H * 0.08;
	const wall = mix(c[3], pal.ink, 0.16);
	const wallLit = mix(c[2], c[4], 0.28);
	const wallDark = mix(c[3], pal.ink, 0.42);
	const win = mix(pal.ink, c[3], 0.22);
	const lit = c[1];
	const shadow = mix(pal.ink, c[3], 0.58);
	const bw = W * (0.27 + 0.05 * sc);
	const x0 = W * 0.15 + ox;
	const slabY = H * 0.15 + oy;
	const slabH = H * 0.13;
	const slabW = W * (0.54 + 0.12 * sc);
	let s = `<defs><linearGradient id="bs" x1="0" y1="0" x2="0.2" y2="1">
      <stop offset="0" stop-color="${mix(pal.bg, c[4], 0.38)}"/>
      <stop offset="1" stop-color="${mix(pal.bg, c[0], 0.22)}"/>
    </linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#bs)"/>`;
	const shLen = W * (0.16 + 0.3 * tune + 0.04 * sc);
	s += `<polygon points="${r1(x0 + bw * 0.7)},-10 ${r1(x0 + bw * 0.7 + shLen)},-10 ${r1(x0 + bw * 0.74 + shLen * 0.74)},${H + 10} ${r1(x0 + bw * 0.32)},${H + 10}" fill="${shadow}" opacity="0.82"/>`;
	s += `<rect x="${r1(x0)}" y="-10" width="${r1(bw)}" height="${H + 20}" fill="${wallLit}"/>`;
	s += `<rect x="${r1(x0 + bw * 0.68)}" y="-10" width="${r1(bw * 0.32)}" height="${H + 20}" fill="${wall}"/>`;
	const rows = 2;
	const colsW = 4;
	for (let r = 0; r < rows; r++) {
		for (let k = 0; k < colsW; k++) {
			const wx = x0 + bw * (0.1 + k * 0.14);
			const wy = H * (0.36 + r * 0.22) + oy;
			const ww = bw * 0.055;
			const wh = H * 0.14;
			const isLit = rng() < 0.3;
			s += `<rect x="${r1(wx)}" y="${r1(wy)}" width="${r1(ww)}" height="${r1(wh)}" fill="${isLit ? lit : win}" opacity="${isLit ? 0.92 : 0.72}"/>`;
		}
	}
	s += `<rect x="${r1(W * 0.05 + ox)}" y="${r1(slabY)}" width="${r1(slabW + W * 0.14)}" height="${r1(slabH)}" fill="${wall}"/>`;
	s += `<rect x="${r1(W * 0.05 + ox)}" y="${r1(slabY + slabH)}" width="${r1(slabW + W * 0.14)}" height="${r1(Math.max(2, H * 0.026))}" fill="${wallDark}"/>`;
	const cols = 4 + Math.round(2 * sc);
	const baseX = x0 + bw * 0.92;
	const areaW = Math.min(W * 0.32, W - baseX - W * 0.07);
	if (areaW > 20) {
		for (let i = 0; i < cols; i++) {
			const px = baseX + areaW * (i / Math.max(1, cols - 1)) - W * 0.011;
			s += `<rect x="${r1(px)}" y="${r1(slabY + slabH + H * 0.026)}" width="${r1(W * 0.014)}" height="${r1(H * 0.78)}" fill="${wallDark}" opacity="0.85"/>`;
		}
	}
	s += `<rect x="${r1(W * 0.02 + ox)}" y="${r1(H * 0.64 + oy)}" width="${r1(W * 0.2)}" height="${r1(H * 0.5)}" fill="${wallDark}"/>`;
	s += `<rect x="${r1(W * 0.06 + ox)}" y="${r1(H * 0.53 + oy)}" width="${r1(W * 0.1)}" height="${r1(H * 0.12)}" fill="${wall}"/>`;
	s += `<polygon points="${r1(W * 0.58)},-10 ${r1(W * 0.82)},-10 ${r1(W * 0.54)},${H + 10} ${r1(W * 0.3)},${H + 10}" fill="${mix(c[4], '#ffffff', 0.5)}" opacity="0.15"/>`;
	s += `<rect x="0" y="${r1(H * 0.94)}" width="${W}" height="${r1(H * 0.06)}" fill="${pal.ink}" opacity="0.18"/>`;
	return s;
}

function drawCollage(ctx: ExtraCtx): string {
	const { W, H, pal, rng, shiftX, shiftY, scale: sc, tune } = ctx;
	const c = pal.c;
	const ox = shiftX * W * 0.08;
	const oy = shiftY * H * 0.06;
	const three = tune > 0.32;
	const x1base = W * (0.31 + rng() * 0.07) + ox;
	const x2base = W * (0.63 + rng() * 0.07) + ox;
	const boundary = (base: number, jitter: number, phase: number): Pt[] => {
		const pts: Pt[] = [];
		const N = 16;
		for (let i = 0; i <= N; i++) {
			const y = -20 + (H + 40) * i / N;
			const x = base + Math.sin(i * 1.6 + phase) * jitter * 0.5
				+ (rng() - 0.5) * jitter;
			pts.push([x, y]);
		}
		return pts;
	};
	const b1 = boundary(x1base, W * 0.018, rng() * 6);
	const b2 = boundary(x2base, W * 0.018, rng() * 6);
	const poly = (pts: readonly Pt[]): string =>
		'M' + pts.map((q) => `${r1(q[0])},${r1(q[1])}`).join(' L') + ' Z';
	const edgeL: Pt[] = [[-30, -30], [-30, H + 30]];
	const edgeR: Pt[] = [[W + 30, H + 30], [W + 30, -30]];
	const rA = poly([...edgeL, ...b1.slice().reverse()]);
	const rB = poly([...b1, ...b2.slice().reverse()]);
	const rC = poly([...b2, ...edgeR]);
	const colA = mix(c[2], pal.ink, 0.12);
	const colB = mix(c[4], pal.bg, 0.12);
	const colC = c[1];
	let s = `<defs>
      <pattern id="cpA" width="${r1(10 * sc)}" height="${r1(10 * sc)}" patternUnits="userSpaceOnUse" patternTransform="rotate(32)">
        <rect width="${r1(3 * sc)}" height="${r1(10 * sc)}" fill="${mix(c[4], '#ffffff', 0.25)}" opacity="0.3"/>
      </pattern>
      <pattern id="cpB" width="${r1(9 * sc)}" height="${r1(9 * sc)}" patternUnits="userSpaceOnUse">
        <circle cx="${r1(4.5 * sc)}" cy="${r1(4.5 * sc)}" r="${r1(1.7 * sc)}" fill="${c[2]}" opacity="0.28"/>
      </pattern>
      <pattern id="cpC" width="${r1(9 * sc)}" height="${r1(9 * sc)}" patternUnits="userSpaceOnUse">
        <rect width="${r1(2.4 * sc)}" height="${r1(9 * sc)}" fill="${pal.bg}" opacity="0.24"/>
      </pattern>
      <clipPath id="ccA"><path d="${rA}"/></clipPath>
      <clipPath id="ccB"><path d="${rB}"/></clipPath>
      <clipPath id="ccC"><path d="${rC}"/></clipPath>
    </defs>
    <rect width="${W}" height="${H}" fill="${pal.bg}"/>`;
	s += `<path d="${rA}" fill="${colA}"/><rect width="${W}" height="${H}" fill="url(#cpA)" clip-path="url(#ccA)"/>`;
	if (three) {
		s += `<path d="${rB}" fill="${colB}"/><rect width="${W}" height="${H}" fill="url(#cpB)" clip-path="url(#ccB)"/>`;
		s += `<path d="${rC}" fill="${colC}"/><rect width="${W}" height="${H}" fill="url(#cpC)" clip-path="url(#ccC)"/>`;
	} else {
		const rC2 = poly([...b1, ...edgeR]);
		s += `<path d="${rC2}" fill="${colC}"/><rect width="${W}" height="${H}" fill="url(#cpC)" clip-path="url(#ccB)"/>`;
	}
	const px = W * (0.49 + rng() * 0.06) + ox;
	const py = H * (0.46 + rng() * 0.14) + oy;
	const pw = W * 0.045;
	const ph = H * 0.28;
	s += `<g transform="rotate(${r1((rng() * 10 - 5))} ${r1(px)} ${r1(py)})">
      <rect x="${r1(px - pw / 2)}" y="${r1(py - ph / 2)}" width="${r1(pw)}" height="${r1(ph)}" fill="${mix(c[3], pal.ink, 0.12)}"/>
      <rect x="${r1(px - pw / 2)}" y="${r1(py - ph / 2)}" width="${r1(pw)}" height="${r1(ph)}" fill="none" stroke="${pal.bg}" stroke-width="${r1(Math.max(2, H * 0.014))}" opacity="0.85"/>
    </g>`;
	const torn = (pts: readonly Pt[], width: number): string =>
		`<path d="${smoothPath(pts)}" fill="none" stroke="${pal.bg}" stroke-width="${r1(width)}" stroke-linejoin="round" opacity="0.92"/>`;
	s += torn(b1, Math.max(2.5, H * 0.016));
	if (three) s += torn(b2, Math.max(2.5, H * 0.016));
	return s;
}

function drawSkyline(ctx: ExtraCtx): string {
	const { W, H, pal, rng, shiftX, shiftY, scale: sc, tune, orbX, orbY } = ctx;
	const c = pal.c;
	const dark = luminance(pal.bg) < 0.45;
	const ox = shiftX * W * 0.1;
	const oy = shiftY * H * 0.1;
	const orbR = Math.min(H * 0.56, H * (0.32 + tune * 0.22) * (0.55 + 0.45 * sc));
	const ax = orbX !== null ? W * orbX / 100 : W * (0.5 + rng() * 0.18) + ox * 0.3;
	const ay = orbY !== null ? H * orbY / 100 : H * (0.4 + rng() * 0.1) + oy * 0.3;
	const bright = luminance(c[3]) >= luminance(c[4]) ? c[3] : c[4];
	const deep = luminance(c[3]) >= luminance(c[4]) ? c[4] : c[3];
	const top = mix(pal.bg, c[0], dark ? 0.28 : 0.16);
	const bot = mix(pal.bg, c[4], dark ? 0.18 : 0.5);
	let s = `<defs>
      <linearGradient id="sk" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${top}"/><stop offset="0.68" stop-color="${pal.bg}"/><stop offset="1" stop-color="${bot}"/>
      </linearGradient>
      <radialGradient id="halo" cx="50%" cy="50%" r="50%">
        <stop offset="0.28" stop-color="${mix(bright, c[1], 0.35)}" stop-opacity="${dark ? 0.34 : 0.55}"/>
        <stop offset="0.66" stop-color="${mix(bright, c[1], 0.35)}" stop-opacity="0.14"/>
        <stop offset="1" stop-color="${mix(bright, c[1], 0.35)}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="orb" x1="0.12" y1="0.05" x2="0.8" y2="1">
        <stop offset="0" stop-color="${mix(bright, '#ffffff', dark ? 0.18 : 0.42)}"/>
        <stop offset="0.5" stop-color="${bright}"/>
        <stop offset="1" stop-color="${mix(bright, deep, 0.55)}"/>
      </linearGradient>
      <clipPath id="skc"><rect width="${W}" height="${H}"/></clipPath>
    </defs>
    <g clip-path="url(#skc)"><rect width="${W}" height="${H}" fill="url(#sk)"/>`;
	if (dark) {
		for (let i = 0; i < 46; i++) {
			const x = rng() * W;
			const y = rng() * H * 0.68;
			const r = 0.6 + rng() * 1.5;
			s += `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" fill="${pal.ink}" opacity="${r1(0.28 + rng() * 0.5)}"/>`;
		}
	}
	if (ctx.orb) {
		s += `<circle cx="${r1(ax)}" cy="${r1(ay)}" r="${r1(orbR * 2)}" fill="url(#halo)"/>`;
		s += `<circle cx="${r1(ax)}" cy="${r1(ay)}" r="${r1(orbR * 1.36)}" fill="none" stroke="${mix(pal.ink, c[4], 0.35)}" stroke-opacity="0.26" stroke-width="${r1(Math.max(1, H * 0.004))}"/>`;
		s += `<circle cx="${r1(ax)}" cy="${r1(ay)}" r="${r1(orbR)}" fill="url(#orb)"/>`;
	}
	const horizon = H * 0.76 + oy * 0.25;
	const l1: Pt[] = [];
	for (let i = 0; i <= 8; i++) {
		const u = i / 8;
		l1.push([
			-W * 0.05 + W * 1.1 * u + ox * 0.2,
			horizon - Math.sin(u * Math.PI * 1.2 + rng() * 0.4) * H * 0.08
				+ (u > 0.6 ? H * 0.015 : 0),
		]);
	}
	s += `<path d="${fillBelow(l1, H + 20, W)}" fill="${mix(c[3], pal.ink, dark ? 0.5 : 0.22)}"/>`;
	const l2: Pt[] = [];
	for (let i = 0; i <= 7; i++) {
		const u = i / 7;
		l2.push([
			-W * 0.05 + W * 1.1 * u - ox * 0.15,
			H * 0.88 - Math.sin(u * Math.PI * 1.6 + rng() * 0.5) * H * 0.07,
		]);
	}
	s += `<path d="${fillBelow(l2, H + 20, W)}" fill="${mix(c[3], pal.ink, dark ? 0.72 : 0.4)}"/>`;
	for (let i = 0; i < 3; i++) {
		const sx = W * (0.45 + rng() * 0.15) + ox * 0.2;
		const sy = H * (0.83 + rng() * 0.05);
		s += `<rect x="${r1(sx)}" y="${r1(sy)}" width="${r1(W * 0.0025)}" height="${r1(H * 0.025)}" fill="${pal.bg}" opacity="0.35"/>`;
	}
	s += '</g>';
	return s;
}

interface Branch {
	x0: number;
	y0: number;
	x1: number;
	y1: number;
	x2: number;
	y2: number;
	col: string;
	w: number;
	leaves: number;
	accent: boolean;
	opacity: number;
}

function drawGrove(ctx: ExtraCtx): string {
	const { W, H, pal, rng, shiftX, shiftY, scale: sc, tune } = ctx;
	const c = pal.c;
	const ox = shiftX * W * 0.08;
	const oy = shiftY * H * 0.09;
	let s = `<defs>
      <radialGradient id="gw" cx="30%" cy="12%" r="95%">
        <stop offset="0" stop-color="${mix(pal.bg, '#ffffff', 0.42)}"/>
        <stop offset="1" stop-color="${mix(pal.bg, c[4], 0.28)}"/>
      </radialGradient>
    </defs><rect width="${W}" height="${H}" fill="url(#gw)"/>`;
	const qPoint = (b: Branch, t: number): Pt => {
		const u = 1 - t;
		return [
			u * u * b.x0 + 2 * u * t * b.x1 + t * t * b.x2,
			u * u * b.y0 + 2 * u * t * b.y1 + t * t * b.y2,
		];
	};
	const qTan = (b: Branch, t: number): Pt => {
		const u = 1 - t;
		return [
			2 * u * (b.x1 - b.x0) + 2 * t * (b.x2 - b.x1),
			2 * u * (b.y1 - b.y0) + 2 * t * (b.y2 - b.y1),
		];
	};
	const branches: Branch[] = [
		{ x0: W * 0.58 + ox, y0: H * 1.08 + oy, x1: W * 0.64 + ox, y1: H * 0.56 + oy, x2: W * 0.54 + ox, y2: H * 0.08 + oy, col: mix(c[2], pal.bg, 0.38), w: H * 0.014, leaves: 7, accent: false, opacity: 0.5 },
		{ x0: W * 1.04 + ox, y0: H * 0.82 + oy, x1: W * 0.76 + ox, y1: H * 0.5 + oy, x2: W * 0.36 + ox, y2: H * 0.26 + oy, col: mix(c[3], pal.ink, 0.18), w: H * 0.026, leaves: 11, accent: true, opacity: 0.96 },
		{ x0: W * -0.03 + ox, y0: H * 0.98 + oy, x1: W * 0.14 + ox, y1: H * 0.56 + oy, x2: W * 0.34 + ox, y2: H * 0.14 + oy, col: mix(c[2], pal.ink, 0.26), w: H * 0.02, leaves: 9, accent: false, opacity: 0.9 },
		{ x0: W * 0.6 + ox, y0: H * 1.08 + oy, x1: W * 0.58 + ox, y1: H * 0.8 + oy, x2: W * 0.64 + ox, y2: H * 0.54 + oy, col: mix(c[3], pal.ink, 0.2), w: H * 0.011, leaves: 4, accent: false, opacity: 0.85 },
	];
	const leaf = (
		x: number, y: number, ang: number, L: number, Wl: number,
		col: string, op: number,
	): string => `<g transform="translate(${r1(x)} ${r1(y)}) rotate(${r1(ang)})" opacity="${r1(op)}">
        <path d="M0,0 Q${r1(L * 0.45)},${r1(-Wl)} ${r1(L)},0 Q${r1(L * 0.45)},${r1(Wl)} 0,0 Z" fill="${col}"/>
        <path d="M${r1(L * 0.08)},0 Q${r1(L * 0.45)},${r1(-Wl * 0.12)} ${r1(L * 0.9)},0" fill="none" stroke="${mix(col, pal.bg, 0.35)}" stroke-width="${r1(Math.max(0.8, L * 0.018))}" opacity="0.45"/>
      </g>`;
	branches.forEach((b, bi) => {
		s += `<path d="M${r1(b.x0)},${r1(b.y0)} Q${r1(b.x1)},${r1(b.y1)} ${r1(b.x2)},${r1(b.y2)}" fill="none" stroke="${b.col}" stroke-width="${r1(b.w)}" stroke-linecap="round" opacity="${b.opacity}"/>`;
		const twigs = bi === 0 ? 1 : 2;
		for (let tw = 0; tw < twigs; tw++) {
			const tt = 0.34 + tw * 0.3 + rng() * 0.08;
			const pt = qPoint(b, tt);
			const tan = qTan(b, tt);
			const baseAng = Math.atan2(tan[1], tan[0]);
			const side = (tw + bi) % 2 === 0 ? 1 : -1;
			const twAng = baseAng + side * (0.65 + rng() * 0.25);
			const twLen = H * (0.2 + rng() * 0.1) * sc;
			const ex = pt[0] + Math.cos(twAng) * twLen;
			const ey = pt[1] + Math.sin(twAng) * twLen;
			const mx = pt[0] + Math.cos(twAng - side * 0.25) * twLen * 0.55;
			const my = pt[1] + Math.sin(twAng - side * 0.25) * twLen * 0.55;
			s += `<path d="M${r1(pt[0])},${r1(pt[1])} Q${r1(mx)},${r1(my)} ${r1(ex)},${r1(ey)}" fill="none" stroke="${b.col}" stroke-width="${r1(b.w * 0.55)}" stroke-linecap="round" opacity="${b.opacity * 0.9}"/>`;
			for (let k = 0; k < 2; k++) {
				const lt = 0.45 + k * 0.4;
				const lx = pt[0] + (ex - pt[0]) * lt;
				const ly = pt[1] + (ey - pt[1]) * lt;
				const la = twAng * 180 / Math.PI + (k % 2 ? 46 : -42) * side;
				const L = H * (0.08 + rng() * 0.04) * sc;
				const col = (rng() < 0.18 && b.accent) ? c[1] : b.col;
				s += leaf(lx, ly, la, L, L * (0.34 + rng() * 0.08), col, 0.82);
			}
		}
		const count = Math.max(2, Math.round(b.leaves * (0.62 + tune * 0.75) * (0.9 + 0.1 * sc)));
		for (let i = 0; i < count; i++) {
			const t = 0.14 + (i / Math.max(1, count - 0.35)) * 0.84;
			const pt = qPoint(b, t);
			const tan = qTan(b, t);
			const ang = Math.atan2(tan[1], tan[0]) * 180 / Math.PI;
			const side = i % 2 === 0 ? 1 : -1;
			const L = H * (0.1 + 0.06 * rng()) * sc * (0.76 + tune * 0.42);
			const Wl = L * (0.3 + rng() * 0.1);
			const leafAng = ang + side * (36 + rng() * 22);
			const leafCol = (rng() < 0.16 && b.accent) ? c[1]
				: (rng() < 0.4 ? mix(b.col, pal.ink, 0.18) : b.col);
			s += leaf(pt[0], pt[1], leafAng, L, Wl, leafCol, 0.78 + rng() * 0.2);
		}
	});
	return s;
}

// ── Entry point ─────────────────────────────────────────────────────

function extraCtx(
	p: CoverGenParams, pal: CoverPalette, rng: () => number,
	W: number, H: number,
): ExtraCtx {
	return {
		W, H, pal, rng,
		shiftX: clamp(p.shiftX / 50, -1, 1),
		shiftY: clamp(p.shiftY / 50, -1, 1),
		scale: NEW_SCALES[nearestLevel(SIZE_LEVELS, p.scale)] as number,
		tune: clamp(p.amp / 100, 0, 1),
		orbX: p.orbX >= 0 ? p.orbX : null,
		orbY: p.orbY >= 0 ? p.orbY : null,
		orb: p.orb,
	};
}

/**
 * Draw the extra (non-legacy) style families. Returns null when the
 * style belongs to the original 14 styles so cover-gen can keep its
 * existing code path.
 */
export function drawExtraCover(
	p: CoverGenParams, pal: CoverPalette, rng: () => number,
	W: number, H: number,
): string | null {
	switch (p.style) {
		case 'solid-flat':
		case 'solid-paper':
		case 'solid-grain':
			return solidInner(p.color, p.style, W, H);
		case 'grad-linear':
		case 'grad-radial':
		case 'grad-aurora':
		case 'grad-beam': {
			const curve = nearestLevel(CURVE_LEVELS, p.amp);
			const size = nearestLevel(SIZE_LEVELS, p.scale);
			return gradientInner(
				p.style, pal, curve, size,
				clamp(p.shiftX / 50, -1, 1), clamp(p.shiftY / 50, -1, 1),
				rng, W, H,
			);
		}
		case 'mix-split':
		case 'mix-blocks':
		case 'mix-bands':
		case 'mix-overlap': {
			const curve = nearestLevel(CURVE_LEVELS, p.amp);
			const size = nearestLevel(SIZE_LEVELS, p.scale);
			return mixInner(
				p.style, pal, p.colors === 2 ? 2 : 3, curve, size,
				clamp(p.shiftX / 50, -1, 1), clamp(p.shiftY / 50, -1, 1),
				rng, W, H,
			);
		}
		case 'layers': return drawLayers(extraCtx(p, pal, rng, W, H));
		case 'horizon': return drawHorizon(extraCtx(p, pal, rng, W, H));
		case 'atlas': return drawAtlas(extraCtx(p, pal, rng, W, H));
		case 'louver': return drawLouver(extraCtx(p, pal, rng, W, H));
		case 'fold': return drawFold(extraCtx(p, pal, rng, W, H));
		case 'riso': return drawRiso(extraCtx(p, pal, rng, W, H));
		case 'brutal': return drawBrutal(extraCtx(p, pal, rng, W, H));
		case 'collage': return drawCollage(extraCtx(p, pal, rng, W, H));
		case 'skyline': return drawSkyline(extraCtx(p, pal, rng, W, H));
		case 'grove': return drawGrove(extraCtx(p, pal, rng, W, H));
		default: return null;
	}
}
