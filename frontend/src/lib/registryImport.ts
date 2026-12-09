// Загрузка свода в два шага: сначала сервер сравнивает файл с реестром
// (ничего не меняя), пользователь подтверждает, затем изменения применяются.
interface ImportSummary {
  in_file: number; in_db: number; to_insert: number; to_update: number; unchanged: number;
  status_changes: number; missing_in_file: number; missing_in_file_sample: number[];
  warnings: string[]; warnings_total: number; backups?: string[]; error?: string;
}

async function post(file: File, dryRun: boolean): Promise<ImportSummary> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`/api/admin/registry/import${dryRun ? '?dry_run=1' : ''}`, { method: 'POST', body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Ошибка ${res.status}`);
  return data;
}

function describe(s: ImportSummary): string {
  const lines = [
    `Записей в файле: ${s.in_file}, в реестре сейчас: ${s.in_db}.`,
    `Будет добавлено: ${s.to_insert}.`,
    `Будет обновлено: ${s.to_update} (из них смена статуса: ${s.status_changes}).`,
    `Без изменений: ${s.unchanged}.`,
  ];
  if (s.missing_in_file) {
    lines.push(`Нет в файле, останутся в реестре без изменений: ${s.missing_in_file}` +
      (s.missing_in_file_sample?.length ? ` (№ ${s.missing_in_file_sample.slice(0, 10).join(', ')}${s.missing_in_file > 10 ? '…' : ''})` : '') + '.');
  }
  if (s.warnings_total) {
    lines.push(`Пропущено строк с ошибками: ${s.warnings_total}. Например: ${s.warnings.slice(0, 3).join('; ')}`);
  }
  return lines.join('\n');
}

export type ImportOutcome = { ok: boolean; text: string } | null;

export async function importRegistryFile(file: File): Promise<ImportOutcome> {
  const preview = await post(file, true);
  if (preview.to_insert === 0 && preview.to_update === 0) {
    return { ok: true, text: `Изменений нет: файл совпадает с реестром (${preview.unchanged} записей).` };
  }
  const go = window.confirm(`Проверка файла:\n\n${describe(preview)}\n\nПеред загрузкой будет сохранена резервная копия реестра. Применить изменения?`);
  if (!go) return null;
  const done = await post(file, false);
  return {
    ok: true,
    text: `Добавлено: ${done.to_insert}, обновлено: ${done.to_update}, смена статуса: ${done.status_changes}. Резервная копия сохранена.`,
  };
}
