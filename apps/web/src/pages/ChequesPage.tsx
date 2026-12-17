import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { chequeStatusLabel, formatDay, toman } from '../format';
import type { Cheque, PageProps } from '../types';

const FILTERS: Array<{ id: string; label: string }> = [
  { id: '', label: 'همه' },
  { id: 'PENDING', label: 'در جریان' },
  { id: 'CLEARED', label: 'وصول‌شده' },
  { id: 'BOUNCED', label: 'برگشتی' },
];

export default function ChequesPage({ onChanged, notify, refreshToken }: PageProps) {
  const [cheques, setCheques] = useState<Cheque[]>([]);
  const [filter, setFilter] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setCheques(await api<Cheque[]>(`/cheques${filter ? `?status=${filter}` : ''}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  async function act(cheque: Cheque, action: 'clear' | 'bounce') {
    setBusyId(cheque.id);
    setError('');
    try {
      await api(`/cheques/${cheque.id}/${action}`, { method: 'POST' });
      notify(
        action === 'clear'
          ? `چک ${cheque.chequeNo} وصول شد و مبلغ به بانک منتقل شد`
          : `چک ${cheque.chequeNo} برگشت خورد و مبلغ دوباره به بدهی ${cheque.customerName} اضافه شد`,
      );
      await load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  const pending = cheques.filter((cheque) => cheque.status === 'PENDING');
  const overdueCount = pending.filter((cheque) => cheque.overdue).length;
  const pendingTotal = pending.reduce((sum, cheque) => sum + BigInt(cheque.amountMinor), 0n);

  return (
    <section className="panel">
      <div className="panel-head wrap">
        <h2>چک‌های دریافتنی</h2>
        <div className="pay-methods" role="group" aria-label="فیلتر وضعیت چک">
          {FILTERS.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`seg-btn${filter === option.id ? ' active' : ''}`}
              aria-pressed={filter === option.id}
              onClick={() => setFilter(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="banner error" role="alert">{error}</div>}

      <div className="pnl-grid three">
        <article><span>چک‌های در جریان</span><b>{pending.length.toLocaleString('fa-IR')} فقره</b></article>
        <article><span>جمع مبلغ در جریان</span><b>{toman(pendingTotal)}</b></article>
        <article className={overdueCount > 0 ? 'overdue-card' : ''}><span>سررسید گذشته</span><b>{overdueCount.toLocaleString('fa-IR')} فقره</b></article>
      </div>

      <p className="hint top-gap">
        ثبت چک از بخش «مشتریان» و در صورت‌حساب هر مشتری انجام می‌شود. با «وصول شد» مبلغ از حساب چک‌های دریافتنی به بانک منتقل و به‌عنوان دریافت همان فاکتور ثبت می‌شود؛ با «برگشت» مبلغ دوباره به بدهی مشتری برمی‌گردد.
      </p>

      {cheques.length === 0 ? (
        <p className="empty">چکی با این وضعیت وجود ندارد.</p>
      ) : (
        <div className="table-wrap top-gap">
          <table>
            <thead>
              <tr><th>مشتری</th><th>شماره چک</th><th>بانک</th><th>فاکتور</th><th>مبلغ</th><th>سررسید</th><th>وضعیت</th><th>عملیات</th></tr>
            </thead>
            <tbody>
              {cheques.map((cheque) => (
                <tr key={cheque.id}>
                  <td><b>{cheque.customerName}</b></td>
                  <td className="mono" dir="ltr">{cheque.chequeNo}</td>
                  <td>{cheque.bankName || '—'}</td>
                  <td className="mono" dir="ltr">{cheque.saleReceiptNo || '—'}</td>
                  <td className="num">{toman(cheque.amountMinor)}</td>
                  <td className="num">{formatDay(cheque.dueDate)}</td>
                  <td>
                    <span className={`badge ${cheque.status === 'CLEARED' ? 'ok' : cheque.status === 'BOUNCED' ? 'danger' : cheque.overdue ? 'danger' : 'warn'}`}>
                      {cheque.status === 'PENDING' && cheque.overdue ? 'سررسید گذشته' : chequeStatusLabel[cheque.status]}
                    </span>
                  </td>
                  <td>
                    {cheque.status === 'PENDING' ? (
                      <div className="row-actions">
                        <button type="button" className="btn sm" disabled={busyId === cheque.id} onClick={() => void act(cheque, 'clear')}>وصول شد</button>
                        <button type="button" className="btn ghost sm" disabled={busyId === cheque.id} onClick={() => void act(cheque, 'bounce')}>برگشت</button>
                      </div>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
