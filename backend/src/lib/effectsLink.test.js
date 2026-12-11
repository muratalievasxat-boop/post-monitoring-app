import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planEffectLinks, regionOfDoc } from './effectsLink.js';

test('область по имени файла заключения', () => {
  assert.equal(regionOfDoc('ТД 01.docx'), 'город Астана');
  assert.equal(regionOfDoc('ТД 05.docx'), 'Алматинская область');
  assert.equal(regionOfDoc('ТД 20.docx'), 'Область Ұлытау');
  assert.equal(regionOfDoc('Шымкент ЗАКЛЮЧЕНИЕ 160924.docx'), 'город Шымкент');
  assert.equal(regionOfDoc('Заключение МНЭ.pdf'), null);
});

const recs = [
  { id: 1, section: 'registry', seq_no: 10, region: null, mio_no: null, proposal_text: 'a' },
  { id: 2, section: 'registry', seq_no: 11, region: null, mio_no: null, proposal_text: 'b' },
  { id: 3, section: 'registry', seq_no: 12, region: null, mio_no: null, proposal_text: 'c' },
  // Жамбыл: перенесен в области, П/п сохранился.
  { id: 4, section: 'mio', seq_no: 1200, region: 'Жамбылская область', mio_no: null, proposal_text: 'жамбыл' },
  // Астана (ТД 01): номер плана совпадает с перечнем у одной записи, у другой только текст.
  { id: 5, section: 'mio', seq_no: null, region: 'город Астана', mio_no: 1, proposal_text: 'Объединить отдел социальной защиты и отдел занятости акимата' },
  { id: 6, section: 'mio', seq_no: null, region: 'город Астана', mio_no: 7, proposal_text: 'Передать функции выдачи справок о составе семьи в ЦОН без участия акимата' },
  { id: 7, section: 'mio', seq_no: null, region: 'город Астана', mio_no: 3, proposal_text: 'Совсем другая рекомендация про дороги' },
];
const eff = [
  { section: 'registry', seq_no: 10, rec_key: '10', nature: 'заявленный' },
  { section: 'registry', seq_no: 10, rec_key: '10', nature: 'охват' },
  { section: 'registry', seq_no: 11, rec_key: '11', nature: 'нет' },
  { section: 'registry', seq_no: 1200, rec_key: '1200', nature: 'расчетный' },
  { section: 'registry', seq_no: 9999, rec_key: '9999', nature: 'заявленный' },
  { section: 'registry', seq_no: null, rec_key: '100001', nature: 'нет' },
  { section: 'mio', rec_key: '113001', doc_name: 'ТД 01.docx', list_no: '1', nature: 'заявленный',
    rec_text: 'Рассмотреть возможность объединить отдел социальной защиты и отдел занятости акимата города' },
  { section: 'mio', rec_key: '113002', doc_name: 'ТД 01.docx', list_no: '2', nature: 'заявленный',
    rec_text: 'Передать функции выдачи справок о составе семьи в ЦОН без участия акимата' },
  { section: 'mio', rec_key: '113003', doc_name: 'ТД 01.docx', list_no: '3', nature: 'заявленный',
    rec_text: 'Сократить сроки рассмотрения заявлений на земельные участки' },
];

test('центр по П/п, Жамбыл к записи области, МИО по номеру и тексту', () => {
  const { links, stats } = planEffectLinks(eff, recs);
  assert.deepEqual(links.get('10'), { id: 1, section: 'registry', region: null, method: 'seq_no' });
  assert.equal(links.get('1200').id, 4);
  assert.equal(links.get('1200').section, 'mio');
  assert.equal(links.has('9999'), false);
  assert.equal(links.get('113001').id, 5);
  assert.equal(links.get('113001').method, 'mio_no');
  // № 2 в плане нет, совпал текст записи № 7.
  assert.equal(links.get('113002').id, 6);
  assert.equal(links.get('113002').method, 'text');
  // № 3 есть в плане, но текст другой: не привязывается.
  assert.equal(links.has('113003'), false);

  assert.equal(stats.center.registry_total, 3);
  assert.equal(stats.center.linked, 2);
  assert.equal(stats.center.linked_with_effect, 1);
  assert.equal(stats.center.to_regions, 1);
  assert.deepEqual(stats.center.not_found, [9999]);
  assert.equal(stats.center.no_seq, 1);
  assert.deepEqual(stats.center.without_line, [12]);
  // Сходимость: записи центра = привязанные + без строки в файле.
  assert.equal(stats.center.linked + stats.center.without_line.length, stats.center.registry_total);
  assert.equal(stats.mio.file_recs, 3);
  assert.equal(stats.mio.linked, 2);
  assert.equal(stats.mio.not_found, 1);
  assert.equal(stats.mio.by_region[0].region, 'город Астана');
});

test('одна запись не получает две рекомендации файла', () => {
  const twice = [
    { section: 'mio', rec_key: '113001', doc_name: 'ТД 01.docx', list_no: '1', nature: 'заявленный', rec_text: recs[4].proposal_text },
    { section: 'mio', rec_key: '113009', doc_name: 'ТД 01.docx', list_no: '9', nature: 'заявленный', rec_text: recs[4].proposal_text },
  ];
  const { links } = planEffectLinks(twice, recs);
  assert.equal(links.get('113001').id, 5);
  assert.equal(links.has('113009'), false);
});
