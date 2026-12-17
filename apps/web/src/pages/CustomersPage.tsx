import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { chequeStatusLabel, formatDate, formatDay, newKey, normalizeDigits, toman, tomanInput, tomanToMinor } from '../format';
import type { Customer, CustomerStatement, PageProps } from '../types';

interface StatementPanelProps {
  customer: Customer;
  onChanged: () => void;
  notify: (message: string) => void;
}

function StatementPanel({ customer, onChanged, notify }: StatementPanelProps) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [applied, setApplied] = useState({ from: '', to: '' });
  const [statement, setStatement] = useState<CustomerStatement | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Credit limit / phone edit
  const [limitToman, setLimitToman] = useState(tomanInput(customer.creditLimitMinor));
  const [phone, setPhone] = useState(customer.phone ?? '');

  // New cheque form
  const [chequeSaleId, setChequeSaleId] = useState('');
  const [chequeNo, setChequeNo] = useState('');
  const [bankName, setBankName] = useState('');
  const [chequeAmountToman, setChequeAmountToman] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [chequeKey, setChequeKey] = useState(() => newKey());

  const load = useCallback(async () => {
    setError('');
    try {
      const params = new URLSearchParams();
      if (applied.from) params.set('from', applied.from);
      if (applied.to) params.set('to', applied.to);
      const qs = params.toString();
      setStatement(await api<CustomerStatement>(`/customers/${customer.id}/statement${qs ? `?${qs}` : ''}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [customer.id, applied]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setLimitToman(tomanInput(customer.creditLimitMinor));
    setPhone(customer.phone ?? '');
  }, [customer.creditLimitMinor, customer.phone]);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    const creditLimitMinor = limitToman.trim() === '' ? '0' : tomanToMinor(limitToman);
    if (creditLimitMinor === null) {
      setError('سقف اعتبار را به تومان و بدون اعشار وارد کنید.');
      return;
    }
    setBusy(true);
    try {
      await api(`/customers/${customer.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ creditLimitMinor, ...(phone.trim() ? { phone: phone.trim() } : {}) }),
      });
      notify('پرونده مشتری به‌روزرسانی شد');
      await load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function registerCheque(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    const amountMinor = tomanToMinor(chequeAmountToman);
    if (amountMinor === null || amountMinor === '0') {
      setError('مبلغ چک را به تومان و بزرگ‌تر از صفر وارد کنید.');
      return;
    }
    if (!chequeSaleId || !chequeNo.trim() || !dueDate) {
      setError('فاکتور، شماره چک و تاریخ سررسید الزامی است.');
      return;
    }
    setBusy(true);
    try {
      const created = await api<{ chequeNo: string }>('/cheques', {
        method: 'POST',
        body: JSON.stringify({
          saleId: chequeSaleId,
          chequeNo: chequeNo.trim(),
          bankName: bankName.trim() || undefined,
          amountMinor,
          dueDate,
          idempotencyKey: chequeKey,
        }),
      });
      notify(`چک ${created.chequeNo} با سررسید ${formatDay(dueDate)} ثبت شد`);
      setChequeNo('');
      setBankName('');
      setChequeAmountToman('');
      setDueDate('');
      setChequeSaleId('');
      setChequeKey(newKey());
      await load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function chequeAction(chequeId: string, action: 'clear' | 'bounce') {
    setError('');
    setBusy(true);
    try {
      await api(`/cheques/${chequeId}/${action}`, { method: 'POST' });
      notify(action === 'clear' ? 'وصول چک ثبت شد و مبلغ به بانک منتقل شد' : 'برگشت چک ثبت شد و مبلغ به بدهی مشتری برگشت');
      await load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const limit = BigInt(customer.creditLimitMinor);
  const outstanding = BigInt(customer.outstandingMinor);
  const available = limit > 0n ? (limit > outstanding ? limit - outstanding : 0n) : null;
  const openSales = (statement?.sales ?? []).filter((sale) => BigInt(sale.outstandingMinor) > 0n);

  return (
    <div className="stack">
      {error && <div className="banner error" role="alert">{error}</div>}

      <div className="customer-head">
        <div>
          <h3 className="customer-title">{customer.name}</h3>
          <p className="muted">{customer.phone || 'بدون شماره تماس'}{!customer.isActive && ' · غیرفعال'}</p>
        </div>
        <div className="mini-stats">
          <div><span>سقف اعتبار</span><b>{limit > 0n ? toman(limit) : 'بدون محدودیت'}</b></div>
          <div><span>مانده بدهی</span><b className={outstanding > 0n ? 'neg-text' : ''}>{toman(outstanding)}</b></div>
          <div><span>اعتبار قابل استفاده</span><b>{available === null ? '—' : toman(available)}</b></div>
          <div><span>چک‌های در جریان</span><b>{toman(customer.pendingChequesMinor)}{customer.overdueChequesCount > 0 ? ` · ${customer.overdueChequesCount} سررسید گذشته` : ''}</b></div>
        </div>
      </div>

      <form className="inline-form" onSubmit={saveProfile}>
        <label className="field">
          <span>سقف اعتبار (تومان) — خالی یا صفر یعنی بدون محدودیت</span>
          <input dir="ltr" inputMode="numeric" value={limitToman} onChange={(e) => setLimitToman(normalizeDigits(e.target.value).replace(/\D/g, ''))} placeholder="0" />
        </label>
        <label className="field">
          <span>شماره تماس</span>
          <input dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} />
        </label>
        <button className="btn primary" disabled={busy}>ذخیره پرونده</button>
      </form>

      <div className="section-bar">
        <h3>صورت‌حساب تجمیعی</h3>
        <form
          className="filter-row"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied({ from, to });
          }}
        >
          <label className="field inline"><span>از</span><input type="date" dir="ltr" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="field inline"><span>تا</span><input type="date" dir="ltr" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <button className="btn primary sm">نمایش</button>
          {(applied.from || applied.to) && (
            <button type="button" className="btn ghost sm" onClick={() => { setFrom(''); setTo(''); setApplied({ from: '', to: '' }); }}>همه دوره‌ها</button>
          )}
        </form>
      </div>

      {statement && (
        <>
          <div className="pnl-grid four">
            <article><span>جمع فروش نسیه دوره</span><b>{toman(statement.totals.salesMinor)}</b></article>
            <article><span>مرجوعی (کاهش بدهی)</span><b>{toman(statement.totals.returnsMinor)}</b></article>
            <article><span>دریافت نقدی دوره</span><b>{toman(statement.totals.cashCollectedMinor)}</b></article>
            <article><span>چک‌های ثبت‌شده دوره</span><b>{toman(statement.totals.chequesMinor)}</b></article>
          </div>

          <h3 className="sub-title">فاکتورهای نسیه</h3>
          {statement.sales.length === 0 ? (
            <p className="empty">در این دوره فاکتور نسیه‌ای ثبت نشده است.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>فاکتور</th><th>تاریخ</th><th>مبلغ کل</th><th>دریافت نقدی</th><th>مرجوعی</th><th>چک در جریان</th><th>مانده بدهی</th></tr>
                </thead>
                <tbody>
                  {statement.sales.map((sale) => (
                    <tr key={sale.id}>
                      <td className="mono" dir="ltr">{sale.receiptNo}</td>
                      <td className="muted">{formatDate(sale.createdAt)}</td>
                      <td className="num">{toman(sale.totalMinor)}</td>
                      <td className="num">{BigInt(sale.cashCollectedMinor) ? toman(sale.cashCollectedMinor) : '—'}</td>
                      <td className="num">{BigInt(sale.returnedMinor) ? toman(sale.returnedMinor) : '—'}</td>
                      <td className="num">{BigInt(sale.pendingChequesMinor) ? toman(sale.pendingChequesMinor) : '—'}</td>
                      <td className="num"><b className={BigInt(sale.outstandingMinor) > 0n ? 'neg-text' : ''}>{toman(sale.outstandingMinor)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="sub-title">ثبت چک جدید</h3>
          {openSales.length === 0 ? (
            <p className="hint">برای ثبت چک، فاکتور نسیه‌ای با مانده بدهی لازم است. اگر مانده‌ها در دوره انتخابی نیستند، فیلتر تاریخ را پاک کنید.</p>
          ) : (
            <form className="item-row cheque-form" onSubmit={registerCheque}>
              <label className="field">
                <span>فاکتور نسیه</span>
                <select
                  className="select"
                  value={chequeSaleId}
                  required
                  onChange={(e) => {
                    setChequeSaleId(e.target.value);
                    const sale = openSales.find((item) => item.id === e.target.value);
                    if (sale) setChequeAmountToman(tomanInput(sale.outstandingMinor));
                    setChequeKey(newKey());
                  }}
                >
                  <option value="">انتخاب فاکتور...</option>
                  {openSales.map((sale) => (
                    <option key={sale.id} value={sale.id}>{sale.receiptNo} — مانده {toman(sale.outstandingMinor)}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>شماره چک</span>
                <input dir="ltr" value={chequeNo} required maxLength={40} onChange={(e) => { setChequeNo(e.target.value); setChequeKey(newKey()); }} />
              </label>
              <label className="field">
                <span>بانک (اختیاری)</span>
                <input value={bankName} maxLength={80} onChange={(e) => { setBankName(e.target.value); setChequeKey(newKey()); }} />
              </label>
              <label className="field">
                <span>مبلغ (تومان)</span>
                <input dir="ltr" inputMode="numeric" value={chequeAmountToman} required onChange={(e) => { setChequeAmountToman(normalizeDigits(e.target.value).replace(/\D/g, '')); setChequeKey(newKey()); }} />
              </label>
              <label className="field">
                <span>سررسید</span>
                <input type="date" dir="ltr" value={dueDate} required onChange={(e) => { setDueDate(e.target.value); setChequeKey(newKey()); }} />
              </label>
              <button className="btn primary" disabled={busy}>ثبت چک</button>
            </form>
          )}

          <h3 className="sub-title">چک‌های مشتری</h3>
          {statement.cheques.length === 0 ? (
            <p className="empty">چکی برای این مشتری ثبت نشده است.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>شماره چک</th><th>بانک</th><th>فاکتور</th><th>مبلغ</th><th>سررسید</th><th>وضعیت</th><th>عملیات</th></tr>
                </thead>
                <tbody>
                  {statement.cheques.map((cheque) => (
                    <tr key={cheque.id}>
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
                            <button type="button" className="btn sm" disabled={busy} onClick={() => void chequeAction(cheque.id, 'clear')}>وصول شد</button>
                            <button type="button" className="btn ghost sm" disabled={busy} onClick={() => void chequeAction(cheque.id, 'bounce')}>برگشت</button>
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

          <h3 className="sub-title">دریافت‌های نقدی</h3>
          {statement.collections.length === 0 ? (
            <p className="empty">در این دوره دریافت نقدی ثبت نشده است.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>سند</th><th>فاکتور</th><th>مبلغ</th><th>محل دریافت</th><th>تاریخ</th></tr>
                </thead>
                <tbody>
                  {statement.collections.map((item) => (
                    <tr key={item.id}>
                      <td className="mono" dir="ltr">{item.entryNo}</td>
                      <td className="mono" dir="ltr">{item.saleReceiptNo || '—'}</td>
                      <td className="num">{toman(item.amountMinor)}</td>
                      <td><span className="badge neutral">{item.receivedTo === 'CASH' ? 'صندوق' : 'بانک'}</span></td>
                      <td className="muted">{formatDate(item.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function CustomersPage({ notify, refreshToken }: PageProps) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [limitToman, setLimitToman] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setCustomers(await api<Customer[]>('/customers'));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  async function createCustomer(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    const creditLimitMinor = limitToman.trim() === '' ? '0' : tomanToMinor(limitToman);
    if (creditLimitMinor === null) {
      setError('سقف اعتبار را به تومان و بدون اعشار وارد کنید.');
      return;
    }
    if (!name.trim()) {
      setError('نام مشتری را وارد کنید.');
      return;
    }
    setBusy(true);
    try {
      const created = await api<Customer>('/customers', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), phone: phone.trim() || undefined, creditLimitMinor }),
      });
      notify(`پرونده مشتری «${created.name}» ساخته شد`);
      setName('');
      setPhone('');
      setLimitToman('');
      await load();
      setSelectedId(created.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function reloadAll() {
    await load();
  }

  const selected = customers.find((customer) => customer.id === selectedId) ?? null;

  return (
    <div className="stack">
      <section className="panel">
        <div className="panel-head">
          <h2>پرونده مشتری جدید</h2>
          <span className="hint">سقف اعتبار فقط برای فروش نسیه اعمال می‌شود؛ صفر یعنی بدون محدودیت.</span>
        </div>
        {error && <div className="banner error" role="alert">{error}</div>}
        <form className="inline-form" onSubmit={createCustomer}>
          <label className="field">
            <span>نام مشتری</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} placeholder="مثلاً آقای رضایی" />
          </label>
          <label className="field">
            <span>شماره تماس (اختیاری)</span>
            <input dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} placeholder="09120000000" />
          </label>
          <label className="field">
            <span>سقف اعتبار (تومان)</span>
            <input dir="ltr" inputMode="numeric" value={limitToman} onChange={(e) => setLimitToman(normalizeDigits(e.target.value).replace(/\D/g, ''))} placeholder="5000000" />
          </label>
          <button className="btn primary" disabled={busy}>{busy ? 'در حال ذخیره...' : 'ایجاد پرونده'}</button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>مشتریان</h2>
          <span className="muted">{customers.length.toLocaleString('fa-IR')} مشتری</span>
        </div>
        {customers.length === 0 ? (
          <p className="empty">هنوز مشتری‌ای ثبت نشده است.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>نام</th><th>تماس</th><th>سقف اعتبار</th><th>مانده بدهی</th><th>چک در جریان</th><th>وضعیت</th><th /></tr>
              </thead>
              <tbody>
                {customers.map((customer) => (
                  <tr key={customer.id} className={selectedId === customer.id ? 'row-selected' : ''}>
                    <td><b>{customer.name}</b></td>
                    <td dir="ltr" className="muted">{customer.phone || '—'}</td>
                    <td className="num">{BigInt(customer.creditLimitMinor) > 0n ? toman(customer.creditLimitMinor) : 'بدون محدودیت'}</td>
                    <td className="num"><b className={BigInt(customer.outstandingMinor) > 0n ? 'neg-text' : ''}>{toman(customer.outstandingMinor)}</b></td>
                    <td className="num">
                      {toman(customer.pendingChequesMinor)}
                      {customer.overdueChequesCount > 0 && <span className="badge danger overdue-badge">{customer.overdueChequesCount.toLocaleString('fa-IR')} سررسید گذشته</span>}
                    </td>
                    <td><span className={`badge ${customer.isActive ? 'ok' : 'neutral'}`}>{customer.isActive ? 'فعال' : 'غیرفعال'}</span></td>
                    <td>
                      <button type="button" className="btn sm" onClick={() => setSelectedId(selectedId === customer.id ? null : customer.id)}>
                        {selectedId === customer.id ? 'بستن صورت‌حساب' : 'صورت‌حساب'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selected && (
        <section className="panel">
          <StatementPanel key={selected.id} customer={selected} onChanged={() => void reloadAll()} notify={notify} />
        </section>
      )}
    </div>
  );
}
