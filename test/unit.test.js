import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { toVerdict } from '../src/rubric.js';
import { explainError, isOpenRouterKey, serviceOptions } from '../src/claude.js';
import { DEFAULTS } from '../src/settings.js';
import { bestImageUrl, fitWithin, isPrivatePage, looksDrawn } from '../src/images.js';

const finding = (over) => ({ check: 'truncated_axis', evidence: 'e', effect: 'f', disclosed: false, severity: 'major', confidence: 'high', ...over });
const level = (...findings) => toVerdict({ readable: true, axes: '', fair_reading: '', findings }).level;

test('verdict levels', () => {
  assert.equal(level(), 'ok');
  assert.equal(level(finding()), 'misleading');
  assert.equal(level(finding({ disclosed: true })), 'caution', 'an openly stated choice is not red');
  assert.equal(level(finding({ confidence: 'low' })), 'ok', 'guesses are dropped');
  assert.equal(level(finding({ check: 'missing_source' })), 'caution', 'missing context is never red');
  const minor = finding({ check: 'missing_source', severity: 'minor' });
  assert.equal(level(minor), 'ok');
  assert.equal(level(minor, minor, minor), 'caution');
  assert.equal(level(finding({ check: 'made_up' })), 'ok');
});

test('the badge names the most serious problem', () => {
  const verdict = toVerdict({ readable: true, fair_reading: '', findings: [finding({ check: 'missing_source' }), finding()] });
  assert.equal(verdict.label, 'Cut-off axis');
});

test('unreadable and malformed replies never become a tick', () => {
  assert.equal(toVerdict({ readable: false, findings: [] }).level, 'unreadable');
  assert.throws(() => toVerdict({}));
});

test('each kind of key gets the request its service accepts', () => {
  assert.ok(isOpenRouterKey('sk-or-v1-abc'));
  assert.ok(!isOpenRouterKey('sk-ant-abc'));
  const claude = serviceOptions('sk-ant-abc', DEFAULTS.model, { review: true });
  assert.equal(claude.model, 'claude-sonnet-5-6');
  assert.equal(claude.fallbacks, 'default');
  assert.equal(claude.provider, undefined);
  for (const model of ['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6']) {
    const router = serviceOptions('sk-or-v1-abc', model, { review: true });
    assert.match(router.model, /^anthropic\/claude-[a-z]+-\d\.\d$/);
    assert.equal(router.provider.data_collection, 'deny');
    assert.equal(router.fallbacks, undefined, 'OpenRouter rejects this option');
  }
});

test('running out of credit is explained', () => {
  assert.match(explainError(Anthropic.APIError.generate(402, { error: { message: 'x' } }, 'x', new Headers())), /out of credit/);
});

test('image addresses', () => {
  assert.equal(bestImageUrl('https://pbs.twimg.com/media/A?format=jpg&name=small'), 'https://pbs.twimg.com/media/A?format=jpg&name=large');
  assert.equal(bestImageUrl('https://pbs.twimg.com/profile_images/1/a.jpg'), null);
  assert.equal(bestImageUrl('https://a.com/logo.svg'), null);
  assert.equal(bestImageUrl('blob:https://a.com/1'), null);
  assert.equal(bestImageUrl(''), null);
});

test('inboxes are off limits', () => {
  assert.ok(isPrivatePage(new URL('https://x.com/messages/1')));
  assert.ok(isPrivatePage(new URL('https://www.linkedin.com/messaging/thread')));
  assert.ok(!isPrivatePage(new URL('https://x.com/home')));
});

test('photo filter and sizing', () => {
  const flat = new Uint8ClampedArray(4000).fill(255);
  const noisy = Uint8ClampedArray.from({ length: 4000 }, (_, i) => (i * 7919) % 251);
  assert.ok(looksDrawn(flat));
  assert.ok(!looksDrawn(noisy));
  assert.deepEqual(fitWithin(3000, 1500, 1500), [1500, 750]);
  assert.deepEqual(fitWithin(100, 50, 1500), [100, 50]);
});
