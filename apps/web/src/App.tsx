import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, CalendarClock, LogOut, Package, ReceiptText, RefreshCw, ShoppingCart, Smartphone, Truck, Users, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ApiError, api, setToken, token } from './api';
import { formatQty, roleLabel, toman } from './format';
import type { Summary, User } from './types';
import LoginPage from './pages/LoginPage';
import PosPage from './pages/PosPage';
import ProductsPage from './pages/ProductsPage';
import PurchasesPage from './pages/PurchasesPage';
import SalesPage from './pages/SalesPage';
import ExpensesPage from './pages/ExpensesPage';
import AccountingPage from './pages/AccountingPage';
import KalabargPage from './pages/KalabargPage';
import CustomersPage from './pages/CustomersPage';
import ChequesPage from './pages/ChequesPage';

const USER_KEY = 'daviya_user';
const ALL_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'CASHIER', 'ACCOUNTANT'];
const ACCOUNTING_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'];

type ViewId = 'pos' | 'products' | 'purchases' | 'sales' | 'customers' | 'cheques' | 'expenses' | 'accounting' | 'kalabarg';

interface ViewDef {
  id: ViewId;
  label: string;
  icon: LucideIcon;
  roles: string[];
  subtitle: string;
}

const VIEWS: ViewDef[] = [
  { id: 'pos', label: 'صندوق فروش', icon: ShoppingCart, roles: ALL_ROLES, subtitle: 'ثبت فروش، انتخاب روش پرداخت و کالابرگ' },
  { id: 'products', label: 'کالا و انبار', icon: Package, roles: ACCOUNTING_ROLES, subtitle: 'ثبت کالا، قیمت فروش، بهای تمام‌شده و موجودی' },
  { id: 'purchases', label: 'خرید', icon: Truck, roles: ACCOUNTING_ROLES, subtitle: 'ثبت فاکتور خرید و به‌روزرسانی بهای میانگین' },
  { id: 'sales', label: 'فاکتورها', icon: ReceiptText, roles: ALL_ROLES, subtitle: 'مشاهده فاکتورهای فروش، وصول نسیه و ثبت مرجوعی' },
  { id: 'customers', label: 'مشتریان', icon: Users, roles: ACCOUNTING_ROLES, subtitle: 'پرونده مشتری، سقف اعتبار، چک و صورت‌حساب تجمیعی' },
  { id: 'cheques', label: 'چک‌ها', icon: CalendarClock, roles: ACCOUNTING_ROLES, subtitle: 'پیگیری چک‌های دریافتنی، سررسید و وصول' },
  { id: 'expenses', label: 'هزینه‌ها', icon: Wallet, roles: ACCOUNTING_ROLES, subtitle: 'ثبت هزینه‌های عملیاتی فروشگاه' },
  { id: 'accounting', label: 'حسابداری', icon: BookOpen, roles: ACCOUNTING_ROLES, subtitle: 'تراز آزمایشی و صورت سود و زیان' },
  { id: 'kalabarg', label: 'کالابرگ', icon: Smartphone, roles: ACCOUNTING_ROLES, subtitle: 'وضعیت درگاه، مانده دریافتنی و ثبت تسویه' },
];

function readStoredUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function MoneyStrip({ summary }: { summary: Summary }) {
  const items = [
    { label: 'فروش امروز', value: toman(summary.todaySalesMinor), tone: 'green' },
    { label: 'صندوق (نقد)', value: toman(summary.cashMinor), tone: 'green' },
    { label: 'بانک و کارت‌خوان', value: toman(summary.bankMinor), tone: 'blue' },
    { label: 'طلب از کالابرگ', value: toman(summary.kalabargReceivableMinor), tone: 'saffron' },
    { label: 'ارزش موجودی انبار', value: toman(summary.inventoryValueMinor), tone: 'ink' },
    {
      label: 'کالاهای کم‌موجود',
      value: formatQty(summary.lowStockCount),
      tone: summary.lowStockCount > 0 ? 'red' : 'ink',
    },
  ];
  return (
    <section className="money-strip" aria-label="خلاصه وضعیت فروشگاه">
      {items.map((item) => (
        <div key={item.label} className={`money-item tone-${item.tone}`}>
          <span>{item.label}</span>
          <b>{item.value}</b>
        </div>
      ))}
    </section>
  );
}

function Shell({ user, onLogout }: { user: User; onLogout: () => void }) {
  const allowed = VIEWS.filter((view) => view.roles.includes(user.role));
  const [view, setView] = useState<ViewId>('pos');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [notice, setNotice] = useState('');
  const noticeTimer = useRef<number | null>(null);

  const notify = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(''), 4500);
  }, []);

  const loadSummary = useCallback(async () => {
    try {
      setSummary(await api<Summary>('/reports/summary'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onLogout();
    }
  }, [onLogout]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, refreshToken]);

  useEffect(() => () => {
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
  }, []);

  const handleChanged = useCallback(() => {
    void loadSummary();
  }, [loadSummary]);

  const refresh = () => {
    setRefreshToken((value) => value + 1);
    void loadSummary();
  };

  const current = allowed.find((item) => item.id === view) ?? allowed[0];
  const pageProps = { user, onChanged: handleChanged, notify, refreshToken };

  const navButtons = () =>
    allowed.map((item) => {
      const Icon = item.icon;
      return (
        <button
          key={item.id}
          type="button"
          className={`nav-btn${current.id === item.id ? ' active' : ''}`}
          aria-current={current.id === item.id ? 'page' : undefined}
          onClick={() => setView(item.id)}
        >
          <Icon size={19} aria-hidden="true" />
          <span>{item.label}</span>
        </button>
      );
    });

  return (
    <div className="app-shell">
      <aside className="rail" aria-label="منوی اصلی">
        <div className="rail-brand">
          <span className="rail-mark" aria-hidden="true">د</span>
          <span className="rail-name">
            <b>داویا مارکت</b>
            <small>صندوق و حساب‌داری</small>
          </span>
        </div>
        <nav className="rail-nav">{navButtons()}</nav>
        <div className="rail-foot">
          <b>{user.fullName}</b>
          <small>{roleLabel[user.role] ?? user.role}</small>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="topbar-title">
            <h1>{current.label}</h1>
            <p>{current.subtitle}</p>
          </div>
          <div className="topbar-actions">
            <span className="user-chip">
              <span className="avatar" aria-hidden="true">{user.fullName.slice(0, 1)}</span>
              <span>
                <b>{user.fullName}</b>
                <small>{roleLabel[user.role] ?? user.role}</small>
              </span>
            </span>
            <button type="button" className="btn ghost icon-only" aria-label="به‌روزرسانی اطلاعات" title="به‌روزرسانی" onClick={refresh}>
              <RefreshCw size={18} />
            </button>
            <button type="button" className="btn ghost icon-only" aria-label="خروج از حساب" title="خروج" onClick={onLogout}>
              <LogOut size={18} />
            </button>
          </div>
        </header>

        {summary && <MoneyStrip summary={summary} />}

        <div className="page">
          {current.id === 'pos' && <PosPage {...pageProps} />}
          {current.id === 'products' && <ProductsPage {...pageProps} />}
          {current.id === 'purchases' && <PurchasesPage {...pageProps} />}
          {current.id === 'sales' && <SalesPage {...pageProps} />}
          {current.id === 'customers' && <CustomersPage {...pageProps} />}
          {current.id === 'cheques' && <ChequesPage {...pageProps} />}
          {current.id === 'expenses' && <ExpensesPage {...pageProps} />}
          {current.id === 'accounting' && <AccountingPage {...pageProps} />}
          {current.id === 'kalabarg' && <KalabargPage {...pageProps} />}
        </div>
      </main>

      <nav className="mobile-nav" aria-label="منوی اصلی">{navButtons()}</nav>
      {notice && <div className="toast" role="status">{notice}</div>}
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState<User | null>(() => {
    const stored = readStoredUser();
    if (token() && stored) return stored;
    setToken(null);
    return null;
  });

  const handleLogin = (accessToken: string, nextUser: User) => {
    setToken(accessToken);
    localStorage.setItem(USER_KEY, JSON.stringify(nextUser));
    setUser(nextUser);
  };

  const handleLogout = useCallback(() => {
    setToken(null);
    localStorage.removeItem(USER_KEY);
    setUser(null);
  }, []);

  if (!user) return <LoginPage onLogin={handleLogin} />;
  return <Shell key={user.id} user={user} onLogout={handleLogout} />;
}
