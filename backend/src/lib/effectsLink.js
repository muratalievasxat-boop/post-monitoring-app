// Привязка эффектов к записям реестра (таблица recommendations).
// Реестр один: центр (section = 'registry') и списки областей (section = 'mio', region).
// Каждая строка recommendation_effects ссылается на запись через recommendation_id.
//   Центр: по номеру П/п. Записи Жамбыла после переноса в Регионы сохраняют П/п,
//   поэтому их эффекты привязываются к записям области, а не к центру.
//   МИО: область по файлу заключения (ТД NN, Шымкент), затем номер в перечне = номер в плане
//   при похожем тексте, затем самый похожий текст среди свободных записей области.
// Связь пересчитывается при загрузке эффектов, при запуске сервера и после изменений записей
// (загрузка свода и планов МИО, перенос, дубли). Записи в архиве (section = 'archived') не связываются.
import { TD_LIST } from './tdList.js';
import { REGIONS } from './mioSchema.js';
import { similarity, pairSimilar } from './mioImport.js';
import { pool } from '../db/pool.js';

// Номер ТД в имени файла заключения → область по списку ТД. Шымкентский файл назван по городу.
const SHYMKENT = 'город Шымкент';
export function regionOfDoc(docName) {
  const s = String(docName || '');
  if (/шымкент/i.test(s)) return SHYMKENT;
  const m = s.match(/ТД\s*0*(\d{1,2})/i);
  if (!m) return null;
  const region = TD_LIST[Number(m[1]) - 1];
  // В TD_LIST «Область Абай», в REGIONS то же написание; проверка на случай расхождения списков.
  return region && REGIONS.includes(region) ? region : null;
}

// Порог похожести текста анализа и текста плана: формулировки в плане ТД короче и правлены.
export const NO_SIMILAR = Number(process.env.EFFECTS_NO_SIMILAR) || 0.35;
export const TEXT_SIMILAR = Number(process.env.EFFECTS_TEXT_SIMILAR) || 0.6;

/**
 * Сопоставление без базы. effRows: строки эффектов (section, seq_no, rec_key, doc_name, list_no, rec_text, nature).
 * recs: записи реестра (id, section, seq_no, region, mio_no, proposal_text), архив сюда не передается.
 * Возвращает links: Map rec_key → { id, section, region, method } и итоги сверки.
 */
export function planEffectLinks(effRows, recs) {
  const WITH = ['заявленный', 'расчетный', 'охват'];
  const byKey = new Map();
  for (const r of effRows) {
    const k = String(r.rec_key);
    const cur = byKey.get(k) ?? { key: k, section: r.section, seq_no: r.seq_no ?? null, doc_name: r.doc_name, list_no: r.list_no, rec_text: r.rec_text, eff: false };
    cur.eff ||= WITH.includes(r.nature);
    if (!cur.rec_text && r.rec_text) cur.rec_text = r.rec_text;
    byKey.set(k, cur);
  }
  const fileRecs = [...byKey.values()];
  const links = new Map();

  // Центр: по П/п; запись центра важнее записи области с тем же номером.
  const bySeq = new Map();
  for (const x of recs) {
    if (x.seq_no == null) continue;
    const cur = bySeq.get(Number(x.seq_no));
    if (!cur || (cur.section !== 'registry' && x.section === 'registry') || (cur.section === x.section && x.id < cur.id)) bySeq.set(Number(x.seq_no), x);
  }
  const center = fileRecs.filter(f => f.section === 'registry');
  const noSeq = [], notFound = [];
  for (const f of center) {
    if (f.seq_no == null) { noSeq.push(f.key); continue; }
    const x = bySeq.get(Number(f.seq_no));
    if (!x) { notFound.push(Number(f.seq_no)); continue; }
    links.set(f.key, { id: x.id, section: x.section, region: x.region ?? null, method: 'seq_no' });
  }

  // МИО: по области, номеру и тексту.
  const mio = fileRecs.filter(f => f.section === 'mio');
  const used = new Set([...links.values()].map(l => l.id));
  const byRegion = new Map();
  const unknownDocs = new Set();
  for (const f of mio) {
    const region = regionOfDoc(f.doc_name);
    if (!region) { unknownDocs.add(f.doc_name || '—'); continue; }
    if (!byRegion.has(region)) byRegion.set(region, []);
    byRegion.get(region).push(f);
  }
  const mioStats = [];
  for (const [region, list] of byRegion) {
    const pool = recs.filter(x => x.section === 'mio' && x.region === region && !used.has(x.id));
    const byNo = new Map();
    for (const x of pool) if (x.mio_no != null && !byNo.has(Number(x.mio_no))) byNo.set(Number(x.mio_no), x);
    let byNoN = 0, byTextN = 0;
    const rest = [];
    for (const f of list) {
      const no = Number(String(f.list_no ?? '').replace(/[^\d]/g, '')) || null;
      const x = no != null ? byNo.get(no) : null;
      if (x && !used.has(x.id) && similarity(f.rec_text, x.proposal_text) >= NO_SIMILAR) {
        used.add(x.id); byNoN++;
        links.set(f.key, { id: x.id, section: 'mio', region, method: 'mio_no' });
      } else rest.push(f);
    }
    const free = pool.filter(x => !used.has(x.id));
    for (const p of pairSimilar(rest, free, f => f.rec_text, x => x.proposal_text, TEXT_SIMILAR)) {
      used.add(p.right.id); byTextN++;
      links.set(p.left.key, { id: p.right.id, section: 'mio', region, method: 'text' });
    }
    mioStats.push({
      region, file_recs: list.length, linked: byNoN + byTextN, by_no: byNoN, by_text: byTextN,
      not_found: list.length - byNoN - byTextN,
      records: recs.filter(x => x.section === 'mio' && x.region === region).length,
    });
  }
  mioStats.sort((a, b) => REGIONS.indexOf(a.region) - REGIONS.indexOf(b.region));

  // Записи реестра центра, у которых в файле нет строки.
  const linkedIds = new Set([...links.values()].map(l => l.id));
  const registry = recs.filter(x => x.section === 'registry');
  const without = registry.filter(x => !linkedIds.has(x.id));
  const linkedRegistry = center.filter(f => links.get(f.key)?.section === 'registry');
  const linkedRegions = center.filter(f => links.get(f.key)?.section === 'mio');
  const sumMio = k => mioStats.reduce((a, s) => a + s[k], 0);

  return {
    links,
    stats: {
      center: {
        file_recs: center.length,
        registry_total: registry.length,
        linked: linkedRegistry.length,
        linked_with_effect: linkedRegistry.filter(f => f.eff).length,
        to_regions: linkedRegions.length,
        to_regions_with_effect: linkedRegions.filter(f => f.eff).length,
        no_seq: noSeq.length,
        not_found: notFound.sort((a, b) => a - b),
        without_line: without.map(x => x.seq_no ?? `id ${x.id}`).sort((a, b) => Number(a) - Number(b)),
      },
      mio: {
        file_recs: mio.length,
        regions_total: recs.filter(x => x.section === 'mio').length,
        linked: sumMio('linked'), by_no: sumMio('by_no'), by_text: sumMio('by_text'), not_found: sumMio('not_found'),
        linked_with_effect: mio.filter(f => f.eff && links.has(f.key)).length,
        unknown_docs: [...unknownDocs],
        by_region: mioStats,
      },
    },
  };
}

export async function effectsTablePresent(db) {
  const { rows } = await db.query(`SELECT to_regclass('public.recommendation_effects') IS NOT NULL AS ok`);
  return rows[0].ok;
}

async function ensureLinkColumns(db) {
  await db.query(`ALTER TABLE recommendation_effects ADD COLUMN IF NOT EXISTS recommendation_id integer`);
  await db.query(`ALTER TABLE recommendation_effects ADD COLUMN IF NOT EXISTS link_method text`);
  await db.query(`CREATE INDEX IF NOT EXISTS recommendation_effects_rec_idx ON recommendation_effects (recommendation_id)`);
}

export async function loadLinkRecords(db) {
  const { rows } = await db.query(`
    SELECT id, section, seq_no, region, mio_no, proposal_text FROM recommendations
    WHERE section IN ('registry', 'mio')`);
  return rows;
}

/** Пересчитывает recommendation_id у всех строк эффектов. Возвращает итоги сверки или null, если таблицы нет. */
export async function linkEffects(db) {
  if (!(await effectsTablePresent(db))) return null;
  await ensureLinkColumns(db);
  const { rows: eff } = await db.query(`SELECT section, seq_no, rec_key, doc_name, list_no, rec_text, nature FROM recommendation_effects`);
  const { links, stats } = planEffectLinks(eff, await loadLinkRecords(db));
  const keys = [], ids = [], methods = [];
  for (const [k, l] of links) { keys.push(k); ids.push(l.id); methods.push(l.method); }
  await db.query(`UPDATE recommendation_effects SET recommendation_id = NULL, link_method = NULL`);
  if (keys.length) {
    await db.query(`
      UPDATE recommendation_effects e SET recommendation_id = l.id, link_method = l.method
      FROM unnest($1::text[], $2::int[], $3::text[]) AS l(rec_key, id, method)
      WHERE e.rec_key = l.rec_key`, [keys, ids, methods]);
  }
  return stats;
}

/** Пересвязка после изменения записей; ошибка не мешает основной операции. */
export async function relinkEffectsQuiet(db, reason = '') {
  try {
    const s = await linkEffects(db);
    if (s) console.log(`[effects] связи пересчитаны${reason ? ` (${reason})` : ''}: центр ${s.center.linked}, регионы ${s.center.to_regions + s.mio.linked}`);
  } catch (e) {
    console.error('[effects] пересчет связей не выполнен:', e.message);
  }
}

/** Middleware: после успешного изменяющего запроса (не dry_run) пересчитать связи эффектов. */
export function relinkAfterChange(req, res, next) {
  if (req.method !== 'GET' && req.query.dry_run !== '1' && req.body?.dry_run !== true) {
    res.on('finish', () => {
      if (res.statusCode < 300) relinkEffectsQuiet(pool, `${req.method} ${req.baseUrl}${req.path}`);
    });
  }
  next();
}

/** Сверка загруженных эффектов с реестром без записи в базу. */
export async function reconcileCurrent(db) {
  if (!(await effectsTablePresent(db))) return null;
  const { rows: eff } = await db.query(`SELECT section, seq_no, rec_key, doc_name, list_no, rec_text, nature FROM recommendation_effects`);
  return planEffectLinks(eff, await loadLinkRecords(db)).stats;
}
