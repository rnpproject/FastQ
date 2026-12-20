import { useEffect, useState, type FormEvent } from 'react';
import './platform.css';

const format = (n: number) => n.toLocaleString('id-ID');
const date = (value: string, clock = false) =>
  new Date(value).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    ...(clock ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
const measures = { events: 'Event sync', stores: 'Toko sinkron', logins: 'Akun login' };
type Measure = keyof typeof measures;
type Day = { day: string } & Record<Measure, number>;
type Account = {
  id: string;
  name: string;
  role: string;
  outlet: string;
  code: string;
  sessions: number;
};
type Overview = {
  name: string;
  updated: string;
  registrationOpen: boolean;
  stores: number;
  accounts: number;
  sessions: number;
  usage: Day[];
  history: Array<{
    id: string;
    action: string;
    actor: string;
    target: string;
    affected: number;
    at: string;
  }>;
};
type Action = { action: 'registration'; open: boolean } | { action: 'revoke'; id: string };
class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
async function api<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/' + path, {
    credentials: 'include',
    cache: 'no-store',
    signal,
    ...(body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const idle = Number(response.headers.get('X-Admin-Idle'));
  if (idle > 0) window.dispatchEvent(new CustomEvent('admin-deadline', { detail: idle }));
  const result = await response.json();
  if (!response.ok) throw new ApiError(result.error || 'Permintaan gagal.', response.status);
  return result;
}

function Activity({ rows }: { rows: Day[] }) {
  const [metric, setMetric] = useState<Measure>('events');
  const [selected, setSelected] = useState<string>();
  const reading = rows.find((row) => row.day === selected) ?? rows[rows.length - 1];
  const maximum = Math.max(1, ...rows.map((r) => r[metric]));
  return (
    <section className="pa-card pa-activity">
      <div className="pa-line">
        <h2>Aktivitas harian</h2>
        <select
          value={metric}
          aria-label="Metrik aktivitas"
          onChange={(e) => setMetric(e.target.value as Measure)}
        >
          {Object.entries(measures).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      <div className="pa-read">
        <strong>{format(reading[metric])}</strong> {measures[metric].toLowerCase()} pada{' '}
        {date(reading.day)}
      </div>
      <div className="pa-chart">
        {rows.map((row) => (
          <button
            type="button"
            aria-pressed={row === reading}
            key={row.day}
            aria-label={date(row.day) + ', ' + format(row[metric]) + ' ' + measures[metric]}
            onMouseEnter={() => setSelected(row.day)}
            onFocus={() => setSelected(row.day)}
            onClick={() => setSelected(row.day)}
          >
            <span
              style={{
                height: row[metric] ? Math.max(2, (100 * row[metric]) / maximum) + '%' : '0%',
              }}
            />
          </button>
        ))}
      </div>
      <div className="pa-line pa-axis">
        <span>{date(rows[0].day)}</span>
        <span>{date(rows[Math.floor(rows.length / 2)].day)}</span>
        <span>{date(rows.at(-1)!.day)}</span>
      </div>
      <p>
        {
          {
            events: 'Jumlah perubahan yang diterima server melalui sinkronisasi.',
            stores: 'Toko unik yang mengirim perubahan ke server.',
            logins: 'Akun unik yang memulai sesi. Sesi yang sudah dibersihkan tidak dihitung.',
          }[metric]
        }{' '}
        Waktu WIB.
      </p>
    </section>
  );
}

export default function PlatformAdmin() {
  const [state, setState] = useState<'loading' | 'login' | 'denied' | 'ready' | 'error'>('loading');
  const [data, setData] = useState<Overview>();
  const [list, setList] = useState<{ accounts: Account[]; more: boolean }>();
  const [days, setDays] = useState(7);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [passkey, setPasskey] = useState(false);
  useEffect(() => {
    if (state === 'login' || state === 'ready')
      window.history.replaceState(null, '', state === 'ready' ? '/admin' : '/admin/login');
  }, [state]);
  useEffect(() => {
    let timer: number | undefined;
    function renew(event: Event) {
      window.clearTimeout(timer);
      timer = window.setTimeout(
        () => window.location.replace('/admin/login'),
        (event as CustomEvent<number>).detail * 1000,
      );
    }
    window.addEventListener('admin-deadline', renew);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('admin-deadline', renew);
    };
  }, []);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  function fail(err: unknown) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      setData(undefined);
      setList(undefined);
      setNotice('');
      setState(err.status === 401 ? 'login' : 'denied');
      setError('');
      return;
    }
    setError(err instanceof Error ? err.message : 'Tidak dapat menghubungi server.');
    if (!data) setState('error');
  }
  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setError('');
    api<Overview>('platform?days=' + days, undefined, abort.signal)
      .then((result) => {
        if (!abort.signal.aborted) {
          setData(result);
          setState('ready');
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) fail(e);
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [days, refresh]);
  useEffect(() => {
    if (state !== 'ready') return;
    const abort = new AbortController();
    setList(undefined);
    api<{ accounts: Account[]; more: boolean }>(
      'platform/accounts?' + new URLSearchParams({ q, page: String(page) }),
      undefined,
      abort.signal,
    )
      .then((result) => {
        if (!abort.signal.aborted) setList(result);
      })
      .catch((e) => {
        if (!abort.signal.aborted) fail(e);
      });
    return () => abort.abort();
  }, [state, q, page, refresh]);
  async function signIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError('');
    try {
      if (passkey) {
        const { startAuthentication } = await import('@simplewebauthn/browser');
        const optionsJSON = await api<Parameters<typeof startAuthentication>[0]['optionsJSON']>(
          'platform/challenge',
          {},
        );
        const response = await startAuthentication({ optionsJSON });
        await api('platform/login', { ...form, challenge: optionsJSON.challenge, response });
      } else await api('platform/login', form);
      setState('loading');
      setRefresh((r) => r + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login gagal.');
    } finally {
      setBusy(false);
    }
  }
  async function enroll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { startRegistration } = await import('@simplewebauthn/browser');
      const optionsJSON = await api<Parameters<typeof startRegistration>[0]['optionsJSON']>(
        'platform/passkeys/options',
        {},
      );
      const response = await startRegistration({ optionsJSON });
      await api('platform/passkeys', {
        challenge: optionsJSON.challenge,
        response,
        totp: new FormData(form).get('totp'),
      });
      setNotice('Passkey ditambahkan.');
      setRefresh((r) => r + 1);
    } catch (error) {
      fail(error);
    } finally {
      form.reset();
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    try {
      await api('platform/logout', {});
      window.location.replace('/admin/login');
    } catch {
      setError('Gagal keluar. Periksa koneksi dan coba lagi.');
      setBusy(false);
    }
  }
  async function execute(action: Action, message: string) {
    if (busy || !window.confirm(message)) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const result = await api<{ affected: number }>('platform', action);
      setNotice(
        action.action === 'registration'
          ? 'Pengaturan pendaftaran disimpan.'
          : format(result.affected) + ' sesi dicabut.',
      );
      setRefresh((r) => r + 1);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }
  const logo = (
    <a className="pa-logo" href="/">
      <img src="/fastq-icon-192.png" width="40" height="40" alt="FastQ" />
      Admin aplikasi
    </a>
  );
  if (state !== 'ready' || !data)
    return (
      <main className="platform pa-entry">
        <section className="pa-card">
          {logo}
          {state === 'loading' ? (
            <p role="status">Memeriksa akses…</p>
          ) : state === 'login' ? (
            <form onSubmit={signIn}>
              <h1>Masuk sebagai Super Admin</h1>
              <p>Gunakan akun khusus pengelola FastQ dan kode dari aplikasi autentikator.</p>
              <label>
                Username admin
                <input autoComplete="username" name="identifier" required />
              </label>
              {!passkey && (
                <label>
                  Kata sandi
                  <input type="password" name="password" autoComplete="current-password" required />
                </label>
              )}
              <label>
                Kode autentikasi
                <input
                  name="totp"
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                />
              </label>
              <button className="pa-primary" disabled={busy}>
                Masuk
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPasskey(!passkey);
                  setError('');
                }}
              >
                {passkey ? 'Gunakan kata sandi' : 'Gunakan passkey'}
              </button>
            </form>
          ) : state === 'denied' ? (
            <>
              <h1>Akses terbatas</h1>
              <p>Akun ini tidak memiliki akses pengelolaan aplikasi.</p>
              <button disabled={busy} onClick={logout}>
                Keluar dan ganti akun
              </button>
            </>
          ) : (
            <button onClick={() => setRefresh((r) => r + 1)}>Coba lagi</button>
          )}
          {error && <p role="alert">{error}</p>}
        </section>
      </main>
    );
  const today = data.usage.at(-1)!;
  return (
    <main className="platform">
      <header>
        <div className="pa-wrap pa-line">
          {logo}
          <div className="pa-tools">
            <span>{data.name}</span>
            <button onClick={logout} disabled={busy || loading}>
              Keluar
            </button>
          </div>
        </div>
      </header>
      <div className="pa-wrap pa-body">
        <div className="pa-line pa-title">
          <div>
            <h1>Ringkasan aplikasi</h1>
            <p>Semua toko FastQ. Diperbarui {date(data.updated, true)} WIB.</p>
          </div>
          <div className="pa-tools">
            <select
              aria-label="Periode aktivitas"
              value={days}
              onChange={(e) => {
                setNotice('');
                setDays(Number(e.target.value));
              }}
            >
              <option value="7">7 hari terakhir</option>
              <option value="30">30 hari terakhir</option>
            </select>
            <button
              disabled={busy || loading}
              className="pa-primary"
              onClick={() => setRefresh((r) => r + 1)}
            >
              {loading ? 'Memuat…' : 'Segarkan'}
            </button>
          </div>
        </div>
        {(error || notice) && (
          <div className="pa-card" role={error ? 'alert' : 'status'}>
            {error || notice}
          </div>
        )}
        <div className="pa-metrics">
          {(
            [
              ['Toko terdaftar', data.stores, 'Seluruh cabang'],
              ['Akun aktif', data.accounts, 'Akun yang diaktifkan'],
              ['Sesi berlaku', data.sessions, 'Belum berakhir atau dicabut'],
              ['Login hari ini', today.logins, 'Akun unik sejak 00.00 WIB'],
            ] as const
          ).map(([title, value, hint]) => (
            <section className="pa-card" key={title}>
              {title}
              <strong>{format(value)}</strong>
              <p>{hint}</p>
            </section>
          ))}
        </div>
        <div className="pa-split">
          <Activity rows={data.usage} />
          <section className="pa-card pa-controls">
            <h2>Pengaturan aplikasi</h2>
            <h3>Pendaftaran toko baru</h3>
            <strong>{data.registrationOpen ? 'Terbuka' : 'Ditutup'}</strong>
            <p>
              Pengaturan ini berlaku untuk pendaftaran publik. Toko yang sudah terdaftar tetap dapat
              beroperasi.
            </p>
            <button
              disabled={busy || loading}
              onClick={() =>
                execute(
                  { action: 'registration', open: !data.registrationOpen },
                  data.registrationOpen
                    ? 'Tutup pendaftaran toko baru untuk seluruh aplikasi?'
                    : 'Buka kembali pendaftaran toko baru?',
                )
              }
            >
              {data.registrationOpen ? 'Tutup' : 'Buka'} pendaftaran
            </button>
          </section>
        </div>
        <section className="pa-card">
          <div className="pa-line">
            <div>
              <h2>Kelola sesi akun</h2>
              <p>Pencabutan sesi mengharuskan pengguna masuk kembali saat online.</p>
            </div>
            <form
              className="pa-tools"
              onSubmit={(e) => {
                e.preventDefault();
                setError('');
                setPage(1);
                setQ(String(new FormData(e.currentTarget).get('search') || '').trim());
              }}
            >
              <input
                name="search"
                type="search"
                aria-label="Cari akun atau toko"
                placeholder="Nama akun, toko, atau kode"
                maxLength={100}
              />
              <button>Cari</button>
            </form>
          </div>
          {!list ? (
            <p role="status">{error ? 'Daftar akun tidak tersedia.' : 'Memuat akun…'}</p>
          ) : (
            <>
              <div className="pa-table">
                <div className="pa-columns pa-tablehead">
                  <span>Akun</span>
                  <span>Toko utama</span>
                  <span>Sesi berlaku</span>
                  <span>Tindakan</span>
                </div>
                {list.accounts.map((account) => (
                  <div className="pa-columns" key={account.id}>
                    <div>
                      <b>{account.name}</b>
                      <p>{account.role}</p>
                    </div>
                    <div>
                      {account.outlet || 'Tanpa toko'}
                      <p>{account.code}</p>
                    </div>
                    <span>{account.sessions} sesi</span>
                    <button
                      disabled={!account.sessions || busy}
                      onClick={() =>
                        execute(
                          { action: 'revoke', id: account.id },
                          'Cabut semua sesi ' +
                            account.name +
                            ' di seluruh perangkat? Akun tetap aktif.',
                        )
                      }
                    >
                      Cabut sesi
                    </button>
                  </div>
                ))}
                {!list.accounts.length && <p>Tidak ada akun yang cocok.</p>}
              </div>
              {(page > 1 || list.more) && (
                <div className="pa-line pa-pager">
                  <button disabled={page === 1} onClick={() => setPage(page - 1)}>
                    Sebelumnya
                  </button>
                  Halaman {page}
                  <button disabled={!list.more} onClick={() => setPage(page + 1)}>
                    Berikutnya
                  </button>
                </div>
              )}
            </>
          )}
        </section>
        <section className="pa-card">
          <details>
            <summary>Keamanan akun admin</summary>
            <p>
              Tambahkan passkey untuk masuk tanpa kata sandi. Kode autentikator tetap wajib. Gunakan
              kode baru yang belum dipakai.
            </p>
            <form className="pa-tools" onSubmit={enroll}>
              <input
                type="text"
                inputMode="numeric"
                name="totp"
                required
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="Kode autentikasi"
                aria-label="Kode autentikasi untuk passkey"
              />
              <button disabled={busy}>Tambah passkey</button>
            </form>
          </details>
        </section>
        <section className="pa-card">
          <h2>Aktivitas admin terbaru</h2>
          {data.history.length ? (
            data.history.map((item) => (
              <div className="pa-line pa-record" key={item.id}>
                <span>
                  <b>{item.actor || 'Admin'}</b>{' '}
                  {item.action === 'revoke_sessions'
                    ? 'mencabut ' + item.affected + ' sesi ' + (item.target || 'pengguna')
                    : item.action === 'open_registration'
                      ? 'membuka pendaftaran'
                      : ((
                          {
                            close_registration: 'menutup pendaftaran',
                            login: 'masuk dengan kata sandi dan TOTP',
                            login_passkey: 'masuk dengan passkey dan TOTP',
                            logout: 'keluar',
                            login_failed: 'gagal melakukan autentikasi',
                            passkey_added: 'menambahkan passkey',
                            create: 'dibuat melalui CLI',
                            disable: 'dinonaktifkan melalui CLI',
                            reset: 'direset melalui CLI',
                          } as Record<string, string>
                        )[item.action] ?? item.action)}
                </span>
                <small>{date(item.at, true)} WIB</small>
              </div>
            ))
          ) : (
            <p>Belum ada perubahan oleh admin aplikasi.</p>
          )}
        </section>
      </div>
    </main>
  );
}
