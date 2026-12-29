import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	COVER_PALETTES, COVER_STYLES, DEFAULT_COVER_PARAMS, clampCoverParams,
	coverSvgDataUri, generateCoverSvg, parseGeneratedCover,
	resolvePalette, serializeGeneratedCover,
} from '../src/cover-gen.ts';
import { parseCoverValue, parseIconValue } from '../src/logic.ts';

test('12 styles and 12 palettes', () => {
	assert.equal(COVER_STYLES.length, 12);
	assert.equal(COVER_PALETTES.length, 12);
	assert.equal(new Set(COVER_STYLES).size, 12);
	assert.equal(new Set(COVER_PALETTES.map((p) => p.id)).size, 12);
});

test('serialize/parse round-trips, including custom colours and text', () => {
	const params = {
		...DEFAULT_COVER_PARAMS,
		style: 'contour', palette: 'custom',
		custom: { bg: '#F3EAD9', main: '#D96F32', accent: '#2F6F5E' },
		seed: 'a;b=c 中文', density: 7, amp: 80, scale: 130,
		shiftX: -12, shiftY: 9, ratio: '169', radius: 24,
		grain: true, vignette: true, orb: false,
		pos: 'br', font: 'serif', tcolor: 'accent',
		tsize: 80, tspace: 4, pill: true, shadow: false,
		title: '山外;有山', sub: 'NOTIA · 2026',
	};
	const text = serializeGeneratedCover(params);
	assert.ok(text.startsWith('notia-cover:style=contour;'));
	assert.ok(text.includes('palette=custom:#f3ead9,#d96f32,#2f6f5e'));
	const parsed = parseGeneratedCover(text);
	assert.deepEqual(parsed, clampCoverParams(params));
	assert.equal(serializeGeneratedCover(parsed), text);
});

test('partial strings take defaults; title without pos shows bottom-left', () => {
	const parsed = parseGeneratedCover('notia-cover:style=waves;seed=42');
	assert.equal(parsed.style, 'waves');
	assert.equal(parsed.seed, '42');
	assert.equal(parsed.palette, DEFAULT_COVER_PARAMS.palette);
	assert.equal(parsed.density, DEFAULT_COVER_PARAMS.density);
	assert.equal(parsed.pos, 'none');
	const titled = parseGeneratedCover(
		'notia-cover:style=hills;title=%E5%B1%B1',
	);
	assert.equal(titled.title, '山');
	assert.equal(titled.pos, 'bl');
	const hidden = parseGeneratedCover(
		'notia-cover:style=hills;pos=none;title=%E5%B1%B1',
	);
	assert.equal(hidden.pos, 'none');
	assert.equal(hidden.title, '山');
});

test('out-of-range numbers clamp, long text truncates', () => {
	const parsed = parseGeneratedCover(
		'notia-cover:density=999;amp=-5;scale=1;x=999;y=-999;'
		+ 'radius=999;tsize=9999;tspace=-99',
	);
	assert.equal(parsed.density, 10);
	assert.equal(parsed.amp, 0);
	assert.equal(parsed.scale, 50);
	assert.equal(parsed.shiftX, 50);
	assert.equal(parsed.shiftY, -50);
	assert.equal(parsed.radius, 60);
	assert.equal(parsed.tsize, 120);
	assert.equal(parsed.tspace, -2);
	const long = parseGeneratedCover(
		`notia-cover:seed=${'a'.repeat(100)};title=${'山'.repeat(100)}`,
	);
	assert.equal([...long.seed].length, 64);
	assert.equal([...long.title].length, 40);
});

test('anything outside the whitelist is rejected', () => {
	const bad = [
		'notia-cover:',
		'notia-cover:style=hills;',
		'notia-cover:style=hills;evil=1',
		'notia-cover:style=hills;style=waves',
		'notia-cover:style=nope',
		'notia-cover:palette=nope',
		'notia-cover:palette=custom',
		'notia-cover:palette=custom:#fff,#000000,#111111',
		'notia-cover:palette=custom:#ffffff,#000000',
		'notia-cover:palette=custom:red,#000000,#111111',
		'notia-cover:ratio=21:9',
		'notia-cover:pos=middle',
		'notia-cover:font=comic',
		'notia-cover:tcolor=rainbow',
		'notia-cover:grain=2',
		'notia-cover:grain=true',
		'notia-cover:density=1.5',
		'notia-cover:density=abc',
		'notia-cover:density=',
		'notia-cover:seed=',
		'notia-cover:seed=%E0%A4%A',
		'notia-cover:title=a%0Ab',
		'notia-cover:style',
		'notia-cover:=hills',
		'gradient-dawn',
		'https://example.com/a.png',
	];
	for (const value of bad) {
		assert.equal(parseGeneratedCover(value), null, value);
	}
});

test('generation is deterministic per seed and style', () => {
	const a = generateCoverSvg(DEFAULT_COVER_PARAMS);
	const b = generateCoverSvg({ ...DEFAULT_COVER_PARAMS });
	assert.equal(a, b);
	const otherSeed = generateCoverSvg(
		{ ...DEFAULT_COVER_PARAMS, seed: 'another' },
	);
	assert.notEqual(a, otherSeed);
	for (const style of COVER_STYLES) {
		const svg = generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style });
		assert.ok(svg.startsWith('<svg '), style);
		assert.ok(svg.endsWith('</svg>'), style);
		assert.ok(!svg.includes('<script'), style);
		assert.equal(
			svg,
			generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style }),
			`${style} deterministic`,
		);
	}
});

test('title text is escaped, never markup', () => {
	const svg = generateCoverSvg({
		...DEFAULT_COVER_PARAMS,
		pos: 'bl',
		title: '<script>alert("x")</script>',
		sub: 'a & b',
	});
	assert.ok(!svg.includes('<script>'));
	assert.ok(svg.includes('&lt;script&gt;'));
	assert.ok(svg.includes('a &amp; b'));
	assert.ok(svg.includes('&quot;x&quot;'));
});

test('ratio, grain, vignette and orb reach the SVG', () => {
	assert.ok(generateCoverSvg(DEFAULT_COVER_PARAMS)
		.includes('viewBox="0 0 1500 600"'));
	assert.ok(generateCoverSvg({ ...DEFAULT_COVER_PARAMS, ratio: '11' })
		.includes('viewBox="0 0 1500 1500"'));
	assert.ok(generateCoverSvg({ ...DEFAULT_COVER_PARAMS, grain: true })
		.includes('feTurbulence'));
	assert.ok(generateCoverSvg({ ...DEFAULT_COVER_PARAMS, vignette: true })
		.includes('id="vg"'));
	assert.notEqual(
		generateCoverSvg({ ...DEFAULT_COVER_PARAMS, orb: true }),
		generateCoverSvg({ ...DEFAULT_COVER_PARAMS, orb: false }),
	);
});

test('data URI decodes back to the SVG', () => {
	const uri = coverSvgDataUri(DEFAULT_COVER_PARAMS);
	assert.ok(uri.startsWith('data:image/svg+xml,'));
	assert.equal(
		decodeURIComponent(uri.slice('data:image/svg+xml,'.length)),
		generateCoverSvg(DEFAULT_COVER_PARAMS),
	);
});

test('custom palette derives stops and ink from three colours', () => {
	const light = resolvePalette({
		...DEFAULT_COVER_PARAMS, palette: 'custom',
		custom: { bg: '#f3ead9', main: '#d96f32', accent: '#2f6f5e' },
	});
	assert.equal(light.bg, '#f3ead9');
	assert.equal(light.c[1], '#d96f32');
	assert.equal(light.c[3], '#2f6f5e');
	assert.equal(light.ink, '#2b2b28');
	const dark = resolvePalette({
		...DEFAULT_COVER_PARAMS, palette: 'custom',
		custom: { bg: '#101820', main: '#d96f32', accent: '#2f6f5e' },
	});
	assert.equal(dark.ink, '#f2f2f0');
});

test('parseCoverValue recognises generated covers, icon does not', () => {
	const text = serializeGeneratedCover(DEFAULT_COVER_PARAMS);
	const parsed = parseCoverValue(text);
	assert.equal(parsed.kind, 'generated');
	assert.equal(parsed.value, text);
	assert.deepEqual(parsed.params, clampCoverParams(DEFAULT_COVER_PARAMS));
	assert.equal(
		parseCoverValue('notia-cover:style=hills;density=999').params.density,
		10,
	);
	assert.equal(parseCoverValue('notia-cover:style=nope').kind, 'invalid');
	assert.equal(parseCoverValue('notia-cover:evil=1').kind, 'invalid');
	assert.equal(parseIconValue(text).kind, 'invalid');
});
