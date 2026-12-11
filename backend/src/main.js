import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { existsSync } from 'fs';
import dashboardRouter from './routes/dashboard.js';
import recommendationsRouter from './routes/recommendations.js';
import adminRegistryRouter from './routes/adminRegistry.js';
import exportRouter from './routes/export.js';
import authRouter from './routes/auth.js';
import casesRouter from './routes/cases.js';
import usersRouter from './routes/users.js';
import mioRouter from './routes/mio.js';
import auditRouter from './routes/audit.js';
import caseStoriesRouter from './routes/caseStories.js';
import feedbackRouter from './routes/feedback.js';
import { ensureFeedbackSchema } from './lib/feedback.js';
import { ensureCaseStoriesSchema, seedDemoStories } from './lib/caseStories.js';
import { ensureAuditSchema, auditMiddleware } from './lib/audit.js';
import { ensureAccountSecuritySchema } from './lib/accountSecurity.js';
import { securityHeaders } from './lib/securityHeaders.js';
import { rateLimit } from './lib/rateLimit.js';
import { ensureMioSchema } from './lib/mioSchema.js';
import { ensureRolesSchema } from './lib/rolesSchema.js';
import { READERS, ROLES } from './lib/permissions.js';
import { relinkEffectsQuiet } from './lib/effectsLink.js';
import { pool } from './db/pool.js';
import { LEAKED_PASSWORDS, generateTempPassword } from './lib/password.js';
import { authMiddleware, requireRole } from './middleware/auth.js';
import { DEMO_MODE, DEMO_READONLY, demoBeforeMigrations, demoAfterMigrations } from './demo/demoMode.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export { TD_LIST } from './lib/tdList.js';

const app = express();
const port = process.env.PORT || 3002;

app.set('trust proxy', 1);
app.disable('x-powered-by');

// CORS: по умолчанию только тот же домен (фронтенд раздается этим же сервером).
const corsOrigins = (process.env.CORS_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
if (corsOrigins.length) app.use(cors({ origin: corsOrigins }));

app.use((_req, res, next) => {
  // Демо-копия закрыта от поисковых систем.
  if (DEMO_MODE) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});
app.use(securityHeaders);
// Общее ограничение частоты запросов к API с одного адреса (защита от перебора
// и перегрузки). Вход и второй фактор ограничены отдельно и строже.
app.use('/api/', rateLimit({ windowMs: 5 * 60 * 1000, max: parseInt(process.env.API_RATE_LIMIT || '1500', 10) || 1500 }));
app.use(express.json({ limit: '1mb' }));
app.use(auditMiddleware);

app.get('/api/health', (_req, res) => {
  res.json(DEMO_MODE ? { ok: true, demo: true, readonly: DEMO_READONLY } : { ok: true });
});

app.get('/api/status-history/recent', authMiddleware, requireRole(...READERS), async (_req, res) => {
  try {
    const result = await pool.query(`
      select id, record_id, old_status, new_status, comment, changed_at, kind, changed_by_name
      from status_history
      where record_id in (select id from registry_recommendations)
      order by changed_at desc
      limit 100
    `);
    res.json(result.rows);
  } catch (e) {
    console.error('status-history/recent error:', e.message);
    res.json([]);
  }
});

app.use('/api/dashboard', dashboardRouter);
app.use('/api/recommendations', recommendationsRouter);
app.use('/api/admin/registry', adminRegistryRouter);
app.use('/api/export', exportRouter);
app.use('/api/auth', authRouter);
app.use('/api/cases', casesRouter);
app.use('/api/users', usersRouter);
app.use('/api/mio', mioRouter);
app.use('/api/audit', auditRouter);
app.use('/api/case-stories', caseStoriesRouter);
app.use('/api/feedback', feedbackRouter);
// Неизвестные адреса API: 404 в JSON, а не страница интерфейса.
app.use('/api/', (_req, res) => res.status(404).json({ error: 'Не найдено' }));

// Serve frontend in production
const frontendDist = join(__dirname, '../../frontend/dist');
if (existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.get('*', (_req, res) => {
    res.sendFile(join(frontendDist, 'index.html'));
  });
}

// Ошибки (в том числе превышение размера файла) не раскрывают внутренние детали.
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'Максимальный размер файла 10MB' });
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Слишком большой запрос' });
  console.error('unhandled error:', err && err.message);
  res.status(500).json({ error: 'Ошибка сервера' });
});

async function createStatusHistoryTable() {
  try {
    const check = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'status_history' AND column_name = 'old_status'
    `);
    if (check.rowCount === 0) {
      await pool.query(`DROP TABLE IF EXISTS status_history`);
      await pool.query(`
        CREATE TABLE status_history (
          id SERIAL PRIMARY KEY,
          record_id INTEGER NOT NULL,
          old_status TEXT,
          new_status TEXT,
          comment TEXT,
          changed_at TIMESTAMPTZ DEFAULT now()
        )
      `);
      console.log('[migration] status_history table created');
    } else {
      console.log('[migration] status_history table ready');
    }
  } catch (e) {
    console.error('[migration] status_history table creation failed:', e.message);
  }
}

async function createTdSummariesTable() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS td_summaries (
        td_name TEXT PRIMARY KEY,
        summary TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ DEFAULT now()
      )
    `);
    console.log('[migration] td_summaries table ready');
  } catch (e) {
    console.error('[migration] td_summaries failed:', e.message);
  }
}

async function createCasesTables() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN (${ROLES.map(r => `'${r}'`).join(',')})),
        td_name TEXT,
        created_at TIMESTAMPTZ DEFAULT now()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS cases (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        sphere TEXT,
        problem TEXT,
        problem_description TEXT,
        solution TEXT,
        npa_refs TEXT,
        measurable_effect JSONB,
        td_name TEXT,
        submitted_by INTEGER REFERENCES users(id),
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','in_review','returned','accepted','rejected')),
        analyst_comment TEXT,
        auto_summary TEXT,
        manual_summary TEXT,
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ DEFAULT now()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS case_comments (
        id SERIAL PRIMARY KEY,
        case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id),
        text TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT now()
      )
    `);
    console.log('[migration] cases tables ready');
  } catch (e) {
    console.error('[migration] cases tables failed:', e.message);
  }
}

async function createCasesExtended() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.case_categories (
        id serial primary key,
        name text not null unique,
        sort_order int not null default 0
      )
    `);
    await pool.query(`
      INSERT INTO public.case_categories (name, sort_order) VALUES
        ('Оптимизация функций', 1),
        ('Привлечение внештатных работников', 2),
        ('Взаимодействие с субъектами квазигосударственного сектора', 3),
        ('Формирование и ведение отчетности', 4),
        ('Оказание государственных услуг', 5),
        ('Осуществление государственных закупок', 6),
        ('Автоматизация административных процедур', 7),
        ('Выявление и устранение правовых коллизий', 8)
      ON CONFLICT (name) DO NOTHING
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.case_cycles (
        id serial primary key,
        name text not null unique,
        is_open boolean not null default false,
        start_date date,
        end_date date,
        created_at timestamptz not null default now()
      )
    `);
    await pool.query(`
      INSERT INTO public.case_cycles (name, is_open, start_date, end_date) VALUES
        ('Цикл VIII', false, '2025-01-01', '2025-12-31'),
        ('Цикл IX', true, '2026-01-01', '2026-12-31')
      ON CONFLICT (name) DO NOTHING
    `);
    await pool.query(`ALTER TABLE public.cases ADD COLUMN IF NOT EXISTS category_id int references public.case_categories(id)`);
    await pool.query(`ALTER TABLE public.cases ADD COLUMN IF NOT EXISTS cycle_id int references public.case_cycles(id)`);
    await pool.query(`ALTER TABLE public.cases ADD COLUMN IF NOT EXISTS due_date date`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.case_attachments (
        id serial primary key,
        case_id int not null references public.cases(id) on delete cascade,
        filename text not null,
        mimetype text not null,
        size_bytes int not null,
        data bytea not null,
        uploaded_by int references public.users(id),
        created_at timestamptz not null default now()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_case_attachments_case_id
        ON public.case_attachments(case_id)
    `);
    console.log('[migration] cases extended ready');
  } catch (e) {
    console.error('[migration] cases extended failed:', e.message);
  }
}

async function migrateUsersSecurity() {
  try {
    // Роль viewer используется в коде, но не была разрешена ограничением таблицы.
    await pool.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check`);
    await pool.query(`ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN (${ROLES.map(r => `'${r}'`).join(',')}))`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ`);
    console.log('[migration] users security columns ready');
  } catch (e) {
    console.error('[migration] users security failed:', e.message);
  }
}

// Учетные записи с паролями, опубликованными в открытой истории репозитория
// (администратор по умолчанию и 20 записей ТД из seed-скрипта), отключаются.
async function disableLeakedPasswordAccounts() {
  try {
    const { rows } = await pool.query(
      'SELECT id, email, password_hash FROM users WHERE is_active AND password_changed_at IS NULL'
    );
    let n = 0;
    for (const u of rows) {
      for (const pw of LEAKED_PASSWORDS) {
        if (await bcrypt.compare(pw, u.password_hash)) {
          await pool.query('UPDATE users SET is_active = false, must_change_password = true WHERE id = $1', [u.id]);
          console.warn(`[security] отключена учетная запись с опубликованным паролем: ${u.email}`);
          n++;
          break;
        }
      }
    }
    console.log(`[security] проверка опубликованных паролей: отключено ${n}`);
  } catch (e) {
    console.error('[security] leaked password check failed:', e.message);
  }
}

// Первый администратор создается, если в базе нет ни одного активного admin.
// Одноразовый сброс: задайте в окружении ADMIN_EMAIL и ADMIN_RESET_CODE (любая
// новая строка). Сброс выполняется один раз для каждого нового значения кода:
// учетная запись ADMIN_EMAIL получает роль admin и временный пароль, который
// выводится в журнал. Пароль берется из ADMIN_INITIAL_PASSWORD или генерируется.
async function createInitialAdmin() {
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT now())`);
    const admins = await pool.query("SELECT email FROM users WHERE role = 'admin' AND is_active ORDER BY id");
    console.log(`[security] активные администраторы (${admins.rowCount}): ${admins.rows.map(r => r.email).join(', ') || 'нет'}`);

    const email = (process.env.ADMIN_EMAIL || '').toLowerCase().trim();
    const resetCode = (process.env.ADMIN_RESET_CODE || '').trim();
    let reason = null;
    if (admins.rowCount === 0) reason = 'нет активного администратора';
    if (resetCode) {
      const done = await pool.query("SELECT value FROM app_settings WHERE key = 'admin_reset_code'");
      if (done.rows[0]?.value === resetCode) {
        console.log('[security] ADMIN_RESET_CODE уже использован; удалите переменную в настройках окружения');
      } else {
        reason = 'ADMIN_RESET_CODE';
      }
    }
    if (!reason) return;
    if (!email) {
      console.warn(`[security] ${reason}, но ADMIN_EMAIL не задан: администратор не создан`);
      return;
    }
    const generated = !process.env.ADMIN_INITIAL_PASSWORD;
    const password = process.env.ADMIN_INITIAL_PASSWORD || generateTempPassword();
    const hash = await bcrypt.hash(password, 12);
    await pool.query(
      `INSERT INTO users (email, password_hash, name, role, must_change_password, password_changed_at)
       VALUES ($1, $2, $3, 'admin', true, date_trunc('second', now()))
       ON CONFLICT (email) DO UPDATE SET role = 'admin', password_hash = EXCLUDED.password_hash,
         must_change_password = true, is_active = true, password_changed_at = date_trunc('second', now())`,
      [email, hash, 'Администратор']
    );
    if (reason === 'ADMIN_RESET_CODE') {
      await pool.query(
        `INSERT INTO app_settings (key, value) VALUES ('admin_reset_code', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [resetCode]
      );
    }
    console.log(`[security] администратор ${email} готов (${reason})` + (generated ? `; временный пароль: ${password}` : ''));
  } catch (e) {
    console.error('[security] initial admin failed:', e.message);
  }
}

async function renameStatus() {
  try {
    const result = await pool.query(`
      UPDATE registry_records
      SET
        status_normalized = 'Для снятия с контроля',
        status_raw = 'Для снятия с контроля'
      WHERE status_normalized = 'Не поддерживается - исключить'
    `);
    if (result.rowCount > 0) {
      console.log(`[migration] Renamed ${result.rowCount} rows: "Не поддерживается - исключить" → "Для снятия с контроля"`);
    }
  } catch (e) {
    console.error('[migration] Status rename failed:', e.message);
  }
}


async function normalizeSpecificStatuses() {
  const map = [
    ['в работе', 'В работе'],
    ['исполнено', 'Исполнено'],
    ['для снятия с контроля', 'Для снятия с контроля'],
  ];
  try {
    let total = 0;
    for (const [from, to] of map) {
      const r = await pool.query(
        `UPDATE registry_records SET status_normalized = $2, status_raw = $2
         WHERE lower(btrim(status_normalized)) = $1 AND status_normalized <> $2`,
        [from, to],
      );
      if (r.rowCount > 0) {
        console.log(`[migration] "${from}" → "${to}": ${r.rowCount} rows`);
        total += r.rowCount;
      }
    }
    if (total === 0) console.log('[migration] normalizeSpecificStatuses: nothing to update');
  } catch (e) {
    console.error('[migration] normalizeSpecificStatuses failed:', e.message);
  }
}

async function normalizeExistingStatuses() {
  try {
    const result = await pool.query(`
      UPDATE registry_records
      SET
        status_normalized =
          upper(left(btrim(lower(status_normalized)), 1))
          || lower(substring(btrim(status_normalized) from 2)),
        status_raw =
          upper(left(btrim(lower(status_raw)), 1))
          || lower(substring(btrim(status_raw) from 2))
      WHERE
        coalesce(btrim(status_normalized), '') <> ''
        AND status_normalized IS DISTINCT FROM (
          upper(left(btrim(lower(status_normalized)), 1))
          || lower(substring(btrim(status_normalized) from 2))
        )
    `);
    if (result.rowCount > 0) {
      console.log(`[migration] Normalized ${result.rowCount} status values in registry_records`);
    }
  } catch (e) {
    console.error('[migration] Status normalization failed:', e.message);
  }
}

app.listen(port, async () => {
  console.log(`Backend started on port ${port}`);
  let demoState = null;
  if (DEMO_MODE) {
    try {
      demoState = await demoBeforeMigrations(pool);
      console.log(`[demo] демо-режим, база: ${demoState === 'empty' ? 'пустая, будут созданы условные данные' : 'уже заполнена демо-данными'}`);
    } catch (e) {
      console.error(`FATAL [demo] ${e.message}`);
      process.exit(1);
    }
  }
  await ensureMioSchema(pool);
  try {
    await ensureCaseStoriesSchema(pool);
  } catch (e) {
    console.error('[migration] case_stories failed:', e.message);
  }
  await createStatusHistoryTable();
  await createCasesTables();
  await createTdSummariesTable();
  await createCasesExtended();
  await migrateUsersSecurity();
  try {
    await ensureRolesSchema(pool);
    // Представления реестра и МИО пересоздаются, чтобы включить новые колонки.
    await ensureMioSchema(pool);
    console.log('[migration] roles, scopes, closure requests, attachments ready');
  } catch (e) {
    console.error('[migration] roles schema failed:', e.message);
  }
  try {
    await ensureFeedbackSchema(pool);
  } catch (e) {
    console.error('[migration] feedback failed:', e.message);
  }
  try {
    await ensureAccountSecuritySchema(pool);
    await ensureAuditSchema(pool);
    console.log('[migration] account security and audit_log ready');
  } catch (e) {
    console.error('[migration] account security / audit_log failed:', e.message);
  }
  // Эффекты ссылаются на записи реестра; уже загруженная таблица получает связи при первом запуске.
  await relinkEffectsQuiet(pool, 'запуск');
  await disableLeakedPasswordAccounts();
  await createInitialAdmin();
  await renameStatus();
  await normalizeSpecificStatuses();
  await normalizeExistingStatuses();
  if (DEMO_MODE) {
    try {
      await demoAfterMigrations(pool, demoState);
      await seedDemoStories(pool);
    } catch (e) {
      console.error(`FATAL [demo] не удалось подготовить демо-данные: ${e.message}`);
      process.exit(1);
    }
  }
});
