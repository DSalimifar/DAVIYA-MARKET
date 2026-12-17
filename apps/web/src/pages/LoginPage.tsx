import { useState } from 'react';
import { api } from '../api';
import type { User } from '../types';

export default function LoginPage({ onLogin }: { onLogin: (token: string, user: User) => void }) {
  const [email, setEmail] = useState('admin@daviya.local');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api<{ accessToken: string; user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      });
      onLogin(result.accessToken, result.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-screen">
      <form className="login-card" onSubmit={submit}>
        <div className="login-mark" aria-hidden="true">د</div>
        <h1>داویا مارکت</h1>
        <p className="login-lead">صندوق فروش و حساب‌داری سوپرمارکت</p>
        <label className="field">
          <span>ایمیل</span>
          <input type="email" dir="ltr" value={email} autoComplete="username" onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="field">
          <span>رمز عبور</span>
          <input
            type="password"
            dir="ltr"
            value={password}
            autoComplete="current-password"
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            autoFocus
          />
        </label>
        {error && <div className="banner error" role="alert">{error}</div>}
        <button className="btn primary full" disabled={busy}>{busy ? 'در حال ورود...' : 'ورود به پنل'}</button>
        <p className="login-foot">حساب پیش‌فرض فقط برای محیط توسعه است؛ پس از نصب، رمز آن را تغییر دهید.</p>
      </form>
    </main>
  );
}
