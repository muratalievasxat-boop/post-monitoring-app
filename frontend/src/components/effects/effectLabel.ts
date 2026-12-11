// Короткая подпись эффекта записи для колонки «Эффект» в Реестре и карточки рекомендации.
import { useI18n } from '@/i18n';
import { useMoney } from '@/components/overview/EffectsBlocks';

export interface EffectBrief {
  kind: string; value: number | null; raw: number | null; unit: string | null;
  before?: number | null; after?: number | null; kinds?: number;
  type?: string | null; formula?: string | null; quote?: string | null; assumption?: string | null; nature?: string;
}

const nf = (n: number, d = 0) => n.toLocaleString('ru-RU', { maximumFractionDigits: d });

export function useEffectLabel() {
  const { t } = useI18n();
  const money = useMoney();
  return (e: EffectBrief): string => {
    const v = e.value ?? e.raw ?? 0;
    switch (e.kind) {
      case 'budget_year': { const [a, u] = money(v); return `${a} ${u} ${t('effects.perYear')}`; }
      case 'budget_once': { const [a, u] = money(v); return `${a} ${u} ${t('effects.once')}`; }
      case 'staff': return `${nf(v, 1)} ${t('effects.u_staff')}`;
      case 'term': return e.before != null && e.after != null
        ? `${t('effects.termShort', { b: nf(e.before), a: nf(e.after) })} ${t('effects.u_term')}`
        : `−${nf(v)} ${t('effects.u_days')}`;
      case 'docs': return `${nf(v)} ${t('effects.u_docs')}`;
      case 'visits': return `${nf(v)} ${t('effects.u_visits')}`;
      case 'citizen_time': case 'staff_time': return `${nf(v)} ${t('effects.u_hours')}`;
      case 'reports': return `${nf(v)} ${t('effects.u_reports')}`;
      case 'scale': return `${t('registry.effScale')}: ${e.raw != null ? nf(e.raw, 1) : ''} ${e.unit ?? ''}`.trim();
      default: return `${e.raw != null ? nf(e.raw, 1) : ''} ${e.unit ?? ''}`.trim() || (e.type ?? '');
    }
  };
}
