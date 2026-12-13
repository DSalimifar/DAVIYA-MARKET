/**
 * DAVIYA MARKET - POS & Inventory Logic (v0.1)
 */
const DaviyaApp = (() => {
  const state = {
    products: [],
    sales: [],
    cart: [],
    activeView: "pos-view",
  };

  function formatNumber(num) {
    const n = Number(num) || 0;
    return new Intl.NumberFormat("fa-IR").format(n);
  }

  function formatToman(num) {
    return `${formatNumber(num)} تومان`;
  }

  function escapeHtml(text) {
    return String(text ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function toast(message, type = "info") {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const el = document.createElement("div");
    el.className = `toast toast-${type}`;
    el.textContent = message;
    container.appendChild(el);

    setTimeout(() => {
      el.remove();
    }, 3400);
  }

  function showView(viewId) {
    state.activeView = viewId;
    document.querySelectorAll(".view-section").forEach((sec) => {
      sec.classList.toggle("active", sec.id === viewId);
    });
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      const isTarget = btn.dataset.view === viewId;
      btn.classList.toggle("active", isTarget);
      btn.setAttribute("aria-selected", String(isTarget));
    });

    if (viewId === "products-view") {
      renderProducts();
    } else if (viewId === "sales-view") {
      renderSales();
    } else if (viewId === "pos-view") {
      renderResults();
      renderCart();
    }
  }

  function updateNetworkIndicator() {
    const badge = document.getElementById("network-status");
    if (!badge) return;
    const online = typeof navigator !== "undefined" && navigator.onLine;
    badge.textContent = online ? "آنلاین (حالت محلی فعال)" : "آفلاین (حالت محلی فعال)";
    badge.className = `status-pill ${online ? "status-online" : "status-offline"}`;
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
      navigator.serviceWorker.register("./sw.js").catch(() => {
        // Ignore SW errors in restricted environments
      });
    }
  }

  function renderResults() {
    const container = document.getElementById("pos-results");
    const countEl = document.getElementById("pos-product-count");
    const searchInput = document.getElementById("pos-search-input");
    if (!container) return;

    const query = (searchInput?.value || "").trim().toLowerCase();
    const filtered = state.products.filter((p) => {
      if (!query) return true;
      return (
        String(p.name || "").toLowerCase().includes(query) ||
        String(p.barcode || "").toLowerCase().includes(query)
      );
    });

    if (countEl) {
      countEl.textContent = `${formatNumber(filtered.length)} کالا`;
    }

    if (filtered.length === 0) {
      container.innerHTML =
        '<p class="empty-state">کالایی مطابق جست‌وجو یافت نشد. از تب «ثبت و ویرایش کالا» کالا اضافه کنید.</p>';
      return;
    }

    container.innerHTML = filtered
      .map((item) => {
        const stock = Number(item.stock) || 0;
        const outOfStock = stock <= 0;
        return `
          <article class="product-card">
            <div>
              <h3 class="product-card-title">${escapeHtml(item.name)}</h3>
              <div class="product-card-meta">بارکد: ${escapeHtml(item.barcode)}</div>
              <div class="product-card-meta">موجودی: ${formatNumber(stock)} ${escapeHtml(item.unit || "عدد")}</div>
            </div>
            <div>
              <div class="product-card-price">${formatToman(item.price)}</div>
              <button
                type="button"
                class="btn btn-gold btn-sm btn-block"
                style="margin-top: 8px;"
                data-add-barcode="${escapeHtml(item.barcode)}"
                ${outOfStock ? "disabled" : ""}
              >
                ${outOfStock ? "ناموجود" : "افزودن به سبد"}
              </button>
            </div>
          </article>
        `;
      })
      .join("");

    container.querySelectorAll("[data-add-barcode]").forEach((btn) => {
      btn.addEventListener("click", () => addToCart(btn.dataset.addBarcode, 1));
    });
  }

  function addToCart(barcodeOrId, qty = 1) {
    const product = state.products.find(
      (p) => p.barcode === barcodeOrId || p.id === barcodeOrId
    );
    if (!product) {
      toast("کالای مورد نظر پیدا نشد.", "error");
      return;
    }

    const available = Number(product.stock) || 0;
    if (available <= 0) {
      toast(`موجودی «${product.name}» صفر است.`, "error");
      return;
    }

    const existing = state.cart.find((c) => c.productId === product.id);
    const currentQty = existing ? existing.qty : 0;
    const nextQty = currentQty + qty;

    if (nextQty > available) {
      toast(`موجودی کافی نیست (حداکثر موجود: ${formatNumber(available)}).`, "error");
      return;
    }

    if (existing) {
      existing.qty = nextQty;
      existing.price = Number(product.price) || 0;
    } else {
      state.cart.push({
        productId: product.id,
        barcode: product.barcode,
        name: product.name,
        unit: product.unit || "عدد",
        price: Number(product.price) || 0,
        qty: nextQty,
      });
    }

    renderCart();
    toast(`«${product.name}» به سبد اضافه شد.`, "success");
  }

  function updateCartQty(productId, delta) {
    const idx = state.cart.findIndex((c) => c.productId === productId);
    if (idx === -1) return;

    const item = state.cart[idx];
    const product = state.products.find((p) => p.id === productId);
    const maxStock = product ? Number(product.stock) || 0 : 0;
    const nextQty = item.qty + delta;

    if (nextQty <= 0) {
      state.cart.splice(idx, 1);
    } else if (nextQty > maxStock) {
      toast(`حداکثر موجودی این کالا ${formatNumber(maxStock)} است.`, "error");
      return;
    } else {
      item.qty = nextQty;
    }

    renderCart();
  }

  function clearCart() {
    state.cart = [];
    renderCart();
  }

  function renderCart() {
    const container = document.getElementById("cart-items-container");
    const countEl = document.getElementById("cart-item-count");
    const totalEl = document.getElementById("cart-total-amount");
    const checkoutBtn = document.getElementById("checkout-btn");
    if (!container) return;

    const totalQty = state.cart.reduce((sum, item) => sum + item.qty, 0);
    const totalAmount = state.cart.reduce((sum, item) => sum + item.qty * item.price, 0);

    if (countEl) countEl.textContent = formatNumber(totalQty);
    if (totalEl) totalEl.textContent = formatToman(totalAmount);
    if (checkoutBtn) checkoutBtn.disabled = state.cart.length === 0;

    if (state.cart.length === 0) {
      container.innerHTML =
        '<p class="empty-state">سبد خرید خالی است. کالایی را از لیست جست‌وجو اضافه کنید.</p>';
      return;
    }

    container.innerHTML = state.cart
      .map(
        (item) => `
          <div class="cart-item">
            <div class="cart-item-top">
              <div>
                <strong>${escapeHtml(item.name)}</strong>
                <div class="product-card-meta">فی: ${formatToman(item.price)}</div>
              </div>
              <strong>${formatToman(item.qty * item.price)}</strong>
            </div>
            <div class="cart-item-controls">
              <div class="qty-box">
                <button type="button" class="btn btn-outline btn-sm" data-qty-dec="${escapeHtml(item.productId)}">-</button>
                <span class="qty-value">${formatNumber(item.qty)}</span>
                <button type="button" class="btn btn-outline btn-sm" data-qty-inc="${escapeHtml(item.productId)}">+</button>
              </div>
              <button type="button" class="btn btn-ghost btn-sm" data-qty-rm="${escapeHtml(item.productId)}">حذف</button>
            </div>
          </div>
        `
      )
      .join("");

    container.querySelectorAll("[data-qty-dec]").forEach((b) => {
      b.addEventListener("click", () => updateCartQty(b.dataset.qtyDec, -1));
    });
    container.querySelectorAll("[data-qty-inc]").forEach((b) => {
      b.addEventListener("click", () => updateCartQty(b.dataset.qtyInc, 1));
    });
    container.querySelectorAll("[data-qty-rm]").forEach((b) => {
      b.addEventListener("click", () => {
        state.cart = state.cart.filter((x) => x.productId !== b.dataset.qtyRm);
        renderCart();
      });
    });
  }

  function resetProductForm() {
    document.getElementById("product-id-input").value = "";
    document.getElementById("product-barcode-input").value = "";
    document.getElementById("product-name-input").value = "";
    document.getElementById("product-unit-input").value = "عدد";
    document.getElementById("product-price-input").value = "";
    document.getElementById("product-stock-input").value = "";
    document.getElementById("product-min-stock-input").value = "5";
    document.getElementById("product-form-heading").textContent = "ثبت کالای جدید";
    document.getElementById("save-product-btn").textContent = "ذخیره کالا";
  }

  function startEditProduct(productId) {
    const product = state.products.find((p) => p.id === productId);
    if (!product) return;

    document.getElementById("product-id-input").value = product.id;
    document.getElementById("product-barcode-input").value = product.barcode;
    document.getElementById("product-name-input").value = product.name;
    document.getElementById("product-unit-input").value = product.unit || "عدد";
    document.getElementById("product-price-input").value = product.price;
    document.getElementById("product-stock-input").value = product.stock;
    document.getElementById("product-min-stock-input").value = product.minStock ?? 5;
    document.getElementById("product-form-heading").textContent = `ویرایش کالا: ${product.name}`;
    document.getElementById("save-product-btn").textContent = "به‌روزرسانی کالا";
    showView("product-form-view");
  }

  async function saveProduct(event) {
    if (event) event.preventDefault();

    const idVal = document.getElementById("product-id-input").value.trim();
    const barcode = document.getElementById("product-barcode-input").value.trim();
    const name = document.getElementById("product-name-input").value.trim();
    const unit = document.getElementById("product-unit-input").value.trim() || "عدد";
    const price = Number(document.getElementById("product-price-input").value);
    const stock = Number(document.getElementById("product-stock-input").value);
    const minStock = Number(document.getElementById("product-min-stock-input").value || 0);

    if (!barcode || !name) {
      toast("وارد کردن بارکد و نام کالا الزامی است.", "error");
      return;
    }

    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(stock) || stock < 0) {
      toast("قیمت و موجودی باید عدد غیرمنفی باشند.", "error");
      return;
    }

    const duplicate = state.products.find(
      (p) => p.barcode.toLowerCase() === barcode.toLowerCase() && p.id !== idVal
    );
    if (duplicate) {
      toast(`بارکد «${barcode}» قبلاً برای کالای «${duplicate.name}» ثبت شده است.`, "error");
      return;
    }

    const nowIso = new Date().toISOString();
    const existingRecord = idVal ? state.products.find((p) => p.id === idVal) : null;

    const record = {
      id: existingRecord ? existingRecord.id : `prd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      barcode,
      name,
      unit,
      price,
      stock,
      minStock: Number.isFinite(minStock) && minStock >= 0 ? minStock : 5,
      createdAt: existingRecord ? existingRecord.createdAt : nowIso,
      updatedAt: nowIso,
    };

    await DaviyaDB.put("products", record);
    state.products = await DaviyaDB.all("products");

    resetProductForm();
    renderProducts();
    renderResults();
    toast("اطلاعات کالا با موفقیت ذخیره شد.", "success");
    showView("products-view");
  }

  async function deleteProduct(productId) {
    const product = state.products.find((p) => p.id === productId);
    if (!product) return;

    await DaviyaDB.remove("products", productId);
    state.products = await DaviyaDB.all("products");
    state.cart = state.cart.filter((c) => c.productId !== productId);
    renderProducts();
    renderResults();
    renderCart();
    toast(`کالای «${product.name}» حذف شد.`, "success");
  }

  function renderProducts() {
    const tbody = document.getElementById("products-table-body");
    const filterVal = (document.getElementById("products-filter-input")?.value || "")
      .trim()
      .toLowerCase();
    if (!tbody) return;

    const list = state.products.filter((p) => {
      if (!filterVal) return true;
      return (
        String(p.name || "").toLowerCase().includes(filterVal) ||
        String(p.barcode || "").toLowerCase().includes(filterVal)
      );
    });

    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-state">کالایی برای نمایش وجود ندارد.</td></tr>';
      return;
    }

    tbody.innerHTML = list
      .map((p) => {
        const stock = Number(p.stock) || 0;
        const minStock = Number(p.minStock ?? 5);
        let badgeClass = "badge-ok";
        let badgeLabel = "موجود";
        if (stock <= 0) {
          badgeClass = "badge-out";
          badgeLabel = "ناموجود";
        } else if (stock <= minStock) {
          badgeClass = "badge-low";
          badgeLabel = "کمبود موجودی";
        }

        return `
          <tr>
            <td>${escapeHtml(p.barcode)}</td>
            <td><strong>${escapeHtml(p.name)}</strong></td>
            <td>${escapeHtml(p.unit || "عدد")}</td>
            <td>${formatNumber(p.price)}</td>
            <td>${formatNumber(stock)}</td>
            <td>${formatNumber(minStock)}</td>
            <td><span class="badge ${badgeClass}">${badgeLabel}</span></td>
            <td>
              <button type="button" class="btn btn-outline btn-sm" data-edit-id="${escapeHtml(p.id)}">ویرایش</button>
              <button type="button" class="btn btn-danger-outline btn-sm" data-del-id="${escapeHtml(p.id)}">حذف</button>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-edit-id]").forEach((btn) => {
      btn.addEventListener("click", () => startEditProduct(btn.dataset.editId));
    });
    tbody.querySelectorAll("[data-del-id]").forEach((btn) => {
      btn.addEventListener("click", () => deleteProduct(btn.dataset.delId));
    });
  }

  function paymentLabel(method) {
    switch (method) {
      case "cash":
        return "نقدی";
      case "pos":
        return "کارت‌خوان (POS)";
      case "credit":
        return "نسیه";
      default:
        return "نقدی";
    }
  }

  async function checkout() {
    if (state.cart.length === 0) {
      toast("سبد خرید خالی است.", "error");
      return;
    }

    const methodSelect = document.getElementById("payment-method-select");
    const chosenMethod = methodSelect?.value || "cash";
    if (chosenMethod === "voucher_disabled") {
      toast("قابلیت کالابرگ در نسخه 0.1 غیرفعال است.", "error");
      return;
    }

    // Verify stock availability for all items before committing
    for (const item of state.cart) {
      const prod = state.products.find((p) => p.id === item.productId);
      const currentStock = prod ? Number(prod.stock) || 0 : 0;
      if (!prod || item.qty > currentStock) {
        toast(`موجودی کالای «${item.name}» برای ثبت فاکتور کافی نیست.`, "error");
        return;
      }
    }

    const customerName =
      (document.getElementById("customer-name-input")?.value || "").trim() || "مشتری نقدی";

    const itemsSnapshot = state.cart.map((c) => ({
      productId: c.productId,
      barcode: c.barcode,
      name: c.name,
      unit: c.unit,
      price: Number(c.price) || 0,
      qty: Number(c.qty) || 0,
      subtotal: (Number(c.qty) || 0) * (Number(c.price) || 0),
    }));

    const totalAmount = itemsSnapshot.reduce((sum, x) => sum + x.subtotal, 0);
    const saleRecord = {
      id: `inv_${Date.now()}`,
      invoiceNumber: `DM-${String(Date.now()).slice(-6)}`,
      createdAt: new Date().toISOString(),
      customerName,
      paymentMethod: chosenMethod,
      items: itemsSnapshot,
      totalAmount,
      accountingStatus: "mvp_local_only",
    };

    // Deduct stock from products in IndexedDB
    for (const item of itemsSnapshot) {
      const prod = state.products.find((p) => p.id === item.productId);
      if (prod) {
        const updatedProduct = {
          ...prod,
          stock: Math.max(0, (Number(prod.stock) || 0) - item.qty),
          updatedAt: new Date().toISOString(),
        };
        await DaviyaDB.put("products", updatedProduct);
      }
    }

    await DaviyaDB.put("sales", saleRecord);

    state.products = await DaviyaDB.all("products");
    state.sales = await DaviyaDB.all("sales");
    state.cart = [];

    if (document.getElementById("customer-name-input")) {
      document.getElementById("customer-name-input").value = "";
    }

    renderCart();
    renderResults();
    renderProducts();
    renderSales();
    toast(`فاکتور ${saleRecord.invoiceNumber} ثبت شد.`, "success");
    printReceipt(saleRecord.id);
  }

  function renderSales() {
    const container = document.getElementById("sales-list-container");
    const summaryEl = document.getElementById("sales-total-summary");
    if (!container) return;

    const sorted = [...state.sales].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    const totalSales = sorted.reduce((sum, s) => sum + (Number(s.totalAmount) || 0), 0);

    if (summaryEl) {
      summaryEl.textContent = `تعداد فاکتور: ${formatNumber(sorted.length)} | مجموع فروش: ${formatToman(totalSales)}`;
    }

    if (sorted.length === 0) {
      container.innerHTML = '<p class="empty-state">هیچ فاکتور فروشی ثبت نشده است.</p>';
      return;
    }

    container.innerHTML = sorted
      .map((sale) => {
        const dateStr = new Date(sale.createdAt).toLocaleString("fa-IR");
        return `
          <article class="sale-card">
            <div>
              <strong>شماره فاکتور: ${escapeHtml(sale.invoiceNumber)}</strong>
              <div class="sale-meta">
                خریدار: ${escapeHtml(sale.customerName)} | پرداخت: ${escapeHtml(paymentLabel(sale.paymentMethod))}
              </div>
              <div class="sale-meta">تاریخ: ${escapeHtml(dateStr)}</div>
            </div>
            <div style="text-align: left;">
              <div class="product-card-price">${formatToman(sale.totalAmount)}</div>
              <button type="button" class="btn btn-outline btn-sm" style="margin-top: 6px;" data-print-sale="${escapeHtml(sale.id)}">
                نمایش و چاپ رسید
              </button>
            </div>
          </article>
        `;
      })
      .join("");

    container.querySelectorAll("[data-print-sale]").forEach((btn) => {
      btn.addEventListener("click", () => printReceipt(btn.dataset.printSale));
    });
  }

  function printReceipt(saleId) {
    const sale = state.sales.find((s) => s.id === saleId);
    const modal = document.getElementById("receipt-modal");
    const content = document.getElementById("receipt-content");
    if (!sale || !modal || !content) return;

    const dateStr = new Date(sale.createdAt).toLocaleString("fa-IR");
    const rowsHtml = (sale.items || [])
      .map(
        (item) => `
          <div class="receipt-line">
            <span>${escapeHtml(item.name)} (${formatNumber(item.qty)} × ${formatNumber(item.price)})</span>
            <strong>${formatToman(item.subtotal)}</strong>
          </div>
        `
      )
      .join("");

    content.innerHTML = `
      <div style="text-align: center; margin-bottom: 8px;">
        <strong>داویا مارکت (DAVIYA MARKET)</strong>
        <div class="sale-meta">رسید فروش نسخه 0.1</div>
      </div>
      <div class="receipt-divider"></div>
      <div class="receipt-line"><span>شماره فاکتور:</span><strong>${escapeHtml(sale.invoiceNumber)}</strong></div>
      <div class="receipt-line"><span>تاریخ:</span><span>${escapeHtml(dateStr)}</span></div>
      <div class="receipt-line"><span>خریدار:</span><span>${escapeHtml(sale.customerName)}</span></div>
      <div class="receipt-line"><span>نوع پرداخت:</span><span>${escapeHtml(paymentLabel(sale.paymentMethod))}</span></div>
      <div class="receipt-divider"></div>
      ${rowsHtml}
      <div class="receipt-divider"></div>
      <div class="receipt-line" style="font-size: 1rem;">
        <strong>مبلغ قابل پرداخت:</strong>
        <strong>${formatToman(sale.totalAmount)}</strong>
      </div>
    `;

    modal.classList.remove("hidden");
  }

  function closeReceiptModal() {
    const modal = document.getElementById("receipt-modal");
    if (modal) modal.classList.add("hidden");
  }

  async function downloadBackup() {
    const payload = {
      app: "DAVIYA MARKET",
      version: "0.1",
      exportedAt: new Date().toISOString(),
      products: state.products,
      sales: state.sales,
    };

    const jsonStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `daviya-market-backup-v0.1-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast("فایل پشتیبان JSON دانلود شد.", "success");
  }

  async function restoreBackup(fileOrText) {
    let rawText = "";
    if (typeof fileOrText === "string") {
      rawText = fileOrText;
    } else if (fileOrText && typeof fileOrText.text === "function") {
      rawText = await fileOrText.text();
    } else {
      const fileInput = document.getElementById("restore-file-input");
      const file = fileInput?.files?.[0];
      if (!file) {
        toast("لطفاً ابتدا یک فایل پشتیبان JSON انتخاب کنید.", "error");
        return;
      }
      rawText = await file.text();
    }

    const parsed = JSON.parse(rawText);
    if (!parsed || !Array.isArray(parsed.products) || !Array.isArray(parsed.sales)) {
      throw new Error("ساختار فایل پشتیبان نامعتبر است.");
    }

    await DaviyaDB.replaceAll("products", parsed.products);
    await DaviyaDB.replaceAll("sales", parsed.sales);
    await DaviyaDB.put("meta", {
      id: "last_restore",
      restoredAt: new Date().toISOString(),
      sourceVersion: parsed.version || "unknown",
    });

    state.products = await DaviyaDB.all("products");
    state.sales = await DaviyaDB.all("sales");
    state.cart = [];

    renderProducts();
    renderSales();
    renderResults();
    renderCart();
    toast("اطلاعات پشتیبان با موفقیت بازیابی شد.", "success");
  }

  function bindEvents() {
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => showView(btn.dataset.view));
    });

    document.getElementById("pos-search-input")?.addEventListener("input", renderResults);
    document.getElementById("clear-cart-btn")?.addEventListener("click", clearCart);
    document.getElementById("checkout-btn")?.addEventListener("click", checkout);

    document.getElementById("products-filter-input")?.addEventListener("input", renderProducts);
    document.getElementById("go-add-product-btn")?.addEventListener("click", () => {
      resetProductForm();
      showView("product-form-view");
    });

    document.getElementById("product-form")?.addEventListener("submit", saveProduct);
    document.getElementById("reset-product-form-btn")?.addEventListener("click", resetProductForm);
    document.getElementById("cancel-edit-btn")?.addEventListener("click", () => {
      resetProductForm();
      showView("products-view");
    });

    document.getElementById("download-backup-btn")?.addEventListener("click", downloadBackup);
    document.getElementById("restore-backup-btn")?.addEventListener("click", async () => {
      try {
        await restoreBackup();
      } catch (err) {
        toast(err.message || "خطا در بازیابی فایل پشتیبان.", "error");
      }
    });

    document.getElementById("close-receipt-btn")?.addEventListener("click", closeReceiptModal);
    document.getElementById("close-receipt-footer-btn")?.addEventListener("click", closeReceiptModal);
    document.getElementById("receipt-backdrop")?.addEventListener("click", closeReceiptModal);
    document.getElementById("print-receipt-btn")?.addEventListener("click", () => {
      if (typeof window.print === "function") {
        window.print();
      }
    });

    window.addEventListener("online", updateNetworkIndicator);
    window.addEventListener("offline", updateNetworkIndicator);
  }

  async function init() {
    bindEvents();
    updateNetworkIndicator();
    registerServiceWorker();

    try {
      await DaviyaDB.open();
      state.products = await DaviyaDB.all("products");
      state.sales = await DaviyaDB.all("sales");
    } catch (err) {
      toast(err.message || "خطا در راه‌اندازی دیتابیس محلی.", "error");
    }

    renderProducts();
    renderSales();
    renderResults();
    renderCart();
    return state;
  }

  return {
    init,
    renderResults,
    addToCart,
    renderCart,
    saveProduct,
    renderProducts,
    checkout,
    renderSales,
    printReceipt,
    downloadBackup,
    restoreBackup,
    showView,
    toast,
    getState: () => state,
  };
})();

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    DaviyaApp.init();
  });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = DaviyaApp;
}
