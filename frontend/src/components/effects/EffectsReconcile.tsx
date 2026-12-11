// Сверка эффектов с реестром: сколько рекомендаций файла нашли свою запись в реестре Центра
// и в списках областей, что не найдено и какие записи реестра остались без строки в файле.
import { useI18n } from '@/i18n';

export interface Reconcile {
  center: {
    file_recs: number; registry_total: number; linked: number; linked_with_effect: number;
    to_regions: number; to_regions_with_effect: number; no_seq: number; not_found: number[]; without_line: (number | string)[];
  };
  mio: {
    file_recs: number; regions_total: number; linked: number; by_no: number; by_text: number; not_found: number;
    linked_with_effect: number; unknown_docs: string[];
    by_region: { region: string; file_recs: number; linked: number; by_no: number; by_text: number; not_found: number; records: number }[];
  };
}

const nf = (n: number) => n.toLocaleString('ru-RU');
const list = (xs: (number | string)[], max = 60) => xs.slice(0, max).join(', ') + (xs.length > max ? ` … (+${xs.length - max})` : '');

export default function EffectsReconcile({ data }: { data: Reconcile }) {
  const { t } = useI18n();
  const c = data.center, m = data.mio;
  return (
    <div className="st-fx-rec">
      <div className="st-label">{t('data.rcTitle')}</div>
      <dl className="st-dl st-import-sum">
        <dt>{t('data.rcRegistry')}</dt><dd><b>{nf(c.registry_total)}</b></dd>
        <dt>{t('data.rcLinked')}</dt><dd><b>{nf(c.linked)}</b> · {t('data.rcWith', { n: nf(c.linked_with_effect) })}</dd>
        <dt>{t('data.rcWithout')}</dt><dd>{nf(c.without_line.length)}</dd>
        {c.to_regions > 0 && <><dt>{t('data.rcToRegions')}</dt><dd>{nf(c.to_regions)} · {t('data.rcWith', { n: nf(c.to_regions_with_effect) })}</dd></>}
        {c.not_found.length > 0 && <><dt>{t('data.rcNotFound')}</dt><dd className="st-fx-rec-warn">{nf(c.not_found.length)}</dd></>}
        {c.no_seq > 0 && <><dt>{t('data.rcNoSeq')}</dt><dd>{nf(c.no_seq)}</dd></>}
        {m.file_recs > 0 && <>
          <dt>{t('data.rcMio')}</dt><dd><b>{nf(m.linked)}</b> {t('data.rcOf', { n: nf(m.file_recs) })} · {t('data.rcWith', { n: nf(m.linked_with_effect) })}</dd>
          <dt>{t('data.rcMioHow')}</dt><dd>{t('data.rcMioHowVal', { no: nf(m.by_no), text: nf(m.by_text) })}</dd>
          {m.not_found > 0 && <><dt>{t('data.rcMioNotFound')}</dt><dd className="st-fx-rec-warn">{nf(m.not_found)}</dd></>}
        </>}
      </dl>
      {(c.not_found.length > 0 || c.without_line.length > 0) && (
        <details className="st-fx-rec-det">
          <summary>{t('data.rcNumbers')}</summary>
          {c.not_found.length > 0 && <p><b>{t('data.rcNotFound')}:</b> {list(c.not_found)}</p>}
          {c.without_line.length > 0 && <p><b>{t('data.rcWithout')}:</b> {list(c.without_line)}</p>}
        </details>
      )}
      {m.by_region.length > 0 && (
        <details className="st-fx-rec-det">
          <summary>{t('data.rcByRegion')}</summary>
          <table className="st-fx-imp-tbl">
            <thead><tr>
              <th scope="col">{t('data.rcRegion')}</th><th scope="col">{t('data.rcInFile')}</th>
              <th scope="col">{t('data.rcLinkedShort')}</th><th scope="col">{t('data.rcNotFoundShort')}</th><th scope="col">{t('data.rcRecords')}</th>
            </tr></thead>
            <tbody>
              {m.by_region.map(r => (
                <tr key={r.region}>
                  <th scope="row">{r.region}</th><td>{nf(r.file_recs)}</td><td>{nf(r.linked)}</td>
                  <td className={r.not_found ? 'st-fx-rec-warn' : undefined}>{nf(r.not_found)}</td><td>{nf(r.records)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}
