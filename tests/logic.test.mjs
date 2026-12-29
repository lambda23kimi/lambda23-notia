import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	pillColorForValue, hashString, isSelectKey,
	parseCoverValue, parseIconValue, convertBlockLine, blockRange, COVER_GRADIENTS,
	parseCoverPosition, coverPositionAfterDrag, parseDateValue,
	parseHexColor, rgbCss, mixRgb, gradientMainColor, dominantColor,
	relativeDateBucket, isDueKey, fileTypeIconName,
} from '../src/logic.ts';

test('semantic pill colours match Notion status/priority', () => {
	assert.equal(pillColorForValue('Done'), 'green');
	assert.equal(pillColorForValue('In progress'), 'blue');
	assert.equal(pillColorForValue('Not started'), 'gray');
	assert.equal(pillColorForValue('Blocked'), 'red');
	assert.equal(pillColorForValue('High'), 'orange');
	assert.equal(pillColorForValue('Medium'), 'yellow');
	assert.equal(pillColorForValue('Low'), 'gray');
	assert.equal(pillColorForValue('已完成'), 'green');
	assert.equal(pillColorForValue('进行中'), 'blue');
	assert.equal(pillColorForValue(''), 'gray');
	// Bases empty group label must stay grey, never hash to a colour
	assert.equal(pillColorForValue('None'), 'gray');
	assert.equal(pillColorForValue('无'), 'gray');
});

test('unknown values hash stably into the palette', () => {
	assert.equal(pillColorForValue('Life'), pillColorForValue(' life '));
	assert.notEqual(pillColorForValue('Life'), 'gray');
	assert.equal(hashString('abc'), hashString('abc'));
	assert.notEqual(hashString('abc'), hashString('abd'));
});

test('select keys recognised', () => {
	assert.ok(isSelectKey('status'));
	assert.ok(isSelectKey('Priority'));
	assert.ok(isSelectKey('categories'));
	assert.ok(!isSelectKey('owner'));
});

test('cover validation: https and vault images only', () => {
	assert.deepEqual(parseCoverValue('https://example.com/a.png'), { kind: 'url', url: 'https://example.com/a.png' });
	assert.deepEqual(parseCoverValue('assets/cover.jpg'), { kind: 'vault', path: 'assets/cover.jpg' });
	assert.deepEqual(parseCoverValue('![[assets/cover.png]]'), { kind: 'vault', path: 'assets/cover.png' });
	assert.equal(parseCoverValue('javascript:alert(1)').kind, 'invalid');
	assert.equal(parseCoverValue('file:///etc/passwd').kind, 'invalid');
	assert.equal(parseCoverValue('data:image/png;base64,xx').kind, 'invalid');
	assert.equal(parseCoverValue('../secret.png').kind, 'invalid');
	assert.equal(parseCoverValue('notes/page.md').kind, 'invalid');
	assert.equal(parseCoverValue(42).kind, 'invalid');
	assert.equal(parseCoverValue('').kind, 'invalid');
});

test('icon validation: emoji, short text or image', () => {
	assert.deepEqual(parseIconValue('🚀'), { kind: 'text', text: '🚀' });
	assert.deepEqual(parseIconValue('assets/icon.png'), { kind: 'vault', path: 'assets/icon.png' });
	assert.equal(parseIconValue('a very long sentence here').kind, 'invalid');
	assert.equal(parseIconValue('<script>').kind, 'invalid');
	assert.equal(parseIconValue(null).kind, 'invalid');
});

test('block conversion keeps indent, swaps marker', () => {
	assert.equal(convertBlockLine('hello', 'h1'), '# hello');
	assert.equal(convertBlockLine('## hello', 'todo'), '- [ ] hello');
	assert.equal(convertBlockLine('- [x] done thing', 'text'), 'done thing');
	assert.equal(convertBlockLine('  - nested', 'quote'), '  > nested');
	assert.equal(convertBlockLine('1. first', 'bullet'), '- first');
});

test('block range: paragraph run vs single-line blocks', () => {
	const lines = ['# Title', '', 'para one', 'still para', '', '- item', '- next'];
	assert.deepEqual(blockRange(lines, 0), [0, 0]);
	assert.deepEqual(blockRange(lines, 2), [2, 3]);
	assert.deepEqual(blockRange(lines, 3), [2, 3]);
	assert.deepEqual(blockRange(lines, 5), [5, 5]);
	assert.deepEqual(blockRange(lines, 1), [1, 1]);
});

import {
	convertBlockLines, isSystemKey, moveBlockLines, pickField,
	slashTrigger, COVER_KEYS, ICON_KEYS, isInFencedBlock,
} from '../src/logic.ts';

test('chinese status words and keys colour semantically', () => {
	assert.equal(pillColorForValue('待处理'), 'gray');
	assert.equal(pillColorForValue('已归档'), 'brown');
	assert.equal(pillColorForValue('草稿'), 'gray');
	assert.equal(pillColorForValue('已发布'), 'green');
	assert.ok(isSelectKey('进度') && isSelectKey('阶段') && isSelectKey('流程'));
	assert.ok(isSystemKey('cssclasses') && isSystemKey('tags'));
	assert.ok(!isSystemKey('status'));
});

test('gradient cover token + tighter icon validation', () => {
	assert.equal(parseCoverValue('gradient-dawn').kind, 'gradient');
	assert.ok(Object.keys(COVER_GRADIENTS).length >= 10);
	for (const token of Object.keys(COVER_GRADIENTS)) {
		assert.equal(parseCoverValue(token).kind, 'gradient', token);
	}
	assert.equal(parseCoverValue('gradient-nope').kind, 'invalid');
	assert.equal(parseIconValue('🚀').kind, 'text');
	assert.equal(parseIconValue('two words').kind, 'invalid');
	assert.equal(parseIconValue('12345').kind, 'invalid');
	assert.equal(parseIconValue('gradient-dawn').kind, 'invalid');
});

test('pickField: compatible keys, priority, case-insensitive', () => {
	assert.deepEqual(pickField({ banner: 'a.png' }, COVER_KEYS), { key: 'banner', value: 'a.png' });
	assert.deepEqual(pickField({ cover: 'c.png', banner: 'b.png' }, COVER_KEYS), { key: 'cover', value: 'c.png' });
	assert.deepEqual(pickField({ CoverImage: 'x.png' }, COVER_KEYS), { key: 'CoverImage', value: 'x.png' });
	assert.deepEqual(pickField({ emoji: '🚀' }, ICON_KEYS), { key: 'emoji', value: '🚀' });
	assert.equal(pickField({}, COVER_KEYS), null);
	assert.equal(pickField(undefined, COVER_KEYS), null);
});

test('blockRange truncates at fence/table/quote/math boundaries', () => {
	const lines = ['para', '```', 'code', '```', 'after', '| a | b |', '> quote', '$$', 'x=1', '$$'];
	assert.deepEqual(blockRange(lines, 0), [0, 0]);
	assert.deepEqual(blockRange(lines, 2), [1, 3]);
	assert.deepEqual(blockRange(lines, 4), [4, 4]);
	assert.deepEqual(blockRange(lines, 5), [5, 5]);
	assert.deepEqual(blockRange(lines, 8), [7, 9]);
	assert.ok(isInFencedBlock(lines, 2));
	assert.ok(!isInFencedBlock(lines, 4));
});

test('moveBlockLines swaps with neighbour, null at edges', () => {
	const lines = ['one', '', 'two', 'still two', '', 'three'];
	assert.deepEqual(moveBlockLines(lines, 0, 0, 1), ['two', 'still two', '', 'one', '', 'three']);
	assert.deepEqual(moveBlockLines(lines, 5, 5, -1), ['one', '', 'three', '', 'two', 'still two']);
	assert.equal(moveBlockLines(lines, 0, 0, -1), null);
	assert.equal(moveBlockLines(lines, 5, 5, 1), null);
});

test('convertBlockLines: whole block, headings first line only', () => {
	assert.deepEqual(convertBlockLines(['a', 'b'], 'todo'), ['- [ ] a', '- [ ] b']);
	assert.deepEqual(convertBlockLines(['a', 'b'], 'h1'), ['# a', 'b']);
	assert.deepEqual(convertBlockLines(['- a', ''], 'text'), ['a', '']);
});

test('slashTrigger: line start, prefixes, CJK punctuation only', () => {
	assert.deepEqual(slashTrigger('/biaoti'), { query: 'biaoti', slashIndex: 0 });
	assert.ok(slashTrigger('- /待办'));
	assert.ok(slashTrigger('> /引用'));
	assert.ok(slashTrigger('。/标题'));
	assert.equal(slashTrigger('hello /world'), null);
	assert.equal(slashTrigger('a/b'), null);
	assert.equal(slashTrigger('| cell /x'), null);
	assert.equal(slashTrigger('`code /x'), null);
	assert.equal(slashTrigger(''), null);
});

import { isSemanticValue, listInitial } from '../src/logic.ts';

test('isSemanticValue only matches status/priority words', () => {
	assert.equal(isSemanticValue('In progress'), true);
	assert.equal(isSemanticValue(' high '), true);
	assert.equal(isSemanticValue('进行中'), true);
	assert.equal(isSemanticValue('Alex'), false);
	assert.equal(isSemanticValue(''), false);
});

test('listInitial takes the first visible character', () => {
	assert.equal(listInitial('API rate limits'), 'A');
	assert.equal(listInitial('  brand refresh'), 'B');
	assert.equal(listInitial('网站改版'), '网');
	assert.equal(listInitial(''), '·');
});

import {
	tagColorForName, classifyListProperty, resolveListColumns,
	consensusListColumns,
	isEmptyPropertyValue, PILL_COLORS,
} from '../src/logic.ts';

test('tag colours hash by name across all nine pastels', () => {
	assert.equal(tagColorForName('design'), tagColorForName('#Design '));
	assert.equal(tagColorForName(''), 'gray');
	const seen = new Set();
	for (let i = 0; i < 200; i++) seen.add(tagColorForName(`tag-${i}`));
	assert.equal(seen.size, PILL_COLORS.length);
	for (const colour of seen) assert.ok(PILL_COLORS.includes(colour));
});

test('list properties classify into aligned columns', () => {
	const base = { isTitle: false, hasDate: false, hasTag: false, isSemantic: false };
	assert.equal(classifyListProperty({ ...base, isTitle: true }), 'title');
	assert.equal(classifyListProperty({ ...base, isSemantic: true }), 'status');
	assert.equal(classifyListProperty({ ...base, hasDate: true }), 'date');
	assert.equal(classifyListProperty({ ...base, hasTag: true }), 'tags');
	assert.equal(classifyListProperty(base), 'meta');
});

test('list columns keep their track on empty-value rows', () => {
	const base = { isTitle: false, hasDate: false, hasTag: false, isSemantic: false };
	const rows = [
		[{ ...base, isTitle: true }, { ...base, isSemantic: true },
			{ ...base, hasDate: true }, { ...base, hasTag: true }],
		// Empty status + empty tags: no shape of their own.
		[{ ...base, isTitle: true }, base, { ...base, hasDate: true }, base],
		// Custom status word (not semantic) still sits in the status track.
		[{ ...base, isTitle: true }, base, base, { ...base, hasTag: true }],
	];
	assert.deepEqual(resolveListColumns(rows), [
		['title', 'status', 'date', 'tags'],
		['title', 'status', 'date', 'tags'],
		['title', 'status', 'date', 'tags'],
	]);
	assert.deepEqual(resolveListColumns([]), []);
	assert.deepEqual(resolveListColumns([[base]]), [['meta']]);
	// Fully-empty rows render title-only (app omits empty props);
	// the consensus track is what placeholders pad them back to.
	assert.deepEqual(consensusListColumns([
		['title', 'status', 'date', 'tags'],
		['title'],
	]), ['title', 'status', 'date', 'tags']);
	assert.deepEqual(consensusListColumns([]), []);
});

test('empty value: filled inputs and native placeholders are not empty', () => {
	const base = {
		text: '', inputValues: [], hasPill: false,
		hasChecked: false, hasNativePlaceholder: false,
	};
	assert.equal(isEmptyPropertyValue(base), true);
	// count=42: no text content, value lives on the number input.
	assert.equal(isEmptyPropertyValue({ ...base, inputValues: ['42'] }), false);
	assert.equal(isEmptyPropertyValue({ ...base, text: 'Done' }), false);
	assert.equal(isEmptyPropertyValue({ ...base, hasPill: true }), false);
	assert.equal(isEmptyPropertyValue({ ...base, hasChecked: true }), false);
	// Native "Empty" placeholder already renders — do not duplicate.
	assert.equal(isEmptyPropertyValue({ ...base, hasNativePlaceholder: true }), false);
});

test('cover position: percent, banner_y fraction, banner-pos', () => {
	assert.equal(parseCoverPosition(undefined), 50);
	assert.equal(parseCoverPosition({ coverPosition: 20 }), 20);
	assert.equal(parseCoverPosition({ coverPosition: '35%' }), 35);
	assert.equal(parseCoverPosition({ banner_y: 0.25 }), 25);
	assert.equal(parseCoverPosition({ banner_y: 75 }), 75);
	assert.equal(parseCoverPosition({ 'banner-pos': 100 }), 0);
	assert.equal(parseCoverPosition({ 'banner-pos': -100 }), 100);
	assert.equal(parseCoverPosition({ coverPosition: 250 }), 100);
	assert.equal(parseCoverPosition({ coverPosition: 'x' }), 50);
});

test('cover drag follows pointer and clamps', () => {
	assert.equal(coverPositionAfterDrag(50, 100, 400), 25);
	assert.equal(coverPositionAfterDrag(50, -100, 400), 75);
	assert.equal(coverPositionAfterDrag(50, 9999, 400), 0);
	assert.equal(coverPositionAfterDrag(50, 100, 0), 50);
});

test('relative date buckets', () => {
	const now = new Date(2026, 11, 29, 15, 0);
	const at = (d) => new Date(2026, 11, d);
	assert.equal(relativeDateBucket(at(28), now, true), 'overdue');
	assert.equal(relativeDateBucket(at(28), now, false), 'past');
	assert.equal(relativeDateBucket(at(29), now, false), 'future');
	assert.equal(relativeDateBucket(at(29), now, true), 'today');
	assert.equal(relativeDateBucket(at(30), now, true), 'tomorrow');
	assert.equal(relativeDateBucket(new Date(2027, 0, 5), now, true), 'soon');
	assert.equal(relativeDateBucket(new Date(2027, 0, 20), now, true), 'future');
	assert.ok(isDueKey('due'));
	assert.ok(isDueKey('截止日期'));
	assert.ok(!isDueKey('created'));
});

test('date value parsing rejects non-dates and overflow', () => {
	assert.ok(parseDateValue('2026-12-29'));
	assert.ok(parseDateValue('2026/12/29 10:30'));
	assert.ok(parseDateValue('2026-12-29T10:30:00'));
	assert.ok(parseDateValue('12/29/2026'));
	assert.ok(parseDateValue('1/1/2027'));
	assert.equal(parseDateValue('tomorrow'), null);
	assert.equal(parseDateValue('2026-13-01'), null);
	assert.equal(parseDateValue(''), null);
});

test('file type icons differ from plain pages and unify by type', () => {
	assert.equal(fileTypeIconName('md'), 'file-text');
	assert.equal(fileTypeIconName('base'), 'database');
	assert.equal(fileTypeIconName('canvas'), 'layout-dashboard');
	assert.equal(fileTypeIconName('pdf'), 'book-open');
	assert.equal(fileTypeIconName('PNG'), 'file-image');
	assert.equal(fileTypeIconName('.jpg'), 'file-image');
	assert.equal(fileTypeIconName('mp3'), 'file-audio');
	assert.equal(fileTypeIconName('wav'), 'file-audio');
	assert.equal(fileTypeIconName('mp4'), 'file-video');
	assert.equal(fileTypeIconName('zip'), 'file-archive');
	assert.equal(fileTypeIconName('json'), 'file-json');
	assert.equal(fileTypeIconName('csv'), 'file-spreadsheet');
	// 'presentation' aliases to the plain monitor glyph in Obsidian
	assert.equal(fileTypeIconName('pptx'), 'monitor-play');
	assert.equal(fileTypeIconName('key'), 'monitor-play');
	assert.equal(fileTypeIconName('ts'), 'file-code');
	assert.equal(fileTypeIconName('xyz'), 'file');
});

test('cover main colour helpers', () => {
	assert.deepEqual(parseHexColor('#e08a99'), { r: 224, g: 138, b: 153 });
	assert.deepEqual(parseHexColor('#abc'), { r: 170, g: 187, b: 204 });
	assert.equal(parseHexColor('red'), null);
	assert.equal(parseHexColor('#12345'), null);
	assert.equal(rgbCss({ r: 300, g: -1, b: 12.6 }), 'rgb(255, 0, 13)');
	assert.deepEqual(
		mixRgb({ r: 0, g: 0, b: 0 }, { r: 100, g: 200, b: 255 }, 0.5),
		{ r: 50, g: 100, b: 127.5 },
	);
	// gradient preset: average of its hex stops
	const rose = gradientMainColor(COVER_GRADIENTS['gradient-rose']);
	assert.ok(rose && rose.r > 230 && rose.g > 180 && rose.b > 190);
	assert.equal(gradientMainColor('none'), null);
});

test('dominant colour prefers the coloured mass over pale sky', () => {
	// 60 pale-pink sky pixels vs 40 saturated pink hill pixels:
	// saturation weighting must let the hill win.
	const px = [];
	for (let i = 0; i < 60; i++) px.push(249, 236, 236, 255);
	for (let i = 0; i < 40; i++) px.push(224, 138, 153, 255);
	const main = dominantColor(px);
	assert.ok(main);
	assert.ok(Math.abs(main.r - 224) < 2 && Math.abs(main.g - 138) < 2);
	// transparent pixels are ignored; empty input is null
	assert.equal(dominantColor([0, 0, 0, 0]), null);
	assert.equal(dominantColor([]), null);
});
