import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	COVER_GRADIENT_STYLES, COVER_MIX_STYLES, COVER_NEW_GENERATED_STYLES,
	COVER_PALETTES, COVER_SOLID_STYLES, COVER_STYLES,
	DEFAULT_COVER_PARAMS, LEGACY_COVER_STYLES, clampCoverParams,
	COVER_BANNER_HEIGHT, COVER_BANNER_WIDTH, coverStyleFamily,
	coverStyleHasOrb, coverSvgDataUri, coverSwatchDataUri, coverThumbDataUri,
	generateCoverSvg, generateCoverThumbSvg,
	parseGeneratedCover,
	resolvePalette, serializeGeneratedCover,
} from '../src/cover-gen.ts';
import {
	COVER_SOLID_COLORS, coverMixColors, coverPaletteRamp,
} from '../src/cover-extra.ts';
import { parseCoverValue, parseIconValue } from '../src/logic.ts';

test('35 styles in four families and 12 palettes', () => {
	assert.equal(COVER_STYLES.length, 35);
	assert.equal(new Set(COVER_STYLES).size, 35);
	assert.equal(LEGACY_COVER_STYLES.length, 14);
	assert.equal(COVER_SOLID_STYLES.length, 3);
	assert.equal(COVER_GRADIENT_STYLES.length, 4);
	assert.equal(COVER_MIX_STYLES.length, 4);
	assert.equal(COVER_NEW_GENERATED_STYLES.length, 10);
	const grouped = [
		...LEGACY_COVER_STYLES, ...COVER_SOLID_STYLES,
		...COVER_GRADIENT_STYLES, ...COVER_MIX_STYLES,
		...COVER_NEW_GENERATED_STYLES,
	];
	assert.deepEqual([...COVER_STYLES], grouped);
	for (const style of COVER_SOLID_STYLES) {
		assert.equal(coverStyleFamily(style), 'solid', style);
	}
	for (const style of COVER_GRADIENT_STYLES) {
		assert.equal(coverStyleFamily(style), 'gradient', style);
	}
	for (const style of COVER_MIX_STYLES) {
		assert.equal(coverStyleFamily(style), 'mix', style);
	}
	for (const style of [...LEGACY_COVER_STYLES, ...COVER_NEW_GENERATED_STYLES]) {
		assert.equal(coverStyleFamily(style), 'generate', style);
	}
	assert.equal(COVER_PALETTES.length, 12);
	assert.equal(new Set(COVER_PALETTES.map((p) => p.id)).size, 12);
	assert.equal(new Set(COVER_SOLID_COLORS).size, 12);
	assert.equal(coverPaletteRamp(COVER_PALETTES[0]).length, 5);
	assert.equal(coverMixColors(COVER_PALETTES[0], 2).length, 2);
	assert.equal(coverMixColors(COVER_PALETTES[0], 3).length, 3);
});

test('solid colour and mix colour-count round-trip and change artwork', () => {
	const solid = {
		...DEFAULT_COVER_PARAMS, style: 'solid-grain', color: '#1c3d63',
	};
	const solidText = serializeGeneratedCover(solid);
	assert.ok(solidText.includes('color=#1c3d63'));
	assert.ok(!solidText.includes('colors='));
	const solidParsed = parseGeneratedCover(solidText);
	assert.equal(solidParsed?.color, '#1c3d63');
	assert.deepEqual(solidParsed, clampCoverParams(solid));
	assert.equal(serializeGeneratedCover(solidParsed), solidText);

	const mix = { ...DEFAULT_COVER_PARAMS, style: 'mix-bands', colors: 2 };
	const mixText = serializeGeneratedCover(mix);
	assert.ok(mixText.includes('colors=2'));
	assert.ok(!mixText.includes(';color='));
	const mixParsed = parseGeneratedCover(mixText);
	assert.equal(mixParsed?.colors, 2);
	assert.deepEqual(mixParsed, clampCoverParams(mix));
	assert.equal(serializeGeneratedCover(mixParsed), mixText);

	for (const style of COVER_SOLID_STYLES) {
		assert.notEqual(
			generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style, color: '#1c3d63' }),
			generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style, color: '#e08a99' }),
			`${style} color`,
		);
	}
	for (const style of COVER_MIX_STYLES) {
		assert.notEqual(
			generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style, colors: 2 }),
			generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style, colors: 3 }),
			`${style} colors`,
		);
	}
	// Clamp normalises uppercase hex and unknown colour counts.
	const upper = parseGeneratedCover(
		'notia-cover:style=solid-flat;color=#ABCDEF',
	);
	assert.equal(upper?.color, '#abcdef');
	assert.equal(
		clampCoverParams({ ...DEFAULT_COVER_PARAMS, color: 'nope' }).color,
		DEFAULT_COVER_PARAMS.color,
	);
	assert.equal(
		clampCoverParams({ ...DEFAULT_COVER_PARAMS, colors: 7 }).colors, 3,
	);
});

test('serialize/parse round-trips, including custom colours and text', () => {
	const params = {
		...DEFAULT_COVER_PARAMS,
		style: 'contour', palette: 'custom',
		custom: { bg: '#F3EAD9', main: '#D96F32', accent: '#2F6F5E' },
		seed: 'a;b=c 中文', density: 7, amp: 80, scale: 130,
		shiftX: -12, shiftY: 9, ratio: '169', radius: 24,
		grain: true, vignette: true, orb: false, orbX: 72, orbY: 38,
		pos: 'br', font: 'serif', tcolor: 'accent',
		tsize: 80, tspace: 4, pill: true, shadow: false,
		title: '山外;有山', sub: 'NOTIA · 2026',
	};
	const text = serializeGeneratedCover(params);
	assert.ok(text.startsWith('notia-cover:style=contour;'));
	assert.ok(text.includes('palette=custom:#f3ead9,#d96f32,#2f6f5e'));
	assert.ok(text.includes('orbX=72;orbY=38'));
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
		'notia-cover:style=solid-flat;color=red',
		'notia-cover:style=solid-flat;color=#fff',
		'notia-cover:style=solid-flat;color=#12345g',
		'notia-cover:style=mix-bands;colors=1',
		'notia-cover:style=mix-bands;colors=4',
		'notia-cover:style=mix-bands;colors=02',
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

test('legacy title parameters never enter the generated SVG', () => {
	const plain = generateCoverSvg(DEFAULT_COVER_PARAMS);
	const titled = generateCoverSvg({
		...DEFAULT_COVER_PARAMS,
		pos: 'bl',
		title: '<script>alert("x")</script>',
		sub: 'a & b',
	});
	assert.equal(titled, plain);
	assert.ok(!titled.includes('<text'));
	assert.ok(!titled.includes('<script>'));
});

test('cover canvas is a fixed 5:1 banner; thumbs are 16:9', () => {
	const expected = `viewBox="0 0 ${COVER_BANNER_WIDTH} ${COVER_BANNER_HEIGHT}"`;
	assert.ok(generateCoverSvg(DEFAULT_COVER_PARAMS).includes(expected));
	// Legacy ratio choices no longer distort the banner.
	assert.ok(generateCoverSvg({ ...DEFAULT_COVER_PARAMS, ratio: '11' })
		.includes(expected));
	const thumb = generateCoverThumbSvg({ ...DEFAULT_COVER_PARAMS, style: 'waves' });
	assert.ok(thumb.includes('viewBox="0 0 1500 844"'));
	assert.ok(!thumb.includes('<text'));
	const uri = coverThumbDataUri({ ...DEFAULT_COVER_PARAMS, style: 'waves' });
	assert.ok(uri.startsWith('data:image/svg+xml,'));
	assert.ok(decodeURIComponent(uri.slice('data:image/svg+xml,'.length))
		.includes('viewBox="0 0 1500 844"'));
	const swatch = coverSwatchDataUri({ ...DEFAULT_COVER_PARAMS, style: 'waves' });
	assert.ok(swatch.startsWith('data:image/svg+xml,'));
	assert.ok(decodeURIComponent(swatch.slice('data:image/svg+xml,'.length))
		.includes('viewBox="0 0 750 422"'));
	// Curve (amp) and size (scale) change every non-solid style;
	// solid colours have no shape parameters to tune.
	for (const style of COVER_STYLES) {
		if (coverStyleFamily(style) === 'solid') {
			assert.equal(
				generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style, amp: 15 }),
				generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style, amp: 95 }),
				`${style} amp inert`,
			);
			assert.equal(
				generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style, scale: 65 }),
				generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style, scale: 155 }),
				`${style} scale inert`,
			);
			continue;
		}
		assert.notEqual(
			generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style, amp: 15 }),
			generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style, amp: 95 }),
			`${style} amp`,
		);
		assert.notEqual(
			generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style, scale: 65 }),
			generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style, scale: 155 }),
			`${style} scale`,
		);
	}
});

test('sun/moon position params round-trip and move the artwork', () => {
	const parsed = parseGeneratedCover(
		'notia-cover:style=waves;orbX=70;orbY=35',
	);
	assert.equal(parsed?.orbX, 70);
	assert.equal(parsed?.orbY, 35);
	assert.ok(serializeGeneratedCover(parsed).includes('orbX=70;orbY=35'));
	assert.deepEqual(parseGeneratedCover(serializeGeneratedCover(parsed)), parsed);
	const clamped = parseGeneratedCover(
		'notia-cover:style=hills;orbX=999;orbY=-9',
	);
	assert.equal(clamped?.orbX, 100);
	assert.equal(clamped?.orbY, -1);
	const left = generateCoverSvg({
		...DEFAULT_COVER_PARAMS, style: 'hills', orbX: 20, orbY: 45,
	});
	const right = generateCoverSvg({
		...DEFAULT_COVER_PARAMS, style: 'hills', orbX: 80, orbY: 45,
	});
	assert.notEqual(left, right);
	assert.notEqual(generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style: 'hills' }), left);
	// One axis can be set while the other stays on its auto placement.
	const auto = generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style: 'hills' });
	const xOnly = generateCoverSvg({
		...DEFAULT_COVER_PARAMS, style: 'hills', orbX: 30, orbY: -1,
	});
	const yOnly = generateCoverSvg({
		...DEFAULT_COVER_PARAMS, style: 'hills', orbX: -1, orbY: 60,
	});
	assert.notEqual(xOnly, auto);
	assert.notEqual(yOnly, auto);
	assert.notEqual(xOnly, yOnly);
});

test('pattern shift moves every non-orb, non-solid style', () => {
	for (const style of COVER_STYLES) {
		if (coverStyleHasOrb(style)) continue;
		if (coverStyleFamily(style) === 'solid') continue;
		const left = generateCoverSvg({
			...DEFAULT_COVER_PARAMS, style, shiftX: -35, shiftY: -20,
		});
		const right = generateCoverSvg({
			...DEFAULT_COVER_PARAMS, style, shiftX: 35, shiftY: 20,
		});
		assert.notEqual(left, right, `${style} shift`);
	}
	// Shift stays live across the whole ±50 range (no clamp plateau).
	assert.notEqual(
		generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style: 'grid', shiftX: 25 }),
		generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style: 'grid', shiftX: 50 }),
	);
	assert.notEqual(
		generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style: 'grid', shiftY: 20 }),
		generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style: 'grid', shiftY: 40 }),
	);
});

test('only hills, night and skyline carry the sun/moon orb', () => {
	const orbStyles = new Set(['hills', 'night', 'skyline']);
	const discDecorated = new Set([
		'dots', 'riso', 'collage', 'solid-grain',
	]);
	for (const style of COVER_STYLES) {
		assert.equal(coverStyleHasOrb(style), orbStyles.has(style), style);
		if (orbStyles.has(style)) continue;
		// orb params are inert for every other style and never draw a disc
		assert.equal(
			generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style, orb: true }),
			generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style, orb: false }),
			`${style} orb inert`,
		);
		if (discDecorated.has(style)) continue;
		assert.ok(
			!generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style }).includes('<circle'),
			`${style} no disc`,
		);
	}
});

test('grain, vignette and orb reach the SVG', () => {
	assert.ok(generateCoverSvg({ ...DEFAULT_COVER_PARAMS, grain: true })
		.includes('feTurbulence'));
	assert.ok(generateCoverSvg({ ...DEFAULT_COVER_PARAMS, vignette: true })
		.includes('id="vg"'));
	assert.notEqual(
		generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style: 'hills', orb: true }),
		generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style: 'hills', orb: false }),
	);
	assert.notEqual(
		generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style: 'night', orb: true }),
		generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style: 'night', orb: false }),
	);
	assert.notEqual(
		generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style: 'skyline', orb: true }),
		generateCoverSvg({ ...DEFAULT_COVER_PARAMS, style: 'skyline', orb: false }),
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
