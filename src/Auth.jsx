import React, { useState } from 'react';
import { loginAccount, registerAccount, restoreAccount } from './accounts.js';

function currentPage() {
  return ['/register', '/restore', '/import'].includes(window.location.pathname) ? window.location.pathname : '/login';
}

export default function Auth({ onLogin }) {
  const [page, setPage] = useState(currentPage);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [backup, setBackup] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const creating = page === '/register' || page === '/import';
  const restoring = page === '/restore';

  React.useEffect(() => {
    const pop = () => { setPage(currentPage()); setPassword(''); setConfirmation(''); setPrivateKey(''); setError(''); };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);

  function navigate(path) {
    window.history.pushState({}, '', path);
    setPage(path); setError(''); setPassword(''); setConfirmation(''); setPrivateKey(''); setBackup(null);
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (creating && password !== confirmation) throw new Error('Passwords do not match.');
      if (page === '/import' && !privateKey.trim()) throw new Error('Enter the account key supplied by your partner administrator.');
      const session = creating
        ? await registerAccount(username, password, page === '/import' ? privateKey.trim() : undefined)
        : restoring ? await restoreAccount(await backup.text(), password)
          : await loginAccount(username, password);
      window.history.replaceState({}, '', '/');
      onLogin(session);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <main className="launch auth-launch">
    <div className="brand"><span className="brand-mark" aria-hidden="true"><i /><i /></span><span>LoyaltyLink</span></div>
    <section className="panel">
      <h1>{page === '/register' ? 'Create an account' : restoring ? 'Restore account' : page === '/import' ? 'Import partner account' : 'Welcome back'}</h1>
      <p className="section-note">{page === '/register' ? 'Join LoyaltyLink to earn, exchange and spend rewards.' : restoring ? 'Use your encrypted backup file and its password.' : page === '/import' ? 'Use the private account key provided by your partner administrator.' : 'Sign in to access your personal rewards and purchase history.'}</p>
      <form className="auth-form" onSubmit={submit}>
        {restoring ? <label>Encrypted account backup<input type="file" accept=".json,application/json" required disabled={busy} onChange={(event) => setBackup(event.target.files[0])} /></label>
          : <label>Username<input autoComplete="username" required maxLength={40} value={username} disabled={busy} onChange={(event) => setUsername(event.target.value)} /></label>}
        {page === '/import' && <label>Private key<input type="password" autoComplete="off" required value={privateKey} disabled={busy} onChange={(event) => setPrivateKey(event.target.value)} /></label>}
        <label>Password<input type="password" autoComplete={creating ? 'new-password' : 'current-password'} required minLength={creating ? 10 : undefined} disabled={busy} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {creating && <label>Confirm password<input type="password" autoComplete="new-password" required disabled={busy} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>}
        {creating && <p className="field-note">Use at least 10 characters. Your account is encrypted on this device; save a backup after signing in.</p>}
        {error && <p className="notice error" role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy || (restoring && !backup)}>{busy ? 'Please wait…' : creating ? 'Create account' : restoring ? 'Restore and sign in' : 'Sign in'}</button>
      </form>
      <nav className="auth-links" aria-label="Account options">
        {page !== '/login' && <button className="text-button" disabled={busy} onClick={() => navigate('/login')}>Sign in</button>}
        {page !== '/register' && <button className="text-button" disabled={busy} onClick={() => navigate('/register')}>Register</button>}
        {page !== '/restore' && <button className="text-button" disabled={busy} onClick={() => navigate('/restore')}>Restore backup</button>}
        {page !== '/import' && <button className="text-button" disabled={busy} onClick={() => navigate('/import')}>Partner sign-in setup</button>}
      </nav>
    </section>
    {page !== '/login' && <p className="section-note local-account-note">No central account database. Your username and encrypted credentials are stored in this browser. Your rewards remain on the shared ledger.</p>}
  </main>;
}
