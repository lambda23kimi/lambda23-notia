import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	EMOJI_CANDIDATES, buildNoteState, buildOpenAiBody,
	buildSystemOneBody, classifyHttpStatus, endpointFor,
	parseOpenAiResponse, parseSystemOneResponse,
} from '../src/auto-emoji.ts';

test('candidate set fits System One 255-choice limit, unique, bilingual', () => {
	assert.ok(EMOJI_CANDIDATES.length >= 220);
	assert.ok(EMOJI_CANDIDATES.length <= 255);
	assert.equal(new Set(EMOJI_CANDIDATES.map((c) => c.emoji)).size,
		EMOJI_CANDIDATES.length);
	for (const c of EMOJI_CANDIDATES) {
		assert.match(c.desc, /[a-z]/);
		assert.match(c.desc, /[\u4e00-\u9fff]/);
	}
});

test('note state scopes and sensitive properties', () => {
	const note = {
		title: 'Plan',
		frontmatter: { status: 'Doing', api_key: 'x', token: 'y' },
		headings: ['A', 'B'],
		body: '---\nstatus: Doing\n---\n' + 'x'.repeat(9000),
	};
	const titleOnly = buildNoteState(note, 'title');
	assert.equal(titleOnly.title, 'Plan');
	assert.match(titleOnly.properties, /status: Doing/);
	assert.equal(titleOnly.body, undefined);
	const std = buildNoteState(note, 'standard');
	assert.equal(std.body.length, 800);
	assert.match(std.properties, /status: Doing/);
	assert.doesNotMatch(std.properties, /api_key|token/);
	assert.equal(buildNoteState(note, 'full').body.length, 8000);
});

test('endpoints normalise base urls', () => {
	assert.equal(endpointFor('https://api.typesafe.ai', 'systemone'),
		'https://api.typesafe.ai/v1/systemone');
	assert.equal(endpointFor('https://x.ai/v1/', 'systemone'),
		'https://x.ai/v1/systemone');
	assert.equal(endpointFor('https://x.ai/v1/systemone', 'systemone'),
		'https://x.ai/v1/systemone');
	assert.equal(endpointFor('https://api.openai.com/v1', 'openai'),
		'https://api.openai.com/v1/chat/completions');
	assert.equal(endpointFor('ftp://x', 'openai'), null);
	assert.equal(endpointFor('', 'openai'), null);
});

test('request bodies carry candidates and state', () => {
	const so = buildSystemOneBody({ title: 'Trip' }, 'jev-latest');
	assert.equal(so.model, 'jev-latest');
	assert.equal(Object.keys(so.questions.emoji.criteria).length,
		EMOJI_CANDIDATES.length);
	const oa = buildOpenAiBody({ title: 'Trip' }, 'gpt-x');
	assert.match(oa.messages[1].content, /🚀/);
});

test('systemone response parsing ranks probabilities', () => {
	const picks = parseSystemOneResponse({
		answers: { emoji: { choice: '🎯', probabilities: {
			'🚀': 0.2, '🎯': 0.7, '💡': 0.1, '🦖': 0.99 } } },
	});
	assert.deepEqual(picks.map((p) => p.emoji), ['🎯', '🚀', '💡']);
	assert.deepEqual(parseSystemOneResponse(null), []);
	assert.deepEqual(
		parseSystemOneResponse({ emoji: { choice: '📚' } })
			.map((p) => p.emoji), ['📚']);
});

test('openai response parsing keeps order, drops non-candidates', () => {
	const picks = parseOpenAiResponse({
		choices: [{ message: { content: '💡 🦖 🚀 💡 🎯' } }],
	});
	assert.deepEqual(picks.map((p) => p.emoji), ['💡', '🚀', '🎯']);
	assert.deepEqual(parseOpenAiResponse({}), []);
});

test('http status classification', () => {
	assert.equal(classifyHttpStatus(401), 'auth');
	assert.equal(classifyHttpStatus(429), 'rate-limit');
	assert.equal(classifyHttpStatus(500), 'http');
});

test('sensitive filtering: nested, chinese, crlf frontmatter', () => {
	const state = buildNoteState({
		title: 'T',
		frontmatter: {
			nested: { api_key: 'SECRET3', ok: 'yes' },
			list: [{ token: 'SECRET4' }],
			'密码': 'p2', pwd: 'p1', author: 'alex', icon: '🚀',
		},
		body: '---\r\napi_key: SECRET5\r\n---\r\nhello',
	}, 'standard');
	const all = JSON.stringify(state);
	assert.doesNotMatch(all, /SECRET3|SECRET4|SECRET5|p2|p1/);
	assert.match(all, /alex/);
	assert.equal(state.body, 'hello');
});

test('sensitive filtering: camelCase compound names', () => {
	const state = buildNoteState({
		title: 'T',
		frontmatter: {
			myPassword: 'LEAK1', authToken: 'LEAK2',
			clientSecret: 'LEAK3', secretKey: 'LEAK4',
			apiKey: 'LEAK5', APIKey: 'LEAK6',
			accessToken: 'LEAK7', refreshToken: 'LEAK8',
			privateKey: 'LEAK9', sessionId: 'LEAK10',
			bearerToken: 'LEAK11', userCredentials: 'LEAK12',
			mysecret: 'LEAK13', apikey: 'LEAK14',
			author: 'alex', secretary: 'notes', status: 'Doing',
		},
	}, 'title');
	const all = JSON.stringify(state);
	assert.doesNotMatch(all, /LEAK\d+/);
	assert.match(all, /alex/);
	assert.match(all, /secretary: notes/);
	assert.match(all, /status: Doing/);
});

test('sensitive filtering: arbitrarily deep nesting', () => {
	const state = buildNoteState({
		title: 'T',
		frontmatter: {
			config: { a: { b: { api_key: 'DEEP1', ok: 'yes' } } },
			wrapped: [{ inner: [{ myPassword: 'DEEP2', keep: 1 }] }],
			deepList: { list: [{ nested: { authToken: 'DEEP3' } }] },
		},
	}, 'title');
	const all = JSON.stringify(state);
	assert.doesNotMatch(all, /DEEP\d+/);
	assert.match(all, /yes/);
	assert.match(all, /keep/);
});

test('endpoint rejects public http, query and userinfo', () => {
	assert.equal(endpointFor('http://example.com', 'openai'), null);
	assert.equal(endpointFor('http://127.0.0.1:11434', 'openai'),
		'http://127.0.0.1:11434/v1/chat/completions');
	assert.equal(endpointFor('https://h/v1?x=1', 'openai'), null);
	assert.equal(endpointFor('https://user:pass@h', 'openai'), null);
});

test('bare emoji without VS16 still parses', () => {
	assert.deepEqual(
		parseOpenAiResponse({ choices: [{ message: { content: '🗂 ✏ ❤' } }] })
			.map((p) => p.emoji),
		['🗂️', '✏️', '❤️']);
	assert.deepEqual(
		parseSystemOneResponse({ emoji: { choice: '🗂' } })
			.map((p) => p.emoji), ['🗂️']);
});
