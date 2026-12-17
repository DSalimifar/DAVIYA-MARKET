import { useCallback, useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { api } from '../api';
import { formatDate, formatQty, newKey, normalizeDigits, paymentLabel, qtyToScaled, saleStatusLabel, scaledToQtyInput, toman, tomanToMinor } from '../format';
import type { PageProps, Sale } from '../types';

const CAN_RETURN = ['OWNER', 'ADMIN', 'MANAGER'];
const CAN_SETTLE = ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'];

export default function SalesPage({ user, onChanged, notify, refreshToken }: PageProps) {
  const [sales, setSales] = useState<Sale[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [returnQty, setReturnQty] = useState<Record<string, string>>({});
  const [settleAmount, setSettleAmount] = useState('');
  const [settleTo, setSettleTo] = useState<'BANK' | 'CASH'>('BANK');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setSales(await api<Sale[]>('/sales'));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  function toggle(sale: Sale) {
    setError('');
    setReturnQty({});
    setSettleAmount('');
    setSettleTo('BANK');
    setOpenId((current) => (current === sale.id ? null : sale.id));
  }

  async function submitSettle(sale: Sale) {
    setError('');
    const amountMinor = tomanToMinor(settleAmount);
    if (amountMinor === null || amountMinor === '0') {
      setError('مبلغ دریافتی از مشتری را به تومان و بزرگ‌تر از صفر وارد کنید.');
      return;
    }
    if (BigInt(amountMinor) > BigInt(sale.receivableRemainingMinor)) {
      setError('مبلغ دریافتی بیشتر از مانده بدهی این فاکتور است.');
      return;
    }
    setBusy(true);
    try {
      const result = await api<{ entryNo: string }>(`/sales/${sale.id}/settle`, {
        method: 'POST',
        body: JSON.stringify({ amountMinor, receivedTo: settleTo, idempotencyKey: newKey() }),
      });
      notify(`دریافت ${toman(amountMinor)} از ${sale.customerName || 'مشتری'} ثبت شد (${result.entryNo})`);
      setSettleAmount('');
      await load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitReturn(sale: Sale) {
    setError('');
    const items: Array<{ saleItemId: string; quantity: string }> = [];
    for (const item of sale.items) {
      const raw = returnQty[item.id];
      if (!raw || !raw.trim()) continue;
      const qty = qtyToScaled(raw);
      const refundable = qtyToScaled(item.refundableQty) ?? 0n;
      if (qty === null || qty <= 0n) {
        setError(`تعداد مرجوعی «${item.name}» نامعتبر است.`);
        return;
      }
      if (qty > refundable) {
        setError(`تعداد مرجوعی «${item.name}» بیشتر از باقی‌مانده فاکتور (${formatQty(item.refundableQty)}) است.`);
        return;
      }
      items.push({ saleItemId: item.id, quantity: normalizeDigits(raw).trim() });
    }
    if (!items.length) {
      setError('تعداد کالاهای مرجوعی را وارد کنید.');
      return;
    }
    setBusy(true);
    try {
      const result = await api<{ returnNo: string; totalMinor: string }>(`/sales/${sale.id}/returns`, {
        method: 'POST',
        body: JSON.stringify({ items, idempotencyKey: newKey() }),
      });
      notify(`مرجوعی ${result.returnNo} به مبلغ ${toman(result.totalMinor)} ثبت شد`);
      setOpenId(null);
      setReturnQty({});
      await load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>فاکتورهای فروش</h2>
        <span className="muted">{formatQty(sales.length)} فاکتور اخیر</span>
      </div>
      {error && <div className="banner error" role="alert">{error}</div>}
      {sales.length === 0 ? (
        <p className="empty">هنوز فروشی ثبت نشده است.</p>
      ) : (
        <div className="record-list">
          {sales.map((sale) => {
            const open = openId === sale.id;
            const canReturn = CAN_RETURN.includes(user.role) && sale.items.some((item) => Number(item.refundableQty) > 0);
            const remaining = BigInt(sale.receivableRemainingMinor);
            const isCredit = sale.paymentMethod === 'CREDIT';
            const canSettle = isCredit && remaining > 0n && CAN_SETTLE.includes(user.role);
            return (
              <article key={sale.id} className={`record-card${open ? ' open' : ''}`}>
                <button type="button" className="record-head" aria-expanded={open} onClick={() => toggle(sale)}>
                  <span className="record-no">{sale.receiptNo}</span>
                  <span className="record-date">{formatDate(sale.createdAt)}</span>
                  <span className={`badge${sale.status === 'POSTED' ? ' ok' : ' warn'}`}>{saleStatusLabel[sale.status] ?? sale.status}</span>
                  <span className="badge neutral">{paymentLabel[sale.paymentMethod]}{sale.paymentMethod === 'KALABARG' && sale.kalabargTxnId ? ' · آزمایشی/درگاه' : ''}</span>
                  {isCredit && sale.customerName && <span className="badge blue">{sale.customerName}</span>}
                  {isCredit && remaining > 0n && <span className="badge warn">مانده: {toman(remaining)}</span>}
                  <b className="record-total">{toman(sale.totalMinor)}</b>
                </button>
                {open && (
                  <div className="record-body">
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>کالا</th>
                            <th>تعداد</th>
                            <th>قیمت واحد</th>
                            <th>جمع</th>
                            <th>مرجوع‌شده</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sale.items.map((item) => (
                            <tr key={item.id}>
                              <td><b>{item.name}</b></td>
                              <td className="num">{formatQty(item.qty)}</td>
                              <td className="num">{toman(item.unitPriceMinor)}</td>
                              <td className="num">{toman(item.lineTotalMinor)}</td>
                              <td className="num">{Number(item.returnedQty) > 0 ? formatQty(item.returnedQty) : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {sale.kalabargTxnId && <p className="hint">شناسه تراکنش کالابرگ: <span dir="ltr">{sale.kalabargTxnId}</span></p>}
                    {isCredit && (
                      <div className="credit-summary">
                        <span>فروش نسیه به <b>{sale.customerName || 'مشتری'}</b></span>
                        <span>دریافت‌شده: <b>{toman(sale.settledMinor)}</b></span>
                        <span>مانده بدهی مشتری: <b className={remaining > 0n ? 'neg-text' : ''}>{toman(remaining)}</b></span>
                      </div>
                    )}
                    {canSettle && (
                      <div className="settle-box">
                        <h3>ثبت دریافت از مشتری</h3>
                        <div className="settle-row">
                          <label className="field">
                            <span>مبلغ دریافتی (تومان)</span>
                            <input
                              dir="ltr"
                              inputMode="numeric"
                              placeholder={String(Math.trunc(Number(remaining) / 10))}
                              value={settleAmount}
                              onChange={(e) => setSettleAmount(normalizeDigits(e.target.value).replace(/\D/g, ''))}
                            />
                          </label>
                          <div className="field">
                            <span>واریز به حساب</span>
                            <div className="pay-methods" role="group" aria-label="حساب دریافت‌کننده">
                              <button type="button" className={`seg-btn${settleTo === 'BANK' ? ' active' : ''}`} aria-pressed={settleTo === 'BANK'} onClick={() => setSettleTo('BANK')}>بانک / کارت‌خوان</button>
                              <button type="button" className={`seg-btn${settleTo === 'CASH' ? ' active' : ''}`} aria-pressed={settleTo === 'CASH'} onClick={() => setSettleTo('CASH')}>صندوق</button>
                            </div>
                          </div>
                          <div className="settle-actions">
                            <button
                              type="button"
                              className="btn ghost sm"
                              onClick={() => setSettleAmount(String(Math.trunc(Number(remaining) / 10)))}
                            >
                              تمام مانده
                            </button>
                            <button type="button" className="btn primary" disabled={busy} onClick={() => void submitSettle(sale)}>
                              {busy ? 'در حال ثبت...' : 'ثبت دریافت'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                    {sale.returns.length > 0 && (
                      <div className="chip-row">
                        {sale.returns.map((r) => (
                          <span key={r.id} className="chip">مرجوعی {r.returnNo} — {toman(r.totalMinor)} — {formatDate(r.createdAt)}</span>
                        ))}
                      </div>
                    )}

                    {canReturn && (
                      <div className="return-box">
                        <h3><RotateCcw size={15} aria-hidden="true" /> ثبت مرجوعی</h3>
                        <p className="hint">
                          {isCredit
                            ? 'تعداد مرجوعی هر کالا را وارد کنید؛ کالا به انبار برمی‌گردد و مبلغ ابتدا از بدهی نسیه مشتری کم می‌شود و اگر بیشتر از مانده بدهی باشد، مابقی از صندوق به مشتری پرداخت می‌شود.'
                            : `تعداد مرجوعی هر کالا را وارد کنید؛ کالا به انبار برمی‌گردد و مبلغ به همان روش پرداخت (${paymentLabel[sale.paymentMethod]}) برمی‌گردد.`}
                        </p>
                        <div className="return-rows">
                          {sale.items.filter((item) => Number(item.refundableQty) > 0).map((item) => (
                            <label key={item.id} className="return-row">
                              <span>{item.name} <small className="muted">(قابل مرجوع: {formatQty(item.refundableQty)})</small></span>
                              <input
                                dir="ltr"
                                inputMode="decimal"
                                placeholder="0"
                                value={returnQty[item.id] ?? ''}
                                onChange={(e) => setReturnQty((current) => ({ ...current, [item.id]: normalizeDigits(e.target.value).replace(/[^\d.]/g, '') }))}
                              />
                              <button
                                type="button"
                                className="btn ghost sm"
                                onClick={() => setReturnQty((current) => ({ ...current, [item.id]: scaledToQtyInput(qtyToScaled(item.refundableQty) ?? 0n) }))}
                              >
                                همه
                              </button>
                            </label>
                          ))}
                        </div>
                        <button type="button" className="btn primary" disabled={busy} onClick={() => void submitReturn(sale)}>
                          {busy ? 'در حال ثبت...' : 'ثبت مرجوعی'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
