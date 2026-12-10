import { useState } from 'react';
import { useQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';
import { useI18n, formatDate } from '@/i18n';
import { PageHeader, Card, CardHead, Button, Field, Dialog, LoadingBlock, ErrorBlock, EmptyBlock } from '@/components/ui';

interface CycleRow { id: number; name: string; is_open: boolean; start_date: string | null; end_date: string | null }
interface Stats { totals: { total: number; accepted: number } }

/** Циклы кейсов: текущий цикл, список циклов, открытие и закрытие приема, создание цикла. */
export default function CyclesPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: '', start_date: '', end_date: '' });
  const [formError, setFormError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ cycle: CycleRow; action: 'open' | 'close' } | null>(null);

  const { data: cycles = [], isLoading, error, refetch } = useQuery<CycleRow[]>({
    queryKey: ['/api/cases/cycles'],
    queryFn: () => apiRequest('GET', '/api/cases/cycles').then(r => r.json()),
  });
  const stats = useQueries({
    queries: cycles.map(c => ({
      queryKey: ['/api/cases/stats', c.id],
      queryFn: () => apiRequest('GET', `/api/cases/stats?cycle_id=${c.id}`).then(r => r.json()) as Promise<Stats>,
    })),
  });
  const statOf = (i: number) => stats[i]?.data?.totals;

  const toggle = useMutation({
    mutationFn: ({ id, action }: { id: number; action: 'open' | 'close' }) => apiRequest('PATCH', `/api/cases/cycles/${id}/${action}`).then(r => r.json()),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['/api/cases/cycles'] }); setConfirm(null); },
  });
  const create = useMutation({
    mutationFn: async () => {
      const r = await apiRequest('POST', '/api/cases/cycles', form);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? t('common.error'));
      return r.json();
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['/api/cases/cycles'] }); setForm({ name: '', start_date: '', end_date: '' }); setFormError(null); setCreateOpen(false); },
    onError: (e: Error) => setFormError(e.message),
  });

  const currentIdx = cycles.findIndex(c => c.is_open);
  const current = currentIdx >= 0 ? cycles[currentIdx] : null;
  const cs = currentIdx >= 0 ? statOf(currentIdx) : undefined;
  const daysLeft = current?.end_date ? Math.ceil((new Date(current.end_date).getTime() - Date.now()) / 86_400_000) : null;

  return (
    <div className="st-page">
      <PageHeader title={t('cycles.title')} subtitle={t('cycles.subtitle')}
        actions={<Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={16} aria-hidden="true" />{t('cycles.newCycle')}</Button>} />

      {isLoading ? <LoadingBlock /> : error ? <ErrorBlock onRetry={() => refetch()} /> : (
        <>
          <Card className="st-cycle-current">
            <div className="st-label">{t('cycles.current')}</div>
            {current ? (
              <>
                <div className="st-cycle-name">
                  <span className="st-num">{current.name}</span>
                  <span className="st-muted">{t('cycles.period', { from: formatDate(current.start_date) || '…', to: formatDate(current.end_date) || '…' })}</span>
                </div>
                <p className="st-cycle-text">
                  {daysLeft != null && (daysLeft >= 0
                    ? <b>{t('cycles.daysLeft', { n: daysLeft })} </b>
                    : <b className="st-late">{t('cycles.ended', { date: formatDate(current.end_date) })} </b>)}
                  {cs && t('cycles.submitted', { n: cs.total, a: cs.accepted })}
                </p>
              </>
            ) : <p className="st-cycle-text">{t('cycles.noCurrent')}</p>}
          </Card>

          <Card className="st-card--flush">
            <div className="st-card-pad"><CardHead title={t('cycles.all')} subtitle={t('cycles.allNote')} /></div>
            {cycles.length === 0 ? <EmptyBlock>{t('cycles.empty')}</EmptyBlock> : (
              <div className="st-table-wrap">
                <table className="st-table">
                  <thead>
                    <tr>
                      <th scope="col">{t('cycles.colCycle')}</th>
                      <th scope="col">{t('cycles.colPeriod')}</th>
                      <th scope="col">{t('cycles.colStatus')}</th>
                      <th scope="col" className="num">{t('cycles.colShare')}</th>
                      <th scope="col" className="num">{t('cycles.colSubmitted')}</th>
                      <th scope="col" className="num">{t('cycles.colAccepted')}</th>
                      <th scope="col"><span className="st-sr-only">{t('cycles.colActions')}</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {cycles.map((c, i) => {
                      const s = statOf(i);
                      return (
                        <tr key={c.id}>
                          <td><b>{c.name}</b></td>
                          <td>{t('cycles.period', { from: formatDate(c.start_date) || '…', to: formatDate(c.end_date) || '…' })}</td>
                          <td><span className="st-status-line"><span className={`st-mk st-mk--${c.is_open ? 'done' : 'work'}`} aria-hidden="true" />{c.is_open ? t('cycles.open') : t('cycles.closed')}</span></td>
                          <td className="num">{s && s.total ? `${Math.round(s.accepted / s.total * 100)}%` : t('common.dash')}</td>
                          <td className="num">{s?.total ?? t('common.dash')}</td>
                          <td className="num">{s?.accepted ?? t('common.dash')}</td>
                          <td className="num">
                            <Button size="sm" variant={c.is_open ? 'danger' : 'secondary'} onClick={() => setConfirm({ cycle: c, action: c.is_open ? 'close' : 'open' })}>
                              {c.is_open ? t('cycles.doClose') : t('cycles.doOpen')}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {confirm && (
        <Dialog title={confirm.action === 'close' ? t('cycles.doClose') : t('cycles.doOpen')} onClose={() => setConfirm(null)}
          footer={<>
            <Button onClick={() => setConfirm(null)}>{t('common.cancel')}</Button>
            <Button variant={confirm.action === 'close' ? 'danger' : 'primary'} disabled={toggle.isPending}
              onClick={() => toggle.mutate({ id: confirm.cycle.id, action: confirm.action })}>{t('common.confirm')}</Button>
          </>}>
          <p className="st-dialog-text">{t(confirm.action === 'close' ? 'cycles.confirmClose' : 'cycles.confirmOpen', { name: confirm.cycle.name })}</p>
        </Dialog>
      )}

      {createOpen && (
        <Dialog title={t('cycles.createTitle')} onClose={() => setCreateOpen(false)}
          footer={<>
            <Button onClick={() => setCreateOpen(false)}>{t('common.cancel')}</Button>
            <Button variant="primary" disabled={!form.name.trim() || create.isPending} onClick={() => create.mutate()}>
              {create.isPending ? t('cycles.creating') : t('cycles.create')}
            </Button>
          </>}>
          <Field label={t('cycles.fName')} error={formError}>
            {(id, d) => <input id={id} aria-describedby={d} className="st-input" required value={form.name} placeholder={t('cycles.fNamePh')} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />}
          </Field>
          <div className="st-form-grid">
            <Field label={t('cycles.fStart')}>{id => <input id={id} type="date" className="st-input" value={form.start_date} onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))} />}</Field>
            <Field label={t('cycles.fEnd')}>{id => <input id={id} type="date" className="st-input" value={form.end_date} onChange={e => setForm(f => ({ ...f, end_date: e.target.value }))} />}</Field>
          </div>
        </Dialog>
      )}
    </div>
  );
}
