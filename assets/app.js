// Label mengikuti bahasa halaman (html lang="en" atau "id")
const LANGS = {
  id: {
    copied: 'Tersalin',
    copyFailed: 'Gagal salin',
    menuOpen: 'Buka menu',
    menuClose: 'Tutup menu',
  },
  en: {
    copied: 'Copied',
    copyFailed: 'Copy failed',
    menuOpen: 'Open menu',
    menuClose: 'Close menu',
  },
};
const t = LANGS[(document.documentElement.lang || 'id').toLowerCase().startsWith('en') ? 'en' : 'id'];

// Menu seluler
const menuBtn = document.getElementById('menuBtn');
const navLinks = document.getElementById('navLinks');

if (menuBtn && navLinks) {
  menuBtn.setAttribute('aria-label', t.menuOpen);

  menuBtn.addEventListener('click', () => {
    const open = navLinks.classList.toggle('is-open');
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-label', open ? t.menuClose : t.menuOpen);
  });

  navLinks.addEventListener('click', (e) => {
    if (e.target.closest('a')) {
      navLinks.classList.remove('is-open');
      menuBtn.setAttribute('aria-expanded', 'false');
      menuBtn.setAttribute('aria-label', t.menuOpen);
    }
  });
}

// Tab
document.querySelectorAll('[data-tabs]').forEach((group) => {
  const tabs = group.querySelectorAll('[data-tab]');
  const panels = group.querySelectorAll('[data-panel]');

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const key = tab.dataset.tab;
      tabs.forEach((item) => {
        const active = item === tab;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-selected', String(active));
      });
      panels.forEach((panel) => panel.classList.toggle('is-active', panel.dataset.panel === key));
    });
  });
});

// Tombol salin
document.querySelectorAll('[data-copy]').forEach((btn) => {
  const label = btn.textContent.trim();

  btn.addEventListener('click', async () => {
    const block = btn.closest('.code');
    const text = block ? block.querySelector('code').innerText : '';
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = t.copied;
    } catch {
      btn.textContent = t.copyFailed;
    }
    setTimeout(() => { btn.textContent = label; }, 1600);
  });
});

// Zoom tampilan (hanya ada di halaman desktop)
const zoomBox = document.querySelector('.zoom');

if (zoomBox) {
  const STEPS = [70, 80, 90, 100, 110, 120, 130];
  const KEY = 'omnibridge-zoom';
  const outBtn = zoomBox.querySelector('[data-zoom="out"]');
  const inBtn = zoomBox.querySelector('[data-zoom="in"]');
  const valueBtn = zoomBox.querySelector('[data-zoom="reset"]');
  let current = 100;

  const saved = () => {
    try {
      const n = parseInt(localStorage.getItem(KEY), 10);
      return STEPS.includes(n) ? n : 100;
    } catch {
      return 100;
    }
  };

  const apply = (value, save) => {
    current = value;
    document.body.style.zoom = String(value / 100);
    valueBtn.textContent = value + '%';
    outBtn.disabled = value === STEPS[0];
    inBtn.disabled = value === STEPS[STEPS.length - 1];
    if (save) {
      try { localStorage.setItem(KEY, String(value)); } catch { /* mode privat */ }
    }
  };

  apply(saved(), false);

  outBtn.addEventListener('click', () => apply(STEPS[Math.max(0, STEPS.indexOf(current) - 1)], true));
  inBtn.addEventListener('click', () => apply(STEPS[Math.min(STEPS.length - 1, STEPS.indexOf(current) + 1)], true));
  valueBtn.addEventListener('click', () => apply(100, true));
}

// Sorot tautan navigasi sesuai bagian yang terlihat
const sections = [...document.querySelectorAll('main section[id]')];
const links = [...document.querySelectorAll('.nav-links a')];

if (sections.length && 'IntersectionObserver' in window) {
  const map = new Map();
  links.forEach((a) => {
    const id = (a.getAttribute('href') || '').replace('#', '');
    const target = id ? document.getElementById(id) : null;
    if (target) map.set(target, a);
  });

  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        links.forEach((l) => l.classList.remove('is-active'));
        const link = map.get(entry.target);
        if (link) link.classList.add('is-active');
      }
    });
  }, { rootMargin: '-40% 0px -55% 0px' });

  sections.forEach((s) => io.observe(s));
}
