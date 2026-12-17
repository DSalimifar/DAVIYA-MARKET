import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { toman } from '../format';
import type { PageProps, ProfitLoss, TrialBalance } from '../types';

function query(from: string, to: string): string {
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const text = params.toString();
  return text ? `?${text}` : '';
}

export default function AccountingPage({ refreshToken }: PageProps) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [applied, setApplied] = useState({ from: '', to: '' });
  const [trial, setTrial] = useState<TrialBalance | null>(null);
  const [pnl, setPnl] = useState<ProfitLoss | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const qs = query(applied.from, applied.to);
      const [trialData, pnlData] = await Promise.all([
        api<TrialBalance>(`/reports/trial-balance${qs}`),
        api<ProfitLoss>(`/reports/profit-loss${qs}`),
      ]);
      setTrial(trialData);
      setPnl(pnlData);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [applied]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  const netProfit = BigInt(pnl?.netProfitMinor ?? '0');
  const netTone = netProfit > 0n ? 'pos' : netProfit < 0n ? 'neg' : 'zero';

  return (
    <div className="stack">
      {error && <div className="banner error" role="alert">{error}</div>}

      <section className="panel">
        <div className="panel-head wrap">
          <h2>صورت سود و زیان</h2>
          <form
            className="filter-row"
            onSubmit={(e) => {
              e.preventDefault();
              setApplied({ from, to });
            }}
          >
            <label className="field inline">
              <span>از تاریخ</span>
              <input type="date" dir="ltr" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="field inline">
              <span>تا تاریخ</span>
              <input type="date" dir="ltr" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <button className="btn primary sm">نمایش</button>
            {(applied.from || applied.to) && (
              <button type="button" className="btn ghost sm" onClick={() => { setFrom(''); setTo(''); setApplied({ from: '', to: '' }); }}>همه دوره‌ها</button>
            )}
          </form>
        </div>
        {pnl ? (
          <>
            <div className="pnl-grid">
              <article><span>فروش خالص</span><b>{toman(BigInt(pnl.revenueMinor) - BigInt(pnl.salesReturnMinor))}</b></article>
              <article><span>بهای تمام‌شده کالای فروش‌رفته</span><b>{toman(pnl.cogsMinor)}</b></article>
              <article><span>سود ناخالص</span><b>{toman(pnl.grossProfitMinor)}</b></article>
              <article><span>هزینه‌های عملیاتی</span><b>{toman(pnl.operatingExpensesMinor)}</b></article>
              <article className={`pnl-final ${netTone}`}><span>{netProfit < 0n ? 'زیان خالص' : 'سود خالص'}</span><b>{toman(netProfit < 0n ? -netProfit : netProfit)}</b></article>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>کد</th><th>حساب</th><th>اثر بر سود</th></tr>
                </thead>
                <tbody>
                  {pnl.rows.length === 0 ? (
                    <tr><td colSpan={3} className="muted">در این دوره تراکنشی ثبت نشده است.</td></tr>
                  ) : pnl.rows.map((row) => (
                    <tr key={row.code}>
                      <td className="mono" dir="ltr">{row.code}</td>
                      <td>{row.name}</td>
                      <td className={`num ${BigInt(row.amountMinor) < 0n ? 'neg-text' : ''}`}>{toman(row.amountMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">فروش خالص = فروش کالا − برگشت از فروش. سود ناخالص = فروش خالص − بهای تمام‌شده. سود خالص = سود ناخالص − هزینه‌های عملیاتی.</p>
          </>
        ) : (
          <p className="empty">در حال بارگذاری...</p>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>تراز آزمایشی</h2>
          {trial && (
            <span className={`badge ${trial.balanced ? 'ok' : 'danger'}`}>
              {trial.balanced ? 'تراز است' : 'تراز نیست'}
            </span>
          )}
        </div>
        {trial ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>کد</th><th>حساب</th><th>گردش بدهکار</th><th>گردش بستانکار</th><th>مانده</th></tr>
              </thead>
              <tbody>
                {trial.rows.filter((row) => BigInt(row.debitMinor) !== 0n || BigInt(row.creditMinor) !== 0n).map((row) => {
                  const balance = BigInt(row.balanceMinor);
                  return (
                    <tr key={row.code}>
                      <td className="mono" dir="ltr">{row.code}</td>
                      <td>{row.name}</td>
                      <td className="num">{BigInt(row.debitMinor) ? toman(row.debitMinor) : '—'}</td>
                      <td className="num">{BigInt(row.creditMinor) ? toman(row.creditMinor) : '—'}</td>
                      <td className="num">
                        {balance === 0n ? '۰' : `${toman(balance < 0n ? -balance : balance)} ${balance > 0n ? 'بدهکار' : 'بستانکار'}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>جمع کل</td>
                  <td className="num">{toman(trial.totalDebitMinor)}</td>
                  <td className="num">{toman(trial.totalCreditMinor)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <p className="empty">در حال بارگذاری...</p>
        )}
      </section>
    </div>
  );
}
