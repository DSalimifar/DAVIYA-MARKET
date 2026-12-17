import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { formatQty, normalizeDigits, qtyToScaled, toman, tomanToMinor } from '../format';
import type { PageProps, Product } from '../types';

interface ProductForm {
  name: string;
  barcode: string;
  unit: string;
  priceToman: string;
  costToman: string;
  stockQty: string;
  minStock: string;
  kalabargEligible: boolean;
}

const EMPTY_FORM: ProductForm = {
  name: '',
  barcode: '',
  unit: 'عدد',
  priceToman: '',
  costToman: '',
  stockQty: '0',
  minStock: '0',
  kalabargEligible: true,
};

const decimalChars = (value: string) =>
  normalizeDigits(value)
    .replace(/[^\d.]/g, '')
    .replace(/(\..*)\./g, '$1');

export default function ProductsPage({ onChanged, notify, refreshToken }: PageProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [form, setForm] = useState<ProductForm>(EMPTY_FORM);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setProducts(await api<Product[]>('/products'));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  function setField<K extends keyof ProductForm>(key: K, value: ProductForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    const priceMinor = tomanToMinor(form.priceToman);
    if (priceMinor === null) {
      setError('قیمت فروش را به تومان و بدون اعشار وارد کنید.');
      return;
    }
    const costMinor = form.costToman.trim() === '' ? '0' : tomanToMinor(form.costToman);
    if (costMinor === null) {
      setError('قیمت خرید را به تومان و بدون اعشار وارد کنید.');
      return;
    }
    const stockQty = normalizeDigits(form.stockQty || '0').trim() || '0';
    const minStock = normalizeDigits(form.minStock || '0').trim() || '0';
    if (qtyToScaled(stockQty) === null || qtyToScaled(minStock) === null) {
      setError('موجودی و حداقل موجودی باید عدد مثبت با حداکثر ۳ رقم اعشار باشند.');
      return;
    }
    setBusy(true);
    try {
      await api('/products', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          barcode: form.barcode.trim(),
          unit: form.unit.trim() || 'عدد',
          priceMinor,
          costMinor,
          stockQty,
          minStock,
          kalabargEligible: form.kalabargEligible,
        }),
      });
      notify(`کالای «${form.name.trim()}» ثبت شد`);
      setForm({ ...EMPTY_FORM, unit: form.unit || 'عدد', kalabargEligible: form.kalabargEligible });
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
          <h2>ثبت کالای جدید</h2>
          <span className="hint">موجودی اولیه به‌طور خودکار با سند «موجودی کالا / سرمایه» ثبت می‌شود.</span>
        </div>
        {error && <div className="banner error" role="alert">{error}</div>}
        <form className="form-grid" onSubmit={submit}>
          <label className="field span-2">
            <span>نام کالا</span>
            <input value={form.name} onChange={(e) => setField('name', e.target.value)} required maxLength={120} placeholder="مثلاً برنج ایرانی ۱ کیلویی" />
          </label>
          <label className="field">
            <span>بارکد</span>
            <input dir="ltr" value={form.barcode} onChange={(e) => setField('barcode', normalizeDigits(e.target.value).replace(/\s/g, ''))} required maxLength={64} placeholder="6260000000001" />
          </label>
          <label className="field">
            <span>واحد</span>
            <input value={form.unit} onChange={(e) => setField('unit', e.target.value)} required maxLength={20} />
          </label>
          <label className="field">
            <span>قیمت فروش (تومان)</span>
            <input dir="ltr" inputMode="numeric" value={form.priceToman} onChange={(e) => setField('priceToman', normalizeDigits(e.target.value).replace(/\D/g, ''))} required placeholder="85000" />
          </label>
          <label className="field">
            <span>قیمت خرید / بهای تمام‌شده (تومان)</span>
            <input dir="ltr" inputMode="numeric" value={form.costToman} onChange={(e) => setField('costToman', normalizeDigits(e.target.value).replace(/\D/g, ''))} placeholder="72000" />
          </label>
          <label className="field">
            <span>موجودی اولیه</span>
            <input dir="ltr" inputMode="decimal" value={form.stockQty} onChange={(e) => setField('stockQty', decimalChars(e.target.value))} />
          </label>
          <label className="field">
            <span>حداقل موجودی (هشدار کمبود)</span>
            <input dir="ltr" inputMode="decimal" value={form.minStock} onChange={(e) => setField('minStock', decimalChars(e.target.value))} />
          </label>
          <label className="check-field span-2">
            <input type="checkbox" checked={form.kalabargEligible} onChange={(e) => setField('kalabargEligible', e.target.checked)} />
            <span>مشمول پرداخت با کالابرگ</span>
          </label>
          <div className="form-actions span-2">
            <button className="btn primary" disabled={busy}>{busy ? 'در حال ذخیره...' : 'ذخیره کالا'}</button>
          </div>
        </form>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>کالاهای فروشگاه</h2>
          <span className="muted">{formatQty(products.length)} کالا</span>
        </div>
        {products.length === 0 ? (
          <p className="empty">هنوز کالایی ثبت نشده است.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>بارکد</th>
                  <th>نام کالا</th>
                  <th>قیمت فروش</th>
                  <th>بهای تمام‌شده</th>
                  <th>موجودی</th>
                  <th>وضعیت</th>
                  <th>کالابرگ</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => {
                  const stock = Number(product.stockQty);
                  const min = Number(product.minStock);
                  const state: [string, string] = stock <= 0 ? ['danger', 'ناموجود'] : stock <= min ? ['warn', 'کم‌موجود'] : ['ok', 'کافی'];
                  return (
                    <tr key={product.id}>
                      <td dir="ltr" className="mono">{product.barcode}</td>
                      <td><b>{product.name}</b></td>
                      <td className="num">{toman(product.priceMinor)}</td>
                      <td className="num muted">{Number(product.costMinor) > 0 ? toman(product.costMinor) : '—'}</td>
                      <td className="num">{formatQty(product.stockQty)} <small className="muted">{product.unit}</small></td>
                      <td><span className={`badge ${state[0]}`}>{state[1]}</span></td>
                      <td>{product.kalabargEligible ? 'بله' : <span className="muted">خیر</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
