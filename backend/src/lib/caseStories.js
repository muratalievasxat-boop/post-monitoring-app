// Раздел «Кейсы»: наглядные карточки «проблема → предлагаем → результат» (макет C, 11.12).
// Кейс пишется вручную (администратор или аналитик) и привязывается к рекомендации реестра по П/п:
// статус, ведомство и цикл берутся из реестра, поэтому не расходятся с ним.
// Реальные тексты кейсов в коде не хранятся: они вводятся в форме или загружаются файлом JSON.

export const EFFECT_KINDS = ['budget', 'staff', 'visits', 'term', 'docs', 'time', 'other'];
// Период эффекта: в год, разово, на каждое обращение. Разовые и годовые суммы не складываются.
export const EFFECT_PERIODS = ['year', 'once', 'each', 'none'];

export async function ensureCaseStoriesSchema(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS case_stories (
      id            serial PRIMARY KEY,
      seq_no        integer,
      title         text NOT NULL,
      problem       text NOT NULL,
      facts         jsonb NOT NULL DEFAULT '[]'::jsonb,
      proposal      text NOT NULL,
      effect_value  text NOT NULL,
      effect_label  text NOT NULL,
      effect_kind   text NOT NULL DEFAULT 'other',
      effect_period text NOT NULL DEFAULT 'none',
      extra_value   text,
      extra_label   text,
      source        text,
      sort_order    integer NOT NULL DEFAULT 100,
      published     boolean NOT NULL DEFAULT true,
      created_at    timestamptz NOT NULL DEFAULT now(),
      updated_at    timestamptz NOT NULL DEFAULT now(),
      updated_by    integer
    );
    CREATE INDEX IF NOT EXISTS case_stories_seq_idx ON case_stories (seq_no);
  `);
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).trim().slice(0, max));

/** Проверяет и нормализует кейс из формы или файла. Возвращает { value } или { error }. */
export function validateStory(input) {
  if (!input || typeof input !== 'object') return { error: 'Пустой кейс' };
  const s = {
    seq_no: input.seq_no === '' || input.seq_no == null ? null : Number(input.seq_no),
    title: str(input.title, 200),
    problem: str(input.problem, 1500),
    proposal: str(input.proposal, 1500),
    effect_value: str(input.effect_value, 40),
    effect_label: str(input.effect_label, 200),
    effect_kind: EFFECT_KINDS.includes(input.effect_kind) ? input.effect_kind : 'other',
    effect_period: EFFECT_PERIODS.includes(input.effect_period) ? input.effect_period : 'none',
    extra_value: str(input.extra_value, 60) || null,
    extra_label: str(input.extra_label, 200) || null,
    source: str(input.source, 1000) || null,
    sort_order: Number.isFinite(Number(input.sort_order)) ? Math.trunc(Number(input.sort_order)) : 100,
    published: input.published !== false,
    facts: [],
  };
  if (s.seq_no != null && (!Number.isInteger(s.seq_no) || s.seq_no < 1 || s.seq_no > 1_000_000)) return { error: 'П/п должен быть целым числом' };
  if (Array.isArray(input.facts)) {
    s.facts = input.facts
      .map(f => ({ value: str(f?.value, 40), label: str(f?.label, 160) }))
      .filter(f => f.value && f.label)
      .slice(0, 3);
  }
  for (const [k, name] of [['title', 'Название'], ['problem', 'Проблема'], ['proposal', 'Что предлагаем'], ['effect_value', 'Главная цифра'], ['effect_label', 'Подпись к цифре']]) {
    if (!s[k]) return { error: `Не заполнено поле «${name}»` };
  }
  return { value: s };
}

export const STORY_COLUMNS = ['seq_no', 'title', 'problem', 'facts', 'proposal', 'effect_value', 'effect_label', 'effect_kind',
  'effect_period', 'extra_value', 'extra_label', 'source', 'sort_order', 'published'];

/** Значения в порядке STORY_COLUMNS (facts как JSON). */
export function storyParams(s) {
  return STORY_COLUMNS.map(c => (c === 'facts' ? JSON.stringify(s.facts) : s[c]));
}

/** Группа статуса реестра для карточки: исполнено, в работе, прочее. */
export function statusGroup(status) {
  const s = String(status ?? '').trim().toLowerCase();
  if (s === 'исполнено') return 'done';
  if (s === 'в работе') return 'work';
  return s ? 'other' : 'none';
}

// Условные кейсы для демо-копии (DEMO_MODE): реальные тексты в коде не хранятся.
export const DEMO_STORIES = [
  {
    title: 'Справка, за которой нужно идти в офис', problem: 'Условный пример. Справку выдают только на бумаге, за ней приходится идти в офис обслуживания.',
    facts: [{ value: '120 000', label: 'визитов за справкой в год' }, { value: '3 подписи', label: 'и печать на каждой справке' }],
    proposal: 'Выдавать справку в электронном виде на портале и в мобильном приложении.',
    effect_value: 'до 120 тыс.', effect_label: 'визитов в офисы в год не нужны', effect_kind: 'visits', effect_period: 'year',
    extra_value: 'Справка онлайн', extra_label: 'услуга работает на портале', source: 'Условные данные демо-копии.', sort_order: 10,
  },
  {
    title: 'Долгое ожидание ради ответа «не требуется»', problem: 'Условный пример. Заключение ждут больше месяца, хотя в большинстве случаев ответ «не требуется».',
    facts: [{ value: '40 дней', label: 'в среднем ожидание' }, { value: '75%', label: 'ответов «не требуется»' }],
    proposal: 'Убрать лишнее согласование и рассматривать заявление единолично, срок до 10 рабочих дней.',
    effect_value: '30 → 20', effect_label: 'рабочих дней на рассмотрение заявления', effect_kind: 'term', effect_period: 'each',
    extra_value: 'Цель 10 дней', extra_label: 'до нее еще 10 рабочих дней', source: 'Условные данные демо-копии.', sort_order: 20,
  },
  {
    title: 'Штат офисов при падающем потоке', problem: 'Условный пример. Люди все чаще получают услуги онлайн, а штат офисов не меняется.',
    facts: [{ value: '−5%', label: 'обращений в офисы за год' }, { value: '−20%', label: 'выдач документов в офисах' }],
    proposal: 'Поэтапно сократить офисы с учетом цифровых каналов, сохранив прием для тех, кому он нужен.',
    effect_value: '400', effect_label: 'штатных единиц к сокращению', effect_kind: 'staff', effect_period: 'year',
    extra_value: '1,5 млрд ₸ в год', extra_label: 'экономия фонда оплаты труда', source: 'Условные данные демо-копии.', sort_order: 30,
  },
];

/** В демо-копии заполняет пустую таблицу условными кейсами, привязанными к первым рекомендациям «Исполнено» и «В работе». */
export async function seedDemoStories(db) {
  const { rows: [{ n }] } = await db.query('SELECT count(*)::int AS n FROM case_stories');
  if (n > 0) return;
  const { rows } = await db.query(`
    (SELECT seq_no FROM registry_recommendations WHERE seq_no IS NOT NULL AND status_normalized = 'Исполнено' ORDER BY seq_no LIMIT 2)
    UNION ALL
    (SELECT seq_no FROM registry_recommendations WHERE seq_no IS NOT NULL AND status_normalized = 'В работе' ORDER BY seq_no LIMIT 1)`);
  for (let i = 0; i < DEMO_STORIES.length; i++) {
    const { value } = validateStory({ ...DEMO_STORIES[i], seq_no: rows[i]?.seq_no ?? null });
    await db.query(`INSERT INTO case_stories (${STORY_COLUMNS.join(', ')}) VALUES (${STORY_COLUMNS.map((_, k) => `$${k + 1}`).join(', ')})`, storyParams(value));
  }
}
