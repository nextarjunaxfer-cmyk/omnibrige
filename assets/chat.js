// Agen AI OmniBridge: chat streaming + pemanggilan alat ke endpoint OpenAI-compatible
(function () {
  'use strict';

  const isEN = (document.documentElement.lang || 'id').toLowerCase().startsWith('en');

  const L = isEN
    ? {
        copy: 'Copy', paste: 'Paste', copied: 'Copied', copyFailed: 'Copy failed',
        pasteFailed: 'Paste failed. Press Ctrl+V.', empty: 'Message is empty.',
        overIn: 'Input limit of 1,000,000 tokens reached. Shorten the message.',
        overOut: 'Output limit of 1,000,000 tokens reached. New replies are stopped.',
        whoUser: 'You', whoBot: 'OmniBridge agent', tokens: 'tokens',
        input: 'Input', output: 'Output', estimated: 'estimate',
        estTitle: 'Estimate from the text length (4 characters per token).',
        realTitle: 'Numbers from the server.',
        needSetup: 'Set the server URL and an API key first.',
        saved: 'Settings saved.', testing: 'Testing the connection…',
        testOk: (n) => 'Connected. ' + n + ' models are available.',
        testFail: (m) => 'Connection failed: ' + m,
        stopped: 'Stopped.', newChat: 'New chat', thinking: 'Reasoning',
        tool: 'Tool', running: 'Running…', step: 'Step',
        models: 'Models', model: 'Model', base: 'Server URL (OpenAI compatible)',
        key: 'API key', keyHint: 'Kept only while this tab is open. Enter it again after a page reload.',
        system: 'System prompt (optional)', toolsLabel: 'Let the agent use tools (calculator, time, fetch URL)',
        save: 'Save', test: 'Test connection', close: 'Close', settings: 'Settings',
        toolsOn: 'Tools on. The server may hold the stream until the answer is complete.',
        toolsOff: 'Tools off. The answer streams directly.',
        retry: 'Retry',
        failed: 'This reply failed.',
        keyNeeded: 'The API key is not kept after a page reload. Open Settings and enter it again to continue.',
        welcome: 'The agent talks to your own OmniBridge server. Open Settings, paste the server URL and an sk-omni- key, then ask anything.',
        notSet: 'Not set up yet', ready: 'Ready',
        errAuth: 'The server rejected the API key (401/403).',
        errCors: 'The browser could not reach the server. Check the URL, and allow CORS on the server.',
        errGeneric: 'Request failed: ',
        noTools: 'This model does not accept tools. The agent continues without them.',
        stepLimit: 'Step limit reached. The agent stopped to avoid a loop.',
        emptyReply: 'The server sent an empty reply. Check the model, the account, and the server log.',
        modelPh: 'gemini-3.6-flash', basePh: 'http://localhost:8000/v1',
        clearChat: 'Clear this conversation?',
      }
    : {
        copy: 'Salin', paste: 'Tempel', copied: 'Tersalin', copyFailed: 'Gagal salin',
        pasteFailed: 'Tempel gagal. Tekan Ctrl+V.', empty: 'Pesan masih kosong.',
        overIn: 'Batas input 1.000.000 token tercapai. Pendekkan pesan dulu.',
        overOut: 'Batas output 1.000.000 token tercapai. Balasan baru dihentikan.',
        whoUser: 'Anda', whoBot: 'Agen OmniBridge', tokens: 'token',
        input: 'Input', output: 'Output', estimated: 'perkiraan',
        estTitle: 'Perkiraan dari panjang teks (4 karakter per token).',
        realTitle: 'Angka dari server.',
        needSetup: 'Isi alamat server dan API key dulu.',
        saved: 'Pengaturan tersimpan.', testing: 'Menguji koneksi…',
        testOk: (n) => 'Tersambung. ' + n + ' model tersedia.',
        testFail: (m) => 'Koneksi gagal: ' + m,
        stopped: 'Dihentikan.', newChat: 'Chat baru', thinking: 'Penalaran',
        tool: 'Alat', running: 'Menjalankan…', step: 'Langkah',
        models: 'Model', model: 'Model', base: 'Alamat server (kompatibel OpenAI)',
        key: 'API key', keyHint: 'Hanya tersimpan selama tab ini terbuka. Isi lagi setelah halaman dimuat ulang.',
        system: 'Prompt sistem (opsional)', toolsLabel: 'Izinkan agen memakai alat (kalkulator, waktu, ambil URL)',
        save: 'Simpan', test: 'Uji koneksi', close: 'Tutup', settings: 'Pengaturan',
        toolsOn: 'Alat aktif. Server bisa menahan stream sampai jawaban selesai.',
        toolsOff: 'Alat mati. Jawaban di-stream langsung.',
        retry: 'Coba lagi',
        failed: 'Balasan ini gagal.',
        keyNeeded: 'API key tidak tersimpan setelah halaman dimuat ulang. Buka Pengaturan dan masukkan kunci lagi untuk melanjutkan.',
        welcome: 'Agen ini bicara ke server OmniBridge Anda sendiri. Buka Pengaturan, tempel alamat server dan kunci sk-omni, lalu tanya apa saja.',
        notSet: 'Belum diatur', ready: 'Siap',
        errAuth: 'Server menolak API key (401/403).',
        errCors: 'Peramban tidak bisa menghubungi server. Periksa alamatnya, dan izinkan CORS di server.',
        errGeneric: 'Permintaan gagal: ',
        noTools: 'Model ini tidak menerima alat. Agen lanjut tanpa alat.',
        stepLimit: 'Batas langkah tercapai. Agen berhenti agar tidak berputar.',
        emptyReply: 'Server mengirim balasan kosong. Periksa model, akun, dan log server.',
        modelPh: 'gemini-3.6-flash', basePh: 'http://localhost:8000/v1',
        clearChat: 'Hapus percakapan ini?',
      };

  const LIMIT = 1000000;
  const MAX_STEPS = 6;
  const CFG_KEY = 'omnibridge-agent-config-v1';
  const HIST_KEY = 'omnibridge-agent-history-v1';
  const DRAFT_KEY = 'omnibridge-agent-draft-v1';
  const nf = new Intl.NumberFormat(isEN ? 'en-US' : 'id-ID');
  const est = (text) => Math.ceil((text || '').length / 4);
  const fmt = (n) => nf.format(n);
  // Pakai angka dari server hanya bila bentuknya masuk akal.
  const normUsage = (u) => {
    if (!u) return null;
    const prompt = Number(u.prompt_tokens);
    const completion = Number(u.completion_tokens);
    if (!Number.isFinite(prompt) || !Number.isFinite(completion)) return null;
    if (prompt < 0 || completion < 0) return null;
    return { prompt_tokens: Math.round(prompt), completion_tokens: Math.round(completion) };
  };

  const DEFAULT_SYSTEM = isEN
    ? 'You are the OmniBridge agent, a careful assistant. Answer in the language the user writes in. Use the tools when they help: calculate for arithmetic, current_time for dates, fetch_url to read a page. Do not invent tool results. Keep answers short and clear, and use fenced code blocks for code.'
    : 'Anda adalah agen OmniBridge, asisten yang teliti. Jawab dalam bahasa yang dipakai pengguna. Pakai alat bila membantu: calculate untuk hitungan, current_time untuk tanggal, fetch_url untuk membaca halaman. Jangan mengarang hasil alat. Jawab singkat dan jelas, dan pakai blok kode berpagar untuk kode.';

  /* ---------- Agent skill ---------- */
  const AGENT_META = window.AGENT_SKILLS || {};
  const AGENT_STORE = 'omnibridge-active-agent-v1';
  const agentLang = isEN ? 'en' : 'id';
  const agentKeys = Object.keys(AGENT_META);

  const readAgent = () => {
    let fromUrl = '';
    try { fromUrl = new URLSearchParams(location.search).get('agent') || ''; } catch { /* URL aneh */ }
    if (fromUrl && AGENT_META[fromUrl]) return fromUrl;
    try {
      const saved = localStorage.getItem(AGENT_STORE);
      if (saved && AGENT_META[saved]) return saved;
    } catch { /* mode privat */ }
    return agentKeys[0] || '';
  };
  let activeAgent = readAgent();

  const agentEntry = (key) => AGENT_META[key || activeAgent] || null;
  const agentLabel = (key) => {
    const a = agentEntry(key);
    return a ? (a.name[agentLang] || a.name.id) : '';
  };
  const agentRoleText = (key) => {
    const a = agentEntry(key);
    return a ? (a.role[agentLang] || a.role.id) : '';
  };
  const agentSkillText = (key) => {
    const a = agentEntry(key);
    return a ? (a.skill[agentLang] || a.skill.id) : null;
  };

  const agentSystemPrompt = () => {
    const s = agentSkillText();
    if (!s) return DEFAULT_SYSTEM;
    const steps = s.steps
      .map((step, i) => (i + 1) + '. ' + step.replace(/<[^>]+>/g, ''))
      .join('\n');
    if (isEN) {
      return 'You are ' + agentLabel() + ' (' + agentRoleText() + '), one agent in the OmniBridge Cybersecurity Command Center.\n'
        + 'Your skill: ' + s.name + '. ' + s.summary + '\n'
        + 'Work steps:\n' + steps + '\n'
        + 'Rules: help only with testing on systems the user is authorized to test. Never invent tool results or response codes. '
        + 'Say clearly when a step needs a real tool or permission you do not have. Answer in the language the user writes in. Keep answers short and clear.';
    }
    return 'Anda adalah ' + agentLabel() + ' (' + agentRoleText() + '), satu agen di Cybersecurity Command Center OmniBridge.\n'
      + 'Skill Anda: ' + s.name + '. ' + s.summary + '\n'
      + 'Langkah kerja:\n' + steps + '\n'
      + 'Aturan: bantu hanya untuk pengujian pada sistem yang pengguna punya izin. Jangan mengarang hasil alat atau response code. '
      + 'Sebutkan dengan jelas bila satu langkah butuh alat atau izin yang tidak tersedia. Jawab dalam bahasa yang dipakai pengguna. Jawab singkat dan jelas.';
  };

  const TOOLS = [
    {
      type: 'function',
      function: {
        name: 'calculate',
        description: 'Evaluate an arithmetic expression. Supports + - * / % ^, parentheses, sqrt, sin, cos, tan, log, abs, pi and e.',
        parameters: {
          type: 'object',
          properties: { expression: { type: 'string', description: 'Example: (12*7)+sqrt(81)' } },
          required: ['expression'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'current_time',
        description: 'Get the current date and time, with an optional IANA time zone such as Asia/Jakarta.',
        parameters: {
          type: 'object',
          properties: { timezone: { type: 'string', description: 'IANA time zone. Default: the browser time zone.' } },
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'fetch_url',
        description: 'Fetch a public http(s) URL and return its text. The site must allow cross-origin requests.',
        parameters: {
          type: 'object',
          properties: { url: { type: 'string', description: 'Full http(s) URL' } },
          required: ['url'],
        },
      },
    },
  ];

  /* ---------- DOM ---------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const log = document.getElementById('chatLog');
  const form = document.getElementById('composer');
  const input = document.getElementById('msg');
  const sendBtn = document.getElementById('sendBtn');
  const stopBtn = document.getElementById('stopBtn');
  const clearBtn = document.getElementById('clearBtn');
  const draftMeta = document.getElementById('draftMeta');
  const statusEl = document.getElementById('chatStatus');
  const emptyEl = document.getElementById('chatEmpty');
  const settings = document.getElementById('settings');
  const settingsBtn = document.getElementById('settingsBtn');
  const cfgBase = document.getElementById('cfgBase');
  const cfgKey = document.getElementById('cfgKey');
  const cfgModel = document.getElementById('cfgModel');
  const cfgSystem = document.getElementById('cfgSystem');
  const cfgTools = document.getElementById('cfgTools');
  const quickTools = document.getElementById('quickTools');
  const agentSelect = document.getElementById('agentSelect');
  const agentLabelEl = document.getElementById('agentLabel');
  const modelList = document.getElementById('modelList');
  const settingsStatus = document.getElementById('settingsStatus');
  const connDot = document.getElementById('connDot');
  const connText = document.getElementById('connText');
  const modelLabel = document.getElementById('modelLabel');
  const endpointLabel = document.getElementById('endpointLabel');
  const budgetIn = $('[data-budget="in"]');
  const budgetOut = $('[data-budget="out"]');
  const labelIn = $('[data-budget="in"] .budget-label');
  const labelOut = $('[data-budget="out"] .budget-label');
  const usedIn = $('[data-in-used]');
  const usedOut = $('[data-out-used]');
  const barIn = $('[data-in-bar]');
  const barOut = $('[data-out-bar]');
  const maxIn = $('[data-in-max]');
  const maxOut = $('[data-out-max]');

  if (!form || !log || !input) return;

  /* ---------- Config ---------- */
  const readCfg = () => {
    // Empty baseUrl/key means: use the site's own /api/chat proxy (secret server-side).
    const fallback = { baseUrl: '', apiKey: '', model: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', system: '', tools: true };
    try {
      const saved = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
      // Kunci API tidak pernah disimpan. Hapus sisa dari versi lama.
      if (saved && 'apiKey' in saved) {
        delete saved.apiKey;
        try { localStorage.setItem(CFG_KEY, JSON.stringify(saved)); } catch { /* mode privat */ }
      }
      return Object.assign(fallback, saved);
    } catch {
      return fallback;
    }
  };
  // Simpan semua pengaturan kecuali kunci API: kunci hanya hidup di memori tab ini.
  const writeCfg = (cfg) => {
    const saved = Object.assign({}, cfg);
    delete saved.apiKey;
    try { localStorage.setItem(CFG_KEY, JSON.stringify(saved)); } catch { /* mode privat */ }
  };

  let cfg = readCfg();

  const paintConn = () => {
    const useProxy = !cfg.baseUrl || !cfg.apiKey;
    const ready = !useProxy || true;
    if (connText) connText.textContent = ready ? cfg.model + ' · ' + (useProxy ? L.ready + ' (proxy)' : L.ready) : L.notSet;
    if (connDot) connDot.className = 'dot' + (ready ? ' ok' : '');
    if (modelLabel) modelLabel.textContent = cfg.model || L.modelPh;
    if (endpointLabel) endpointLabel.textContent = useProxy ? '/api/chat (server proxy)' : cfg.baseUrl;
  };

  const fillSettings = () => {
    cfgBase.value = cfg.baseUrl;
    cfgKey.value = cfg.apiKey;
    cfgModel.value = cfg.model;
    cfgSystem.value = cfg.system;
    cfgTools.checked = cfg.tools !== false;
    if (quickTools) quickTools.checked = cfg.tools !== false;
  };

  const saveSettings = () => {
    cfg = {
      baseUrl: cfgBase.value.trim().replace(/\/+$/, ''),
      apiKey: cfgKey.value.trim(),
      model: cfgModel.value.trim() || L.modelPh,
      system: cfgSystem.value.trim(),
      tools: cfgTools.checked,
    };
    writeCfg(cfg);
    paintConn();
    if (quickTools) quickTools.checked = cfg.tools !== false;
    setSettingsStatus(L.saved, 'ok');
  };

  const setSettingsStatus = (text, kind) => {
    if (!settingsStatus) return;
    settingsStatus.textContent = text || '';
    settingsStatus.className = 'settings-status' + (kind ? ' is-' + kind : '');
  };

  const openSettings = () => {
    fillSettings();
    settings.hidden = false;
    settingsBtn.setAttribute('aria-expanded', 'true');
    (cfg.apiKey ? cfgModel : cfgKey).focus();
  };
  const closeSettings = () => {
    settings.hidden = true;
    settingsBtn.setAttribute('aria-expanded', 'false');
    settingsBtn.focus();
  };

  /* ---------- Budget ---------- */
  [maxIn, maxOut].forEach((el) => { if (el) el.textContent = fmt(LIMIT); });
  let tokensIn = 0;
  let tokensOut = 0;
  let inEstimated = false;
  let outEstimated = false;

  // Angka server dipakai bila ada. Bila tidak, teks diperkirakan dari panjangnya.
  const recomputeBudget = () => {
    tokensIn = 0;
    tokensOut = 0;
    inEstimated = false;
    outEstimated = false;
    let coveredUser = -1;

    history.forEach((m, i) => {
      if (m.role !== 'assistant') return;
      if (m.usage) {
        tokensIn += m.usage.prompt_tokens;
        tokensOut += m.usage.completion_tokens;
        const prev = history[i - 1];
        if (prev && prev.role === 'user') coveredUser = i - 1;
        return;
      }
      tokensOut += est(m.content);
      outEstimated = true;
      inEstimated = true;
    });

    history.forEach((m, i) => {
      if (m.role !== 'user' || i === coveredUser) return;
      tokensIn += est(m.content);
      inEstimated = true;
    });

    paintBudget();
  };

  const paintBudget = () => {
    usedIn.textContent = fmt(tokensIn);
    usedOut.textContent = fmt(tokensOut);
    barIn.style.width = Math.min(100, (tokensIn / LIMIT) * 100) + '%';
    barOut.style.width = Math.min(100, (tokensOut / LIMIT) * 100) + '%';
    budgetIn.classList.toggle('is-over', tokensIn >= LIMIT);
    budgetOut.classList.toggle('is-over', tokensOut >= LIMIT);
    if (labelIn) {
      labelIn.textContent = L.input + (inEstimated ? ' · ' + L.estimated : '');
      budgetIn.title = inEstimated ? L.estTitle : L.realTitle;
    }
    if (labelOut) {
      labelOut.textContent = L.output + (outEstimated ? ' · ' + L.estimated : '');
      budgetOut.title = outEstimated ? L.estTitle : L.realTitle;
    }
  };

  const setStatus = (text, hold) => {
    if (!statusEl) return;
    statusEl.textContent = text || '';
    if (text && !hold) {
      setTimeout(() => { if (statusEl.textContent === text) statusEl.textContent = ''; }, 2600);
    }
  };

  /* ---------- Markdown kecil ---------- */
  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  const inline = (s) => s.split('`').map((part, i) => {
    if (i % 2) return '<code>' + escapeHtml(part) + '</code>';
    return escapeHtml(part)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      .replace(/\n/g, '<br>');
  }).join('');

  const renderMD = (text) => text.split('```').map((part, i) => {
    if (i % 2) {
      let body = part;
      const nl = body.indexOf('\n');
      if (nl > -1) body = body.slice(nl + 1);
      return '<pre class="md-pre"><code>' + escapeHtml(body.replace(/\n$/, '')) + '</code></pre>';
    }
    return inline(part);
  }).join('');

  /* ---------- Render streaming bertahap ---------- */
  const raf = window.requestAnimationFrame
    ? window.requestAnimationFrame.bind(window)
    : (cb) => setTimeout(cb, 16);
  const cancelRaf = window.cancelAnimationFrame
    ? window.cancelAnimationFrame.bind(window)
    : clearTimeout;
  const TAIL_MAX = 20000;

  const createStream = (bubble) => {
    const body = bubble.body;
    body.innerHTML = '';
    const tail = document.createElement('span');
    tail.className = 'stream-tail';
    body.appendChild(tail);

    let text = '';
    let scanned = 0;
    let committed = 0;
    let painted = 0;
    let inFence = false;
    let scheduled = 0;
    let done = false;

    const insertHTML = (html) => {
      if (!html) return;
      const holder = document.createElement('span');
      holder.innerHTML = html;
      while (holder.firstChild) body.insertBefore(holder.firstChild, tail);
    };

    const insertText = (chunk) => {
      if (!chunk) return;
      const span = document.createElement('span');
      span.textContent = chunk;
      body.insertBefore(span, tail);
    };

    // Cari batas aman: akhir paragraf di luar blok kode, atau blok kode yang sudah ditutup.
    const scan = () => {
      const lastNl = text.lastIndexOf('\n');
      if (lastNl < scanned) return;
      let boundary = -1;
      for (let i = scanned; i <= lastNl; i += 1) {
        const c = text[i];
        if (c === '`' && text.startsWith('```', i) && (i === 0 || text[i - 1] === '\n')) {
          if (inFence) {
            inFence = false;
            const end = text.indexOf('\n', i);
            boundary = end === -1 ? text.length : end + 1;
          } else {
            inFence = true;
          }
          i += 2;
        } else if (c === '\n' && !inFence && i > 0 && text[i - 1] === '\n') {
          boundary = i + 1;
        }
      }
      scanned = lastNl + 1;
      if (boundary > committed) {
        insertHTML(renderMD(text.slice(committed, boundary)));
        committed = boundary;
      }
    };

    const flush = () => {
      const before = committed;
      scan();
      // Jangan potong di dalam blok kode. Aliran hanya menambah potongan baru,
      // jadi ekor kode yang panjang tetap murah sampai pagar penutup tiba.
      if (!inFence && text.length - committed > TAIL_MAX) {
        const cut = text.length - 2000;
        insertText(text.slice(committed, cut));
        committed = cut;
      }
      // Ekor panjang: tambah hanya potongan baru, jangan tulis ulang seluruh ekor.
      if (committed !== before || painted < committed) {
        tail.textContent = text.slice(committed);
        painted = text.length;
      } else if (text.length > painted) {
        const add = text.slice(painted);
        if (tail.firstChild) tail.firstChild.appendData(add);
        else tail.appendChild(document.createTextNode(add));
        painted = text.length;
      }
      if (bubble.count) bubble.count.textContent = fmt(est(text)) + ' ' + L.tokens;
      scrollDown();
    };

    const schedule = () => {
      if (done || scheduled) return;
      scheduled = raf(() => {
        scheduled = 0;
        flush();
      });
    };

    return {
      update(t) {
        text = t;
        bubble.raw = t;
        schedule();
      },
      finish() {
        if (done) return;
        done = true;
        if (scheduled) { cancelRaf(scheduled); scheduled = 0; }
        scan();
        const rest = text.slice(committed);
        committed = text.length;
        insertHTML(renderMD(rest));
        if (tail.parentNode) body.removeChild(tail);
        bubble.raw = text;
        bubble.count.textContent = fmt(est(text)) + ' ' + L.tokens;
        scrollDown();
      },
    };
  };

  /* ---------- Alat ---------- */
  const calc = (expression) => {
    const raw = String(expression || '');
    if (!raw.trim()) throw new Error('expression is empty');
    const cleaned = raw.toLowerCase().replace(/\s+/g, '');
    if (!/^[0-9+\-*/%^().,a-z]+$/.test(cleaned)) throw new Error('only numbers and math operators are allowed');
    if (/(.)\1{3,}/.test(cleaned)) throw new Error('expression is too repetitive');
    const js = cleaned
      .replace(/\bpi\b/g, 'Math.PI')
      .replace(/\be\b/g, 'Math.E')
      .replace(/\b(sqrt|sin|cos|tan|log|abs)\(/g, 'Math.$1(')
      .replace(/\^/g, '**');
    if (/[a-z]/.test(js.replace(/Math\.[A-Za-z]+/g, ''))) throw new Error('unsupported character');
    // eslint-disable-next-line no-new-func
    const value = Function('"use strict";return (' + js + ');')();
    if (typeof value !== 'number' || !isFinite(value)) throw new Error('result is not a finite number');
    return String(Math.round(value * 1e10) / 1e10);
  };

  const nowText = (timezone) => {
    const opts = { dateStyle: 'full', timeStyle: 'long' };
    try {
      if (timezone) opts.timeZone = timezone;
      return new Intl.DateTimeFormat(isEN ? 'en-US' : 'id-ID', opts).format(new Date());
    } catch {
      throw new Error('unknown time zone: ' + timezone);
    }
  };

  const stripHtml = (html) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script, style, noscript, svg').forEach((el) => el.remove());
    return (doc.body ? doc.body.textContent : html).replace(/\s+/g, ' ').trim();
  };

  const fetchText = async (url) => {
    const parsed = new URL(url);
    if (!/^https?:$/.test(parsed.protocol)) throw new Error('only http and https are allowed');
    const res = await fetch(parsed.href, { headers: { Accept: 'text/html,application/json,text/plain;q=0.9' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const type = res.headers.get('content-type') || '';
    const text = await res.text();
    const out = /json|text\/plain/.test(type) ? text : stripHtml(text);
    return out.length > 6000 ? out.slice(0, 6000) + '…' : out;
  };

  const runTool = async (name, args) => {
    if (name === 'calculate') return calc(args.expression);
    if (name === 'current_time') return nowText(args.timezone);
    if (name === 'fetch_url') return fetchText(args.url);
    throw new Error('unknown tool: ' + name);
  };

  /* ---------- API ---------- */
  const joinUrl = (base, path) => String(base || '').replace(/\/+$/, '') + path;

  const request = async (messages, signal) => {
    const body = { model: cfg.model, messages, stream: true, temperature: 0.7 };
    const useTools = cfg.tools !== false;
    if (useTools) body.tools = TOOLS;

    const send = async (payload) => {
      const useProxy = !cfg.baseUrl || !cfg.apiKey;
      const url = useProxy ? '/api/chat' : joinUrl(cfg.baseUrl, '/chat/completions');
      const headers = useProxy
        ? { 'Content-Type': 'application/json' }
        : { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.apiKey };
      return fetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal });
    };


    let res = await send(body);
    if (!res.ok && useTools && (res.status === 400 || res.status === 422)) {
      const detail = await res.text();
      delete body.tools;
      res = await send(body);
      if (res.ok) noteNoTools(detail);
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      const err = new Error('HTTP ' + res.status + (detail ? ' — ' + detail.slice(0, 240) : ''));
      err.status = res.status;
      throw err;
    }

    const type = res.headers.get('content-type') || '';
    if (!type.includes('text/event-stream') || !res.body) {
      const data = await res.json();
      const msg = (data.choices && data.choices[0] && data.choices[0].message) || {};
      return {
        content: msg.content || '',
        reasoning: msg.reasoning_content || '',
        usage: normUsage(data.usage),
        toolCalls: (msg.tool_calls || []).map((tc) => ({
          id: tc.id || 'call_' + Math.random().toString(36).slice(2),
          name: tc.function ? tc.function.name : '',
          args: tc.function ? tc.function.arguments : '{}',
        })),
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    let reasoning = '';
    const calls = [];
    let usage = null;
    let onContent = () => {};
    let onReasoning = () => {};

    const handle = (payload) => {
      if (payload.usage) usage = payload.usage;
      if (payload.error) {
        const message = typeof payload.error === 'string' ? payload.error : payload.error.message;
        throw new Error(message || 'server error');
      }
      const choice = payload.choices && payload.choices[0];
      const delta = choice && (choice.delta || choice.message);
      if (!delta) return;
      if (delta.reasoning_content) { reasoning += delta.reasoning_content; onReasoning(reasoning); }
      if (delta.content) { content += delta.content; onContent(content); }
      (delta.tool_calls || []).forEach((tc, i) => {
        const idx = tc.index == null ? i : tc.index;
        if (!calls[idx]) calls[idx] = { id: '', name: '', args: '' };
        if (tc.id) calls[idx].id = tc.id;
        if (tc.function && tc.function.name) calls[idx].name = tc.function.name;
        if (tc.function && tc.function.arguments) calls[idx].args += tc.function.arguments;
      });
    };

    const parse = (chunk) => {
      const trimmed = chunk.trim();
      if (!trimmed || trimmed === '[DONE]') return;
      if (trimmed.startsWith('data:')) {
        const data = trimmed.slice(5).trim();
        if (!data || data === '[DONE]') return;
        let payload;
        try { payload = JSON.parse(data); } catch { return; }
        handle(payload);
      }
    };

    /* pembaca SSE: mulai membaca saat pemanggil menunggu done() */
    let started = null;
    const readAll = async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        lines.forEach(parse);
      }
      if (buffer) parse(buffer);
      return {
        content,
        reasoning,
        usage: normUsage(usage),
        toolCalls: calls.filter(Boolean).map((c, i) => ({
          id: c.id || 'call_' + i, name: c.name, args: c.args || '{}',
        })).filter((c) => c.name),
      };
    };

    return {
      onContent: (fn) => { onContent = fn; },
      onReasoning: (fn) => { onReasoning = fn; },
      done: () => { if (!started) started = readAll(); return started; },
    };
  };

  let toolsNoticeShown = false;
  const noteNoTools = () => {
    if (toolsNoticeShown) return;
    toolsNoticeShown = true;
    setStatus(L.noTools);
  };

  /* ---------- UI pesan ---------- */
  let busy = false;
  let controller = null;

  const chip = (text, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip-btn';
    b.textContent = text;
    if (onClick) b.addEventListener('click', onClick);
    return b;
  };

  const copyText = async (text, btn) => {
    const label = btn.textContent;
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = L.copied;
    } catch {
      try {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.left = '-9999px';
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(area);
        btn.textContent = ok ? L.copied : L.copyFailed;
      } catch {
        btn.textContent = L.copyFailed;
      }
    }
    setTimeout(() => { btn.textContent = label; }, 1500);
  };

  const pasteToComposer = (text) => {
    const gap = input.value && !input.value.endsWith('\n') ? '\n' : '';
    input.value = input.value + gap + text;
    input.dispatchEvent(new Event('input'));
    input.focus();
  };

  const readClipboard = async (btn) => {
    const label = btn.textContent;
    try {
      const text = await navigator.clipboard.readText();
      if (!text) { setStatus(L.empty); return; }
      pasteToComposer(text);
      btn.textContent = L.paste + ' ✓';
    } catch {
      setStatus(L.pasteFailed);
    }
    setTimeout(() => { btn.textContent = label; }, 1500);
  };

  const messageActions = (text) => {
    const wrap = document.createElement('span');
    wrap.className = 'msg-actions';
    const copyBtn = chip(L.copy, () => copyText(text, copyBtn));
    const pasteBtn = chip(L.paste, () => { pasteToComposer(text); setStatus(L.paste + ' ✓'); });
    wrap.append(copyBtn, pasteBtn);
    return wrap;
  };

  const addBubble = (msg) => {
    if (emptyEl && emptyEl.parentNode) emptyEl.remove();
    const article = document.createElement('article');
    article.className = 'msg msg-' + msg.role;
    article.dataset.id = msg.id || '';

    const head = document.createElement('div');
    head.className = 'msg-head';
    const who = document.createElement('span');
    who.className = 'msg-who';
    who.textContent = msg.role === 'user' ? L.whoUser : L.whoBot;
    const count = document.createElement('span');
    count.className = 'msg-tokens';
    count.textContent = fmt(msg.usage ? msg.usage.completion_tokens : est(msg.content)) + ' ' + L.tokens;
    head.append(who, count, messageActions(msg.content));

    const steps = document.createElement('div');
    steps.className = 'msg-steps';
    (msg.steps || []).forEach((step) => steps.appendChild(stepChip(step)));

    const reason = document.createElement('details');
    reason.className = 'msg-reason';
    reason.hidden = true;
    const summary = document.createElement('summary');
    summary.textContent = L.thinking;
    const reasonBody = document.createElement('div');
    reasonBody.className = 'msg-reason-body';
    reason.append(summary, reasonBody);

    const body = document.createElement('div');
    body.className = 'msg-body';
    body.innerHTML = renderMD(msg.content || '');

    article.append(head, reason, steps, body);

    if (msg.failed) {
      article.classList.add('is-error');
      const errorLine = document.createElement('p');
      errorLine.className = 'msg-error';
      errorLine.textContent = msg.error || L.failed;
      article.appendChild(errorLine);
      const actions = head.querySelector('.msg-actions');
      if (actions) {
        const retryBtn = chip(L.retry, () => retryLast(article));
        retryBtn.classList.add('is-retry');
        actions.appendChild(retryBtn);
      }
    }

    log.appendChild(article);
    log.scrollTop = log.scrollHeight;
    return {
      article, body, count, reason, reasonBody, steps,
      raw: msg.content || '',
      stepsData: (msg.steps || []).slice(),
    };
  };

  const stepChip = (step) => {
    const el = document.createElement('div');
    el.className = 'step-chip' + (step.error ? ' is-error' : '');
    const name = document.createElement('span');
    name.className = 'step-name';
    name.textContent = L.tool + ' · ' + step.name;
    const arg = document.createElement('code');
    arg.className = 'step-arg';
    arg.textContent = step.args;
    const out = document.createElement('span');
    out.className = 'step-out';
    out.textContent = step.result;
    el.append(name, arg, out);
    return el;
  };

  const scrollDown = () => { log.scrollTop = log.scrollHeight; };

  /* ---------- Riwayat ---------- */
  let history = []; // {role, content, steps}

  const saveHistory = () => {
    try { localStorage.setItem(HIST_KEY, JSON.stringify(history.slice(-40))); } catch { /* penuh */ }
  };

  const replay = () => {
    log.innerHTML = '';
    if (!history.length) {
      const p = document.createElement('p');
      p.className = 'chat-empty';
      p.id = 'chatEmpty';
      p.textContent = L.welcome;
      log.appendChild(p);
      return;
    }
    history.forEach((m) => addBubble(m));
    recomputeBudget();
  };

  const apiMessages = () => {
    const base = agentSystemPrompt();
    const extra = cfg.system ? (isEN ? '\n\nExtra instruction from the user:\n' : '\n\nTambahan dari pengguna:\n') + cfg.system : '';
    return [{ role: 'system', content: base + extra }].concat(
      history.map((m) => ({ role: m.role, content: m.content })),
    );
  };

  /* ---------- Kirim ---------- */
  const setBusy = (on) => {
    busy = on;
    if (sendBtn) sendBtn.disabled = on;
    if (stopBtn) stopBtn.hidden = !on;
    input.disabled = on;
    refreshDraft();
  };

  const refreshDraft = () => {
    const used = est(input.value);
    draftMeta.textContent = fmt(used) + ' / ' + fmt(LIMIT) + ' ' + L.tokens;
    const over = used > LIMIT;
    draftMeta.classList.toggle('is-over', over);
    if (!busy) sendBtn.disabled = over || used === 0 || tokensOut >= LIMIT;
    sendBtn.title = over ? L.overIn : '';
  };

  const friendlyError = (err) => {
    if (err && err.status === 401) return L.errAuth;
    if (err && err.status === 403) return L.errAuth;
    if (err && (err.name === 'AbortError')) return L.stopped;
    if (err instanceof TypeError || (err && err.name === 'TypeError')) return L.errCors;
    return L.errGeneric + (err && err.message ? err.message : String(err));
  };

  const executeSteps = async (bubble, calls) => {
    const results = [];
    for (const call of calls) {
      let args = {};
      try { args = JSON.parse(call.args || '{}'); } catch { /* biarkan kosong */ }
      const shown = call.args && call.args !== '{}' ? call.args : '';
      let result = '';
      let error = false;
      const pending = stepChip({ name: call.name, args: shown, result: L.running });
      bubble.steps.appendChild(pending);
      scrollDown();
      try {
        result = await runTool(call.name, args);
      } catch (e) {
        error = true;
        result = 'ERROR: ' + (e && e.message ? e.message : String(e));
      }
      const done = stepChip({ name: call.name, args: shown, result: result.slice(0, 400), error });
      bubble.steps.replaceChild(done, pending);
      if (bubble.stepsData) bubble.stepsData.push({ name: call.name, args: shown, result: result.slice(0, 400), error });
      scrollDown();
      results.push({ id: call.id, name: call.name, content: result });
    }
    return results;
  };

  const runAgent = async (text, bubble) => {
    const messages = apiMessages();
    const steps = [];
    let finalText = '';
    let usage = null;

    for (let round = 0; round < MAX_STEPS; round += 1) {
      const reply = await request(messages, controller.signal);
      let content = '';
      let reasoning = '';

      if (reply && typeof reply.done === 'function') {
        const stream = createStream(bubble);
        reply.onContent((t) => {
          content = t;
          stream.update(t);
        });
        reply.onReasoning((t) => {
          reasoning = t;
          bubble.reason.hidden = false;
          bubble.reasonBody.textContent = t;
        });
        const result = await reply.done();
        content = result.content;
        reasoning = result.reasoning || reasoning;
        stream.update(content);
        stream.finish();
        if (reasoning) {
          bubble.reason.hidden = false;
          bubble.reasonBody.textContent = reasoning;
        }
        if (result.toolCalls.length) {
          const assistant = { role: 'assistant', content: content || null, tool_calls: result.toolCalls.map((c) => ({
            id: c.id, type: 'function', function: { name: c.name, arguments: c.args || '{}' },
          })) };
          messages.push(assistant);
          const outputs = await executeSteps(bubble, result.toolCalls);
          outputs.forEach((o) => {
            steps.push({ name: o.name, args: '', result: o.content.slice(0, 160) });
            messages.push({ role: 'tool', tool_call_id: o.id, content: o.content });
          });
          continue;
        }
        usage = result.usage || null;
        finalText = content;
        break;
      }

      // non-streaming
      content = reply.content || '';
      if (reply.reasoning) {
        bubble.reason.hidden = false;
        bubble.reasonBody.textContent = reply.reasoning;
      }
      bubble.body.innerHTML = renderMD(content);
      bubble.count.textContent = fmt(est(content)) + ' ' + L.tokens;
      if (reply.toolCalls.length) {
        messages.push({ role: 'assistant', content: content || null, tool_calls: reply.toolCalls.map((c) => ({
          id: c.id, type: 'function', function: { name: c.name, arguments: c.args || '{}' },
        })) });
        const outputs = await executeSteps(bubble, reply.toolCalls);
        outputs.forEach((o) => {
          steps.push({ name: o.name, args: '', result: o.content.slice(0, 160) });
          messages.push({ role: 'tool', tool_call_id: o.id, content: o.content });
        });
        continue;
      }
      usage = reply.usage || null;
      finalText = content;
      break;
    }

    if (!finalText && bubble.steps.childElementCount) setStatus(L.stepLimit);

    if (!finalText && !steps.length) {
      setStatus(L.emptyReply, true);
      history.push({ role: 'assistant', content: '', steps: [], failed: true, error: L.emptyReply });
      bubble.article.remove();
      addBubble(history[history.length - 1]);
      saveHistory();
      return;
    }
    history.push({ role: 'assistant', content: finalText, steps, usage: usage || undefined });
    bubble.count.textContent = fmt(usage ? usage.completion_tokens : est(finalText)) + ' ' + L.tokens;
    saveHistory();
    recomputeBudget();
    scrollDown();
  };

  const handleFailure = (err, bubble) => {
    const aborted = !!(err && err.name === 'AbortError');
    const partial = bubble.raw || '';
    const data = bubble.stepsData || [];

    if (aborted) {
      if (partial || data.length) {
        history.push({ role: 'assistant', content: partial, steps: data });
        saveHistory();
        recomputeBudget();
      } else {
        bubble.article.remove();
      }
      setStatus(L.stopped, true);
      return;
    }

    const message = friendlyError(err);
    setStatus(message, true);
    history.push({ role: 'assistant', content: partial, steps: data, failed: true, error: message });
    bubble.article.remove();
    addBubble(history[history.length - 1]);
    saveHistory();
    recomputeBudget();
  };

  const startRequest = async (text) => {
    controller = new AbortController();
    setBusy(true);
    const bubble = addBubble({ role: 'assistant', content: '' });
    bubble.body.classList.add('is-streaming');

    try {
      await runAgent(text, bubble);
    } catch (err) {
      handleFailure(err, bubble);
    } finally {
      bubble.body.classList.remove('is-streaming');
      setBusy(false);
      controller = null;
      input.focus();
    }
  };

  const dropFailedTail = () => {
    const last = history[history.length - 1];
    if (!last || last.role !== 'assistant' || !last.failed) return;
    history.pop();
    const el = log.lastElementChild;
    if (el && el.classList.contains('is-error')) el.remove();
    recomputeBudget();
    saveHistory();
  };

  const retryLast = (article) => {
    if (busy) return;
    const last = history[history.length - 1];
    if (!last || last.role !== 'assistant' || !last.failed) return;
    history.pop();
    article.remove();
    recomputeBudget();
    saveHistory();
    const lastUser = [...history].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    setStatus('', true);
    startRequest(lastUser.content);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const text = input.value.trim();
    if (!text) { setStatus(L.empty); return; }
    // No visitor key needed: request() falls back to the same-site /api/chat proxy.
    if (tokensIn + est(text) > LIMIT) { setStatus(L.overIn); return; }
    if (tokensOut >= LIMIT) { setStatus(L.overOut); return; }

    dropFailedTail();
    history.push({ role: 'user', content: text });
    addBubble(history[history.length - 1]);
    recomputeBudget();
    saveHistory();

    input.value = '';
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* mode privat */ }
    refreshDraft();
    setStatus('', true);

    await startRequest(text);
  };

  /* ---------- Uji koneksi ---------- */
  const testConnection = async () => {
    const baseUrl = cfgBase.value.trim().replace(/\/+$/, '');
    const apiKey = cfgKey.value.trim();
    const useProxy = !baseUrl || !apiKey;
    const btn = document.getElementById('testBtn');
    btn.disabled = true;
    setSettingsStatus(L.testing);
    try {
      const res = useProxy
        ? await fetch('/api/models')
        : await fetch(joinUrl(baseUrl, '/models'), { headers: { Authorization: 'Bearer ' + apiKey } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const models = (data.data || data.models || []).map((m) => m.id || m.name).filter(Boolean);
      if (modelList) {
        modelList.innerHTML = '';
        models.forEach((id) => {
          const opt = document.createElement('option');
          opt.value = id;
          modelList.appendChild(opt);
        });
      }
      setSettingsStatus(L.testOk(models.length), 'ok');
      if (models.length && !cfgModel.value.trim()) cfgModel.value = models[0];
    } catch (err) {
      const msg = (err instanceof TypeError || (err && err.name === 'TypeError')) ? L.errCors : (err.message || String(err));
      setSettingsStatus(L.testFail(msg), 'err');
    } finally {
      btn.disabled = false;
    }
  };

  /* ---------- Simpan draf ---------- */
  let draftTimer = 0;
  const saveDraft = () => {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      try {
        if (input.value) localStorage.setItem(DRAFT_KEY, input.value);
        else localStorage.removeItem(DRAFT_KEY);
      } catch { /* mode privat */ }
    }, 250);
  };

  /* ---------- Pemasan ---------- */
  input.addEventListener('input', () => { refreshDraft(); saveDraft(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', submit);

  if (stopBtn) stopBtn.addEventListener('click', () => {
    if (controller) controller.abort();
  });

  if (quickTools) {
    quickTools.addEventListener('change', () => {
      cfg.tools = quickTools.checked;
      writeCfg(cfg);
      if (cfgTools) cfgTools.checked = cfg.tools;
      setStatus(cfg.tools ? L.toolsOn : L.toolsOff);
    });
  }

  if (settingsBtn) settingsBtn.addEventListener('click', () => {
    if (settings.hidden) openSettings(); else closeSettings();
  });
  settings.addEventListener('submit', (e) => {
    e.preventDefault();
    saveSettings();
    closeSettings();
    if (!history.length) replay();
  });
  const closeBtn = document.getElementById('closeSettings');
  if (closeBtn) closeBtn.addEventListener('click', closeSettings);
  const testBtn = document.getElementById('testBtn');
  if (testBtn) testBtn.addEventListener('click', testConnection);

  if (clearBtn) clearBtn.addEventListener('click', () => {
    if (busy) return;
    if (history.length && !window.confirm(L.clearChat)) return;
    history = [];
    try { localStorage.removeItem(HIST_KEY); } catch { /* mode privat */ }
    tokensIn = 0;
    tokensOut = 0;
    paintBudget();
    replay();
    input.focus();
  });

  const composerPaste = document.querySelector('[data-composer-paste]');
  const composerCopy = document.querySelector('[data-composer-copy]');
  if (composerPaste) composerPaste.addEventListener('click', () => readClipboard(composerPaste));
  if (composerCopy) composerCopy.addEventListener('click', () => {
    if (!input.value) { setStatus(L.empty); return; }
    copyText(input.value, composerCopy);
  });

  /* ---------- Pilih agen ---------- */
  const paintAgent = () => {
    if (agentSelect) {
      agentSelect.innerHTML = '';
      agentKeys.forEach((key) => {
        const opt = document.createElement('option');
        opt.value = key;
        opt.textContent = agentLabel(key);
        if (key === activeAgent) opt.selected = true;
        agentSelect.appendChild(opt);
      });
      agentSelect.value = activeAgent;
    }
    if (agentLabelEl) {
      const s = agentSkillText();
      agentLabelEl.textContent = agentLabel() + (s ? ' · ' + s.name : '');
      agentLabelEl.title = s ? s.summary : '';
    }
  };

  if (agentSelect) agentSelect.addEventListener('change', () => {
    if (busy) { agentSelect.value = activeAgent; return; }
    activeAgent = agentSelect.value;
    try { localStorage.setItem(AGENT_STORE, activeAgent); } catch { /* mode privat */ }
    paintAgent();
    const s = agentSkillText();
    if (s) setStatus((isEN ? 'Active agent: ' : 'Agen aktif: ') + agentLabel() + ' — ' + s.name + '. ' + s.summary);
  });

  /* ---------- Awal ---------- */
  try {
    const saved = JSON.parse(localStorage.getItem(HIST_KEY) || '[]');
    if (Array.isArray(saved)) history = saved.filter((m) => m && (m.role === 'user' || m.role === 'assistant'));
  } catch { history = []; }

  try {
    const draft = localStorage.getItem(DRAFT_KEY);
    if (draft) input.value = draft;
  } catch { /* mode privat */ }

  paintConn();
  paintAgent();
  paintBudget();
  if (quickTools) quickTools.checked = cfg.tools !== false;
  replay();
  refreshDraft();
  settingsBtn.setAttribute('aria-expanded', String(!settings.hidden));
  if (!cfg.apiKey) {
    setStatus(history.length ? L.keyNeeded : L.welcome, true);
  }
})();
