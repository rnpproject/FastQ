import { useId, useEffect, useRef, useState, type FormEvent } from 'react';
import './platform.css';

const format = (n: number) => n.toLocaleString('id-ID');
const date = (value: string, clock = false) =>
  new Date(value).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    ...(clock ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
const measures = {
  events: 'Perubahan',
  stores: 'Toko sinkron',
  logins: 'Akun login',
  registrations: 'Pemilik baru',
};
type Measure = keyof typeof measures;
type Day = { day: string } & Record<Measure, number>;
type Account = {
  id: string;
  name: string;
  employees: number;
  stores: number;
  outlet: string;
  code: string;
  sessions: number;
};
type OwnerList = { accounts: Account[]; more: boolean };
type Overview = {
  name: string;
  updated: string;
  registrationOpen: boolean;
  stores: number;
  accounts: number;
  owners: number;
  sessions: number;

  history: Array<{
    id: string;
    action: string;
    actor: string;
    target: string;
    affected: number;
    at: string;
  }>;
};
type Action = { action: 'registration'; open: boolean };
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

const icons = {
  shop: 'M4 11v10h16V11 M3 8l2-5h14l2 5v1a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z M10 21v-6h4v6',
  people:
    'M3 21v-2a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v2 M13.5 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M17 3.5a4 4 0 0 1 0 7 M18 14a5 5 0 0 1 3 5v2',
  screen: 'M4 3h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V5q0-2 2-2 M12 17v4m-4 0h8',
  login: 'M14 3h5q2 0 2 2v14q0 2-2 2h-5 M3 12h12m-5-5 5 5-5 5',
  refresh: 'M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5 M4 14a8 8 0 0 0 14 4l3-3m0 5v-5h-5',
  shield: 'M12 2 3 6v5q0 7 9 11 9-4 9-11V6z M8 12l3 3 5-6',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
};
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}
function Dropdown({
  label,
  value,
  options,
  choose,
}: {
  label: string;
  value: string;
  options: Record<string, string>;
  choose: (key: string) => void;
}) {
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [active, setActive] = useState(-1);
  const open = active >= 0;
  const keys = Object.keys(options);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setActive(-1);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  function select(key: string) {
    choose(key);
    setActive(-1);
    trigger.current?.focus();
  }
  return (
    <div
      ref={wrap}
      className="pa-dropdown"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setActive(-1);
      }}
    >
      <button
        ref={trigger}
        type="button"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? id + active : undefined}
        onClick={() => setActive(open ? -1 : keys.indexOf(value))}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setActive(-1);
            return;
          }
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(e.key)) return;
          e.preventDefault();
          if (e.key === 'Home') setActive(0);
          else if (e.key === 'End') setActive(keys.length - 1);
          else if (!open) setActive(keys.indexOf(value));
          else if (e.key === 'Enter' || e.key === ' ') select(keys[active]);
          else setActive((active + (e.key === 'ArrowUp' ? -1 : 1) + keys.length) % keys.length);
        }}
      >
        {options[value]}
        <span aria-hidden="true" />
      </button>
      {open && (
        <div id={id} role="listbox" aria-label={label}>
          {keys.map((key, i) => (
            <div
              key={key}
              id={id + i}
              role="option"
              aria-selected={value === key}
              data-active={i === active}
              onPointerDown={(e) => e.preventDefault()}
              onMouseMove={() => setActive(i)}
              onClick={() => select(key)}
            >
              {options[key]}
              {value === key && <span aria-hidden="true">✓</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
const descriptions: Record<Measure, string> = {
  events: 'Perubahan yang diterima server dari semua toko.',
  registrations: 'Pemilik yang mendaftar, termasuk akun yang kini nonaktif.',
  stores: 'Toko unik yang mengirim perubahan ke server.',
  logins: 'Akun unik dengan sesi baru yang masih tercatat.',
};
function Activity({ rows, failed, retry }: { rows: Day[]; failed: boolean; retry: () => void }) {
  const [metric, setMetric] = useState<Measure>('events');
  const [selected, setSelected] = useState<string>();
  const gradient = useId();
  const index = rows.findIndex((r) => r.day === selected);
  const current = index < 0 ? rows.length - 1 : index;
  const reading = rows[current];
  const peak = Math.max(0, ...rows.map((r) => r[metric]));
  const avg = rows.reduce((s, r) => s + r[metric], 0) / rows.length;
  const x = (i: number) => (100 * i) / (rows.length - 1);
  const y = (r: Day) => 96 - (88 * r[metric]) / Math.max(peak, 1);
  const path = rows.map((r, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(r)).join(' ');
  return (
    <section className="pa-card pa-activity">
      <div className="pa-line">
        <h2>Aktivitas harian</h2>
        <Dropdown
          label="Metrik aktivitas"
          value={metric}
          options={measures}
          choose={(v) => setMetric(v as Measure)}
        />
      </div>
      {!reading ? (
        <div className="pa-wait" role="status">
          {failed ? (
            <>
              <p>Grafik belum bisa dimuat.</p>
              <button onClick={retry}>Coba lagi</button>
            </>
          ) : (
            'Memuat aktivitas…'
          )}
        </div>
      ) : (
        <>
          <div className="pa-read">
            <div>
              <small>{date(reading.day)} WIB</small>
              <strong>{format(reading[metric])}</strong>
            </div>
            <div>
              <small>Rata-rata / hari</small>
              <b>{avg.toLocaleString('id-ID', { maximumFractionDigits: 1 })}</b>
            </div>
            <div>
              <small>Puncak</small>
              <b>{format(peak)}</b>
            </div>
          </div>
          <div
            className="pa-chart"
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') setSelected(undefined);
            }}
          >
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor="#1263df" stopOpacity=".18" />
                  <stop offset="1" stopColor="#1263df" stopOpacity=".015" />
                </linearGradient>
              </defs>
              <path d={path + ' L100 100 L0 100 Z'} fill={'url(#' + gradient + ')'} />
              <path
                d={path}
                vectorEffect="non-scaling-stroke"
                stroke="#0754cf"
                strokeWidth="2.3"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
            <span className="pa-marker" style={{ left: x(current) + '%', top: y(reading) + '%' }} />
            {rows.map((row, i) => (
              <button
                type="button"
                key={row.day}
                aria-label={date(row.day) + ', ' + format(row[metric]) + ' ' + measures[metric]}
                aria-pressed={i === current}
                style={{
                  left: (i === 0 ? 0 : x(i - 0.5)) + '%',
                  width: x(i === 0 || i === rows.length - 1 ? 0.5 : 1) + '%',
                }}
                onMouseEnter={() => setSelected(row.day)}
                onFocus={() => setSelected(row.day)}
                onClick={() => setSelected(row.day)}
              />
            ))}
          </div>
          <div className="pa-axis">
            {rows.map((row, i) => (
              <span
                key={row.day}
                aria-current={i === current ? 'date' : undefined}
                style={{ left: x(i) + '%' }}
              >
                {i === 0 ||
                i === rows.length - 1 ||
                (rows.length === 7 ? true : i % 7 === 0 && i < 27)
                  ? date(row.day)
                  : null}
              </span>
            ))}
          </div>
          <p>{descriptions[metric]}</p>
        </>
      )}
    </section>
  );
}
type OwnerInfo = {
  joined: string;
  identity: string | null;
  totp: boolean;
  last_login: string | null;
  roles: Record<string, number> | null;
  outlets: {
    last_sync: string | null;
    name: string;
    code: string;
    address: string;
    main: boolean;
    employees: number;
  }[];
};
function OwnerDialog({
  owner,
  close,
  changed,
  fail,
}: {
  owner: Account;
  close: () => void;
  changed: (message: string) => void;
  fail: (err: unknown) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [branches, setBranches] = useState(false);
  const [info, setInfo] = useState<OwnerInfo>();
  const [message, setMessage] = useState('');
  const [mode, setMode] = useState<'detail' | 'password' | 'revoke'>('detail');
  const [saving, setSaving] = useState(false);
  const date = (v: string | null) =>
    v
      ? new Date(v).toLocaleString('id-ID', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Asia/Jakarta',
        }) + ' WIB'
      : 'Belum tercatat';
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const abort = new AbortController();
    api<OwnerInfo>('platform/accounts?id=' + owner.id, undefined, abort.signal)
      .then(setInfo)
      .catch((err) => {
        if (abort.signal.aborted) return;
        if (err instanceof ApiError && [401, 403].includes(err.status)) {
          close();
          fail(err);
        } else setMessage(err.message);
      });
    return () => {
      abort.abort();
      dialog.close();
    };
  }, [owner.id]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving || mode === 'detail') return;
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    if (mode === 'password' && fields.newPassword !== fields.confirmPassword) {
      setMessage('Konfirmasi kata sandi belum cocok.');
      return;
    }
    setSaving(true);
    setMessage('');
    try {
      if (mode === 'password') {
        await api('platform/owner-password', { ...fields, id: owner.id });
        changed('Kata sandi ' + owner.name + ' diperbarui. Sesi online pemilik telah dicabut.');
      } else {
        const result = await api<{ affected: number }>('platform', {
          action: 'revoke',
          id: owner.id,
        });
        changed(format(result.affected) + ' sesi ' + owner.name + ' dicabut.');
      }
    } catch (err) {
      if (err instanceof ApiError && [401, 403].includes(err.status)) {
        close();
        fail(err);
      } else setMessage(err instanceof Error ? err.message : 'Gagal menyimpan perubahan.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <dialog
      ref={ref}
      aria-labelledby="owner-name"
      className="pa-owner"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <div className="pa-line">
        <div>
          <small>Pemilik toko</small>
          <h2 id="owner-name">{owner.name}</h2>
        </div>
        <button aria-label="Tutup detail" disabled={saving} onClick={close}>
          ✕
        </button>
      </div>
      {info && <p>{info.identity || 'Identitas belum tersedia'}</p>}
      {mode === 'detail' ? (
        info ? (
          <>
            <div className="pa-counts">
              {[
                [owner.stores, 'Toko'],
                [owner.employees, 'Karyawan'],
                [owner.sessions, 'Sesi pemilik'],
              ].map(([n, label]) => (
                <div key={label}>
                  <b>{n}</b>
                  <small>{label}</small>
                </div>
              ))}
            </div>
            <div className="pa-tabs">
              <button aria-pressed={!branches} onClick={() => setBranches(false)}>
                Akun & tim
              </button>
              <button aria-pressed={branches} onClick={() => setBranches(true)}>
                Cabang ({info.outlets.length})
              </button>
            </div>
            {!branches ? (
              <>
                <dl>
                  {[
                    ['Terdaftar', date(info.joined)],
                    ['Login terakhir', date(info.last_login)],
                    ['Autentikator POS', info.totp ? 'Aktif' : 'Belum aktif'],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
                <h3>Karyawan aktif</h3>
                <div className="pa-team">
                  {['Admin', 'Manajer', 'Kasir'].map((role) => (
                    <span key={role}>
                      {role} <b>{info.roles?.[role] ?? 0}</b>
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <div className="pa-branches">
                <p>Waktu terakhir server menerima perubahan dari tiap toko.</p>
                {!info.outlets.length && <p>Belum ada toko terhubung.</p>}
                {info.outlets.map((o) => (
                  <div className="pa-store" key={o.code}>
                    <div>
                      <b>
                        {o.name}
                        {o.main && <small> · Utama</small>}
                      </b>
                      <p>
                        {o.code}
                        {o.address && ' · ' + o.address}
                      </p>
                      <p>Sinkronisasi · {date(o.last_sync)}</p>
                    </div>
                    <small>{o.employees} karyawan</small>
                  </div>
                ))}
              </div>
            )}
            <div className="pa-actions">
              <button disabled={!owner.sessions} onClick={() => setMode('revoke')}>
                Cabut sesi
              </button>
              <button className="pa-primary" onClick={() => setMode('password')}>
                Ubah kata sandi
              </button>
            </div>
          </>
        ) : (
          !message && <p role="status">Memuat detail…</p>
        )
      ) : (
        <form onSubmit={submit}>
          <h3>{mode === 'password' ? 'Ubah kata sandi' : 'Cabut semua sesi?'}</h3>
          <p>
            Pemilik harus masuk kembali di seluruh perangkat saat online. Sesi karyawan tetap aktif.
          </p>
          {mode === 'password' && (
            <>
              <label>
                Kata sandi baru
                <input
                  type="password"
                  name="newPassword"
                  autoComplete="new-password"
                  minLength={10}
                  maxLength={256}
                  placeholder="10–256 karakter"
                  required
                />
              </label>
              <label>
                Ulangi kata sandi
                <input
                  type="password"
                  name="confirmPassword"
                  autoComplete="new-password"
                  minLength={10}
                  maxLength={256}
                  required
                />
              </label>
              <label>
                Kode autentikator Super Admin
                <input
                  name="totp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="6 digit yang belum dipakai"
                  required
                />
              </label>
            </>
          )}
          <div className="pa-actions">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setMode('detail');
                setMessage('');
              }}
            >
              Batal
            </button>
            <button className="pa-primary" disabled={saving}>
              {saving ? 'Memproses…' : mode === 'password' ? 'Simpan kata sandi' : 'Cabut sesi'}
            </button>
          </div>
        </form>
      )}
      {message && <p role="alert">{message}</p>}
    </dialog>
  );
}
export default function PlatformAdmin() {
  const [owner, setOwner] = useState<Account>();
  const [state, setState] = useState<'loading' | 'login' | 'denied' | 'ready' | 'error'>('loading');
  const [data, setData] = useState<Overview>();
  const [list, setList] = useState<OwnerList>();
  const [days, setDays] = useState(7);
  const [usage, setUsage] = useState<Day[]>([]);
  const [activityFailed, setActivityFailed] = useState(false);
  const [activityRefresh, reloadActivity] = useState(0);
  const usageUntil = useRef(0);
  const forceActivity = useRef(false);
  function refreshActivity() {
    forceActivity.current = true;
    reloadActivity((n) => n + 1);
  }

  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [refresh, setRefresh] = useState(0);
  const loadedRefresh = useRef(-1);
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
      loadedRefresh.current = -1;
      setOwner(undefined);
      setUsage([]);
      usageUntil.current = 0;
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
    const { signal } = abort;
    const full = loadedRefresh.current !== refresh;
    const params = new URLSearchParams({ q, page: String(page) });
    // StrictMode remounts effects synchronously. Skip work disposed before the first microtask.
    queueMicrotask(async () => {
      if (signal.aborted) return;
      setError('');
      if (full) setLoading(true);
      else setList(undefined);
      try {
        if (full) {
          const { list, ...overview } = await api<Overview & { list: OwnerList }>(
            'platform/overview?' + params,
            undefined,
            signal,
          );
          if (signal.aborted) return;
          loadedRefresh.current = refresh;
          setList(list);
          setData(overview);
          setState('ready');
        } else {
          const result = await api<OwnerList>('platform/accounts?' + params, undefined, signal);
          if (!signal.aborted) setList(result);
        }
      } catch (err) {
        if (!signal.aborted) fail(err);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    });
    return () => abort.abort();
  }, [refresh, q, page]);
  useEffect(() => {
    if (state !== 'ready') return;
    const fresh = forceActivity.current;
    forceActivity.current = false;
    setActivityFailed(false);
    if (!fresh && usage.length >= days && Date.now() < usageUntil.current) return;
    const abort = new AbortController();
    api<{ usage: Day[] }>(
      'platform/activity?days=' + days + (fresh ? '&fresh=1' : ''),
      undefined,
      abort.signal,
    )
      .then((result) => {
        if (!abort.signal.aborted) {
          usageUntil.current = Date.now() + 20000;
          setUsage(result.usage);
        }
      })
      .catch((err) => {
        if (abort.signal.aborted) return;
        if (err instanceof ApiError && [401, 403].includes(err.status)) fail(err);
        else {
          setActivityFailed(true);
          setUsage([]);
        }
      });
    return () => abort.abort();
  }, [state, days, activityRefresh]);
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
      await api('platform', action);
      setNotice('Pengaturan pendaftaran disimpan.');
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
  if (state === 'loading')
    return (
      <main className="platform pa-loading">
        {logo}
        <p role="status">Memeriksa akses…</p>
      </main>
    );
  if (state !== 'ready' || !data)
    return (
      <main className="platform pa-entry">
        <section className="pa-card">
          {logo}
          {state === 'login' ? (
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
  const rows = usage.length >= days ? usage.slice(-days) : [];
  const today = usage.at(-1);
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
            <p>Diperbarui {date(data.updated, true)} WIB.</p>
          </div>
          <div className="pa-tools">
            <Dropdown
              label="Periode aktivitas"
              value={String(days)}
              options={{ 7: '7 hari terakhir', 30: '30 hari terakhir' }}
              choose={(v) => {
                setNotice('');
                setDays(Number(v));
              }}
            />
            <button
              disabled={busy || loading}
              className="pa-primary"
              onClick={() => {
                setRefresh((r) => r + 1);
                refreshActivity();
              }}
            >
              <Icon name="refresh" />
              {loading ? 'Memuat…' : 'Segarkan'}
            </button>
          </div>
        </div>
        {(error || notice) && (
          <div
            className={notice && !error ? 'pa-toast' : 'pa-card'}
            role={error ? 'alert' : 'status'}
          >
            {error || notice}
          </div>
        )}
        <div className="pa-card pa-metrics">
          {(
            [
              [
                'shop',
                'Toko terdaftar',
                data.stores,
                today ? format(today.stores) + ' sinkron hari ini' : 'Seluruh cabang',
              ],
              [
                'people',
                'Akun aktif',
                data.accounts,
                format(data.owners) +
                  ' pemilik · ' +
                  format(data.accounts - data.owners) +
                  ' karyawan',
              ],
              ['screen', 'Sesi berlaku', data.sessions, 'Termasuk perangkat offline'],
              ['login', 'Login hari ini', today?.logins, 'Akun unik sejak 00.00 WIB'],
            ] as const
          ).map(([icon, title, value, hint]) => (
            <section key={title}>
              <div className="pa-caption">
                <Icon name={icon} />
                {title}
              </div>
              <strong>{value === undefined ? '—' : format(value)}</strong>
              <p>{hint}</p>
            </section>
          ))}
        </div>
        <div className="pa-split">
          <Activity rows={rows} failed={activityFailed} retry={refreshActivity} />
          <section className="pa-card pa-controls">
            <div className="pa-line">
              <h2>Pendaftaran toko</h2>
              <span className={data.registrationOpen ? 'pa-badge' : 'pa-session'}>
                {data.registrationOpen ? 'Terbuka' : 'Ditutup'}
              </span>
            </div>
            <p>
              Saat pendaftaran ditutup, pemilik yang sudah terdaftar tetap bisa menambah cabang.
            </p>
            <div className="pa-growth">
              <span>Pemilik baru · {days} hari</span>
              <b>
                {rows.length ? format(rows.reduce((sum, row) => sum + row.registrations, 0)) : '—'}
              </b>
            </div>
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
              <h2>
                Pemilik toko <span className="pa-badge">{format(data.owners)} aktif</span>
              </h2>
              <p>Kelola akses pemilik dan lihat karyawan aktif di seluruh cabang.</p>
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
              <label className="pa-search">
                <Icon name="search" />
                <input
                  name="search"
                  type="search"
                  aria-label="Cari akun atau toko"
                  placeholder="Pemilik, toko, atau kode"
                  maxLength={100}
                />
              </label>
              <button className="pa-primary">Cari</button>
              {q && (
                <button
                  type="reset"
                  onClick={() => {
                    setQ('');
                    setPage(1);
                  }}
                >
                  Reset
                </button>
              )}
            </form>
          </div>
          {owner && (
            <OwnerDialog
              owner={owner}
              close={() => setOwner(undefined)}
              fail={fail}
              changed={(message) => {
                setOwner(undefined);
                setError('');
                setNotice(message);

                setRefresh((r) => r + 1);
              }}
            />
          )}
          {!list ? (
            <p role="status">{error ? 'Daftar akun tidak tersedia.' : 'Memuat akun…'}</p>
          ) : (
            <>
              <div className="pa-table">
                <div className="pa-columns pa-tablehead">
                  <span>Pemilik</span>
                  <span>Toko utama</span>
                  <span>Toko & tim</span>
                  <span>Sesi pemilik</span>
                  <span />
                </div>
                {list.accounts.map((account) => (
                  <div className="pa-columns" key={account.id}>
                    <div className="pa-person">
                      <span aria-hidden="true">{account.name.slice(0, 1).toUpperCase()}</span>
                      <b>{account.name}</b>
                    </div>
                    <div>
                      {account.outlet || 'Tanpa toko'}
                      <p>{account.code}</p>
                    </div>
                    <div className="pa-staff">
                      {account.stores} toko <p>{account.employees} karyawan</p>
                    </div>
                    <span className="pa-session">{account.sessions} sesi</span>
                    <button
                      disabled={busy}
                      aria-label={'Detail ' + account.name}
                      onClick={() => setOwner(account)}
                    >
                      Detail <span aria-hidden="true">›</span>
                    </button>
                  </div>
                ))}
                {!list.accounts.length && <p>Tidak ada pemilik yang cocok.</p>}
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
            <summary>
              <Icon name="shield" />
              Keamanan akun admin
            </summary>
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
          <h2 className="pa-caption">
            <Icon name="clock" />
            Aktivitas admin terbaru
          </h2>
          {data.history.length ? (
            data.history.map((item) => (
              <div className="pa-record" key={item.id}>
                <span>
                  <b>{item.actor || 'Admin'}</b>{' '}
                  {item.action === 'reset_owner_password'
                    ? 'mengubah kata sandi ' +
                      (item.target || 'pemilik') +
                      ' dan mencabut ' +
                      item.affected +
                      ' sesi'
                    : item.action === 'revoke_sessions'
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
                <time dateTime={item.at}>{date(item.at, true)} WIB</time>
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
