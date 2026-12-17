import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { formatDate, newKey, normalizeDigits, paymentLabel, toman, tomanToMinor } from '../format';
import type { Expense, PageProps } from '../types';

export default function ExpensesPage({ onChanged, notify, refreshToken }: PageProps) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [title, setTitle] = useState('');
  const [amountToman, setAmountToman] = useState('');
  const [paidFrom, setPaidFrom] = useState<'CASH' | 'BANK'>('CASH');
  const [idempotencyKey, setIdempotencyKey] = useState(() => newKey());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setExpenses(await api<Expense[]>('/expenses'));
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
      setError('مبلغ هزینه را به تومان و بزرگ‌تر از صفر وارد کنید.');
      return;
    }
    if (!title.trim()) {
      setError('عنوان هزینه را وارد کنید.');
      return;
    }
    setBusy(true);
    try {
      const created = await api<Expense>('/expenses', {
        method: 'POST',
        body: JSON.stringify({ title: title.trim(), amountMinor, paidFrom, idempotencyKey }),
      });
      notify(`هزینه ${created.expenseNo} ثبت شد`);
      setTitle('');
      setAmountToman('');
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
          <h2>ثبت هزینه</h2>
        </div>
        {error && <div className="banner error" role="alert">{error}</div>}
        <form className="stack-sm" onSubmit={submit}>
          <label className="field">
            <span>عنوان هزینه</span>
            <input value={title} onChange={(e) => { setTitle(e.target.value); setIdempotencyKey(newKey()); }} required maxLength={120} placeholder="مثلاً اجاره، برق، حقوق، هزینه حمل" />
          </label>
          <label className="field">
            <span>مبلغ (تومان)</span>
            <input dir="ltr" inputMode="numeric" value={amountToman} onChange={(e) => { setAmountToman(normalizeDigits(e.target.value).replace(/\D/g, '')); setIdempotencyKey(newKey()); }} required placeholder="2500000" />
          </label>
          <div className="field">
            <span>محل پرداخت</span>
            <div className="pay-methods" role="group" aria-label="محل پرداخت">
              <button type="button" className={`seg-btn${paidFrom === 'CASH' ? ' active' : ''}`} aria-pressed={paidFrom === 'CASH'} onClick={() => { setPaidFrom('CASH'); setIdempotencyKey(newKey()); }}>صندوق (نقد)</button>
              <button type="button" className={`seg-btn${paidFrom === 'BANK' ? ' active' : ''}`} aria-pressed={paidFrom === 'BANK'} onClick={() => { setPaidFrom('BANK'); setIdempotencyKey(newKey()); }}>بانک / کارت‌خوان</button>
            </div>
          </div>
          <p className="hint">هزینه در حساب «هزینه‌های عملیاتی» ثبت و از صندوق یا بانک کسر می‌شود.</p>
          <button className="btn primary full" disabled={busy}>{busy ? 'در حال ثبت...' : 'ثبت هزینه'}</button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>هزینه‌های اخیر</h2>
          <span className="muted">{expenses.length.toLocaleString('fa-IR')} مورد</span>
        </div>
        {expenses.length === 0 ? (
          <p className="empty">هنوز هزینه‌ای ثبت نشده است.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>شماره</th>
                  <th>عنوان</th>
                  <th>محل پرداخت</th>
                  <th>مبلغ</th>
                  <th>تاریخ</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((expense) => (
                  <tr key={expense.id}>
                    <td className="mono" dir="ltr">{expense.expenseNo}</td>
                    <td><b>{expense.title}</b></td>
                    <td><span className="badge neutral">{paymentLabel[expense.paidFrom]}</span></td>
                    <td className="num">{toman(expense.amountMinor)}</td>
                    <td className="muted">{formatDate(expense.createdAt)}</td>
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
