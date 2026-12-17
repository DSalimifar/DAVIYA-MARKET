import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Minus, Plus, ScanBarcode, Search, Trash2 } from 'lucide-react';
import { api } from '../api';
import { formatQty, lineTotal, newKey, normalizeDigits, paymentLabel, qtyToScaled, scaledToQtyInput, toman } from '../format';
import type { Customer, KalabargStatus, PageProps, PaymentMethodValue, Product } from '../types';

interface CheckoutResult {
  id: string;
  receiptNo: string;
  totalMinor: string;
  paymentMethod: PaymentMethodValue;
  customerName?: string | null;
  kalabargTxnId?: string | null;
  createdAt: string;
}

const PAY_METHODS: Array<{ id: PaymentMethodValue; label: string }> = [
  { id: 'CASH', label: 'نقدی' },
  { id: 'POS_CARD', label: 'کارت‌خوان' },
  { id: 'CREDIT', label: 'نسیه' },
  { id: 'KALABARG', label: 'کالابرگ' },
];

export default function PosPage({ onChanged, notify, refreshToken }: PageProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [kalabarg, setKalabarg] = useState<KalabargStatus | null>(null);
  const [query, setQuery] = useState('');
  const [cart, setCart] = useState<Record<string, string>>({});
  const [method, setMethod] = useState<PaymentMethodValue>('CASH');
  const [kalabargCode, setKalabargCode] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => newKey());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<CheckoutResult | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [productRows, status, customerRows] = await Promise.all([
        api<Product[]>('/products'),
        api<KalabargStatus>('/kalabarg/status'),
        api<Customer[]>('/customers'),
      ]);
      setProducts(productRows);
      setKalabarg(status);
      setCustomers(customerRows.filter((customer) => customer.isActive));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  useEffect(() => {
    if (!receipt) searchRef.current?.focus();
  }, [receipt]);

  const filtered = useMemo(() => {
    const text = normalizeDigits(query).trim().toLowerCase();
    if (!text) return products;
    return products.filter((p) => p.name.toLowerCase().includes(text) || p.barcode.toLowerCase().includes(text));
  }, [products, query]);

  const entries = Object.entries(cart).flatMap(([productId, qty]) => {
    const product = products.find((p) => p.id === productId);
    return product ? [{ product, qty }] : [];
  });
  const lines = entries.flatMap(({ product, qty }) => {
    const scaled = qtyToScaled(qty);
    const stock = qtyToScaled(product.stockQty) ?? 0n;
    if (scaled === null || scaled <= 0n) return [];
    return [{ product, qty, scaled, stock, total: lineTotal(product.priceMinor, qty), over: scaled > stock }];
  });
  const hasInvalidQty = entries.length > lines.length;
  const hasOverStock = lines.some((line) => line.over);
  const total = lines.reduce((sum, line) => sum + line.total, 0n);

  const codeClean = normalizeDigits(kalabargCode).trim();
  const kalabargReady = Boolean(kalabarg?.configured) && /^\d{10}$/.test(codeClean);
  const selectedCustomer = customers.find((customer) => customer.id === customerId) ?? null;
  const creditLimit = selectedCustomer ? BigInt(selectedCustomer.creditLimitMinor) : 0n;
  const creditUsed = selectedCustomer ? BigInt(selectedCustomer.outstandingMinor) : 0n;
  const creditAvailable = creditLimit > 0n ? (creditLimit > creditUsed ? creditLimit - creditUsed : 0n) : null;
  const overCreditLimit = method === 'CREDIT' && creditAvailable !== null && total > creditAvailable;
  const canPay =
    !busy &&
    lines.length > 0 &&
    !hasInvalidQty &&
    !hasOverStock &&
    (method !== 'KALABARG' || kalabargReady) &&
    (method !== 'CREDIT' || (Boolean(selectedCustomer) && !overCreditLimit));

  const resetKey = () => setIdempotencyKey(newKey());

  function updateCart(next: (current: Record<string, string>) => Record<string, string>) {
    setCart(next);
    resetKey();
    setReceipt(null);
    setError('');
  }

  function addToCart(product: Product) {
    const stock = qtyToScaled(product.stockQty) ?? 0n;
    if (stock <= 0n) return;
    updateCart((current) => {
      const currentQty = qtyToScaled(current[product.id] ?? '0') ?? 0n;
      if (currentQty >= stock) return current;
      const nextQty = currentQty + 1000n > stock ? stock : currentQty + 1000n;
      return { ...current, [product.id]: scaledToQtyInput(nextQty) };
    });
  }

  function setQty(product: Product, value: string) {
    const clean = normalizeDigits(value)
      .replace(/[^\d.]/g, '')
      .replace(/(\..*)\./g, '$1')
      .slice(0, 12);
    updateCart((current) => ({ ...current, [product.id]: clean }));
  }

  function stepQty(product: Product, delta: number) {
    const stock = qtyToScaled(product.stockQty) ?? 0n;
    updateCart((current) => {
      const currentQty = qtyToScaled(current[product.id] ?? '0') ?? 0n;
      let nextQty = currentQty + BigInt(delta) * 1000n;
      if (nextQty > stock) nextQty = stock;
      if (nextQty <= 0n) {
        const copy = { ...current };
        delete copy[product.id];
        return copy;
      }
      return { ...current, [product.id]: scaledToQtyInput(nextQty) };
    });
  }

  function removeLine(productId: string) {
    updateCart((current) => {
      const copy = { ...current };
      delete copy[productId];
      return copy;
    });
  }

  function handleSearchKey(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const code = normalizeDigits(query).trim();
    if (!code) return;
    const exact = products.find((p) => p.barcode === code);
    const target = exact ?? (filtered.length === 1 ? filtered[0] : undefined);
    if (!target) return;
    if (Number(target.stockQty) <= 0) setError(`موجودی ${target.name} تمام شده است.`);
    else addToCart(target);
    setQuery('');
  }

  function chooseMethod(next: PaymentMethodValue) {
    setMethod(next);
    setError('');
    resetKey();
  }

  async function checkout() {
    if (!canPay) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<CheckoutResult>('/sales/checkout', {
        method: 'POST',
        body: JSON.stringify({
          items: lines.map((line) => ({ productId: line.product.id, quantity: normalizeDigits(line.qty).trim() })),
          paymentMethod: method,
          idempotencyKey,
          ...(method === 'KALABARG' ? { kalabargCode: codeClean } : {}),
          ...(method === 'CREDIT' ? { customerId } : {}),
        }),
      });
      setReceipt(result);
      setCart({});
      setKalabargCode('');
      setCustomerId('');
      setIdempotencyKey(newKey());
      notify(`فاکتور ${result.receiptNo} ثبت شد`);
      onChanged();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="pos-grid">
      <div className="panel shelf">
        <div className="panel-head">
          <h2>انتخاب کالا</h2>
          <div className="search-box">
            <Search size={17} aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              placeholder="نام یا بارکد را اسکن یا جستجو کنید"
              aria-label="جستجوی کالا"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleSearchKey}
            />
            <ScanBarcode size={17} aria-hidden="true" className="search-hint-icon" />
          </div>
        </div>

        {products.length === 0 ? (
          <div className="empty">
            <b>هنوز کالایی ثبت نشده است</b>
            <p>از بخش «کالا و انبار» کالاها را وارد کنید تا در صندوق نمایش داده شوند.</p>
          </div>
        ) : filtered.length === 0 ? (
          <p className="empty">کالایی با این نام یا بارکد پیدا نشد.</p>
        ) : (
          <div className="product-grid">
            {filtered.map((product) => {
              const stock = Number(product.stockQty);
              const out = stock <= 0;
              const low = !out && stock <= Number(product.minStock);
              return (
                <article key={product.id} className={`product-card${out ? ' out' : ''}`}>
                  <div className="product-info">
                    <b>{product.name}</b>
                    <small>{product.barcode}</small>
                  </div>
                  <div className="product-meta">
                    <span className="price">{toman(product.priceMinor)}</span>
                    <span className={`stock-note${out ? ' danger' : low ? ' warn' : ''}`}>
                      {out ? 'ناموجود' : `موجودی ${formatQty(product.stockQty)} ${product.unit}`}
                    </span>
                  </div>
                  <button type="button" className="btn add-btn" disabled={out || busy} onClick={() => addToCart(product)}>
                    {out ? 'ناموجود' : (<><Plus size={15} aria-hidden="true" /> افزودن</>)}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <aside className="panel cart-panel" aria-label="سبد فروش">
        {receipt ? (
          <div className="receipt" role="status">
            <CheckCircle2 size={40} aria-hidden="true" className="receipt-icon" />
            <p className="receipt-kicker">فروش ثبت شد</p>
            <h2 className="receipt-no">{receipt.receiptNo}</h2>
            <dl className="receipt-rows">
              <div><dt>مبلغ کل</dt><dd>{toman(receipt.totalMinor)}</dd></div>
              <div><dt>روش پرداخت</dt><dd>{paymentLabel[receipt.paymentMethod]}{receipt.paymentMethod === 'KALABARG' ? ' (آزمایشی/درگاه)' : ''}</dd></div>
              {receipt.paymentMethod === 'CREDIT' && receipt.customerName && <div><dt>مشتری (نسیه)</dt><dd>{receipt.customerName}</dd></div>}
              {receipt.kalabargTxnId && <div><dt>شناسه تراکنش</dt><dd dir="ltr">{receipt.kalabargTxnId}</dd></div>}
            </dl>
            <button type="button" className="btn primary full" onClick={() => setReceipt(null)}>فروش بعدی</button>
          </div>
        ) : (
          <>
            <div className="panel-head">
              <h2>سبد فروش</h2>
              {entries.length > 0 && <span className="count-pill">{formatQty(entries.length)} قلم</span>}
            </div>

            {error && <div className="banner error" role="alert">{error}</div>}

            {entries.length === 0 ? (
              <div className="cart-empty">
                <p>سبد خالی است.</p>
                <small>کالا را از فهرست انتخاب کنید یا بارکد را اسکن کنید.</small>
              </div>
            ) : (
              <div className="cart-lines">
                {entries.map(({ product, qty }) => {
                  const scaled = qtyToScaled(qty);
                  const stock = qtyToScaled(product.stockQty) ?? 0n;
                  const invalid = scaled === null || scaled <= 0n;
                  const over = !invalid && scaled > stock;
                  const amount = invalid ? 0n : lineTotal(product.priceMinor, qty);
                  return (
                    <div className={`cart-line${invalid || over ? ' has-error' : ''}`} key={product.id}>
                      <div className="cart-line-head">
                        <b>{product.name}</b>
                        <button type="button" className="icon-link" aria-label={`حذف ${product.name} از سبد`} onClick={() => removeLine(product.id)}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                      <div className="cart-line-controls">
                        <div className="stepper">
                          <button type="button" aria-label="کم کردن" onClick={() => stepQty(product, -1)}><Minus size={14} /></button>
                          <input
                            className="qty-input"
                            inputMode="decimal"
                            aria-label={`تعداد ${product.name}`}
                            value={qty}
                            onChange={(e) => setQty(product, e.target.value)}
                          />
                          <button type="button" aria-label="زیاد کردن" onClick={() => stepQty(product, 1)}><Plus size={14} /></button>
                        </div>
                        <span className="cart-unit">{toman(product.priceMinor)} × {product.unit}</span>
                        <b className="cart-line-total">{invalid ? '—' : toman(amount)}</b>
                      </div>
                      {invalid && <small className="line-warn">تعداد را بزرگ‌تر از صفر وارد کنید.</small>}
                      {over && <small className="line-warn">بیشتر از موجودی ({formatQty(product.stockQty)} {product.unit})</small>}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="pay-methods" role="group" aria-label="روش پرداخت">
              {PAY_METHODS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={`seg-btn${method === option.id ? ' active' : ''}`}
                  disabled={option.id === 'KALABARG' && !kalabarg?.configured}
                  aria-pressed={method === option.id}
                  onClick={() => chooseMethod(option.id)}
                >
                  {option.label}
                  {option.id === 'KALABARG' && kalabarg?.mode === 'mock' && <em className="seg-note">آزمایشی</em>}
                </button>
              ))}
            </div>

            {method === 'CREDIT' && (
              <div className="credit-box">
                {customers.length === 0 ? (
                  <p className="hint">هنوز مشتری‌ای ثبت نشده است. مدیر یا حسابدار باید از بخش «مشتریان» پرونده مشتری بسازد.</p>
                ) : (
                  <>
                    <label className="field">
                      <span>مشتری (فروش نسیه)</span>
                      <select
                        className="select"
                        value={customerId}
                        onChange={(e) => {
                          setCustomerId(e.target.value);
                          resetKey();
                        }}
                      >
                        <option value="">انتخاب مشتری...</option>
                        {customers.map((customer) => (
                          <option key={customer.id} value={customer.id}>
                            {customer.name}{customer.phone ? ` — ${customer.phone}` : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    {selectedCustomer && (
                      <p className="hint">
                        {creditLimit > 0n
                          ? `سقف اعتبار: ${toman(creditLimit)} · مانده بدهی: ${toman(creditUsed)} · قابل استفاده: ${toman(creditAvailable ?? 0n)}`
                          : `برای این مشتری سقفی تعیین نشده (بدون محدودیت) · مانده بدهی: ${toman(creditUsed)}`}
                      </p>
                    )}
                    {overCreditLimit && <p className="line-warn">مبلغ فاکتور از اعتبار قابل استفاده این مشتری بیشتر است.</p>}
                    <p className="hint">وصول بدهی، ثبت چک و صورت‌حساب از بخش «مشتریان» انجام می‌شود.</p>
                  </>
                )}
              </div>
            )}

            {method === 'KALABARG' ? (
              <div className="kalabarg-box">
                <p className="hint">{kalabarg?.message}</p>
                <label className="field">
                  <span>کد کالابرگ (۱۰ رقم)</span>
                  <input
                    dir="ltr"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={10}
                    placeholder="1234567890"
                    value={kalabargCode}
                    onChange={(e) => {
                      setKalabargCode(normalizeDigits(e.target.value).replace(/\D/g, '').slice(0, 10));
                      resetKey();
                    }}
                  />
                </label>
              </div>
            ) : (
              <p className="hint">
                {!kalabarg?.configured
                  ? 'فروش کالابرگ غیرفعال است: برای اتصال واقعی، قرارداد پذیرندگی و اطلاعات درگاه لازم است.'
                  : kalabarg.mode === 'mock'
                    ? 'درگاه کالابرگ آزمایشی است؛ هیچ تراکنش واقعی انجام نمی‌شود.'
                    : 'درگاه کالابرگ فعال است.'}
              </p>
            )}

            <div className="cart-total">
              <span>جمع کل</span>
              <b>{toman(total)}</b>
            </div>
            <button type="button" className="btn primary full pay-btn" disabled={!canPay} onClick={() => void checkout()}>
              {busy ? 'در حال ثبت...' : 'ثبت فروش'}
            </button>
          </>
        )}
      </aside>
    </section>
  );
}
