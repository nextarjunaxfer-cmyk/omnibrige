// Chat agen: hitung token, batas 1 juta token, salin dan tempel
(function () {
  const isEN = (document.documentElement.lang || 'id').toLowerCase().startsWith('en');
  const T = isEN
    ? {
        copy: 'Copy', paste: 'Paste', copied: 'Copied', copyFailed: 'Copy failed',
        pasteFailed: 'Paste failed. Press Ctrl+V.', empty: 'Message is empty.',
        overIn: 'Input limit of 1,000,000 tokens reached. Shorten the message.',
        overOut: 'Output limit of 1,000,000 tokens reached. New replies are stopped.',
        whoUser: 'You', whoBot: 'OmniBridge agent', tokens: 'tokens',
        reply: 'This is a layout preview. No server is connected yet, so this reply is a sample. Connect your OmniBridge server to get real answers from the agent.',
      }
    : {
        copy: 'Salin', paste: 'Tempel', copied: 'Tersalin', copyFailed: 'Gagal salin',
        pasteFailed: 'Tempel gagal. Tekan Ctrl+V.', empty: 'Pesan masih kosong.',
        overIn: 'Batas input 1.000.000 token tercapai. Pendekkan pesan dulu.',
        overOut: 'Batas output 1.000.000 token tercapai. Balasan baru dihentikan.',
        whoUser: 'Anda', whoBot: 'Agen OmniBridge', tokens: 'token',
        reply: 'Ini pratinjau tampilan. Server belum tersambung, jadi balasan ini hanya contoh. Sambungkan server OmniBridge Anda supaya agen menjawab sungguhan.',
      };

  const LIMIT = 1000000;
  const nf = new Intl.NumberFormat(isEN ? 'en-US' : 'id-ID');
  const est = (text) => Math.ceil((text || '').length / 4);
  const fmt = (n) => nf.format(n);

  const log = document.getElementById('chatLog');
  const form = document.getElementById('composer');
  const input = document.getElementById('msg');
  const draftMeta = document.getElementById('draftMeta');
  const status = document.getElementById('chatStatus');
  const sendBtn = document.getElementById('sendBtn');
  const clearBtn = document.getElementById('clearBtn');
  const empty = document.getElementById('chatEmpty');

  const budgetIn = document.querySelector('[data-budget="in"]');
  const budgetOut = document.querySelector('[data-budget="out"]');
  const usedIn = document.querySelector('[data-in-used]');
  const usedOut = document.querySelector('[data-out-used]');
  const barIn = document.querySelector('[data-in-bar]');
  const barOut = document.querySelector('[data-out-bar]');
  const maxIn = document.querySelector('[data-in-max]');
  const maxOut = document.querySelector('[data-out-max]');

  if (!form || !log || !input) return;

  [maxIn, maxOut].forEach((el) => { if (el) el.textContent = fmt(LIMIT); });

  let tokensIn = 0;
  let tokensOut = 0;

  const paint = () => {
    usedIn.textContent = fmt(tokensIn);
    usedOut.textContent = fmt(tokensOut);
    barIn.style.width = Math.min(100, (tokensIn / LIMIT) * 100) + '%';
    barOut.style.width = Math.min(100, (tokensOut / LIMIT) * 100) + '%';
    budgetIn.classList.toggle('is-over', tokensIn >= LIMIT);
    budgetOut.classList.toggle('is-over', tokensOut >= LIMIT);
  };

  const setStatus = (text) => {
    status.textContent = text;
    if (text) setTimeout(() => { if (status.textContent === text) status.textContent = ''; }, 2200);
  };

  const copyText = async (text, btn) => {
    const label = btn.textContent;
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = T.copied;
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
        btn.textContent = ok ? T.copied : T.copyFailed;
      } catch {
        btn.textContent = T.copyFailed;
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
      if (!text) { setStatus(T.empty); return; }
      pasteToComposer(text);
      btn.textContent = T.paste + ' ✓';
    } catch {
      setStatus(T.pasteFailed);
      btn.textContent = T.copyFailed;
    }
    setTimeout(() => { btn.textContent = label; }, 1500);
  };

  const bubble = (kind, text) => {
    if (empty) empty.remove();
    const article = document.createElement('article');
    article.className = 'msg msg-' + kind;
    const head = document.createElement('div');
    head.className = 'msg-head';

    const who = document.createElement('span');
    who.className = 'msg-who';
    who.textContent = kind === 'user' ? T.whoUser : T.whoBot;

    const count = document.createElement('span');
    count.className = 'msg-tokens';
    count.textContent = fmt(est(text)) + ' ' + T.tokens;

    const actions = document.createElement('span');
    actions.className = 'msg-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'chip-btn';
    copyBtn.textContent = T.copy;
    copyBtn.addEventListener('click', () => copyText(text, copyBtn));

    const pasteBtn = document.createElement('button');
    pasteBtn.type = 'button';
    pasteBtn.className = 'chip-btn';
    pasteBtn.textContent = T.paste;
    pasteBtn.addEventListener('click', () => { pasteToComposer(text); setStatus(T.paste + ' ✓'); });

    actions.append(copyBtn, pasteBtn);
    head.append(who, count, actions);

    const body = document.createElement('div');
    body.className = 'msg-body';
    body.textContent = text;

    article.append(head, body);
    log.appendChild(article);
    log.scrollTop = log.scrollHeight;
    return article;
  };

  const refreshDraft = () => {
    const used = est(input.value);
    draftMeta.textContent = fmt(used) + ' ' + T.tokens + ' · ' + fmt(LIMIT) + ' ' + T.tokens;
    const over = used > LIMIT;
    draftMeta.classList.toggle('is-over', over);
    sendBtn.disabled = over || used === 0 || tokensOut >= LIMIT;
    sendBtn.title = over ? T.overIn : '';
  };

  input.addEventListener('input', refreshDraft);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) { setStatus(T.empty); return; }
    if (tokensIn + est(text) > LIMIT) { setStatus(T.overIn); return; }
    if (tokensOut >= LIMIT) { setStatus(T.overOut); return; }

    bubble('user', text);
    tokensIn += est(text);
    paint();

    input.value = '';
    refreshDraft();

    const reply = T.reply;
    if (tokensOut + est(reply) > LIMIT) { setStatus(T.overOut); refreshDraft(); return; }
    setTimeout(() => {
      bubble('bot', reply);
      tokensOut += est(reply);
      paint();
      refreshDraft();
    }, 320);
  });

  const composerPaste = document.querySelector('[data-composer-paste]');
  const composerCopy = document.querySelector('[data-composer-copy]');
  if (composerPaste) composerPaste.addEventListener('click', () => readClipboard(composerPaste));
  if (composerCopy) composerCopy.addEventListener('click', () => {
    if (!input.value) { setStatus(T.empty); return; }
    copyText(input.value, composerCopy);
  });

  if (clearBtn) clearBtn.addEventListener('click', () => {
    log.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'chat-empty';
    p.id = 'chatEmpty';
    p.textContent = isEN ? 'No messages yet. Type below to start.' : 'Belum ada pesan. Tulis di bawah untuk mulai.';
    log.appendChild(p);
    tokensIn = 0;
    tokensOut = 0;
    paint();
    refreshDraft();
    input.focus();
  });

  paint();
  refreshDraft();
})();
