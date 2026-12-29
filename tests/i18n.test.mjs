import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveLanguage, translate, SUPPORTED_LANGUAGES, TRANSLATION_KEYS } from '../src/i18n.ts';

test('resolveLanguage maps app codes, falls back to English', () => {
	assert.equal(resolveLanguage('en'), 'en');
	assert.equal(resolveLanguage('zh'), 'zh');
	assert.equal(resolveLanguage('zh-TW'), 'zh-TW');
	assert.equal(resolveLanguage('zh-HK'), 'zh-TW');
	assert.equal(resolveLanguage('ja'), 'ja');
	assert.equal(resolveLanguage('pt-BR'), 'pt');
	assert.equal(resolveLanguage('xx'), 'en');
	assert.equal(resolveLanguage(undefined), 'en');
	assert.equal(resolveLanguage(null), 'en');
});

test('every language has every key, non-empty, placeholders intact', () => {
	const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
	for (const key of TRANSLATION_KEYS) {
		const expected = placeholders(translate('en', key));
		for (const lang of SUPPORTED_LANGUAGES) {
			const text = translate(lang, key);
			assert.ok(text.trim().length > 0, `${lang}:${key} empty`);
			assert.deepEqual(placeholders(text), expected, `${lang}:${key} placeholders`);
		}
	}
});
