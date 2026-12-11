import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateFeedback, validateProcess, FEEDBACK_MAX } from './feedback.js';

test('отзыв: текст обязателен и ограничен', () => {
  assert.ok(validateFeedback({}).error);
  assert.ok(validateFeedback({ text: '  a ' }).error);
  assert.ok(validateFeedback({ text: 'x'.repeat(FEEDBACK_MAX + 1) }).error);
  const ok = validateFeedback({ text: '  Не понятна шкала карты  ', page: 'regions', page_label: 'Регионы', url: '#regions' });
  assert.equal(ok.value.text, 'Не понятна шкала карты');
  assert.equal(ok.value.page, 'regions');
  assert.equal(ok.value.url, '#regions');
  assert.equal(ok.value.record_id, null);
});

test('отзыв: запись и адрес проверяются', () => {
  assert.ok(validateFeedback({ text: 'abc', record_id: 'x' }).error);
  assert.ok(validateFeedback({ text: 'abc', record_id: -1 }).error);
  assert.equal(validateFeedback({ text: 'abc', record_id: '15' }).value.record_id, 15);
  assert.equal(validateFeedback({ text: 'abc', url: 'https://evil.example/' }).value.url, null);
  assert.equal(validateFeedback({ text: 'abc', page_label: 'x'.repeat(500) }).value.page_label.length, 200);
  assert.equal(validateFeedback({ text: 'abc', page: '\u0000\u0007' }).value.page, null);
});

test('отметка «обработано»', () => {
  assert.ok(validateProcess({}).error);
  assert.ok(validateProcess({ processed: 'yes' }).error);
  assert.deepEqual(validateProcess({ processed: true }).value, { processed: true, note: undefined });
  assert.equal(validateProcess({ processed: false, note: ' Учтено в PR ' }).value.note, 'Учтено в PR');
});
