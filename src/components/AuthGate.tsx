import { FormEvent, useEffect, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  getGoogleIdToken,
  googleLogout,
  googleSignIn,
} from '../services/googleAuth';
import { AuthUser, LifeManagementData } from '../types';
import { CreatorFooter } from './CreatorFooter';
import { ThemeToggle } from './ThemeToggle';

export const OFFLINE_LAST_USER_KEY = 'mk_offline_last_user';
export const offlineDataKey = (identifier: string) =>
  `mk_offline_data_${identifier.toLowerCase()}`;
export const offlineDirtyKey = (identifier: string) =>
  `mk_offline_dirty_${identifier.toLowerCase()}`;

interface AuthGateProps {
  onAuthenticated: (token: string, user: AuthUser) => void;
  onEnterOffline: (user: AuthUser, cachedData: LifeManagementData) => void;
}

export function AuthGate({ onAuthenticated, onEnterOffline }: AuthGateProps) {
  const isOnline = useOnlineStatus();
  const [mode, setMode] = useState<'login' | 'register' | 'admin'>('login');
  const [step, setStep] = useState<
    'google' | 'create-passcode' | 'enter-passcode' | 'reset-passcode'
  >('google');
  const [resetCode, setResetCode] = useState('');
  const [resetStatusMsg, setResetStatusMsg] = useState<string | null>(null);
  const [requestingReset, setRequestingReset] = useState(false);
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [googleName, setGoogleName] = useState<string | null>(null);
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  // Admin Login / First-Run Setup State
  const [adminConfigured, setAdminConfigured] = useState<boolean | null>(null);
  const [adminEmail, setAdminEmail] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminSecondPasscode, setAdminSecondPasscode] = useState('');

  const [offlineCache, setOfflineCache] = useState<{
    user: AuthUser;
    data: LifeManagementData;
  } | null>(null);

  useEffect(() => {
    try {
      const rawUser = localStorage.getItem(OFFLINE_LAST_USER_KEY);
      if (!rawUser) return;
      const parsedUser = JSON.parse(rawUser) as AuthUser;
      const id = parsedUser.email || parsedUser.username;
      if (!id) return;
      const rawData = localStorage.getItem(offlineDataKey(id));
      if (!rawData) return;
      const parsedData = JSON.parse(rawData) as LifeManagementData;
      setOfflineCache({ user: parsedUser, data: parsedData });
    } catch {
      setOfflineCache(null);
    }
  }, []);

  useEffect(() => {
    if (mode !== 'admin' || !isOnline) return;
    (async () => {
      try {
        const res = await fetch('/api/auth/admin/status');
        if (!res.ok) return;
        const body = (await res.json()) as { configured?: boolean };
        setAdminConfigured(Boolean(body.configured));
      } catch {
        // ignore network errors
      }
    })();
  }, [mode, isOnline]);

  const handleModeSwitch = (nextMode: 'login' | 'register' | 'admin') => {
    setMode(nextMode);
    setErrorMsg(null);
  };

  const handleAdminSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isOnline) {
      setErrorMsg('Login Admin membutuhkan koneksi internet / Requires internet.');
      return;
    }

    if (!adminEmail.trim() || !adminUsername.trim() || !adminPassword || !adminSecondPasscode) {
      setErrorMsg(
        'Lengkapi Email Admin Wajib, Username Admin, Kata Sandi Pertama, dan Kode Sandi Ke-2.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const endpoint =
        adminConfigured === false ? '/api/auth/admin/setup' : '/api/auth/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: adminEmail.trim(),
          username: adminUsername.trim(),
          password: adminPassword,
          secondPasscode: adminSecondPasscode,
        }),
      });
      const body = (await res.json()) as {
        token?: string;
        user?: AuthUser;
        error?: string;
      };
      if (!res.ok || !body.token || !body.user) {
        setErrorMsg(body.error || 'Gagal masuk mode Admin / Admin login failed');
        return;
      }
      onAuthenticated(body.token, body.user);
    } catch {
      setErrorMsg('Gagal terhubung ke server / Failed to connect to server');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleContinue = async () => {
    if (!isOnline) {
      setErrorMsg(
        'Masuk atau Daftar akun membutuhkan koneksi internet / Login and Register require an internet connection.'
      );
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      const { user, idToken } = await googleSignIn();
      const res = await fetch('/api/auth/google/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });

      const body = (await res.json()) as {
        email?: string;
        displayName?: string;
        hasPasscode?: boolean;
        error?: string;
      };

      if (!res.ok || !body.email) {
        throw new Error(
          body.error || 'Gagal memeriksa akun Google / Failed to check Google account'
        );
      }

      setGoogleEmail(body.email || user.email || null);
      setGoogleName(body.displayName || user.displayName || null);
      setPasscode('');
      setConfirmPasscode('');

      if (body.hasPasscode) {
        setMode('login');
        setStep('enter-passcode');
      } else {
        setMode('register');
        setStep('create-passcode');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal masuk dengan Google / Google Sign-In failed'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreatePasscode = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isOnline) {
      setErrorMsg(
        'Pendaftaran akun baru membutuhkan koneksi internet / Registering requires internet.'
      );
      return;
    }

    if (passcode.length < 4) {
      setErrorMsg(
        'Kode Sandi minimal 4 karakter / Passcode must be at least 4 characters'
      );
      return;
    }

    if (passcode !== confirmPasscode) {
      setErrorMsg(
        'Konfirmasi Kode Sandi tidak cocok / Passcode confirmation does not match'
      );
      return;
    }

    const trimmedPass = passcode.trim().toLowerCase();
    if (
      (googleEmail && trimmedPass === googleEmail.toLowerCase()) ||
      (googleName && trimmedPass === googleName.toLowerCase())
    ) {
      setErrorMsg(
        'Nama dan Kode Sandi tidak boleh sama / Name and Passcode cannot be identical'
      );
      return;
    }

    const idToken = getGoogleIdToken();
    if (!idToken) {
      setErrorMsg('Sesi Google berakhir, silakan pilih akun Google lagi.');
      setStep('google');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/google/register-passcode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, passcode }),
      });

      const body = (await res.json()) as {
        token?: string;
        user?: AuthUser;
        error?: string;
      };

      if (!res.ok || !body.token || !body.user) {
        setErrorMsg(body.error || 'Gagal menyimpan Kode Sandi / Failed to save passcode');
        return;
      }

      onAuthenticated(body.token, body.user);
    } catch {
      setErrorMsg('Gagal terhubung ke server / Failed to connect to server');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnterPasscode = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isOnline) {
      setErrorMsg(
        'Masuk akun membutuhkan koneksi internet / Sign-In requires an internet connection.'
      );
      return;
    }

    if (!passcode) {
      setErrorMsg('Masukkan Kode Sandi Anda / Enter your passcode');
      return;
    }

    const idToken = getGoogleIdToken();
    if (!idToken) {
      setErrorMsg('Sesi Google berakhir, silakan pilih akun Google lagi.');
      setStep('google');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/google/login-passcode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, passcode }),
      });

      const body = (await res.json()) as {
        token?: string;
        user?: AuthUser;
        error?: string;
      };

      if (!res.ok || !body.token || !body.user) {
        setErrorMsg(body.error || 'Kode Sandi salah / Invalid Passcode');
        return;
      }

      onAuthenticated(body.token, body.user);
    } catch {
      setErrorMsg('Gagal terhubung ke server / Failed to connect to server');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestAdminResetCode = async () => {
    setErrorMsg(null);
    setResetStatusMsg(null);
    const idToken = getGoogleIdToken();
    if (!idToken) {
      setErrorMsg('Sesi Google berakhir, silakan pilih akun Google lagi.');
      setStep('google');
      return;
    }
    setRequestingReset(true);
    try {
      const res = await fetch('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const body = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setErrorMsg(body.error || 'Gagal mengajukan kode lupa kata sandi.');
        return;
      }
      setResetStatusMsg(
        body.message ||
          'Permintaan kode telah dikirim ke Admin. Masukkan kode dari Admin di bawah ini.'
      );
    } catch {
      setErrorMsg('Gagal terhubung ke server.');
    } finally {
      setRequestingReset(false);
    }
  };

  const handleConfirmResetPasscode = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setResetStatusMsg(null);
    if (!resetCode.trim()) {
      setErrorMsg('Masukkan Kode Reset dari Admin terlebih dahulu.');
      return;
    }
    if (passcode.length < 4) {
      setErrorMsg('Kode Sandi baru minimal 4 karakter.');
      return;
    }
    if (passcode !== confirmPasscode) {
      setErrorMsg('Konfirmasi Kode Sandi baru tidak cocok.');
      return;
    }
    const idToken = getGoogleIdToken();
    if (!idToken) {
      setErrorMsg('Sesi Google berakhir, silakan pilih akun Google lagi.');
      setStep('google');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          resetCode: resetCode.trim().toUpperCase(),
          newPasscode: passcode,
        }),
      });
      const body = (await res.json()) as {
        token?: string;
        user?: AuthUser;
        error?: string;
      };
      if (!res.ok || !body.token || !body.user) {
        setErrorMsg(body.error || 'Gagal mereset Kode Sandi.');
        return;
      }
      onAuthenticated(body.token, body.user);
    } catch {
      setErrorMsg('Gagal terhubung ke server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSwitchAccount = async () => {
    await googleLogout();
    setStep('google');
    setGoogleEmail(null);
    setGoogleName(null);
    setPasscode('');
    setConfirmPasscode('');
    setResetCode('');
    setResetStatusMsg(null);
    setErrorMsg(null);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-4 p-4 sm:p-8">
      {/* Front Theme Bar (Before Login) */}
      <div className="w-full max-w-5xl flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3 shadow-xs">
        <div className="text-xs">
          <span className="font-bold text-slate-900">Tema Tampilan</span>{' '}
          <span className="text-slate-500">/ Display Theme</span>
        </div>
        <ThemeToggle />
      </div>

      <div className="w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Editorial Left Panel */}
        <div className="lg:col-span-6 bg-slate-50/70 p-8 sm:p-10 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-200">
          <div>
            <p className="text-xs font-semibold tracking-wide text-violet-700">
              Sistem Terpadu / Integrated Platform
            </p>
            <h1 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
              Manajemen Kehidupan
            </h1>
            <p className="mt-1 text-base font-medium text-blue-600">
              Life Management System
            </p>
            <p className="mt-4 text-sm leading-relaxed text-slate-600 max-w-md">
              Kelola arus keuangan, jadwal harian Senin–Minggu, target akademik
              hingga 12 semester, karier, rencana induk hidup & Google Calendar
              dalam satu ruang kerja yang aman.
            </p>
          </div>

          <div className="my-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {!imageFailed ? (
              <img
                src="/src/assets/images/life_management_hero_1796802142663.jpg"
                alt="Ilustrasi Manajemen Kehidupan / Life Management Illustration"
                referrerPolicy="no-referrer"
                onError={() => setImageFailed(true)}
                className="h-56 w-full object-cover"
              />
            ) : (
              <div className="h-56 w-full bg-gradient-to-br from-violet-100 via-blue-50 to-orange-100 flex flex-col items-center justify-center p-6 text-center">
                <ShieldCheck className="h-10 w-10 text-violet-600 mb-2" />
                <p className="font-display font-semibold text-slate-800">
                  Manajemen Kehidupan
                </p>
                <p className="text-xs text-slate-600">Life Management System</p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-4 pt-2 border-t border-slate-200 text-xs">
            <div>
              <p className="font-semibold text-violet-700">Keuangan</p>
              <p className="text-slate-500">Financial Records</p>
            </div>
            <div>
              <p className="font-semibold text-blue-600">Jadwal & Kuliah</p>
              <p className="text-slate-500">Schedule & Study</p>
            </div>
            <div>
              <p className="font-semibold text-orange-600">Google Sync</p>
              <p className="text-slate-500">Sheets & Calendar</p>
            </div>
          </div>
        </div>

        {/* Auth Form Right Panel */}
        <div className="lg:col-span-6 p-8 sm:p-10 flex flex-col justify-center">
          <div className="mb-6">
            <h2 className="font-display text-2xl font-bold text-slate-900">
              {step === 'create-passcode'
                ? 'Buat Kode Sandi / Create Passcode'
                : step === 'enter-passcode'
                  ? 'Masukkan Kode Sandi / Enter Passcode'
                  : step === 'reset-passcode'
                    ? 'Lupa Kode Sandi / Reset Passcode'
                    : mode === 'login'
                      ? 'Masuk dengan Google / Sign In'
                      : 'Daftar dengan Google / Register'}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {step === 'google'
                ? 'Masuk atau daftar menggunakan akun Google Anda, lalu buat atau masukkan Kode Sandi pribadi Anda.'
                : step === 'create-passcode'
                  ? 'Akun Google Anda belum memiliki Kode Sandi. Buat Kode Sandi pribadi untuk mengunci akses dashboard Anda.'
                  : step === 'reset-passcode'
                    ? 'Ajukan permintaan kode ke Admin, lalu masukkan kode verifikasi dari Admin untuk mengganti Kode Sandi (berlaku 2 hari sekali).'
                    : 'Masukkan Kode Sandi pribadi Anda untuk membuka dashboard dan menghubungkan Google Sheets & Calendar otomatis.'}
            </p>
          </div>

          {!isOnline && (
            <div className="mb-5 rounded-xl border border-orange-300 bg-orange-50 p-4 space-y-3 text-xs text-orange-950">
              <div className="flex items-start gap-2.5">
                <WifiOff className="h-4 w-4 text-orange-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">
                    Sedang Offline / You Are Offline
                  </p>
                  <p className="text-orange-900">
                    Masuk & Daftar akun baru membutuhkan koneksi internet.
                    {offlineCache
                      ? ' Anda tetap dapat membuka data terakhir yang tersimpan di perangkat ini dalam Mode Offline.'
                      : ''}
                  </p>
                </div>
              </div>

              {offlineCache && (
                <button
                  type="button"
                  onClick={() => onEnterOffline(offlineCache.user, offlineCache.data)}
                  className="w-full rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700"
                >
                  Masuk Mode Offline ({offlineCache.user.username}) / Enter Offline Workspace
                </button>
              )}
            </div>
          )}

          {step === 'google' && (
            <div className="mb-6 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => handleModeSwitch('login')}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 px-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'login'
                    ? 'bg-white text-violet-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LogIn className="h-4 w-4 shrink-0" />
                <span>Masuk</span>
              </button>
              <button
                type="button"
                onClick={() => handleModeSwitch('register')}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 px-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'register'
                    ? 'bg-white text-blue-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="h-4 w-4 shrink-0" />
                <span>Daftar</span>
              </button>
              <button
                type="button"
                onClick={() => handleModeSwitch('admin')}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 px-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'admin'
                    ? 'bg-white text-orange-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>Admin</span>
              </button>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-3 rounded-lg border border-orange-300 bg-orange-50 p-3.5 text-sm text-orange-900"
            >
              <AlertCircle className="h-5 w-5 shrink-0 text-orange-600 mt-0.5" />
              <span className="font-medium leading-snug">{errorMsg}</span>
            </div>
          )}

          {step === 'google' && mode !== 'admin' && (
            <div className="space-y-4">
              <button
                type="button"
                onClick={handleGoogleContinue}
                disabled={submitting || !isOnline}
                className="gsi-material-button w-full h-11! disabled:opacity-50"
              >
                <div className="gsi-material-button-content-wrapper">
                  <div className="gsi-material-button-icon">
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      style={{ display: 'block' }}
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                  </div>
                  <span className="gsi-material-button-contents font-semibold">
                    {!isOnline
                      ? 'Login & Daftar butuh Internet / Requires Internet'
                      : submitting
                        ? 'Menghubungkan Google...'
                        : mode === 'login'
                          ? 'Sign in with Google'
                          : 'Sign in with Google (Daftar / Register)'}
                  </span>
                </div>
              </button>
            </div>
          )}

          {step === 'google' && mode === 'admin' && (
            <form onSubmit={handleAdminSubmit} className="space-y-3.5">
              {adminConfigured === false && (
                <div className="rounded-lg border border-orange-200 bg-orange-50 px-3.5 py-2.5 text-xs text-orange-900">
                  <strong>Aktivasi Admin Pertama Kali:</strong> Masukkan Email Admin Wajib, Username, Kata Sandi Pertama, dan Kode Sandi Ke-2 untuk mengunci dan mengaktifkan panel Admin.
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-800">
                  Email Admin Wajib <span className="text-slate-500">/ Required Admin Email</span>
                </label>
                <input
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="Email resmi admin..."
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800">
                  Username Admin <span className="text-slate-500">/ Admin Username</span>
                </label>
                <input
                  type="text"
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  placeholder="Username admin..."
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    Kata Sandi Pertama
                  </label>
                  <input
                    type={showPasscode ? 'text' : 'password'}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Sandi pertama..."
                    required
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-800">
                    Kode Sandi Ke-2
                  </label>
                  <input
                    type={showPasscode ? 'text' : 'password'}
                    value={adminSecondPasscode}
                    onChange={(e) => setAdminSecondPasscode(e.target.value)}
                    placeholder="Sandi kedua..."
                    required
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => setShowPasscode((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"
                >
                  {showPasscode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  <span>{showPasscode ? 'Sembunyikan sandi' : 'Lihat sandi'}</span>
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting || !isOnline}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-orange-700 disabled:opacity-60"
              >
                <ShieldAlert className="h-4 w-4" />
                <span>
                  {submitting
                    ? 'Memverifikasi...'
                    : adminConfigured === false
                      ? 'Aktifkan & Masuk sebagai Admin'
                      : 'Masuk Panel Admin / Admin Sign In'}
                </span>
              </button>
            </form>
          )}

          {step === 'create-passcode' && (
            <form onSubmit={handleCreatePasscode} className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 flex items-center justify-between gap-2">
                <span className="truncate">
                  Akun Google: <strong className="text-slate-900">{googleEmail}</strong>
                </span>
                <button
                  type="button"
                  onClick={handleSwitchAccount}
                  className="text-violet-700 font-semibold hover:underline whitespace-nowrap shrink-0"
                >
                  Ganti Akun / Switch
                </button>
              </div>

              <div>
                <label
                  htmlFor="create-passcode"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Buat Kode Sandi <span className="font-normal text-slate-500">/ Create Passcode</span>
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="create-passcode"
                    type={showPasscode ? 'text' : 'password'}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Minimal 4 karakter / At least 4 chars"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-3.5 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((prev) => !prev)}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-800"
                    aria-label="Lihat atau sembunyikan Kode Sandi"
                  >
                    {showPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="confirm-passcode"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Ulangi Kode Sandi <span className="font-normal text-slate-500">/ Confirm Passcode</span>
                </label>
                <input
                  id="confirm-passcode"
                  type={showPasscode ? 'text' : 'password'}
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || !isOnline}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
              >
                <KeyRound className="h-4 w-4" />
                <span>
                  {submitting
                    ? 'Menyimpan...'
                    : 'Buat Kode Sandi & Masuk / Create & Enter'}
                </span>
              </button>
            </form>
          )}

          {step === 'enter-passcode' && (
            <form onSubmit={handleEnterPasscode} className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 flex items-center justify-between gap-2">
                <span className="truncate">
                  Akun Google: <strong className="text-slate-900">{googleEmail}</strong>
                </span>
                <button
                  type="button"
                  onClick={handleSwitchAccount}
                  className="text-violet-700 font-semibold hover:underline whitespace-nowrap shrink-0"
                >
                  Ganti Akun / Switch
                </button>
              </div>

              <div>
                <label
                  htmlFor="enter-passcode"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Kode Sandi Anda <span className="font-normal text-slate-500">/ Your Passcode</span>
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="enter-passcode"
                    type={showPasscode ? 'text' : 'password'}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-3.5 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-violet-600 focus:outline-none focus:ring-2 focus:ring-violet-600/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((prev) => !prev)}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-800"
                    aria-label="Lihat atau sembunyikan Kode Sandi"
                  >
                    {showPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || !isOnline}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-60 whitespace-nowrap"
              >
                <Lock className="h-4 w-4" />
                <span>
                  {submitting ? 'Memverifikasi...' : 'Masuk ke Dashboard / Sign In'}
                </span>
              </button>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setResetStatusMsg(null);
                    setPasscode('');
                    setConfirmPasscode('');
                    setStep('reset-passcode');
                  }}
                  className="font-semibold text-orange-700 hover:underline"
                >
                  Lupa Kode Sandi? (Khusus Akun Premium · Batas 2 Hari Sekali)
                </button>
              </div>
            </form>
          )}

          {step === 'reset-passcode' && (
            <form onSubmit={handleConfirmResetPasscode} className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 flex items-center justify-between gap-2">
                <span className="truncate">
                  Akun Google: <strong className="text-slate-900">{googleEmail}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setStep('enter-passcode');
                  }}
                  className="text-violet-700 font-semibold hover:underline whitespace-nowrap shrink-0"
                >
                  Kembali Masuk
                </button>
              </div>

              <div className="rounded-lg border border-orange-200 bg-orange-50/70 p-3.5 space-y-2.5 text-xs text-slate-700">
                <p>
                  <strong>Langkah 1:</strong> Klik tombol di bawah untuk mengirim permintaan kode reset kata sandi ke Admin (khusus Member Premium, batas keamanan 2 hari sekali).
                </p>
                <button
                  type="button"
                  disabled={requestingReset || !isOnline}
                  onClick={handleRequestAdminResetCode}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 font-semibold text-white hover:bg-orange-700 disabled:opacity-60"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>
                    {requestingReset ? 'Mengirim...' : 'Ajukan Kode Reset ke Admin'}
                  </span>
                </button>
                {resetStatusMsg && (
                  <p className="font-semibold text-blue-800">{resetStatusMsg}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800">
                  Langkah 2: Masukkan Kode dari Admin
                </label>
                <input
                  type="text"
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.toUpperCase())}
                  placeholder="Contoh: RST-A1B2C3"
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm font-bold uppercase text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-800">
                    Kode Sandi Baru
                  </label>
                  <input
                    type={showPasscode ? 'text' : 'password'}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Minimal 4 karakter..."
                    required
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800">
                    Ulangi Kode Sandi Baru
                  </label>
                  <input
                    type={showPasscode ? 'text' : 'password'}
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                    placeholder="Ulangi sandi..."
                    required
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || !isOnline}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" />
                <span>
                  {submitting ? 'Memproses...' : 'Ganti Kode Sandi & Masuk Dashboard'}
                </span>
              </button>
            </form>
          )}

          <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 space-y-1">
            <p className="font-semibold text-slate-800">
              Keamanan, Mode Offline & Sinkronisasi / Security & Sync
            </p>
            <p>
              • Login, Daftar, Arsip & Sinkron Google membutuhkan internet. Catatan yang sudah pernah dibuka tetap dapat diedit secara offline.
            </p>
            <p>
              • Setelah masuk, Google Sheets & Google Calendar terhubung otomatis tanpa login ulang.
            </p>
          </div>
        </div>
      </div>

      {/* Creator Attribution & Social Links */}
      <CreatorFooter className="w-full max-w-5xl" />
    </div>
  );
}
