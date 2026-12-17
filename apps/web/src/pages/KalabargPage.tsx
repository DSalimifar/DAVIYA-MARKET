import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { formatDate, newKey, normalizeDigits, toman, tomanToMinor } from '../format';
import type { KalabargStatus, PageProps } from '../types';

interface Settlement {
  id: string;
  entryNo: string;
  amountMinor: string;
  receivedTo: 'CASH' | 'BANK';
  reference: string;
  createdAt: string;
}

export default function KalabargPage({ onChanged, notify, refreshToken }: PageProps) {
  const [status, setStatus] = useState<KalabargStatus | null>(null);
  const [balanceMinor, setBalanceMinor] = useState('0');
  const [amountToman, setAmountToman] = useState('');
  const [reference, setReference] = useState('');
  const [receivedTo, setReceivedTo] = useState<'CASH' | 'BANK'>('BANK');
  const [idempotencyKey, setIdempotencyKey] = useState(() => newKey());
  const [recent, setRecent] = useState<Settlement[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [statusData, balance] = await Promise.all([
        api<KalabargStatus>('/kalabarg/status'),
        api<{ balanceMinor: string }>('/kalabarg/receivable'),
      ]);
      setStatus(statusData);
      setBalanceMinor(balance.balanceMinor);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    const amountMinor = tomanToMinor(amountToman);
    if (amountMinor === null || amountMinor === '0') {
      setError('مبلغ تسویه را به تومان و بزرگ‌تر از صفر وارد کنید.');
      return;
    }
    if (!reference.trim()) {
      setError('شماره پیگیری واریز را وارد کنید.');
      return;
    }
    setBusy(true);
    try {
      const created = await api<Settlement>('/kalabarg/settlements', {
        method: 'POST',
        body: JSON.stringify({ amountMinor, reference: reference.trim(), receivedTo, idempotencyKey }),
      });
      notify(`تسویه ${created.entryNo} ثبت شد`);
      setRecent((current) => [created, ...current]);
      setAmountToman('');
      setReference('');
      setIdempotencyKey(newKey());
      await load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="split-grid">
      <section className="panel">
        <div className="panel-head">
          <h2>وضعیت درگاه کالابرگ</h2>
          {status && (
            <span className={`badge ${status.mode === 'live' ? 'ok' : status.mode === 'mock' ? 'warn' : 'neutral'}`}>
              {status.mode === 'live' ? 'واقعی' : status.mode === 'mock' ? 'آزمایشی' : 'غیرفعال'}
            </span>
          )}
        </div>
        {status && (
          <>
            <p className="lead-text">{status.message}</p>
            <ul className="plain-list">
              <li>فروش با کالابرگ در صندوق فقط وقتی درگاه فعال باشد قابل انتخاب است؛ در حالت آزمایشی هیچ پول واقعی جابه‌جا نمی‌شود.</li>
              <li>مبلغ فروش کالابرگ به حساب «حساب دریافتنی کالابرگ» (۱۲۰۲) می‌رود و با تسویه، به صندوق یا بانک منتقل می‌شود.</li>
              <li>برای اتصال واقعی، قرارداد پذیرندگی و مستندات فنی درگاه لازم است؛ پس از آن یک پیاده‌سازی مطابق قرارداد provider اضافه می‌شود.</li>
            </ul>
          </>
        )}
        <div className="callout">
          <span>مانده طلب از کالابرگ</span>
          <b>{toman(balanceMinor)}</b>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>ثبت تسویه کالابرگ</h2>
        </div>
        {error && <div className="banner error" role="alert">{error}</div>}
        <form className="stack-sm" onSubmit={submit}>
          <label className="field">
            <span>مبلغ واریز شده (تومان)</span>
            <input dir="ltr" inputMode="numeric" value={amountToman} onChange={(e) => { setAmountToman(normalizeDigits(e.target.value).replace(/\D/g, '')); setIdempotencyKey(newKey()); }} required placeholder="1000000" />
          </label>
          <label className="field">
            <span>شماره پیگیری واریز</span>
            <input dir="ltr" value={reference} onChange={(e) => { setReference(e.target.value); setIdempotencyKey(newKey()); }} required maxLength={80} />
          </label>
          <div className="field">
            <span>واریز به حساب</span>
            <div className="pay-methods" role="group" aria-label="حساب دریافت‌کننده">
              <button type="button" className={`seg-btn${receivedTo === 'BANK' ? ' active' : ''}`} aria-pressed={receivedTo === 'BANK'} onClick={() => { setReceivedTo('BANK'); setIdempotencyKey(newKey()); }}>بانک</button>
              <button type="button" className={`seg-btn${receivedTo === 'CASH' ? ' active' : ''}`} aria-pressed={receivedTo === 'CASH'} onClick={() => { setReceivedTo('CASH'); setIdempotencyKey(newKey()); }}>صندوق</button>
            </div>
          </div>
          <p className="hint">مبلغ تسویه نمی‌تواند بیشتر از مانده طلب از کالابرگ باشد.</p>
          <button className="btn primary full" disabled={busy || BigInt(balanceMinor) <= 0n}>{busy ? 'در حال ثبت...' : 'ثبت تسویه'}</button>
        </form>

        {recent.length > 0 && (
          <div className="table-wrap top-gap">
            <table>
              <thead>
                <tr><th>سند</th><th>مبلغ</th><th>به</th><th>پیگیری</th><th>زمان</th></tr>
              </thead>
              <tbody>
                {recent.map((item) => (
                  <tr key={item.id || item.entryNo}>
                    <td className="mono" dir="ltr">{item.entryNo}</td>
                    <td className="num">{toman(item.amountMinor)}</td>
                    <td>{item.receivedTo === 'BANK' ? 'بانک' : 'صندوق'}</td>
                    <td dir="ltr">{item.reference}</td>
                    <td className="muted">{formatDate(item.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
