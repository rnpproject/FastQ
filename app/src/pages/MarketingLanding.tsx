import { useEffect, useRef, useState } from 'react';
import './marketing.css';
import previewImage from '../../../assets/branding/preview.webp';

const androidDownloadUrl =
  'https://github.com/rnpproject/FastQ/releases/latest/download/app-release.apk';

const features = [
  {
    icon: 'ph-shopping-cart-simple',
    title: 'Transaksi praktis',
    description: 'Terima pembayaran tunai dan QRIS, atau catat piutang.',
  },
  {
    icon: 'ph-package',
    title: 'Operasional teratur',
    description: 'Kelola stok, shift, dan kas dalam satu aplikasi.',
  },
  {
    icon: 'ph-chart-line-up',
    title: 'Laporan penjualan',
    description: 'Pantau penjualan tiap cabang dan ekspor laporannya.',
  },
];

const steps = [
  ['01', 'Siapkan katalog', 'Atur produk, harga, dan stok toko Anda.'],
  ['02', 'Mulai bertransaksi', 'Layani pembeli lewat alur kasir yang sederhana.'],
  ['03', 'Pantau usaha', 'Tinjau laporan dan operasional dari dashboard pemilik.'],
];

export default function MarketingLanding() {
  const [open, setOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (!nav.current?.contains(event.target as Node)) setOpen(false);
    }
    const desktop = window.matchMedia('(min-width: 761px)');
    const close = () => setOpen(false);
    desktop.addEventListener('change', close);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      desktop.removeEventListener('change', close);
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [open]);
  const baseUrl = import.meta.env.BASE_URL;

  return (
    <main className="marketing-page" id="beranda">
      <header className="marketing-header">
        <nav
          ref={nav}
          onKeyDown={(event) => {
            if (open && event.key === 'Escape') {
              setOpen(false);
              toggle.current?.focus();
            }
          }}
          onClick={(event) => {
            if ((event.target as Element).closest('a')) setOpen(false);
          }}
          className="marketing-nav"
          aria-label="Navigasi utama"
        >
          <a className="marketing-brand" href="#beranda" aria-label="FastQ, beranda">
            <img src={`${baseUrl}fastq-icon-192.png`} alt="" />
          </a>
          <button
            type="button"
            ref={toggle}
            className="marketing-toggle"
            onClick={() => setOpen(!open)}
            aria-label={open ? 'Tutup menu' : 'Buka menu'}
            aria-expanded={open}
            aria-controls="landing-links"
          >
            <i className={open ? 'ph ph-x' : 'ph ph-list'} aria-hidden="true" />
          </button>
          <div id="landing-links" className="marketing-nav-links">
            <a href="#beranda">Beranda</a>
            <a href="#fitur">Fitur</a>
            <a href="#cara-kerja">Cara kerja</a>
            <a href="#tentang">Tentang</a>
          </div>
          <a className="marketing-login" href="/pos">
            Masuk <i className="ph-bold ph-arrow-up-right" aria-hidden="true" />
          </a>
        </nav>
      </header>

      <div className="marketing-content">
        <section className="marketing-hero" aria-labelledby="landing-title">
          <div className="marketing-copy">
            <span className="marketing-eyebrow">Kasir untuk toko dan kedai</span>
            <h1 id="landing-title">
              Kasir praktis.
              <br />
              <span>Toko tertata.</span>
            </h1>
            <p>
              Catat transaksi, cek stok, dan pantau penjualan tiap cabang dari ponsel atau laptop.
            </p>
            <div className="marketing-actions">
              <a className="primary-action" href="/pos">
                Buka kasir <i className="ph-bold ph-arrow-right" aria-hidden="true" />
              </a>
              <a className="secondary-action" href="/dashboard">
                Dashboard pemilik
              </a>
              <a className="download-action" href={androidDownloadUrl}>
                <i className="ph ph-android-logo" aria-hidden="true" />
                Unduh untuk Android
                <i className="ph-bold ph-download-simple" aria-hidden="true" />
              </a>
            </div>
            <div className="marketing-note">
              <span className="note-icon">
                <i className="ph-bold ph-check" aria-hidden="true" />
              </span>
              <span>Setelah masuk, kasir tetap bisa digunakan tanpa internet.</span>
            </div>
          </div>

          <figure className="marketing-preview">
            <div className="preview-frame">
              <img
                src={previewImage}
                width={1672}
                height={941}
                alt="Tampilan FastQ pada laptop dan ponsel"
                fetchPriority="high"
              />
            </div>
          </figure>
        </section>

        <section className="marketing-features" id="fitur" aria-label="Fitur FastQ">
          {features.map((feature) => (
            <article className="feature-card" key={feature.title}>
              <i className={`ph ${feature.icon}`} aria-hidden="true" />
              <div>
                <h2>{feature.title}</h2>
                <p>{feature.description}</p>
              </div>
            </article>
          ))}
        </section>

        <section className="marketing-steps" id="cara-kerja">
          <div className="section-heading">
            <span className="marketing-eyebrow">Alur penggunaan</span>
            <h2>Mulai operasional dalam 3 langkah</h2>
            <p>Dirancang ringkas agar staf kasir dan pemilik toko cepat terbiasa.</p>
          </div>
          <div className="steps-grid">
            {steps.map(([number, title, description]) => (
              <article className="step-card" key={number}>
                <span>{number}</span>
                <div>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="marketing-about" id="tentang">
          <div className="about-orb" aria-hidden="true" />
          <div className="about-copy">
            <span>Tentang FastQ</span>
            <h2>Dari buka shift sampai tutup kas.</h2>
            <p>
              Kasir mencatat pembayaran dan pergerakan kas. Pemilik bisa meninjau hasil penjualan
              setiap outlet dari dashboard.
            </p>
          </div>
          <div className="about-actions">
            <a href={androidDownloadUrl}>
              <i className="ph ph-android-logo" aria-hidden="true" />
              Unduh Android (APK)
              <i className="ph-bold ph-download-simple" aria-hidden="true" />
            </a>
            <a href="/pos">
              Coba Sekarang <i className="ph-bold ph-arrow-right" aria-hidden="true" />
            </a>
          </div>
        </section>
      </div>

      <footer className="marketing-footer">
        <a className="marketing-brand" href="#beranda" aria-label="FastQ, kembali ke atas">
          <span>FastQ</span>
        </a>
        <address className="marketing-contact" aria-label="Kontak FastQ">
          <a href="mailto:rizkydn.personal@gmail.com">
            <span>Email</span> rizkydn.personal@gmail.com
          </a>
          <a href="https://wa.me/6285135587584" target="_blank" rel="noreferrer">
            <span>WhatsApp</span> 085135587584
          </a>
        </address>
        <a href="#beranda">Kembali ke atas ↑</a>
      </footer>
    </main>
  );
}
