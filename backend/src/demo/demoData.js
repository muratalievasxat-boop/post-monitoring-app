// Генератор условных данных для демо-копии.
// Все формулировки, организации и люди вымышлены. Названия регионов оставлены
// настоящими: по ним строятся карта и списки территориальных департаментов.
// Генерация детерминирована (seed), поэтому повторный запуск дает тот же набор.

import { REGIONS } from '../lib/mioSchema.js';
import { TD_LIST } from '../lib/tdList.js';

export function makeRng(seed = 20261209) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng = {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    pick: arr => arr[Math.floor(next() * arr.length)],
    chance: p => next() < p,
    weighted(pairs) {
      const total = pairs.reduce((a, [, w]) => a + w, 0);
      let x = next() * total;
      for (const [v, w] of pairs) { x -= w; if (x < 0) return v; }
      return pairs[pairs.length - 1][0];
    },
    sample(arr, n) {
      const copy = [...arr];
      const out = [];
      while (out.length < n && copy.length) out.push(copy.splice(Math.floor(next() * copy.length), 1)[0]);
      return out;
    },
  };
  return rng;
}

// ── Словари ────────────────────────────────────────────────────────────────

export const DEMO_ORGS = [
  ['Условное министерство цифровых сервисов', 9],
  ['Условное министерство строительства и инфраструктуры', 8],
  ['Условное министерство финансового контроля', 7],
  ['Условное министерство социальной поддержки', 7],
  ['Условное министерство образования и науки', 6],
  ['Условное министерство здравоохранения', 6],
  ['Условное министерство экономики регионов', 6],
  ['Условное министерство юстиции и права', 5],
  ['Условное агентство по закупкам', 5],
  ['Условное агентство по делам службы', 4],
  ['Условное агентство статистики', 3],
  ['Условный комитет земельных ресурсов', 4],
  ['Условный комитет лицензирования', 3],
  ['Условный центр обслуживания населения', 3],
  ['Условная палата предпринимателей', 2],
];

const SPHERES = [
  ['Цифровизация', 9], ['Госуслуги', 8], ['Строительство', 6], ['Госзакупки', 6],
  ['Госслужба', 5], ['Предпринимательство', 5], ['Социальная сфера', 4],
  ['Здравоохранение', 3], ['Образование', 3], ['Общая', 2],
];

const DOCS = [
  'справки об отсутствии задолженности', 'копии документа, удостоверяющего личность',
  'технического паспорта объекта', 'акта обследования', 'выписки из условного реестра',
  'сметной документации', 'заключения экспертизы', 'плана мероприятий',
  'кадастровой справки', 'справки с места работы', 'гарантийного письма',
  'нотариально заверенной копии устава', 'протокола общего собрания',
];

const PROCS = [
  'регистрации субъекта малого предпринимательства', 'выдаче разрешения на размещение наружной рекламы',
  'оформлении права на земельный участок', 'приемке объекта в эксплуатацию',
  'назначении социальной выплаты', 'проведении конкурса на закупку услуг',
  'аттестации государственных служащих', 'получении лицензии на образовательную деятельность',
  'постановке на учет нуждающихся в жилье', 'согласовании проектной документации',
  'выдаче справки о составе семьи', 'подключении к инженерным сетям',
  'продлении срока действия разрешения', 'регистрации договора аренды',
  'зачислении ребенка в дошкольную организацию', 'получении субсидии на развитие хозяйства',
];

const SYSTEMS = [
  'условной платформы «Портал-Д»', 'информационной системы «Реестр-Демо»',
  'межведомственного шлюза «Обмен-Т»', 'условной системы «Электронный архив»',
];

const ACTS = [
  'приказе условного министерства', 'правилах оказания условной услуги',
  'типовом регламенте', 'методических рекомендациях', 'условном постановлении',
];

const TOPICS = [
  'кадровому составу', 'исполнению бюджета', 'закупкам малого объема',
  'обращениям граждан', 'внештатным работникам', 'служебным командировкам',
  'использованию служебного транспорта', 'выполнению плана мероприятий',
];

const COMPLETION_FORMS = [
  ['Изменения в НПА', 6], ['Приказ', 5], ['Информационная система', 4],
  ['Методические рекомендации', 3], ['Информация в рабочий орган', 3], ['Постановление', 2],
];

const REGISTRY_TEMPLATES = [
  r => `Исключить требование о представлении ${r.pick(DOCS)} при ${r.pick(PROCS)}.`,
  r => `Перевести процедуру при ${r.pick(PROCS)} в электронный формат с использованием ${r.pick(SYSTEMS)}.`,
  r => { const a = r.int(10, 30); return `Сократить срок рассмотрения заявления при ${r.pick(PROCS)} с ${a} до ${r.int(3, Math.max(4, a - 5))} рабочих дней.`; },
  r => `Отменить дублирующую отчетность по ${r.pick(TOPICS)}, сохранив сведения в ${r.pick(SYSTEMS)}.`,
  r => { const [a, b] = r.sample(DOCS, 2); return `Объединить формы ${a} и ${b} в единый документ.`; },
  r => `Закрепить в ${r.pick(ACTS)} возможность действовать без личного присутствия заявителя при ${r.pick(PROCS)}.`,
  r => `Обеспечить автоматическое получение ${r.pick(DOCS)} из ${r.pick(SYSTEMS)} вместо запроса у заявителя.`,
  r => `Упразднить промежуточное согласование ${r.pick(DOCS)} при ${r.pick(PROCS)}.`,
  r => `Пересмотреть периодичность отчетности по ${r.pick(TOPICS)}: перейти с ежемесячной на ежеквартальную.`,
  r => `Внедрить принцип «одного окна» при ${r.pick(PROCS)}.`,
  r => `Утвердить исчерпывающий перечень документов при ${r.pick(PROCS)} и запретить истребование иных сведений.`,
  r => `Исключить из ${r.pick(ACTS).replace('приказе', 'приказа').replace('правилах', 'правил').replace('типовом регламенте', 'типового регламента').replace('методических рекомендациях', 'методических рекомендаций').replace('условном постановлении', 'условного постановления')} норму, допускающую произвольное толкование при ${r.pick(PROCS)}.`,
  r => `Провести инвентаризацию функций по ${r.pick(TOPICS)} и передать несвойственные функции в конкурентную среду.`,
  r => `Разработать сервис проактивного уведомления граждан при ${r.pick(PROCS)}.`,
];

// Длинные пояснения нужны, чтобы проверить переносы строк и раскрытие карточек.
const TAILS = [
  '',
  '',
  '',
  ' Предусмотреть переходный период и разъяснительную работу с территориальными подразделениями.',
  ' По результатам пилота в двух условных районах распространить практику на все регионы, а сведения о ходе исполнения ежеквартально направлять в рабочий орган.',
];

const POSITIONS = [
  'Поддерживается, ведется подготовка проекта изменений.',
  'Поддерживается частично: требуется согласование с заинтересованными органами.',
  'Исполнено, изменения вступили в силу.',
  'Не поддерживается: норма необходима для контроля качества.',
  'Направлен запрос в рабочий орган, ответ ожидается.',
  'Срок исполнения перенесен в связи с доработкой информационной системы.',
];

const ADGS_POSITIONS = [
  'Рабочий орган предлагает оставить на контроле.',
  'Предлагается снять с контроля как исполненное.',
  'Требуется подтверждающий документ.',
  'Позиция согласована.',
];

// ── Сроки ───────────────────────────────────────────────────────────────────

const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

function makeDue(r, fromYear, toYear) {
  const kind = r.weighted([['date', 6], ['quarter', 3], ['year', 1], ['permanent', 1]]);
  const y = r.int(fromYear, toYear);
  if (kind === 'permanent') {
    return { due_raw: r.pick(['постоянно', 'по мере необходимости']), due_sort_key: null, due_parse_failed: true };
  }
  if (kind === 'year') {
    return { due_raw: `${y} год`, due_sort_key: `${y}-12-31`, due_parse_failed: false };
  }
  if (kind === 'quarter') {
    const q = r.int(1, 4);
    const end = new Date(Date.UTC(y, q * 3, 0));
    return { due_raw: `${['I', 'II', 'III', 'IV'][q - 1]} квартал ${y} года`, due_sort_key: iso(end), due_parse_failed: false };
  }
  const m = r.int(1, 12);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const d = r.chance(0.6) ? last : r.int(1, last);
  return { due_raw: `до ${pad(d)}.${pad(m)}.${y}`, due_sort_key: `${y}-${pad(m)}-${pad(d)}`, due_parse_failed: false };
}

function daysAgo(now, days) {
  return new Date(now.getTime() - days * 86400000);
}

// ── Реестр ──────────────────────────────────────────────────────────────────

const CYCLES = [
  ['IV', 30, 2024, 2025, 0.65],
  ['V', 45, 2024, 2026, 0.55],
  ['VI', 60, 2025, 2026, 0.4],
  ['VII', 95, 2025, 2027, 0.22],
  ['VIII', 70, 2026, 2027, 0.1],
];

export function generateRegistry(r, now = new Date()) {
  const records = [];
  let seq = 1;
  for (const [cycle, count, y1, y2, doneShare] of CYCLES) {
    for (let i = 0; i < count; i++) {
      const sphere = r.weighted(SPHERES);
      // В цикле VII два органа заметно отстают: так на дашборде появляется блок «Требуют внимания».
      const lagging = cycle === 'VII' && r.chance(0.3);
      const org = lagging
        ? r.pick(['Условное министерство экономики регионов', 'Условный комитет земельных ресурсов'])
        : r.weighted(DEMO_ORGS);
      const coCount = r.weighted([[0, 5], [1, 3], [2, 1]]);
      const co = r.sample(DEMO_ORGS.map(o => o[0]).filter(o => o !== org), coCount);
      const due = makeDue(r, y1, y2);
      let status;
      if (lagging) status = r.weighted([['В работе', 18], ['Исполнено', 1]]);
      else status = r.weighted([
        ['Исполнено', doneShare * 100],
        ['В работе', (1 - doneShare) * 75],
        ['Не поддерживается', 6],
        ['Для снятия с контроля', 9],
      ]);
      const group = status === 'Исполнено' ? 'done' : status === 'Для снятия с контроля' ? 'excluded' : 'active';
      const type = r.weighted([['Анализ', 3], ['Мониторинг', 2]]);
      const updatedDays = status === 'Исполнено' && r.chance(0.5) ? r.int(1, 84) : r.int(30, 400);
      records.push({
        seq_no: seq++,
        record_type_raw: type,
        record_type_normalized: type,
        cycle,
        sphere_raw: sphere,
        sphere_normalized: sphere,
        proposal_text: r.pick(REGISTRY_TEMPLATES)(r) + r.pick(TAILS),
        responsible_org: [org, ...co].join(', '),
        interested_orgs: co.length ? co.join('; ') : (r.chance(0.3) ? r.pick(DEMO_ORGS)[0] : ''),
        completion_form: r.weighted(COMPLETION_FORMS),
        ...due,
        status_raw: status,
        status_normalized: status,
        status_group: group,
        position_2024_2025: r.chance(0.6) ? r.pick(POSITIONS) : '',
        position_2026: r.chance(0.5) ? r.pick(POSITIONS) : '',
        adgs_position: r.chance(0.35) ? r.pick(ADGS_POSITIONS) : '',
        case_note: r.chance(0.15) ? 'Условный пример: замечание рабочей группы по итогам выездного мониторинга.' : '',
        status_updated_at: daysAgo(now, updatedDays),
        responsible: { primary: org, co },
        section: 'registry',
        region: null,
        mio_no: null,
      });
    }
  }
  return records;
}

// ── Дебюрократизация МИО ───────────────────────────────────────────────────

const MIO_SPHERES = [
  ['Земельные отношения', 5], ['Строительство', 4], ['Образование', 4], ['Здравоохранение', 3],
  ['Социальная защита', 4], ['ЖКХ', 3], ['Предпринимательство', 4], ['Сельское хозяйство', 3],
  ['Госуслуги', 5], ['Транспорт', 2],
];

const MIO_UNITS = [
  'условное управление земельных отношений', 'условное управление строительства',
  'условное управление образования', 'условное управление здравоохранения',
  'условное управление занятости и социальных программ', 'условное управление энергетики и ЖКХ',
  'условное управление предпринимательства', 'условное управление сельского хозяйства',
  'условный аппарат местного исполнительного органа', 'условное управление пассажирского транспорта',
];

const MIO_TEMPLATES = [
  r => `Отменить запрос ${r.pick(DOCS)} в районных отделах при ${r.pick(PROCS)}.`,
  r => `Сократить число подписей на заявлении при ${r.pick(PROCS)} с ${r.int(4, 7)} до ${r.int(1, 2)}.`,
  r => `Перевести прием заявлений сельских округов при ${r.pick(PROCS)} в ${r.pick(SYSTEMS)}.`,
  r => `Отказаться от еженедельных сводок по ${r.pick(TOPICS)} для сельских округов.`,
  r => `Сократить количество совещаний по ${r.pick(TOPICS)}: проводить не чаще одного раза в месяц.`,
  r => `Исключить выезд комиссии при ${r.pick(PROCS)}, если сведения доступны в ${r.pick(SYSTEMS)}.`,
  r => `Опубликовать на сайте условного органа пошаговую инструкцию для заявителей при ${r.pick(PROCS)}.`,
  r => `Упразднить бумажный журнал регистрации и вести учет по ${r.pick(TOPICS)} в электронном виде.`,
  r => `Передать функцию по ${r.pick(TOPICS)} в центр обслуживания населения.`,
];

const MIO_STATUSES_WEIGHTS = p => [
  ['Исполнено', p * 100],
  ['Исполнено частично', 8],
  ['В работе', (1 - p) * 70],
  ['Не исполнено', (1 - p) * 12],
  ['Не поддерживается', 3],
  ['Снято с контроля', 3],
  ['', 3],
];

export function generateMio(r, now = new Date()) {
  const records = [];
  for (const region of REGIONS) {
    const n = r.int(14, 46);
    const progress = 0.1 + r.next() * 0.75;
    for (let i = 1; i <= n; i++) {
      const sphere = r.weighted(MIO_SPHERES);
      const status = r.weighted(MIO_STATUSES_WEIGHTS(progress));
      const due = makeDue(r, 2025, 2027);
      const unit = r.pick(MIO_UNITS);
      records.push({
        seq_no: null,
        record_type_raw: 'МИО',
        record_type_normalized: 'МИО',
        cycle: 'IX',
        sphere_raw: sphere,
        sphere_normalized: sphere,
        proposal_text: r.pick(MIO_TEMPLATES)(r) + (r.chance(0.15) ? r.pick(TAILS) : ''),
        responsible_org: unit.charAt(0).toUpperCase() + unit.slice(1),
        interested_orgs: '',
        completion_form: r.weighted([['Решение МИО', 4], ['Приказ руководителя', 3], ['Информационная система', 2]]),
        ...due,
        status_raw: status,
        status_normalized: status,
        status_group: status === 'Исполнено' ? 'done' : 'active',
        position_2024_2025: '',
        position_2026: r.chance(0.3) ? r.pick(POSITIONS) : '',
        adgs_position: '',
        case_note: '',
        status_updated_at: daysAgo(now, r.int(1, 200)),
        responsible: { primary: unit.charAt(0).toUpperCase() + unit.slice(1), co: [] },
        section: 'mio',
        region,
        mio_no: i,
      });
    }
  }
  return records;
}

// ── Кейсы ТД ────────────────────────────────────────────────────────────────

const CASE_TITLES = [
  'Отказ от бумажных согласований при {p}',
  'Единое окно для {p}',
  'Сокращение сроков при {p}',
  'Автоматическая проверка документов при {p}',
  'Отмена дублирующей отчетности по {t}',
  'Перевод внештатных работников на договор услуг по {t}',
  'Электронная очередь при {p}',
  'Типовой пакет документов при {p}',
];

const EFFECT_TYPES = [
  ['Сокращение сроков', 'дней'], ['Сокращение документов', 'документов'],
  ['Экономия бюджетных средств', 'млн условных единиц'], ['Сокращение трудозатрат', 'человеко-часов в месяц'],
];

export const CASE_STATUSES = [
  ['accepted', 4], ['pending', 3], ['in_review', 2], ['returned', 2], ['rejected', 1], ['draft', 1],
];

export function generateCases(r, now = new Date()) {
  const cases = [];
  TD_LIST.forEach((td, tdIndex) => {
    const n = r.int(0, 7);
    for (let i = 0; i < n; i++) {
      const p = r.pick(PROCS);
      const t = r.pick(TOPICS);
      const title = r.pick(CASE_TITLES).replace('{p}', p).replace('{t}', t);
      const status = r.weighted(CASE_STATUSES);
      const [effType, unit] = r.pick(EFFECT_TYPES);
      const created = daysAgo(now, r.int(3, 330));
      cases.push({
        td_index: tdIndex,
        td_name: td,
        title: title.charAt(0).toUpperCase() + title.slice(1),
        sphere: r.weighted(SPHERES),
        category_index: r.int(0, 7),
        cycle_name: created < daysAgo(now, 300) ? 'Цикл VIII' : 'Цикл IX',
        problem: `Заявитель тратит лишнее время при ${p}.`,
        problem_description: `В условном районе при ${p} требуется ${r.pick(DOCS)}, хотя сведения уже есть в ${r.pick(SYSTEMS)}. В среднем заявитель посещает орган ${r.int(2, 5)} раза.`,
        solution: `Получать сведения из ${r.pick(SYSTEMS)} без участия заявителя и закрепить это в ${r.pick(ACTS)}.`,
        npa_refs: r.chance(0.6) ? `Пункт ${r.int(3, 40)} условных правил № ${r.int(10, 999)}-Д` : null,
        measurable_effect: r.chance(0.8) ? {
          type: effType, value: String(r.int(2, 60)), unit,
          verification: 'Сравнение данных условной системы за квартал до и после внедрения.',
        } : null,
        status,
        analyst_comment: ['returned', 'rejected', 'accepted'].includes(status) ? r.pick([
          'Уточните измеримый эффект и источник данных.',
          'Предложение дублирует ранее принятый кейс.',
          'Хорошо проработано, принято к распространению.',
          'Нужна ссылка на конкретную норму.',
        ]) : null,
        due_date: makeDue(r, 2026, 2027).due_sort_key || '2027-06-30',
        created_at: created,
        comments: r.chance(0.4) ? r.int(1, 3) : 0,
      });
    }
  });
  return cases;
}

export const CASE_COMMENT_TEXTS = [
  'Прошу уточнить, какие районы участвуют в пилоте.',
  'Дополнили расчет эффекта, файл приложен в условной системе.',
  'Согласовано с условным управлением, замечаний нет.',
  'Вернули на доработку: нет ссылки на норму.',
];

export const TD_SUMMARY_TEXTS = [
  'Условный департамент стабильно подает кейсы, половина принята.',
  'Кейсы требуют доработки измеримого эффекта.',
  'Лидер цикла по числу принятых кейсов (условные данные).',
];
