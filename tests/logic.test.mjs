import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	pillColorForValue, hashString, isSelectKey,
	parseCoverValue, parseIconValue, convertBlockLine, blockRange, COVER_GRADIENTS,
	parseCoverPosition, coverPositionAfterDrag,
	parseHexColor, rgbCss, mixRgb, gradientMainColor, dominantColor,
	fileTypeIconName, buildDragBlocks, dragBlockAt, minimalTextEdit,
	moveBlockTo, moveBlockStep, stripBlockId, headingAnchorText,
	blockIdOnOwnLine, compareVersions,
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
	CALLOUT_TYPES, calloutTypeOf, convertToCallout,
	applyBlockColor, blockColorOf, blockColorable, insertBlankBlock,
	insertDividerBelow, blockKindOf,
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

test('convertBlockLines: ordered/code/math/divider and unwrapping', () => {
	assert.deepEqual(convertBlockLines(['a', 'b'], 'ordered'), ['1. a', '2. b']);
	assert.deepEqual(convertBlockLines(['- a', '- b'], 'ordered'), ['1. a', '2. b']);
	assert.deepEqual(convertBlockLines(['a', 'b'], 'code'), ['```', 'a', 'b', '```']);
	assert.deepEqual(convertBlockLines(['x=1'], 'math'), ['$$', 'x=1', '$$']);
	assert.deepEqual(convertBlockLines(['a', 'b'], 'divider'), ['---']);
	// Containers unwrap instead of nesting markers.
	assert.deepEqual(
		convertBlockLines(['```', 'code', '```'], 'text'), ['code']);
	assert.deepEqual(
		convertBlockLines(['$$', 'x=1', '$$'], 'text'), ['x=1']);
	assert.deepEqual(
		convertBlockLines(['> [!warning] Watch out', '> body'], 'text'),
		['Watch out', 'body']);
	assert.deepEqual(
		convertBlockLines(['> quoted', '> more'], 'bullet'),
		['- quoted', '- more']);
	assert.deepEqual(convertBlockLines(['a', '', 'b'], 'quote'),
		['> a', '>', '> b']);
});

test('callouts: all official types, aliases, type-only swap', () => {
	assert.equal(CALLOUT_TYPES.length, 13);
	assert.deepEqual(convertToCallout(['hello', 'world'], 'tip'),
		['> [!tip]', '> hello', '> world']);
	assert.deepEqual(convertToCallout(['- item'], 'note'),
		['> [!note]', '> - item']);
	// Existing callout: title/fold/body untouched, type swapped.
	assert.deepEqual(
		convertToCallout(['> [!summary]- My title', '> body'], 'abstract'),
		['> [!abstract]- My title', '> body']);
	assert.equal(calloutTypeOf(['> [!tldr] x']), 'abstract');
	assert.equal(calloutTypeOf(['> [!error] x']), 'danger');
	assert.equal(calloutTypeOf(['> plain quote']), null);
	assert.equal(calloutTypeOf(['hello']), null);
	for (const type of CALLOUT_TYPES) {
		assert.equal(calloutTypeOf([`> [!${type.id}]`]), type.id);
		for (const alias of type.aliases) {
			assert.equal(calloutTypeOf([`> [!${alias}]`]), type.id, alias);
		}
	}
});

test('block colour: apply, stack dimensions, clear restores Markdown', () => {
	const plain = ['# Title', '- item', 'para'];
	const red = applyBlockColor(plain, 'text', 'red');
	assert.deepEqual(red, [
		'# <span class="notia-tc-red">Title</span>',
		'- <span class="notia-tc-red">item</span>',
		'<span class="notia-tc-red">para</span>',
	]);
	assert.equal(blockColorOf(red, 'text'), 'red');
	const both = applyBlockColor(red, 'background', 'yellow');
	assert.equal(both[2],
		'<span class="notia-tc-red notia-bg-yellow">para</span>');
	assert.equal(blockColorOf(both, 'background'), 'yellow');
	// Clearing one dimension keeps the other; clearing both is exact.
	const noText = applyBlockColor(both, 'text', null);
	assert.equal(noText[2], '<span class="notia-bg-yellow">para</span>');
	assert.deepEqual(applyBlockColor(noText, 'background', null), plain);
	// Foreign HTML and fences are never rewritten.
	assert.deepEqual(
		applyBlockColor(['<span class="other">x</span>'], 'text', 'blue'),
		['<span class="other">x</span>']);
	assert.deepEqual(
		applyBlockColor(['```', 'code', '```'], 'text', 'blue'),
		['```', 'code', '```']);
});

test('insertBlankBlock: separated empty paragraph, no stacked blanks', () => {
	assert.deepEqual(insertBlankBlock(['a', '', 'b'], 2, 2, 'above'),
		{ lines: ['a', '', '', '', 'b'], caretLine: 2 });
	assert.deepEqual(insertBlankBlock(['a', '', 'b'], 0, 0, 'below'),
		{ lines: ['a', '', '', '', 'b'], caretLine: 2 });
	assert.deepEqual(insertBlankBlock(['a'], 0, 0, 'above'),
		{ lines: ['', '', 'a'], caretLine: 0 });
	assert.deepEqual(insertBlankBlock(['a'], 0, 0, 'below'),
		{ lines: ['a', '', ''], caretLine: 2 });
	assert.deepEqual(insertBlankBlock(['- a', '- b'], 1, 1, 'above'),
		{ lines: ['- a', '', '', '', '- b'], caretLine: 2 });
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

test('drag block tree: top-level blocks and nested list items', () => {
	const lines = [
		'---', 'x: 1', '---',
		'# H', '',
		'p1', 'p2', '',
		'- a', '  - a1', '  - a2', '- b', '',
		'> q1', '> q2', '',
		'| h |', '| - |', '| c |', '',
		'tail',
	];
	const blocks = buildDragBlocks(lines);
	const shape = blocks.map((b) => [b.start, b.end, b.isList, b.indent]);
	assert.deepEqual(shape, [
		[3, 3, false, 0], [5, 6, false, 0],
		[8, 10, true, 0], [9, 9, true, 2], [10, 10, true, 2],
		[11, 11, true, 0],
		[13, 14, false, 0], [16, 18, false, 0], [20, 20, false, 0],
	]);
	assert.equal(blocks[2].children.length, 2);
	assert.equal(blocks[3].parent, 2);
	assert.equal(dragBlockAt(blocks, 9).start, 9); // nested item wins
	assert.equal(dragBlockAt(blocks, 6).start, 5); // paragraph line
	assert.equal(dragBlockAt(blocks, 2), null); // frontmatter
});

test('moveBlockTo: sibling reorder and paragraph blank separation', () => {
	const lines = ['A', '', 'B', '', 'C'];
	const blocks = buildDragBlocks(lines);
	const movedA = moveBlockTo(lines, blocks[0], blocks[2], 'after');
	assert.deepEqual(movedA, ['B', '', 'C', '', 'A']);
	const movedC = moveBlockTo(lines, blocks[2], blocks[0], 'before');
	assert.deepEqual(movedC, ['C', '', 'A', '', 'B']);
	const movedB = moveBlockTo(lines, blocks[1], blocks[0], 'before');
	assert.deepEqual(movedB, ['B', '', 'A', '', 'C']);
});

test('moveBlockTo: list subtree moves with reindent and inside', () => {
	const lines = ['- a', '  - a1', '  - a2', '- b', '', 'tail'];
	const blocks = buildDragBlocks(lines);
	const a = blocks[0]; const a1 = blocks[1]; const b = blocks[3];
	// whole subtree a moves after tail, retaining its child indent
	assert.deepEqual(
		moveBlockTo(lines, a, blocks[4], 'after'),
		['- b', '', 'tail', '', '- a', '  - a1', '  - a2'],
	);
	// a1 moves to sibling of b at indent 0
	assert.deepEqual(
		moveBlockTo(lines, a1, b, 'after'),
		['- a', '  - a2', '- b', '- a1', '', 'tail'],
	);
	// b drops inside leaf a1? (a1 itself leaf) -> indent step 2 spaces
	assert.deepEqual(
		moveBlockTo(lines, b, a1, 'inside', '  '),
		['- a', '  - a1', '    - b', '  - a2', '', 'tail'],
	);
	// nesting under a leaf item at top-level
	const deep = ['- 1', '  - 2', '    - 3', '      - 4', '- 5'];
	const db = buildDragBlocks(deep);
	assert.equal(db[0].end, 3);
	assert.equal(db[1].end, 3);
	assert.equal(db[2].end, 3);
	assert.equal(db[3].end, 3);
	assert.equal(db[4].end, 4);
	assert.equal(db[0].children[0], 1);
	assert.equal(db[1].children[0], 2);
	assert.equal(db[2].children[0], 3);
	const flat = ['- x', '- y'];
	const fb = buildDragBlocks(flat);
	assert.deepEqual(moveBlockTo(flat, fb[1], fb[0], 'inside', '	'), ['- x', '	- y']);
	// moving into own subtree is rejected
	assert.equal(moveBlockTo(lines, a, a1, 'after'), null);
	assert.equal(moveBlockTo(lines, a, a, 'inside'), null);
});

test('moveBlockTo: non-list drops never land inside a nested list item', () => {
	const lines = ['para', '', '- a', '  - child'];
	const blocks = buildDragBlocks(lines);
	assert.equal(moveBlockTo(lines, blocks[0], blocks[2], 'after'), null);
	assert.equal(moveBlockTo(lines, blocks[0], blocks[2], 'before'), null);
	assert.deepEqual(
		moveBlockTo(lines, blocks[0], blocks[1], 'after'),
		['- a', '  - child', '', 'para'],
	);
});

test('moveBlockTo: ordered list siblings renumber after a move', () => {
	const lines = ['1. one', '2. two', '  1. child a', '  2. child b', '3. three'];
	const blocks = buildDragBlocks(lines);
	// move three before one
	const moved = moveBlockTo(lines, blocks[4], blocks[0], 'before');
	assert.deepEqual(moved, [
		'1. three', '2. one', '3. two', '  1. child a', '  2. child b',
	]);
	// move child b before child a -> nested renumber
	const movedChild = moveBlockTo(lines, blocks[3], blocks[2], 'before');
	assert.deepEqual(movedChild, [
		'1. one', '2. two', '  1. child b', '  2. child a', '3. three',
	]);
});

test('moveBlockTo: navigating across lists never renumbers an unrelated list', () => {
	// Moving task items beside an ordered list with a custom start must
	// leave that ordered list exactly as written.
	const tasks = ['- [ ] a', '- [ ] b', '- [ ] c', '', '5. five', '6. six'];
	const tb = buildDragBlocks(tasks);
	assert.deepEqual(moveBlockTo(tasks, tb[0], tb[2], 'after'), [
		'- [ ] b', '- [ ] c', '- [ ] a', '', '5. five', '6. six',
	]);
	// Inserting a bullet between ordered items splits the run: both
	// sides restart at 1.
	const split = ['1. a', '2. b', '3. c', '4. d', '', '- task'];
	const sb = buildDragBlocks(split);
	assert.deepEqual(moveBlockTo(split, sb[sb.length - 1], sb[1], 'after'), [
		'1. a', '2. b', '- task', '1. c', '2. d',
	]);
	// A paragraph dropped between ordered items does the same.
	const para = ['1. a', '2. b', '3. c', '4. d', '', 'para'];
	const pb = buildDragBlocks(para);
	assert.deepEqual(moveBlockTo(para, pb[pb.length - 1], pb[1], 'after'), [
		'1. a', '2. b', '', 'para', '', '1. c', '2. d',
	]);
	// Unordered item leaving the middle of an ordered list joins the
	// ordered neighbours into one renumbered run.
	const join = ['5. a', '- task', '6. b'];
	const jb = buildDragBlocks(join);
	assert.deepEqual(moveBlockTo(join, jb[1], jb[2], 'after'), [
		'1. a', '2. b', '- task',
	]);
});

test('moveBlockTo: loose lists keep their blank separators', () => {
	// Dropping an item back into its current slot is a byte-for-byte no-op.
	const loose = ['- a', '', '- b', '', '- c'];
	const lb = buildDragBlocks(loose);
	assert.deepEqual(moveBlockTo(loose, lb[1], lb[0], 'after'), loose);
	assert.deepEqual(moveBlockTo(loose, lb[1], lb[1], 'before'), loose);
	// Reordering a loose list keeps a blank line between every pair.
	assert.deepEqual(moveBlockTo(loose, lb[0], lb[2], 'after'), [
		'- b', '', '- c', '', '- a',
	]);
	assert.deepEqual(moveBlockTo(loose, lb[1], lb[2], 'after'), [
		'- a', '', '- c', '', '- b',
	]);
	// The surrounding paragraphs keep their single blank line.
	const framed = ['Intro', '', '- a', '', '- b', '', 'Outro'];
	const fb = buildDragBlocks(framed);
	assert.deepEqual(moveBlockTo(framed, fb[1], fb[2], 'after'), [
		'Intro', '', '- b', '', '- a', '', 'Outro',
	]);
});

test('moveBlockStep: every block type moves as one unit', () => {
	const cases = [
		[['# Head', '', 'Para', ''], 0, 1, ['Para', '', '# Head', '']],
		[['Para', '', '> q1', '> q2', ''], 0, 1, ['> q1', '> q2', '', 'Para', '']],
		[['Para', '', '> q1', '> q2', ''], 3, -1, ['> q1', '> q2', '', 'Para', '']],
		[['Para', '', '> [!note] C', '> body', ''], 0, 1,
			['> [!note] C', '> body', '', 'Para', '']],
		[['Para', '', '> [!note] C', '> body', ''], 3, -1,
			['> [!note] C', '> body', '', 'Para', '']],
		[['Para', '', '```js', 'x', '```', ''], 0, 1,
			['```js', 'x', '```', '', 'Para', '']],
		[['Para', '', '| a | b |', '| - | - |', '| 1 | 2 |', ''], 0, 1,
			['| a | b |', '| - | - |', '| 1 | 2 |', '', 'Para', '']],
		[['Para', '', '| a | b |', '| - | - |', '| 1 | 2 |', ''], 4, -1,
			['| a | b |', '| - | - |', '| 1 | 2 |', '', 'Para', '']],
		[['Para', '', '$$', 'x^2', '$$', ''], 0, 1,
			['$$', 'x^2', '$$', '', 'Para', '']],
		[['Para', '', '![[pic.png]]', ''], 0, 1,
			['![[pic.png]]', '', 'Para', '']],
		[['Para', '', '![[Style Lab/01 Typography]]', ''], 0, 1,
			['![[Style Lab/01 Typography]]', '', 'Para', '']],
		[['- a', '- b', ''], 0, 1, ['- b', '- a', '']],
		[['- [ ] a', '- [ ] b', ''], 0, 1, ['- [ ] b', '- [ ] a', '']],
		[['1. a', '2. b', ''], 0, 1, ['1. b', '2. a', '']],
	];
	for (const [lines, lineIndex, dir, expected] of cases) {
		assert.deepEqual(moveBlockStep(lines, lineIndex, dir), expected,
			`move ${dir} at line ${lineIndex} of ${JSON.stringify(lines)}`);
	}
	assert.equal(moveBlockStep(['# Head', '', 'Para', ''], 0, -1), null);
	assert.equal(moveBlockStep(['# Head', '', 'Para', ''], 2, 1), null);
});

test('minimalTextEdit: applying the edit always yields the new text', () => {
	const apply = (oldText, newText) => {
		const edit = minimalTextEdit(oldText, newText);
		if (!edit) return oldText;
		return oldText.slice(0, edit.from) + edit.insert
			+ oldText.slice(edit.to);
	};
	assert.equal(minimalTextEdit('same', 'same'), null);
	// Menu move that inserts a blank line: new text is one line longer.
	// Index-aligning old/new lines truncated the tail here (P0).
	for (const [lines, lineIndex, dir] of [
		[['para line', '# Head', 'para2'], 1, 1],
		[['Para', '- a', '- b'], 0, 1],
		[['# Head', 'Para', '> quote'], 0, 1],
		[['Para', '| a | b |', '| - | - |', '| 1 | 2 |'], 0, 1],
		[['Para', '---', 'Tail'], 0, 1],
		[['- a', '- b', 'Para'], 2, -1],
	]) {
		const moved = moveBlockStep(lines, lineIndex, dir);
		assert.ok(moved, `move ${dir} at ${lineIndex}`);
		assert.equal(
			apply(lines.join('\n'), moved.join('\n')), moved.join('\n'),
			`edit for ${JSON.stringify(lines)}`,
		);
	}
	// Line count shrinking, pure insert/delete, surrogate pairs.
	assert.equal(apply('a\n\nb', 'a\nb'), 'a\nb');
	assert.equal(apply('abc', 'aXbc'), 'aXbc');
	assert.equal(apply('aXbc', 'abc'), 'abc');
	assert.equal(apply('🚀 launch', '🚀🚀 launch'), '🚀🚀 launch');
	assert.equal(apply('x🚀y', 'x🚀🚀y'), 'x🚀🚀y');
	assert.equal(apply('', 'new'), 'new');
	assert.equal(apply('old', ''), '');
});

test('setext headings are one block, not paragraph plus divider', () => {
	for (const underline of ['---', '===']) {
		const lines = ['Title', underline, '', 'Para', ''];
		assert.deepEqual(blockRange(lines, 0), [0, 1]);
		assert.deepEqual(blockRange(lines, 1), [0, 1]);
		assert.deepEqual(
			buildDragBlocks(lines).map((b) => [b.start, b.end]),
			[[0, 1], [3, 3]],
		);
		assert.deepEqual(moveBlockStep(lines, 0, 1),
			['Para', '', 'Title', underline, '']);
		assert.equal(headingAnchorText(['Title', underline]), 'Title');
		assert.equal(blockIdOnOwnLine(['Title', underline]), true);
	}
	// A divider after a blank line stays a divider.
	assert.deepEqual(blockRange(['Para', '', '---', '', 'Tail'], 2), [2, 2]);
	// Indented code plus a divider is code plus divider, not a heading.
	assert.deepEqual(blockRange(['    code', '---', '', 'Para'], 0), [0, 0]);
	assert.deepEqual(blockRange(['    code', '---', '', 'Para'], 1), [1, 1]);
	assert.deepEqual(
		buildDragBlocks(['    code', '---', '', 'Para'])
			.map((b) => [b.start, b.end]),
		[[0, 0], [1, 1], [3, 3]],
	);
	assert.deepEqual(
		buildDragBlocks(['Para', '', '---', '', 'Tail'])
			.map((b) => [b.start, b.end]),
		[[0, 0], [2, 2], [4, 4]],
	);
});

test('heading anchor falls back when sanitised text is empty', () => {
	assert.equal(headingAnchorText(['# Hello, World!']), 'Hello World');
	assert.equal(headingAnchorText(['# !!!']), null);
	assert.equal(headingAnchorText(['# ']), null);
	assert.equal(headingAnchorText(['!!!', '---']), null);
	assert.equal(headingAnchorText(['Just a paragraph']), null);
	assert.equal(headingAnchorText(['Para', 'more para']), null);
});

test('block id goes on its own line for tables without a leading pipe', () => {
	assert.equal(blockIdOnOwnLine(
		['a | b', '--- | ---', '1 | 2']), true);
	assert.equal(blockIdOnOwnLine(['a | b', '-|-', '1 | 2']), true);
	assert.equal(blockIdOnOwnLine(['a | b', '-- | --', '1 | 2']), true);
	assert.equal(blockIdOnOwnLine(
		['| a | b |', '| --- | --- |', '| 1 | 2 |']), true);
	assert.equal(blockIdOnOwnLine(['a | b', 'not a delimiter']), false);
	assert.equal(blockIdOnOwnLine(['Plain paragraph']), false);
	assert.equal(blockIdOnOwnLine(['- list item']), false);
	assert.equal(blockIdOnOwnLine(['> quote']), true);
});

test('standalone block ids travel with their block and strip on copy', () => {
	const lines = ['> [!note] C', '> body', '', '^abc123', '', 'Tail', ''];
	const blocks = buildDragBlocks(lines);
	assert.deepEqual(blocks.map((b) => [b.start, b.end]), [[0, 3], [5, 5]]);
	assert.deepEqual(moveBlockTo(lines, blocks[0], blocks[1], 'after'), [
		'Tail', '', '> [!note] C', '> body', '', '^abc123', '',
	]);
	assert.deepEqual(
		buildDragBlocks(['| a | b |', '| - | - |', '| 1 | 2 |', '', '^tbl001', '']),
		[{
			start: 0, end: 4, indent: 0, indentText: '', isList: false,
			parent: null, children: [],
		}],
	);
	assert.equal(stripBlockId('Para ^abc123'), 'Para');
	assert.equal(stripBlockId('> q\n> b\n\n^abc123'), '> q\n> b');
	assert.equal(stripBlockId('Para'), 'Para');
	assert.equal(stripBlockId('- item ^id-1'), '- item');
});

test('drag parsing: single-line math, rules, lazy lines, indented code', () => {
	// single-line $$x^2$$ is not an unclosed fence
	const mathList = ['- a', '  $$x^2$$', '- b', '', 'tail'];
	assert.deepEqual(
		buildDragBlocks(mathList).map((b) => [b.start, b.end, b.isList]),
		[[0, 1, true], [2, 2, true], [4, 4, false]],
	);
	const mathTop = ['intro', '', '$$x^2$$', '', 'tail'];
	assert.deepEqual(
		buildDragBlocks(mathTop).map((b) => [b.start, b.end, b.isList]),
		[[0, 0, false], [2, 2, false], [4, 4, false]],
	);
	// thematic break is not a list item and does not swallow the next line
	assert.deepEqual(
		buildDragBlocks(['* * *', 'next']).map((b) => [b.start, b.end, b.isList]),
		[[0, 0, false], [1, 1, false]],
	);
	// nested list survives a lazy continuation line at its parent level
	const lazy = buildDragBlocks(['- a', '  - a1', 'lazy line', '  - a2']);
	assert.equal(lazy[0].end, 3);
	assert.deepEqual(lazy[0].children, [1, 2]);
	assert.equal(lazy[2].parent, 0);
	// lazy continuation lines belong to a blockquote block
	assert.deepEqual(
		buildDragBlocks(['> a', '> b', 'lazy', 'text']).map((b) => [b.start, b.end]),
		[[0, 3]],
	);
	// indented code block keeps its 4-space indent when moved
	const code = ['para', '', '    code1', '    code2', '', 'end'];
	const cb = buildDragBlocks(code);
	assert.deepEqual(moveBlockTo(code, cb[1], cb[0], 'before'), [
		'    code1', '    code2', '', 'para', '', 'end',
	]);
});

test('moveBlockTo: only touched ordered lists renumber; tabs and self stay intact', () => {
	// moving a paragraph leaves unrelated ordered lists (including custom starts) alone
	const mixed = ['1. a', '2. b', '', 'para one', '', 'para two', '', '1. x', '2. y'];
	const mb = buildDragBlocks(mixed);
	const p1 = mb.findIndex((b) => b.start === 3);
	const p2 = mb.findIndex((b) => b.start === 5);
	assert.deepEqual(moveBlockTo(mixed, mb[p2], mb[p1], 'before'), [
		'1. a', '2. b', '', 'para two', '', 'para one', '', '1. x', '2. y',
	]);
	const custom = ['para one', '', 'para two', '', '3. third', '4. fourth'];
	const cb = buildDragBlocks(custom);
	assert.deepEqual(moveBlockTo(custom, cb[1], cb[0], 'before'), [
		'para two', '', 'para one', '', '3. third', '4. fourth',
	]);
	// swapping inside one ordered list does not touch a second list
	const two = ['## A', '', '1. a', '2. b', '', '## B', '', '1. x', '2. y'];
	const tb = buildDragBlocks(two);
	const one = tb.findIndex((b) => b.start === 2);
	const second = tb.findIndex((b) => b.start === 3);
	assert.deepEqual(moveBlockTo(two, tb[second], tb[one], 'before'), [
		'## A', '', '1. b', '2. a', '', '## B', '', '1. x', '2. y',
	]);
	// tab-indented subtree keeps its tabs after moving
	const tabs = ['- a', '\t- a1', '\t\t- a2', '- b'];
	const tb2 = buildDragBlocks(tabs);
	const rootA = tb2.findIndex((b) => b.start === 0);
	const rootB = tb2.findIndex((b) => b.start === 3);
	assert.deepEqual(moveBlockTo(tabs, tb2[rootA], tb2[rootB], 'after', '\t'), [
		'- b', '- a', '\t- a1', '\t\t- a2',
	]);
	// dropping a block on itself is a true no-op
	assert.deepEqual(moveBlockTo(tabs, tb2[rootA], tb2[rootA], 'before', '\t'), tabs);
	assert.deepEqual(moveBlockTo(tabs, tb2[rootA], tb2[rootA], 'after', '\t'), tabs);
});

test('compareVersions orders dotted numeric versions', () => {
	assert.equal(compareVersions('0.5.30', '0.6.0'), -1);
	assert.equal(compareVersions('0.6.0', '0.5.30'), 1);
	assert.equal(compareVersions('0.6.0', '0.6.0'), 0);
	assert.equal(compareVersions('0.6', '0.6.0'), 0);
	assert.equal(compareVersions('1.0.0', '0.9.9'), 1);
	assert.equal(compareVersions('0.6.1', '0.6.0'), 1);
});

test('audit regressions: literal code, setext, nested numbering', () => {
	// Code -> code keeps language tag and literal content.
	assert.deepEqual(
		convertBlockLines(['```python', '# comment', '- not a list', '```'], 'code'),
		['```python', '# comment', '- not a list', '```']);
	// Code -> text keeps markers as text.
	assert.deepEqual(
		convertBlockLines(['```python', '# comment', '- not a list', '```'], 'text'),
		['# comment', '- not a list']);
	assert.deepEqual(
		convertBlockLines(['```', '# comment', '```'], 'todo'),
		['- [ ] # comment']);
	// Inline math paragraph is not display math.
	assert.deepEqual(convertBlockLines(['$$x$$ and words'], 'text'),
		['$$x$$ and words']);
	// Setext underline is a marker, not a second todo.
	assert.deepEqual(convertBlockLines(['Title', '==='], 'todo'),
		['- [ ] Title']);
	// Nested ordered numbering restarts per level.
	assert.deepEqual(
		convertBlockLines(['- a', '  - b', '  - c', '- d'], 'ordered'),
		['1. a', '  1. b', '  2. c', '2. d']);
	// Quote list structure survives into a callout.
	assert.deepEqual(convertToCallout(['> - a', '> - b'], 'note'),
		['> [!note]', '> - a', '> - b']);
});

test('audit regressions: colour never breaks constructs or block ids', () => {
	const table = ['| a | b |', '| --- | --- |', '| 1 | 2 |'];
	assert.deepEqual(applyBlockColor(table, 'text', 'red'), table);
	assert.equal(blockColorable(table), false);
	assert.equal(blockColorable(['![[image.png]]']), false);
	assert.equal(blockColorable(['<div>html</div>']), false);
	assert.equal(blockColorable(['plain paragraph']), true);
	// Block id stays outside the span and clearing restores exactly.
	const withId = applyBlockColor(['hello ^abc123'], 'text', 'red');
	assert.deepEqual(withId,
		['<span class="notia-tc-red">hello</span> ^abc123']);
	assert.deepEqual(applyBlockColor(withId, 'text', null),
		['hello ^abc123']);
});

test('headings go to level 6; divider inserts below, never replaces', () => {
	assert.deepEqual(convertBlockLines(['a'], 'h4'), ['#### a']);
	assert.deepEqual(convertBlockLines(['a'], 'h6'), ['###### a']);
	assert.deepEqual(convertBlockLines(['###### a'], 'h2'), ['## a']);
	assert.equal(blockKindOf(['##### a']), 'h5');
	// Divider below: block untouched, separators only where needed.
	assert.deepEqual(
		insertDividerBelow(['para', '', 'next'], 0),
		['para', '', '---', '', 'next']);
	assert.deepEqual(
		insertDividerBelow(['para', 'next'], 0),
		['para', '', '---', '', 'next']);
	assert.deepEqual(
		insertDividerBelow(['para'], 0),
		['para', '', '---', '']);
	assert.deepEqual(
		insertDividerBelow(['a', 'b', '', 'next'], 1),
		['a', 'b', '', '---', '', 'next']);
});

test('pill colour overrides are property-scoped and sanitized', async () => {
	const { pillColorKey, resolvePillColor, sanitizePillColors } =
		await import('../src/logic.ts');
	const map = { [pillColorKey('Status', 'Done')]: 'red' };
	assert.equal(resolvePillColor(map, 'status', ' done '), 'red');
	assert.equal(resolvePillColor(map, 'priority', 'Done'), 'green');
	assert.equal(resolvePillColor({}, 'status', 'Done'), 'green');
	assert.deepEqual(
		sanitizePillColors({ a: 'red', b: 'nope', c: 3 }), { a: 'red' });
	assert.deepEqual(sanitizePillColors(null), {});
});
