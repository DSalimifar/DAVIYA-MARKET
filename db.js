/**
 * DAVIYA MARKET - IndexedDB Storage Layer (v0.1)
 * IMPORTANT: DB_NAME is intentionally unchanged to preserve existing local data.
 */
const DaviyaDB = (() => {
  const DB_NAME = "daviya_market_v0_1";
  const DB_VERSION = 1;
  const STORES = ["products", "sales", "meta"];
  let dbInstance = null;

  function open() {
    if (dbInstance) return Promise.resolve(dbInstance);
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB در این محیط در دسترس نیست."));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        STORES.forEach((name) => {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: "id" });
        });
      };
      request.onsuccess = (event) => {
        dbInstance = event.target.result;
        dbInstance.onversionchange = () => {
          dbInstance.close();
          dbInstance = null;
        };
        resolve(dbInstance);
      };
      request.onerror = () => reject(request.error || new Error("خطا در باز کردن پایگاه داده محلی."));
      request.onblocked = () => reject(new Error("باز کردن پایگاه داده مسدود شده است؛ تب‌های دیگر برنامه را ببندید."));
    });
  }

  async function all(storeName) {
    if (!STORES.includes(storeName)) throw new Error("مخزن داده نامعتبر است.");
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error || new Error(`خطا در خواندن ${storeName}`));
      tx.onabort = () => reject(tx.error || new Error(`خطا در خواندن ${storeName}`));
    });
  }

  async function get(storeName, id) {
    if (!STORES.includes(storeName)) throw new Error("مخزن داده نامعتبر است.");
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error(`خطا در خواندن ${storeName}`));
      tx.onabort = () => reject(tx.error || new Error(`خطا در خواندن ${storeName}`));
    });
  }

  async function put(storeName, record) {
    if (!STORES.includes(storeName)) throw new Error("مخزن داده نامعتبر است.");
    if (!record || record.id === undefined || record.id === null) throw new Error("شناسه رکورد الزامی است.");
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error || new Error(`خطا در ذخیره در ${storeName}`));
      tx.onabort = () => reject(tx.error || new Error(`ذخیره در ${storeName} لغو شد.`));
    });
  }

  async function remove(storeName, id) {
    if (!STORES.includes(storeName)) throw new Error("مخزن داده نامعتبر است.");
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error(`خطا در حذف از ${storeName}`));
      tx.onabort = () => reject(tx.error || new Error(`حذف از ${storeName} لغو شد.`));
    });
  }

  async function replaceAll(storeName, records) {
    if (!STORES.includes(storeName)) throw new Error("مخزن داده نامعتبر است.");
    if (!Array.isArray(records)) throw new Error("داده‌های ورودی باید آرایه باشند.");
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      store.clear();
      records.forEach((record) => store.put(record));
      tx.oncomplete = () => resolve(records.length);
      tx.onerror = () => reject(tx.error || new Error(`خطا در جایگزینی ${storeName}`));
      tx.onabort = () => reject(tx.error || new Error(`جایگزینی ${storeName} لغو شد.`));
    });
  }

  // Atomically deduct inventory and create the matching invoice in one transaction.
  async function commitSale(saleRecord) {
    if (!saleRecord || !saleRecord.id || !Array.isArray(saleRecord.items) || !saleRecord.items.length) {
      throw new Error("اطلاعات فاکتور برای ثبت معتبر نیست.");
    }

    const totalsByProduct = new Map();
    for (const item of saleRecord.items) {
      const qty = Number(item.qty);
      if (!item.productId || !Number.isFinite(qty) || qty <= 0) {
        throw new Error("تعداد یا شناسه یکی از کالاهای فاکتور نامعتبر است.");
      }
      totalsByProduct.set(item.productId, (totalsByProduct.get(item.productId) || 0) + qty);
    }

    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(["products", "sales"], "readwrite");
      const productsStore = tx.objectStore("products");
      const salesStore = tx.objectStore("sales");
      const updatedProducts = [];
      let failure = null;

      const abortTx = (err) => {
        if (!failure) failure = err;
        try { tx.abort(); } catch (_) {}
      };

      const productIds = Array.from(totalsByProduct.keys());
      const fetchedProducts = new Map();
      let pendingReads = productIds.length;

      for (const id of productIds) {
        const req = productsStore.get(id);
        req.onsuccess = () => {
          if (failure) return;
          const product = req.result;
          if (!product) {
            abortTx(new Error("یکی از کالاهای فاکتور در پایگاه داده پیدا نشد."));
            return;
          }
          fetchedProducts.set(id, product);
          pendingReads -= 1;

          if (pendingReads === 0) {
            const nowIso = new Date().toISOString();
            for (const [prodId, totalQty] of totalsByProduct.entries()) {
              const prod = fetchedProducts.get(prodId);
              const currentStock = Number(prod.stock);
              if (!Number.isFinite(currentStock) || currentStock < totalQty) {
                abortTx(new Error(`موجودی کالای «${prod.name}» کافی نیست.`));
                return;
              }
              prod.stock = currentStock - totalQty;
              prod.updatedAt = nowIso;
              productsStore.put(prod);
              updatedProducts.push(prod);
            }
            salesStore.add(saleRecord);
          }
        };
        req.onerror = () => {
          abortTx(req.error || new Error("خطا در خواندن موجودی کالا."));
        };
      }

      tx.oncomplete = () => resolve({ sale: saleRecord, updatedProducts });
      tx.onerror = () => reject(failure || tx.error || new Error("ثبت فاکتور ناموفق بود."));
      tx.onabort = () => reject(failure || tx.error || new Error("ثبت فاکتور لغو شد."));
    });
  }

  // Replace products, sales and meta together; either all stores change or none do.
  async function replaceStores(replacements) {
    const names = Object.keys(replacements || {});
    if (!names.length || names.some((name) => !STORES.includes(name))) throw new Error("مخزن‌های بازیابی نامعتبر هستند.");
    names.forEach((name) => {
      if (!Array.isArray(replacements[name])) throw new Error(`داده‌های ${name} باید آرایه باشند.`);
      replacements[name].forEach((record) => {
        if (!record || record.id === undefined || record.id === null) throw new Error(`رکورد نامعتبر در ${name}.`);
      });
    });
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(names, "readwrite");
      names.forEach((name) => {
        const store = tx.objectStore(name);
        store.clear();
        replacements[name].forEach((record) => store.put(record));
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error("بازیابی اطلاعات ناموفق بود."));
      tx.onabort = () => reject(tx.error || new Error("بازیابی اطلاعات لغو شد."));
    });
  }

  return { open, all, get, put, remove, replaceAll, commitSale, replaceStores, STORES };
})();

if (typeof module !== "undefined" && module.exports) module.exports = DaviyaDB;