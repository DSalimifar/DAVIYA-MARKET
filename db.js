/**
 * DAVIYA MARKET - IndexedDB Storage Layer (v0.1)
 * Object stores: products, sales, meta
 */
const DaviyaDB = (() => {
  const DB_NAME = "daviya_market_v0_1";
  const DB_VERSION = 1;
  const STORES = ["products", "sales", "meta"];
  let dbInstance = null;

  function open() {
    if (dbInstance) {
      return Promise.resolve(dbInstance);
    }

    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB در این محیط در دسترس نیست."));
        return;
      }

      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        STORES.forEach((storeName) => {
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName, { keyPath: "id" });
          }
        });
      };

      request.onsuccess = (event) => {
        dbInstance = event.target.result;
        resolve(dbInstance);
      };

      request.onerror = (event) => {
        reject(event.target.error || new Error("خطا در باز کردن پایگاه داده محلی."));
      };
    });
  }

  async function all(storeName) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const req = store.getAll();

      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error || new Error(`خطا در خواندن ${storeName}`));
    });
  }

  async function put(storeName, record) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      const req = store.put(record);

      req.onsuccess = () => resolve(record);
      req.onerror = () => reject(req.error || new Error(`خطا در ذخیره در ${storeName}`));
    });
  }

  async function remove(storeName, id) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      const req = store.delete(id);

      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error || new Error(`خطا در حذف از ${storeName}`));
    });
  }

  async function replaceAll(storeName, records) {
    const db = await open();
    const list = Array.isArray(records) ? records : [];
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      const clearReq = store.clear();

      clearReq.onerror = () => reject(clearReq.error || new Error(`خطا در پاک‌سازی ${storeName}`));
      clearReq.onsuccess = () => {
        for (const item of list) {
          store.put(item);
        }
      };

      tx.oncomplete = () => resolve(list.length);
      tx.onerror = () => reject(tx.error || new Error(`خطا در بازیابی ${storeName}`));
    });
  }

  return {
    open,
    all,
    put,
    remove,
    replaceAll,
    STORES,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = DaviyaDB;
}
