import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateStory, statusGroup, storyParams, STORY_COLUMNS, DEMO_STORIES } from './caseStories.js';

const base = { title: 'T', problem: 'P', proposal: 'S', effect_value: '10', effect_label: 'дней' };

test('validateStory: обязательные поля', () => {
  assert.match(validateStory({ ...base, problem: ' ' }).error, /Проблема/);
  assert.equal(validateStory(base).value.title, 'T');
});

test('validateStory: П/п, факты, вид и период', () => {
  assert.ok(validateStory({ ...base, seq_no: 'abc' }).error);
  const v = validateStory({ ...base, seq_no: '1003', effect_kind: 'x', effect_period: 'once',
    facts: [{ value: '1', label: 'a' }, { value: '', label: 'b' }, { value: '2', label: 'c' }, { value: '3', label: 'd' }, { value: '4', label: 'e' }] }).value;
  assert.equal(v.seq_no, 1003);
  assert.equal(v.effect_kind, 'other');
  assert.equal(v.effect_period, 'once');
  assert.equal(v.facts.length, 3);
  assert.equal(storyParams(v).length, STORY_COLUMNS.length);
});

test('statusGroup', () => {
  assert.equal(statusGroup('Исполнено'), 'done');
  assert.equal(statusGroup(' в работе '), 'work');
  assert.equal(statusGroup('Не поддерживается'), 'other');
  assert.equal(statusGroup(null), 'none');
});

test('демо-кейсы проходят проверку', () => {
  for (const s of DEMO_STORIES) assert.ok(validateStory(s).value);
});
