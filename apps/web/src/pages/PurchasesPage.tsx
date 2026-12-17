import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../api';
import { formatDate, formatQty, lineTotal, newKey, normalizeDigits, paymentLabel, qtyToScaled, toman, tomanInput, tomanToMinor } from '../format';
import type { PageProps, Product, Purchase, PurchasePaymentValue } from '../types';

interface PurchaseRow {
  productId: string;
  quantity: string;
  unitCostToman: string;
}

const EMPTY_ROW: PurchaseRow = { productId: '', quantity: '1', unitCostToman: '' };

const PAY_OPTIONS: Array<{ id: PurchasePaymentValue; label: string }> = [
  { id: 'CASH', label: 'نقدی از صندوق' },
  { id: 'BANK', label: 'بانک / کارت‌خوان' },
  { id: 'CREDIT', label: 'نسیه (حساب پرداختنی)' },
];

function PayableBox({ purchase, onPaid }: { purchase: Purchase; onPaid: (message: string) => void }) {
  const remaining = BigInt(purchase.totalMinor) - BigInt(purchase.paidMinor);
  const [amount, setAmount] = useState('');
  const [from, setFrom] = useState<'BANK' | 'CASH'>('BANK');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function pay() {
    setError('');
    const amountMinor = tomanToMinor(amount);
    if (amountMinor === null || amountMinor === '0') {
      setError('مبلغ پرداختی را به تومان و بزرگ‌تر از صفر وارد کنید.');
      return;
    }
    if (BigInt(amountMinor) > remaining) {
      setError('مبلغ پرداختی بیشتر از مانده این فاکتور است.');
      return;
    }
    setBusy(true);
    try {
      const result = await api<{ entryNo: string }>(`/purchases/${purchase.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({ amountMinor, paidFrom: from, idempotencyKey: newKey() }),
      });
      setAmount('');
      onPaid(`پرداخت ${toman(amountMinor)} به تأمین‌کننده ثبت شد (${result.entryNo})`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="settle-box">
      <h3>پرداخت به تأمین‌کننده</h3>
      {error && <div className="banner error" role="alert">{error}</div>}
      <div className="settle-row">
        <label className="field">
          <span>مبلغ پرداختی (تومان)</span>
          <input
            dir="ltr"
            inputMode="numeric"
            placeholder={String(Math.trunc(Number(remaining) / 10))}
            value={amount}
            onChange={(e) => setAmount(normalizeDigits(e.target.value).replace(/\D/g, ''))}
          />
        </label>
        <div className="field">
          <span>پرداخت از</span>
          <div className="pay-methods" role="group" aria-label="محل پرداخت">
            <button type="button" className={`seg-btn${from === 'BANK' ? ' active' : ''}`} aria-pressed={from === 'BANK'} onClick={() => setFrom('BANK')}>بانک / کارت‌خوان</button>
            <button type="button" className={`seg-btn${from === 'CASH' ? ' active' : ''}`} aria-pressed={from === 'CASH'} onClick={() => setFrom('CASH')}>صندوق</button>
          </div>
        </div>
        <div className="settle-actions">
          <button type="button" className="btn ghost sm" onClick={() => setAmount(String(Math.trunc(Number(remaining) / 10)))}>تمام مانده</button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void pay()}>
            {busy ? 'در حال ثبت...' : 'ثبت پرداخت'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function PurchasesPage({ onChanged, notify, refreshToken }: PageProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [supplierName, setSupplierName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PurchasePaymentValue>('CREDIT');
  const [rows, setRows] = useState<PurchaseRow[]>([{ ...EMPTY_ROW }]);
  const [idempotencyKey, setIdempotencyKey] = useState(() => newKey());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [productRows, purchaseRows] = await Promise.all([api<Product[]>('/products'), api<Purchase[]>('/purchases')]);
      setProducts(productRows);
      setPurchases(purchaseRows);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  const totalMinor = useMemo(
    () =>
      rows.reduce((sum, row) => {
        if (!row.productId) return sum;
        const unitMinor = tomanToMinor(row.unitCostToman);
        const qty = qtyToScaled(row.quantity);
        if (unitMinor === null || qty === null || qty <= 0n) return sum;
        return sum + lineTotal(unitMinor, row.quantity);
      }, 0n),
    [rows],
  );

  function updateRow(index: number, patch: Partial<PurchaseRow>) {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
    setIdempotencyKey(newKey());
    setError('');
  }

  function selectProduct(index: number, productId: string) {
    const product = products.find((item) => item.id === productId);
    const prefillCost = product && rows[index].unitCostToman.trim() === '' ? { unitCostToman: tomanInput(product.costMinor) } : {};
    updateRow(index, { productId, ...prefillCost });
  }

  function addRow() {
    setRows((current) => [...current, { ...EMPTY_ROW }]);
  }

  function removeRow(index: number) {
    setRows((current) => (current.length === 1 ? [{ ...EMPTY_ROW }] : current.filter((_, i) => i !== index)));
    setIdempotencyKey(newKey());
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    const filled = rows.filter((row) => row.productId);
    if (!filled.length) {
      setError('حداقل یک کالا برای فاکتور خرید انتخاب کنید.');
      return;
    }
    const items: Array<{ productId: string; quantity: string; unitCostMinor: string }> = [];
    for (const row of filled) {
      const quantity = normalizeDigits(row.quantity).trim();
      const qty = qtyToScaled(quantity);
      if (qty === null || qty <= 0n) {
        setError('تعداد خرید باید بزرگ‌تر از صفر باشد.');
        return;
      }
      const unitCostMinor = tomanToMinor(row.unitCostToman);
      if (unitCostMinor === null || unitCostMinor === '0') {
        setError('قیمت خرید هر کالا را به تومان و بزرگ‌تر از صفر وارد کنید.');
        return;
      }
      items.push({ productId: row.productId, quantity, unitCostMinor });
    }
    setBusy(true);
    try {
      const created = await api<Purchase>('/purchases', {
        method: 'POST',
        body: JSON.stringify({
          supplierName: supplierName.trim() || undefined,
          paymentMethod,
          idempotencyKey,
          items,
        }),
      });
      notify(`فاکتور خرید ${created.purchaseNo} ثبت شد`);
      setRows([{ ...EMPTY_ROW }]);
      setSupplierName('');
      setPaymentMethod('CREDIT');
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
    <div className="stack">
      <section className="panel">
        <div className="panel-head">
          <h2>ثبت فاکتور خرید</h2>
          <span className="hint">با ثبت خرید، موجودی زیاد و بهای میانگین موزون هر کالا به‌روز می‌شود.</span>
        </div>
        {error && <div className="banner error" role="alert">{error}</div>}
        {products.length === 0 && <div className="banner info">ابتدا از بخش «کالا و انبار» کالاها را ثبت کنید.</div>}
        <form onSubmit={submit}>
          <div className="form-grid">
            <label className="field span-2">
              <span>نام تأمین‌کننده (اختیاری)</span>
              <input value={supplierName} onChange={(e) => { setSupplierName(e.target.value); setIdempotencyKey(newKey()); }} maxLength={120} placeholder="مثلاً پخش مواد غذایی البرز" />
            </label>
            <div className="field span-2">
              <span>نحوه پرداخت</span>
              <div className="pay-methods" role="group" aria-label="نحوه پرداخت خرید">
                {PAY_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`seg-btn${paymentMethod === option.id ? ' active' : ''}`}
                    aria-pressed={paymentMethod === option.id}
                    onClick={() => { setPaymentMethod(option.id); setIdempotencyKey(newKey()); }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="item-rows">
            {rows.map((row, index) => {
              const unitMinor = tomanToMinor(row.unitCostToman);
              const qty = qtyToScaled(row.quantity);
              const rowTotal = row.productId && unitMinor !== null && qty !== null && qty > 0n ? lineTotal(unitMinor, row.quantity) : 0n;
              return (
                <div className="item-row" key={index}>
                  <label className="field">
                    <span>کالا</span>
                    <select className="select" value={row.productId} required onChange={(e) => selectProduct(index, e.target.value)}>
                      <option value="">انتخاب کالا...</option>
                      {products.map((product) => (
                        <option key={product.id} value={product.id}>
                          {product.name} — موجودی {formatQty(product.stockQty)} {product.unit}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>تعداد</span>
                    <input dir="ltr" inputMode="decimal" value={row.quantity} required onChange={(e) => updateRow(index, { quantity: normalizeDigits(e.target.value).replace(/[^\d.]/g, '') })} />
                  </label>
                  <label className="field">
                    <span>قیمت خرید واحد (تومان)</span>
                    <input dir="ltr" inputMode="numeric" value={row.unitCostToman} required onChange={(e) => updateRow(index, { unitCostToman: normalizeDigits(e.target.value).replace(/\D/g, '') })} />
                  </label>
                  <div className="item-row-total">
                    <span>جمع ردیف</span>
                    <b>{toman(rowTotal)}</b>
                  </div>
                  <button type="button" className="btn ghost icon-only remove-row" aria-label="حذف ردیف" onClick={() => removeRow(index)}>
                    <Trash2 size={16} />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="form-foot">
            <button type="button" className="btn ghost" onClick={addRow} disabled={products.length === 0}>
              <Plus size={16} aria-hidden="true" /> افزودن ردیف
            </button>
            <div className="form-total">
              <span>جمع فاکتور</span>
              <b>{toman(totalMinor)}</b>
              <button className="btn primary" disabled={busy || products.length === 0}>{busy ? 'در حال ثبت...' : 'ثبت فاکتور خرید'}</button>
            </div>
          </div>
        </form>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>فاکتورهای خرید</h2>
          <span className="muted">{formatQty(purchases.length)} فاکتور اخیر</span>
        </div>
        {purchases.length === 0 ? (
          <p className="empty">هنوز فاکتور خریدی ثبت نشده است.</p>
        ) : (
          <div className="record-list">
            {purchases.map((purchase) => {
              const unpaid = BigInt(purchase.totalMinor) - BigInt(purchase.paidMinor);
              return (
                <article key={purchase.id} className="record-card static">
                  <div className="record-head as-div">
                    <span className="record-no">{purchase.purchaseNo}</span>
                    <span className="record-date">{formatDate(purchase.createdAt)}</span>
                    <span className="badge neutral">{paymentLabel[purchase.paymentMethod]}</span>
                    <span className="muted">{purchase.supplierName || 'بدون نام تأمین‌کننده'}</span>
                    <b className="record-total">{toman(purchase.totalMinor)}</b>
                  </div>
                  <div className="record-body">
                    <div className="chip-row">
                      {purchase.items.map((item) => (
                        <span key={item.id} className="chip">
                          {item.name} × {formatQty(item.qty)} به {toman(item.unitCostMinor)} = {toman(item.lineTotalMinor)}
                        </span>
                      ))}
                    </div>
                    {unpaid > 0n && (
                      <>
                        <p className="hint">مانده پرداخت‌نشده (حساب پرداختنی به تأمین‌کننده): {toman(unpaid)}</p>
                        <PayableBox
                          purchase={purchase}
                          onPaid={(message) => {
                            notify(message);
                            void load();
                            onChanged();
                          }}
                        />
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
