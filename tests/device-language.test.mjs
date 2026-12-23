import test from 'node:test';
import assert from 'node:assert/strict';
import { preferredLanguage } from '../src/i18n/preferred-language.ts';

const resolve = (...tags) => preferredLanguage(['en','fi','ru','es','fr','vi'], 'en', tags);
test('first supported preference including regional variants', () => {
  assert.equal(resolve('de-DE', 'ru-RU', 'en-US'), 'ru');
  assert.equal(resolve('sv-FI','fi-FI','en'), 'fi');
  assert.equal(resolve('ES_MX','fr'), 'es');
  assert.equal(resolve('fr-CA'), 'fr');
  assert.equal(resolve('vi-VN'), 'vi');
});
test('fallback when no supported language is available', () => {
  assert.equal(resolve('de-DE','it-IT'), 'en');
  assert.equal(resolve(), 'en');
});
