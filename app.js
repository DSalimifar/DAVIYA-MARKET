/**
 * DAVIYA MARKET - POS & Inventory Logic (v0.1)
 * Hardened local MVP: atomic checkout/restore, barcode scanner Enter support, and duplicate-submit protection.
 */
const DaviyaApp = (() => {
  const state = { products: [], sales: [], cart: [], activeView: "pos-view", checkoutInProgress: false, restoreInProgress: false };

  const $ = (id) => document.getElementById(id);
  function formatNumber(num) { return new Intl.NumberFormat("fa-IR").format(Number(num) || 0); }
  function formatToman(num) { return `${formatNumber(num)} تومان`; }
  function escapeHtml(value) {
    return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  }
  function toast(message, type = "info") {
    const container = $("toast-container");
    if (!container) return;
    const el = document.createElement("div");
    el.className = `toast toast-${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }
  function showView(viewId) {
    state.activeView = viewId;
    document.querySelectorAll(".view-section").forEach((sec) => sec.classList.toggle("active", sec.id === viewId));
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      const active = btn.dataset.view === viewId;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    if (viewId === "products-view") renderProducts();
    if (viewId === "sales-view") renderSales();
    if (viewId === "pos-view") { renderResults(); renderCart(); }
  }
  function updateNetworkIndicator() {
    const badge = $("network-status");
    if (!badge) return;
    const online = typeof navigator !== "undefined" && navigator.onLine;
    badge.textContent = online ? "آنلاین (حالت محلی فعال)" : "آفلاین (حالت محلی فعال)";
    badge.className = `status-pill ${online ? "status-online" : "status-offline"}`;
  }
  function registerServiceWorker() {
    if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }
  function getFilteredPosProducts() {
    const query = ($("pos-search-input")?.value || "").trim().toLowerCase();
    return state.products.filter((p) => !query || String(p.name || "").toLowerCase().includes(query) || String(p.barcode || "").toLowerCase().includes(query));
  }
  function renderResults() {
    const container = $("pos-results"), countEl = $("pos-product-count");
    if (!container) return;
    const filtered = getFilteredPosProducts();
    if (countEl) countEl.textContent = `${formatNumber(filtered.length)} کالا`;
    if (!filtered.length) {
      container.innerHTML = '<p class="empty-state">کالایی مطابق جست‌وجو یافت نشد. از تب «ثبت و ویرایش کالا» کالا اضافه کنید.</p>';
      return;
    }
    container.innerHTML = filtered.map((p) => {
      const stock = Number(p.stock) || 0;
      return `<article class="product-card"><div><h3 class="product-card-title">${escapeHtml(p.name)}</h3><div class="product-card-meta">بارکد: ${escapeHtml(p.barcode)}</div><div class="product-card-meta">موجودی: ${formatNumber(stock)} ${escapeHtml(p.unit || "عدد")}</div></div><div><div class="product-card-price">${formatToman(p.price)}</div><button type="button" class="btn btn-gold btn-sm btn-block" style="margin-top:8px" data-add-barcode="${escapeHtml(p.barcode)}" ${stock <= 0 ? "disabled" : ""}>${stock <= 0 ? "ناموجود" : "افزودن به سبد"}</button></div></article>`;
    }).join("");
    container.querySelectorAll("[data-add-barcode]").forEach((btn) => btn.addEventListener("click", () => addToCart(btn.dataset.addBarcode, 1)));
  }
  function handlePosSearchEnter(event) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const input = $("pos-search-input");
    const rawQuery = (input?.value || "").trim();
    if (!rawQuery) return;
    const lower = rawQuery.toLowerCase();
    const exactBarcode = state.products.find((p) => String(p.barcode || "").trim().toLowerCase() === lower);
    if (exactBarcode) {
      addToCart(exactBarcode.barcode, 1);
      input.value = "";
      renderResults();
      return;
    }
    const filtered = getFilteredPosProducts();
    if (filtered.length === 1) {
      addToCart(filtered[0].barcode, 1);
      input.value = "";
      renderResults();
    }
  }
  function addToCart(barcodeOrId, qty = 1) {
    if (state.checkoutInProgress) return;
    const product = state.products.find((p) => p.barcode === barcodeOrId || p.id === barcodeOrId);
    if (!product) return toast("کالای مورد نظر پیدا نشد.", "error");
    const available = Number(product.stock) || 0;
    if (available <= 0) return toast(`موجودی «${product.name}» صفر است.`, "error");
    const existing = state.cart.find((c) => c.productId === product.id);
    const nextQty = (existing?.qty || 0) + qty;
    if (!Number.isFinite(nextQty) || nextQty > available) return toast(`موجودی کافی نیست (حداکثر موجود: ${formatNumber(available)}).`, "error");
    if (existing) { existing.qty = nextQty; existing.price = Number(product.price) || 0; }
    else state.cart.push({ productId: product.id, barcode: product.barcode, name: product.name, unit: product.unit || "عدد", price: Number(product.price) || 0, qty: nextQty });
    renderCart(); toast(`«${product.name}» به سبد اضافه شد.`, "success");
  }
  function updateCartQty(productId, delta) {
    if (state.checkoutInProgress) return;
    const index = state.cart.findIndex((c) => c.productId === productId);
    if (index < 0) return;
    const item = state.cart[index], product = state.products.find((p) => p.id === productId);
    const max = product ? Number(product.stock) || 0 : 0, next = item.qty + delta;
    if (next <= 0) state.cart.splice(index, 1);
    else if (next > max) return toast(`حداکثر موجودی این کالا ${formatNumber(max)} است.`, "error");
    else item.qty = next;
    renderCart();
  }
  function clearCart() { if (state.checkoutInProgress) return; state.cart = []; renderCart(); }
  function renderCart() {
    const container = $("cart-items-container"), countEl = $("cart-item-count"), totalEl = $("cart-total-amount"), checkoutBtn = $("checkout-btn");
    if (!container) return;
    const qty = state.cart.reduce((s, x) => s + Number(x.qty || 0), 0);
    const total = state.cart.reduce((s, x) => s + Number(x.qty || 0) * Number(x.price || 0), 0);
    if (countEl) countEl.textContent = formatNumber(qty);
    if (totalEl) totalEl.textContent = formatToman(total);
    if (checkoutBtn) { checkoutBtn.disabled = state.cart.length === 0 || state.checkoutInProgress; checkoutBtn.textContent = state.checkoutInProgress ? "در حال ثبت فاکتور..." : "ثبت نهایی فاکتور و کسر موجودی"; }
    if (!state.cart.length) { container.innerHTML = '<p class="empty-state">سبد خرید خالی است. کالایی را از لیست جست‌وجو اضافه کنید.</p>'; return; }
    container.innerHTML = state.cart.map((item) => `<div class="cart-item"><div class="cart-item-top"><div><strong>${escapeHtml(item.name)}</strong><div class="product-card-meta">فی: ${formatToman(item.price)}</div></div><strong>${formatToman(item.qty * item.price)}</strong></div><div class="cart-item-controls"><div class="qty-box"><button type="button" class="btn btn-outline btn-sm" data-qty-dec="${escapeHtml(item.productId)}">-</button><span class="qty-value">${formatNumber(item.qty)}</span><button type="button" class="btn btn-outline btn-sm" data-qty-inc="${escapeHtml(item.productId)}">+</button></div><button type="button" class="btn btn-ghost btn-sm" data-qty-rm="${escapeHtml(item.productId)}">حذف</button></div></div>`).join("");
    container.querySelectorAll("[data-qty-dec]").forEach((b) => b.addEventListener("click", () => updateCartQty(b.dataset.qtyDec, -1)));
    container.querySelectorAll("[data-qty-inc]").forEach((b) => b.addEventListener("click", () => updateCartQty(b.dataset.qtyInc, 1)));
    container.querySelectorAll("[data-qty-rm]").forEach((b) => b.addEventListener("click", () => { if (!state.checkoutInProgress) { state.cart = state.cart.filter((x) => x.productId !== b.dataset.qtyRm); renderCart(); } }));
  }
  function resetProductForm() {
    ["product-id-input","product-barcode-input","product-name-input","product-price-input","product-stock-input"].forEach((id) => { if ($(id)) $(id).value = ""; });
    if ($("product-unit-input")) $("product-unit-input").value = "عدد";
    if ($("product-min-stock-input")) $("product-min-stock-input").value = "5";
    if ($("product-form-heading")) $("product-form-heading").textContent = "ثبت کالای جدید";
    if ($("save-product-btn")) $("save-product-btn").textContent = "ذخیره کالا";
  }
  function startEditProduct(id) {
    const p = state.products.find((x) => x.id === id); if (!p) return;
    $("product-id-input").value = p.id; $("product-barcode-input").value = p.barcode; $("product-name-input").value = p.name;
    $("product-unit-input").value = p.unit || "عدد"; $("product-price-input").value = p.price; $("product-stock-input").value = p.stock;
    $("product-min-stock-input").value = p.minStock ?? 5; $("product-form-heading").textContent = `ویرایش کالا: ${p.name}`;
    $("save-product-btn").textContent = "به‌روزرسانی کالا"; showView("product-form-view");
  }
  async function saveProduct(event) {
    event?.preventDefault();
    try {
      const idVal = $("product-id-input").value.trim(), barcode = $("product-barcode-input").value.trim(), name = $("product-name-input").value.trim();
      const unit = $("product-unit-input").value.trim() || "عدد", price = Number($("product-price-input").value), stock = Number($("product-stock-input").value);
      const minStock = Number($("product-min-stock-input").value || 0);
      if (!barcode || !name) return toast("وارد کردن بارکد و نام کالا الزامی است.", "error");
      if (!Number.isFinite(price) || price < 0 || !Number.isFinite(stock) || stock < 0 || !Number.isFinite(minStock) || minStock < 0) return toast("قیمت، موجودی و حد هشدار باید عدد غیرمنفی باشند.", "error");
      const duplicate = state.products.find((p) => String(p.barcode).toLowerCase() === barcode.toLowerCase() && p.id !== idVal);
      if (duplicate) return toast(`بارکد «${barcode}» قبلاً برای کالای «${duplicate.name}» ثبت شده است.`, "error");
      const existing = idVal ? state.products.find((p) => p.id === idVal) : null, now = new Date().toISOString();
      const record = { id: existing?.id || `prd_${Date.now()}_${Math.random().toString(36).slice(2,7)}`, barcode, name, unit, price, stock, minStock, createdAt: existing?.createdAt || now, updatedAt: now };
      await DaviyaDB.put("products", record); state.products = await DaviyaDB.all("products");
      resetProductForm(); renderProducts(); renderResults(); toast("اطلاعات کالا با موفقیت ذخیره شد.", "success"); showView("products-view");
    } catch (err) { toast(err.message || "ذخیره کالا ناموفق بود.", "error"); }
  }
  async function deleteProduct(id) {
    const p = state.products.find((x) => x.id === id); if (!p) return;
    if (state.sales.some((s) => (s.items || []).some((i) => i.productId === id))) return toast("این کالا در سوابق فروش استفاده شده و برای حفظ تاریخچه حذف نمی‌شود.", "error");
    try {
      await DaviyaDB.remove("products", id); state.products = await DaviyaDB.all("products");
      state.cart = state.cart.filter((x) => x.productId !== id); renderProducts(); renderResults(); renderCart(); toast(`کالای «${p.name}» حذف شد.`, "success");
    } catch (err) { toast(err.message || "حذف کالا ناموفق بود.", "error"); }
  }
  function renderProducts() {
    const tbody = $("products-table-body"); if (!tbody) return;
    const q = ($("products-filter-input")?.value || "").trim().toLowerCase();
    const list = state.products.filter((p) => !q || String(p.name || "").toLowerCase().includes(q) || String(p.barcode || "").toLowerCase().includes(q));
    if (!list.length) { tbody.innerHTML = '<tr><td colspan="8" class="empty-state">کالایی برای نمایش وجود ندارد.</td></tr>'; return; }
    tbody.innerHTML = list.map((p) => {
      const stock = Number(p.stock) || 0, min = Number(p.minStock ?? 5);
      const cls = stock <= 0 ? "badge-out" : stock <= min ? "badge-low" : "badge-ok";
      const label = stock <= 0 ? "ناموجود" : stock <= min ? "کمبود موجودی" : "موجود";
      return `<tr><td>${escapeHtml(p.barcode)}</td><td><strong>${escapeHtml(p.name)}</strong></td><td>${escapeHtml(p.unit || "عدد")}</td><td>${formatNumber(p.price)}</td><td>${formatNumber(stock)}</td><td>${formatNumber(min)}</td><td><span class="badge ${cls}">${label}</span></td><td><button type="button" class="btn btn-outline btn-sm" data-edit-id="${escapeHtml(p.id)}">ویرایش</button> <button type="button" class="btn btn-danger-outline btn-sm" data-del-id="${escapeHtml(p.id)}">حذف</button></td></tr>`;
    }).join("");
    tbody.querySelectorAll("[data-edit-id]").forEach((b) => b.addEventListener("click", () => startEditProduct(b.dataset.editId)));
    tbody.querySelectorAll("[data-del-id]").forEach((b) => b.addEventListener("click", () => deleteProduct(b.dataset.delId)));
  }
  function paymentLabel(method) { return ({ cash: "نقدی", pos: "کارت‌خوان (POS)", credit: "نسیه" })[method] || "نقدی"; }
  async function checkout() {
    if (state.checkoutInProgress) return;
    if (!state.cart.length) return toast("سبد خرید خالی است.", "error");
    const method = $("payment-method-select")?.value || "cash";
    if (method === "voucher_disabled") return toast("قابلیت کالابرگ در نسخه 0.1 غیرفعال است.", "error");
    state.checkoutInProgress = true; renderCart();
    try {
      const cartSnapshot = state.cart.map((c) => ({ ...c, qty: Number(c.qty), price: Number(c.price) }));
      if (cartSnapshot.some((x) => !Number.isFinite(x.qty) || x.qty <= 0 || !Number.isFinite(x.price) || x.price < 0)) throw new Error("تعداد یا قیمت یکی از اقلام سبد نامعتبر است.");
      const customer = ($("customer-name-input")?.value || "").trim() || "مشتری نقدی";
      const items = cartSnapshot.map((c) => ({ productId: c.productId, barcode: c.barcode, name: c.name, unit: c.unit, price: c.price, qty: c.qty, subtotal: c.qty * c.price }));
      const total = items.reduce((sum, x) => sum + x.subtotal, 0);
      const now = Date.now();
      const sale = { id: `inv_${now}_${Math.random().toString(36).slice(2,7)}`, invoiceNumber: `DM-${String(now).slice(-6)}`, createdAt: new Date(now).toISOString(), customerName: customer, paymentMethod: method, items, totalAmount: total, accountingStatus: "mvp_local_only" };
      await DaviyaDB.commitSale(sale);
      state.products = await DaviyaDB.all("products"); state.sales = await DaviyaDB.all("sales"); state.cart = [];
      if ($("customer-name-input")) $("customer-name-input").value = "";
      renderCart(); renderResults(); renderProducts(); renderSales(); toast(`فاکتور ${sale.invoiceNumber} ثبت شد.`, "success"); printReceipt(sale.id);
    } catch (err) { toast(err.message || "ثبت فاکتور ناموفق بود؛ اطلاعات فروش ذخیره نشد.", "error"); }
    finally { state.checkoutInProgress = false; renderCart(); }
  }
  function renderSales() {
    const container = $("sales-list-container"), summary = $("sales-total-summary"); if (!container) return;
    const sorted = [...state.sales].sort((a,b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const total = sorted.reduce((s,x) => s + (Number(x.totalAmount) || 0), 0);
    if (summary) summary.textContent = `تعداد فاکتور: ${formatNumber(sorted.length)} | مجموع فروش: ${formatToman(total)}`;
    if (!sorted.length) { container.innerHTML = '<p class="empty-state">هیچ فاکتور فروشی ثبت نشده است.</p>'; return; }
    container.innerHTML = sorted.map((s) => `<article class="sale-card"><div><strong>شماره فاکتور: ${escapeHtml(s.invoiceNumber)}</strong><div class="sale-meta">خریدار: ${escapeHtml(s.customerName)} | پرداخت: ${escapeHtml(paymentLabel(s.paymentMethod))}</div><div class="sale-meta">تاریخ: ${escapeHtml(new Date(s.createdAt).toLocaleString("fa-IR"))}</div></div><div style="text-align:left"><div class="product-card-price">${formatToman(s.totalAmount)}</div><button type="button" class="btn btn-outline btn-sm" style="margin-top:6px" data-print-sale="${escapeHtml(s.id)}">نمایش و چاپ رسید</button></div></article>`).join("");
    container.querySelectorAll("[data-print-sale]").forEach((b) => b.addEventListener("click", () => printReceipt(b.dataset.printSale)));
  }
  function printReceipt(id) {
    const sale = state.sales.find((s) => s.id === id), modal = $("receipt-modal"), content = $("receipt-content");
    if (!sale || !modal || !content) return;
    const rows = (sale.items || []).map((i) => `<div class="receipt-line"><span>${escapeHtml(i.name)} (${formatNumber(i.qty)} × ${formatNumber(i.price)})</span><strong>${formatToman(i.subtotal)}</strong></div>`).join("");
    content.innerHTML = `<div style="text-align:center;margin-bottom:8px"><strong>داویا مارکت (DAVIYA MARKET)</strong><div class="sale-meta">رسید فروش نسخه 0.1</div></div><div class="receipt-divider"></div><div class="receipt-line"><span>شماره فاکتور:</span><strong>${escapeHtml(sale.invoiceNumber)}</strong></div><div class="receipt-line"><span>تاریخ:</span><span>${escapeHtml(new Date(sale.createdAt).toLocaleString("fa-IR"))}</span></div><div class="receipt-line"><span>خریدار:</span><span>${escapeHtml(sale.customerName)}</span></div><div class="receipt-line"><span>نوع پرداخت:</span><span>${escapeHtml(paymentLabel(sale.paymentMethod))}</span></div><div class="receipt-divider"></div>${rows}<div class="receipt-divider"></div><div class="receipt-line" style="font-size:1rem"><strong>مبلغ قابل پرداخت:</strong><strong>${formatToman(sale.totalAmount)}</strong></div>`;
    modal.classList.remove("hidden");
  }
  function closeReceiptModal() { $("receipt-modal")?.classList.add("hidden"); }
  async function downloadBackup() {
    const payload = { app: "DAVIYA MARKET", version: "0.1", exportedAt: new Date().toISOString(), products: state.products, sales: state.sales };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }), url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = `daviya-market-backup-v0.1-${Date.now()}.json`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000); toast("فایل پشتیبان JSON دانلود شد.", "success");
  }
  async function restoreBackup(fileOrText) {
    if (state.restoreInProgress) throw new Error("بازیابی دیگری در حال اجراست.");
    let raw = "";
    const fileInput = $("restore-file-input");
    if (typeof fileOrText === "string") raw = fileOrText;
    else if (fileOrText && typeof fileOrText.text === "function") raw = await fileOrText.text();
    else {
      const file = fileInput?.files?.[0];
      if (!file) { toast("لطفاً ابتدا یک فایل پشتیبان JSON انتخاب کنید.", "error"); return; }
      if (file.size > 20 * 1024 * 1024) throw new Error("حجم فایل پشتیبان بیش از ۲۰ مگابایت است.");
      raw = await file.text();
    }
    let parsed;
    try { parsed = JSON.parse(raw); } catch (_) { throw new Error("فایل انتخاب‌شده JSON معتبر نیست."); }
    if (!parsed || parsed.app !== "DAVIYA MARKET" || !Array.isArray(parsed.products) || !Array.isArray(parsed.sales)) throw new Error("ساختار یا نام برنامه در فایل پشتیبان معتبر نیست.");
    const validRecord = (x) => x && typeof x === "object" && !Array.isArray(x) && (typeof x.id === "string" || typeof x.id === "number");
    if (!parsed.products.every(validRecord) || !parsed.sales.every(validRecord)) throw new Error("در فایل پشتیبان رکوردی بدون شناسه معتبر وجود دارد.");
    const barcodeSet = new Set();
    for (const p of parsed.products) {
      if (typeof p.barcode !== "string" || !p.barcode.trim() || typeof p.name !== "string" || !p.name.trim()) throw new Error("اطلاعات یکی از کالاهای فایل پشتیبان ناقص است.");
      const key = p.barcode.trim().toLowerCase(); if (barcodeSet.has(key)) throw new Error(`بارکد تکراری در فایل پشتیبان: ${p.barcode}`); barcodeSet.add(key);
      if (!Number.isFinite(Number(p.stock)) || Number(p.stock) < 0 || !Number.isFinite(Number(p.price)) || Number(p.price) < 0) throw new Error(`موجودی یا قیمت کالای «${p.name}» نامعتبر است.`);
    }
    for (const s of parsed.sales) {
      if (!Array.isArray(s.items) || !Number.isFinite(Number(s.totalAmount)) || Number(s.totalAmount) < 0 || !s.invoiceNumber || !s.createdAt) {
        throw new Error("ساختار یکی از فاکتورهای فایل پشتیبان نامعتبر است.");
      }
    }
    state.restoreInProgress = true;
    try {
      await DaviyaDB.replaceStores({
        products: parsed.products,
        sales: parsed.sales,
        meta: [{ id: "last_restore", restoredAt: new Date().toISOString(), sourceVersion: String(parsed.version || "unknown") }]
      });
      state.products = await DaviyaDB.all("products"); state.sales = await DaviyaDB.all("sales"); state.cart = [];
      if (fileInput) fileInput.value = "";
      renderProducts(); renderSales(); renderResults(); renderCart(); toast("اطلاعات پشتیبان با موفقیت بازیابی شد.", "success");
    } finally { state.restoreInProgress = false; }
  }
  function bindEvents() {
    document.querySelectorAll(".nav-btn").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
    $("pos-search-input")?.addEventListener("input", renderResults);
    $("pos-search-input")?.addEventListener("keydown", handlePosSearchEnter);
    $("clear-cart-btn")?.addEventListener("click", clearCart); $("checkout-btn")?.addEventListener("click", checkout);
    $("products-filter-input")?.addEventListener("input", renderProducts);
    $("go-add-product-btn")?.addEventListener("click", () => { resetProductForm(); showView("product-form-view"); });
    $("product-form")?.addEventListener("submit", saveProduct); $("reset-product-form-btn")?.addEventListener("click", resetProductForm);
    $("cancel-edit-btn")?.addEventListener("click", () => { resetProductForm(); showView("products-view"); });
    $("download-backup-btn")?.addEventListener("click", downloadBackup);
    $("restore-backup-btn")?.addEventListener("click", async () => { try { await restoreBackup(); } catch (e) { toast(e.message || "خطا در بازیابی فایل پشتیبان.", "error"); } });
    $("close-receipt-btn")?.addEventListener("click", closeReceiptModal); $("close-receipt-footer-btn")?.addEventListener("click", closeReceiptModal); $("receipt-backdrop")?.addEventListener("click", closeReceiptModal);
    $("print-receipt-btn")?.addEventListener("click", () => { if (typeof window.print === "function") window.print(); });
    window.addEventListener("online", updateNetworkIndicator); window.addEventListener("offline", updateNetworkIndicator);
  }
  async function init() {
    bindEvents(); updateNetworkIndicator(); registerServiceWorker();
    try { await DaviyaDB.open(); state.products = await DaviyaDB.all("products"); state.sales = await DaviyaDB.all("sales"); }
    catch (err) { toast(err.message || "خطا در راه‌اندازی دیتابیس محلی.", "error"); }
    renderProducts(); renderSales(); renderResults(); renderCart(); return state;
  }
  return { init, renderResults, addToCart, renderCart, saveProduct, renderProducts, checkout, renderSales, printReceipt, downloadBackup, restoreBackup, showView, toast, getState: () => state };
})();
if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", () => DaviyaApp.init());
if (typeof module !== "undefined" && module.exports) module.exports = DaviyaApp;