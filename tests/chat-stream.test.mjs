// Stream tests for the OmniBridge agent chat.
// Runs a small local server: static files plus a fake OpenAI-compatible stream.
// Covers: a very long reply with a long code block (complete text, formatting,
// speed), a mid-stream failure with Retry, Stop that keeps the partial reply,
// and a tools-off reply.
//
// Run: npm test

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CODE_LINES = 1600;
const CHUNK = 90;
const PAUSE_MS = 700;
const SPEED_BUDGET_MS = 4000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ---------- Replies under test ---------- */
const buildReply = () => {
  const lines = [];
  for (let i = 0; i < CODE_LINES; i += 1) {
    lines.push(`nilai_${String(i).padStart(4, '0')} = hitung(${i})  # baris kode`);
  }
  const code = '```python\n' + lines.join('\n') + '\n```';
  const plain = 'Kata tanpa baris baru. '.repeat(900); // about 20,700 characters, no newline
  const text = 'Berikut kode panjang.\n\n' + code + '\n\n' + plain + '\n\n**SELESAI-UJI**';
  return { text, lines, plain };
};

const REPLY = buildReply();
// Align the pause with a chunk boundary so no characters are sent twice.
const PAUSE_AT = Math.floor((REPLY.text.length * 0.7) / CHUNK) * CHUNK;

const ROLE_REPLY = 'Halo dari server nyata. Ini satu kalimat utuh.';
const USAGE_TEXT = 'Jawaban pendek dengan angka token dari server.';
const USAGE = { prompt_tokens: 1200, completion_tokens: 345 };
const MIXED_TEXT = 'Balasan kedua tanpa angka token dari server.';
const MIXED_USER = 'Lanjut tanpa angka token';
const BUFFERED_TEXT = 'Hasilnya 84.';
const FLAKY_PART = 'Sebagian jawaban sebelum gagal. '.repeat(20).trim();
const FLAKY_DONE = 'Balasan ulang berhasil. Semua bagian sudah lengkap.';
const FLAKY_ERROR = 'mock upstream overloaded';
const SLOW_PART = 'Jawaban panjang yang akan dihentikan. ';
const PLAIN_REPLY = 'Jawaban tanpa alat. **Selesai.**';

/* ---------- Small mock server ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

const serveFile = async (res, relPath) => {
  const safe = path.normalize(relPath).replace(/^(\\.\\.[/\\\\])+/, '');
  const file = path.join(ROOT, safe === '/' || safe === '' ? 'index.html' : safe);
  if (!file.startsWith(ROOT)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
  }
};

const state = { bodies: [], flakyHits: 0, mixedHits: 0 };

const openStream = (res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  // The real OmniBridge server sends a role-only chunk first, with empty content.
  res.write('data: ' + JSON.stringify({
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    model: 'mock',
    choices: [{ index: 0, delta: { role: 'assistant', content: '' } }],
  }) + '\n\n');
  const conn = { closed: false };
  res.on('close', () => { conn.closed = true; });
  return conn;
};

const writeChunk = (res, content) => {
  const payload = {
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    model: 'mock',
    choices: [{ index: 0, delta: { content } }],
  };
  res.write('data: ' + JSON.stringify(payload) + '\n\n');
};

const writeDone = (res) => {
  res.write('data: ' + JSON.stringify({
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    model: 'mock',
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
  }) + '\n\n');
  res.write('data: [DONE]\n\n');
  res.end();
};

/* Very long reply with a long code block; pauses once mid-stream. */
const streamLong = async (res) => {
  const conn = openStream(res);

  const sendRange = async (from, to, paceEvery) => {
    let n = 0;
    for (let i = from; i < to; i += CHUNK) {
      if (conn.closed) return;
      writeChunk(res, REPLY.text.slice(i, i + CHUNK));
      n += 1;
      if (paceEvery && n % paceEvery === 0) await sleep(1);
    }
  };

  // First part: stop inside the code block, well past the 20,000 character tail cap.
  await sendRange(0, PAUSE_AT, 5);
  await sleep(PAUSE_MS);
  // Second part: finish the block and the rest of the reply.
  await sendRange(PAUSE_AT, REPLY.text.length, 5);

  if (conn.closed) return;
  writeDone(res);
};

/* Fails on the first request after sending part of a reply; succeeds after that. */
const streamFlaky = async (res) => {
  const conn = openStream(res);
  state.flakyHits += 1;

  if (state.flakyHits === 1) {
    for (let i = 0; i < FLAKY_PART.length; i += 20) {
      if (conn.closed) return;
      writeChunk(res, FLAKY_PART.slice(i, i + 20));
      await sleep(2);
    }
    if (conn.closed) return;
    res.write('data: ' + JSON.stringify({ error: { message: FLAKY_ERROR } }) + '\n\n');
    res.end();
    return;
  }

  for (let i = 0; i < FLAKY_DONE.length; i += 12) {
    if (conn.closed) return;
    writeChunk(res, FLAKY_DONE.slice(i, i + 12));
    await sleep(2);
  }
  if (conn.closed) return;
  writeDone(res);
};

/* Slow reply, keeps streaming until the client stops it. */
const streamSlow = async (res) => {
  const conn = openStream(res);
  for (let i = 0; i < 400 && !conn.closed; i += 1) {
    writeChunk(res, SLOW_PART);
    await sleep(20);
  }
  if (conn.closed) return;
  writeDone(res);
};

/* Short reply after a role-only first chunk. */
const streamRole = async (res) => {
  const conn = openStream(res);
  for (let i = 0; i < ROLE_REPLY.length; i += 10) {
    if (conn.closed) return;
    writeChunk(res, ROLE_REPLY.slice(i, i + 10));
    await sleep(2);
  }
  if (conn.closed) return;
  writeDone(res);
};

/* Reply that ends with a usage chunk, like OpenAI-compatible servers can send. */
const streamUsage = async (res) => {
  const conn = openStream(res);
  for (let i = 0; i < USAGE_TEXT.length; i += 12) {
    if (conn.closed) return;
    writeChunk(res, USAGE_TEXT.slice(i, i + 12));
    await sleep(2);
  }
  if (conn.closed) return;
  res.write('data: ' + JSON.stringify({
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    model: 'mock',
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    usage: Object.assign({ total_tokens: USAGE.prompt_tokens + USAGE.completion_tokens }, USAGE),
  }) + '\n\n');
  res.write('data: [DONE]\n\n');
  res.end();
};

/* First reply sends usage, the second reply sends none. */
const streamMixedUsage = async (res) => {
  state.mixedHits += 1;
  if (state.mixedHits === 1) {
    await streamUsage(res);
    return;
  }
  const conn = openStream(res);
  for (let i = 0; i < MIXED_TEXT.length; i += 12) {
    if (conn.closed) return;
    writeChunk(res, MIXED_TEXT.slice(i, i + 12));
    await sleep(2);
  }
  if (conn.closed) return;
  writeDone(res);
};

/* Tools on: the real server buffers the whole answer and sends it as one chunk.
   The first request gets one tool-call chunk, the reply after the tool run one text chunk. */
const streamBufferedTools = async (res, body) => {
  const conn = openStream(res);
  const ranTool = (body.messages || []).some((m) => m.role === 'tool');
  await sleep(30);
  if (conn.closed) return;

  if (!ranTool) {
    res.write('data: ' + JSON.stringify({
      id: 'chatcmpl-test',
      object: 'chat.completion.chunk',
      model: 'mock',
      choices: [{
        index: 0,
        delta: {
          tool_calls: [{
            index: 0,
            id: 'call_buffered_1',
            type: 'function',
            function: { name: 'calculate', arguments: '{"expression":"12*7"}' },
          }],
        },
      }],
    }) + '\n\n');
    res.write('data: ' + JSON.stringify({
      id: 'chatcmpl-test',
      object: 'chat.completion.chunk',
      model: 'mock',
      choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
    }) + '\n\n');
    res.write('data: [DONE]\n\n');
    res.end();
    return;
  }

  writeChunk(res, BUFFERED_TEXT);
  writeDone(res);
};

/* Short reply for a request that must not send tools. */
const streamPlain = async (res, body) => {
  const conn = openStream(res);
  if (body.tools) {
    res.writeHead(500).end('tools must be off for this test');
    return;
  }
  for (let i = 0; i < PLAIN_REPLY.length; i += 8) {
    if (conn.closed) return;
    writeChunk(res, PLAIN_REPLY.slice(i, i + 8));
    await sleep(2);
  }
  if (conn.closed) return;
  writeDone(res);
};

const readBody = (req) => new Promise((resolve) => {
  let raw = '';
  req.on('data', (d) => { raw += d; });
  req.on('end', () => resolve(raw));
});

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/v1/models') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'mock-long' }] }));
    return;
  }
  if (req.method === 'POST' && url.pathname.endsWith('/chat/completions')) {
    const raw = await readBody(req);
    let body = {};
    try { body = JSON.parse(raw); } catch { /* biarkan kosong */ }
    state.bodies.push(body);
    if (body.model === 'mock-unknown') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ detail: 'Unknown model: ' + body.model }));
      return;
    }
    const run = body.model === 'mock-flaky' ? streamFlaky
      : body.model === 'mock-slow' ? streamSlow
        : body.model === 'mock-plain' ? (r) => streamPlain(r, body)
          : body.model === 'mock-role' ? streamRole
            : body.model === 'mock-usage' ? streamUsage
              : body.model === 'mock-mixed-usage' ? streamMixedUsage
              : body.model === 'mock-buffered' ? (r) => streamBufferedTools(r, body)
              : streamLong;
    run(res).catch((err) => {
      console.error('mock stream failed:', err);
      res.destroy();
    });
    return;
  }
  let file = url.pathname;
  if (file.endsWith('/')) file += 'index.html';
  serveFile(res, file);
});

/* ---------- Helpers ---------- */
const until = async (fn, label, timeout = 20000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = fn();
    if (value) return value;
    await sleep(20);
  }
  throw new Error('timeout: ' + label);
};

const openChat = async (base, model, tools, opts = {}) => {
  const withKey = opts.withKey !== false;
  const dom = await JSDOM.fromURL(base + '/chat/', {
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    beforeParse(window) {
      window.fetch = (url, opts) => fetch(url, opts);
      window.TextDecoder = TextDecoder;
      window.AbortController = AbortController;
      window.confirm = () => true;
      // Seed an old saved key on purpose: the page must drop it.
      window.localStorage.setItem('omnibridge-agent-config-v1', JSON.stringify({
        baseUrl: base + '/v1',
        apiKey: 'sk-omni-test',
        model,
        system: '',
        tools,
      }));
      window.localStorage.setItem('omnibridge-agent-history-v1', JSON.stringify(opts.history || []));
    },
  });
  const { window } = dom;
  await new Promise((resolve) => window.addEventListener('load', resolve));
  const doc = window.document;

  // The key is never stored, so the test enters it through Settings like a user.
  const storedOnLoad = JSON.parse(window.localStorage.getItem('omnibridge-agent-config-v1') || '{}');
  assert.equal('apiKey' in storedOnLoad, false, 'a key saved by an older version is removed on load');

  if (withKey) {
    doc.getElementById('settingsBtn').dispatchEvent(new window.Event('click', { bubbles: true }));
    doc.getElementById('cfgKey').value = 'sk-omni-test';
    doc.getElementById('settings').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await until(() => doc.getElementById('settings').hidden, 'settings saved');
  }

  const storedAfterSave = JSON.parse(window.localStorage.getItem('omnibridge-agent-config-v1') || '{}');
  assert.equal('apiKey' in storedAfterSave, false, 'saving settings stores no API key');

  return { dom, window, doc, base };
};

const send = (doc, window, text) => {
  doc.getElementById('msg').value = text;
  doc.getElementById('msg').dispatchEvent(new window.Event('input', { bubbles: true }));
  doc.getElementById('composer').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
};

const historyOf = (window) => JSON.parse(window.localStorage.getItem('omnibridge-agent-history-v1') || '[]');

/* ---------- Tests ---------- */
// 1. Long reply with a long code block: complete text, formatting, speed.
const testLongStream = async (base) => {
  const { dom, window, doc } = await openChat(base, 'mock-long', true);
  try {
    const started = Date.now();
    send(doc, window, 'Tulis kode panjang');

    await until(() => doc.querySelector('.msg-assistant .msg-body'), 'chat bubble');
    const body = doc.querySelector('.msg-assistant .msg-body');

    // Mid-stream: the open code block is longer than the 20,000 character tail cap.
    await until(() => {
      const tail = body.querySelector('.stream-tail');
      return tail && tail.textContent.length > 22000 && tail.textContent.startsWith('```python');
    }, 'long open code block');
    const midTail = body.querySelector('.stream-tail').textContent;
    assert.equal(body.querySelectorAll('pre').length, 0, 'no code block is rendered before its closing fence');
    assert.ok(midTail.startsWith('```python'), 'the code fence stays intact in the tail');
    assert.ok(midTail.includes('nilai_0000'), 'the start of the code block is still in the tail, not split off');
    assert.ok(body.textContent.includes('Berikut kode panjang.'), 'the paragraph before the block is committed');

    // Wait for the whole reply.
    await until(() => doc.getElementById('stopBtn').hidden, 'stream finished');
    const elapsed = Date.now() - started;

    const pre = body.querySelector('pre');
    const text = body.textContent;
    const history = historyOf(window);
    const reply = history[1] || {};

    assert.equal(body.querySelectorAll('pre').length, 1, 'the long code block renders as exactly one block');
    assert.ok(pre, 'a code block is present');
    assert.ok(pre.textContent.includes('nilai_0000'), 'first code line is present');
    assert.ok(pre.textContent.includes('nilai_1599'), 'last code line is present');
    assert.ok(pre.textContent.split('\n').length >= CODE_LINES, 'all code lines are present');
    assert.ok(!pre.textContent.includes('```'), 'fence markers are gone from the rendered code');
    assert.ok(!text.includes('```'), 'no fence markers leak into the message text');
    assert.ok(body.querySelector('strong'), 'later markdown still renders');
    assert.ok(text.includes('SELESAI-UJI'), 'the end of the reply is present');
    assert.equal(reply.content, REPLY.text, 'the saved reply equals the text sent by the server');
    assert.equal(reply.failed, undefined, 'the reply is not marked as failed');
    assert.equal(body.querySelectorAll('.stream-tail').length, 0, 'the streaming tail is removed at the end');

    const renderMs = elapsed - PAUSE_MS;
    assert.ok(renderMs < SPEED_BUDGET_MS, `render took ${renderMs} ms, budget is ${SPEED_BUDGET_MS} ms`);

    console.log('OK long stream test');
    console.log(`  reply: ${REPLY.text.length} characters, ${CODE_LINES} code lines`);
    console.log(`  mid-stream tail: ${midTail.length} characters, no code block rendered before the closing fence`);
    console.log(`  render time: ${renderMs} ms (excluding the mock pause)`);
  } finally {
    dom.window.close();
  }
};

// 2. Mid-stream failure keeps the partial reply, and Retry finishes it.
const testFailureAndRetry = async (base) => {
  const { dom, window, doc } = await openChat(base, 'mock-flaky', true);
  try {
    state.flakyHits = 0;
    state.bodies = [];
    send(doc, window, 'Hitung ulang data ini');

    const failed = await until(() => doc.querySelector('.msg-assistant.is-error'), 'failed reply');
    const partial = failed.querySelector('.msg-body').textContent;
    const saved = historyOf(window);

    assert.ok(partial.includes(FLAKY_PART), 'the partial reply stays in the bubble');
    assert.ok(failed.querySelector('.msg-error'), 'the bubble shows an error line');
    assert.ok(failed.querySelector('.msg-error').textContent.includes(FLAKY_ERROR), 'the error text comes from the server');
    assert.ok(failed.querySelector('.chip-btn.is-retry'), 'the failed reply has a Retry button');
    assert.equal(saved.length, 2, 'the failed reply is saved in history');
    assert.equal(saved[1].failed, true, 'the saved reply is marked as failed');
    assert.equal(saved[1].content, FLAKY_PART, 'the saved partial reply is kept');
    assert.equal(doc.getElementById('stopBtn').hidden, true, 'the composer is free again after the failure');

    const retry = failed.querySelector('.chip-btn.is-retry');
    retry.dispatchEvent(new window.Event('click', { bubbles: true }));

    await until(() => {
      const last = doc.querySelector('.msg-assistant:not(.is-error) .msg-body');
      return last && last.textContent.includes(FLAKY_DONE) && doc.getElementById('stopBtn').hidden;
    }, 'retry reply');

    const after = historyOf(window);
    const users = doc.querySelectorAll('.msg-user');
    const bots = doc.querySelectorAll('.msg-assistant');

    assert.equal(users.length, 1, 'Retry does not add the user message again');
    assert.equal(bots.length, 1, 'Retry replaces the failed bubble with one new bubble');
    assert.equal(doc.querySelectorAll('.msg-assistant.is-error').length, 0, 'no failed bubble is left');
    assert.equal(after.length, 2, 'history holds one user message and one good reply');
    assert.equal(after[0].role, 'user', 'the user message comes first');
    assert.equal(after[1].role, 'assistant', 'the retried reply comes last');
    assert.equal(after[1].failed, undefined, 'the retried reply is not marked as failed');
    assert.equal(after[1].content, FLAKY_DONE, 'the retried reply is complete');

    const retryBody = state.bodies[state.bodies.length - 1];
    assert.deepEqual(retryBody.messages.filter((m) => m.role === 'user').map((m) => m.content),
      ['Hitung ulang data ini'], 'Retry sends the last user message once');

    console.log('OK failure + retry test');
    console.log(`  kept partial reply: ${partial.length} characters, error: "${FLAKY_ERROR}"`);
    console.log('  retry kept one user message and replaced the failed reply');
  } finally {
    dom.window.close();
  }
};

// 3. Stop keeps the part of the reply that already arrived.
const testStopKeepsPartial = async (base) => {
  const { dom, window, doc } = await openChat(base, 'mock-slow', true);
  try {
    send(doc, window, 'Tulis jawaban yang sangat panjang');

    await until(() => {
      const tail = doc.querySelector('.msg-assistant .stream-tail');
      return tail && tail.textContent.length > 200;
    }, 'partial stream');

    doc.getElementById('stopBtn').dispatchEvent(new window.Event('click', { bubbles: true }));
    await until(() => doc.getElementById('stopBtn').hidden, 'stream stopped');

    const saved = historyOf(window);
    const bubble = doc.querySelector('.msg-assistant .msg-body');
    const status = doc.getElementById('chatStatus').textContent;

    assert.equal(saved.length, 2, 'the partial reply is saved in history');
    assert.equal(saved[1].role, 'assistant', 'the saved partial reply is an assistant message');
    assert.equal(saved[1].failed, undefined, 'a stopped reply is not marked as failed');
    assert.ok(saved[1].content.length > 0, 'the saved partial reply is not empty');
    assert.ok(saved[1].content.startsWith(SLOW_PART), 'the saved reply holds the streamed text');
    assert.ok(bubble.textContent.includes(saved[1].content.slice(0, 40)), 'the bubble still shows the partial text');
    assert.equal(doc.querySelectorAll('.msg-assistant.is-error').length, 0, 'the stopped reply is not shown as an error');
    assert.equal(doc.querySelectorAll('.chip-btn.is-retry').length, 0, 'a stopped reply has no Retry button');
    assert.equal(doc.getElementById('sendBtn').disabled, true, 'the composer is free again, with an empty draft');
    assert.equal(doc.getElementById('msg').disabled, false, 'the input is usable again');
    assert.equal(status, 'Dihentikan.', 'the status says the reply was stopped');

    console.log('OK stop test');
    console.log(`  kept partial reply: ${saved[1].content.length} characters, no error and no Retry`);
  } finally {
    dom.window.close();
  }
};

// 4. Tools off: the request sends no tools and the reply still streams.
const testToolsOff = async (base) => {
  const { dom, window, doc } = await openChat(base, 'mock-plain', false);
  try {
    state.bodies = [];
    assert.equal(doc.getElementById('quickTools').checked, false, 'the tools switch shows off');

    send(doc, window, 'Jawab tanpa alat');
    await until(() => {
      const body = doc.querySelector('.msg-assistant .msg-body');
      return body && body.textContent.includes('Jawaban tanpa alat.') && body.textContent.includes('Selesai.')
        && doc.getElementById('stopBtn').hidden;
    }, 'tools-off reply');

    const sent = state.bodies[state.bodies.length - 1];
    const saved = historyOf(window);
    const body = doc.querySelector('.msg-assistant .msg-body');

    assert.equal('tools' in sent, false, 'the request has no tools field');
    assert.equal(sent.stream, true, 'the request still asks for a stream');
    assert.equal(saved[1].content, PLAIN_REPLY, 'the saved reply is complete');
    assert.equal(saved[1].failed, undefined, 'the reply is not marked as failed');
    assert.ok(body.querySelector('strong'), 'markdown still renders in the reply');
    assert.equal(body.querySelectorAll('.step-chip').length, 0, 'no tool step is shown');
    assert.ok(doc.querySelector('[data-budget="in"] .budget-label').textContent.includes('perkiraan'),
      'the input bar is labelled as an estimate');
    assert.ok(doc.querySelector('[data-budget="out"] .budget-label').textContent.includes('perkiraan'),
      'the output bar is labelled as an estimate');

    console.log('OK tools-off test');
    console.log('  request sent no tools and the reply streamed in full');
  } finally {
    dom.window.close();
  }
};

// 5. Role-only first chunk: it must add no text and no extra bubble.
const testRoleOnlyChunk = async (base) => {
  const { dom, window, doc } = await openChat(base, 'mock-role', false);
  try {
    send(doc, window, 'Sapa saya dulu');
    await until(() => {
      const body = doc.querySelector('.msg-assistant .msg-body');
      return body && body.textContent.includes(ROLE_REPLY) && doc.getElementById('stopBtn').hidden;
    }, 'role-chunk reply');

    const saved = historyOf(window);
    const body = doc.querySelector('.msg-assistant .msg-body');

    assert.equal(saved[1].content, ROLE_REPLY, 'the saved reply has no extra text from the role chunk');
    assert.equal(body.textContent, ROLE_REPLY, 'the bubble shows exactly the reply, with no leading space');
    assert.equal(doc.querySelectorAll('.msg-assistant .msg-body').length, 1, 'the role chunk makes no second bubble');
    assert.equal(saved[1].failed, undefined, 'the reply is not marked as failed');
    assert.equal(body.querySelectorAll('.stream-tail').length, 0, 'the streaming tail is removed at the end');

    console.log('OK role-only chunk test');
    console.log(`  reply: ${ROLE_REPLY.length} characters, no text added by the role chunk`);
  } finally {
    dom.window.close();
  }
};

// 6. Tools on: the server buffers the answer and sends the tool call in one chunk.
const testBufferedToolsReply = async (base) => {
  const { dom, window, doc } = await openChat(base, 'mock-buffered', true);
  try {
    state.bodies = [];
    send(doc, window, 'Berapa 12 kali 7?');

    await until(() => {
      const body = doc.querySelector('.msg-assistant .msg-body');
      return body && body.textContent.includes(BUFFERED_TEXT) && doc.getElementById('stopBtn').hidden;
    }, 'buffered tools reply');

    const steps = doc.querySelectorAll('.msg-assistant .step-chip');
    const saved = historyOf(window);
    const toolMessage = state.bodies[1] && state.bodies[1].messages.find((m) => m.role === 'tool');

    assert.equal(state.bodies.length, 2, 'the tool call and the final reply use two requests');
    assert.ok(state.bodies[0].tools, 'the tool request offers tools');
    assert.equal(steps.length, 1, 'one tool step is shown');
    assert.ok(steps[0].textContent.includes('calculate'), 'the step shows the tool name');
    assert.ok(steps[0].textContent.includes('84'), 'the step shows the tool result');
    assert.ok(toolMessage, 'the second request sends a tool result');
    assert.equal(toolMessage.content, '84', 'the tool result is correct');
    assert.equal(saved.length, 2, 'history holds one user message and one reply');
    assert.equal(saved[1].content, BUFFERED_TEXT, 'the buffered reply is saved in full');
    assert.equal(saved[1].failed, undefined, 'the reply is not marked as failed');
    assert.equal(doc.querySelectorAll('.msg-user').length, 1, 'the user message appears once');

    console.log('OK buffered tools test');
    console.log('  one tool-call chunk, tool result 84, buffered reply saved in full');
  } finally {
    dom.window.close();
  }
};

// 7. Unknown model: the server answers 404 and the page shows a failed reply with Retry.
const testUnknownModel = async (base) => {
  const { dom, window, doc } = await openChat(base, 'mock-unknown', true);
  try {
    state.bodies = [];
    send(doc, window, 'Coba model yang tidak ada');

    const failed = await until(() => doc.querySelector('.msg-assistant.is-error'), '404 reply');
    const errorLine = failed.querySelector('.msg-error').textContent;

    assert.ok(errorLine.includes('HTTP 404'), 'the error names the 404 status');
    assert.ok(errorLine.includes('Unknown model'), 'the error text comes from the server');
    assert.ok(failed.querySelector('.chip-btn.is-retry'), 'the 404 reply has a Retry button');
    assert.equal(failed.querySelector('.msg-body').textContent, '', 'no text is shown for a 404');
    assert.equal(historyOf(window)[1].failed, true, 'the 404 reply is saved as failed');

    failed.querySelector('.chip-btn.is-retry').dispatchEvent(new window.Event('click', { bubbles: true }));
    await until(() => state.bodies.length === 2 && doc.querySelector('.msg-assistant.is-error')
      && doc.getElementById('stopBtn').hidden, 'retried 404');

    const saved = historyOf(window);
    assert.equal(doc.querySelectorAll('.msg-user').length, 1, 'Retry does not add the user message again');
    assert.equal(doc.querySelectorAll('.msg-assistant').length, 1, 'one failed bubble is shown');
    assert.equal(saved.filter((m) => m.role === 'assistant').length, 1, 'history keeps one failed reply');

    console.log('OK unknown model test');
    console.log('  404 shows a failed reply, Retry repeats the request once, still one user message');
  } finally {
    dom.window.close();
  }
};

// 9. A usage chunk fills the bars with the server's numbers, with no estimate label.
const testServerUsage = async (base) => {
  const { dom, window, doc } = await openChat(base, 'mock-usage', false);
  try {
    const idNum = (n) => new Intl.NumberFormat('id-ID').format(n);
    send(doc, window, 'Pakai angka token server');

    await until(() => {
      const body = doc.querySelector('.msg-assistant .msg-body');
      return body && body.textContent.includes(USAGE_TEXT) && doc.getElementById('stopBtn').hidden;
    }, 'usage reply');

    const saved = historyOf(window);
    const inLabel = doc.querySelector('[data-budget="in"] .budget-label').textContent;
    const outLabel = doc.querySelector('[data-budget="out"] .budget-label').textContent;

    assert.equal(saved[1].content, USAGE_TEXT, 'the reply is saved in full');
    assert.deepEqual(saved[1].usage, USAGE, 'the server usage is saved with the reply');
    assert.equal(doc.querySelector('[data-in-used]').textContent, idNum(USAGE.prompt_tokens), 'the input bar shows the server prompt tokens');
    assert.equal(doc.querySelector('[data-out-used]').textContent, idNum(USAGE.completion_tokens), 'the output bar shows the server completion tokens');
    assert.equal(inLabel, 'Input', 'the input bar is not labelled as an estimate');
    assert.equal(outLabel, 'Output', 'the output bar is not labelled as an estimate');
    assert.ok(doc.querySelector('[data-budget="in"]').title.includes('server'), 'the tooltip says the numbers come from the server');
    assert.ok(doc.querySelector('.msg-assistant .msg-tokens').textContent.includes(idNum(USAGE.completion_tokens)),
      'the message chip shows the server completion tokens');

    console.log('OK server usage test');
    console.log(`  bars: ${idNum(USAGE.prompt_tokens)} in, ${idNum(USAGE.completion_tokens)} out, no estimate label`);
  } finally {
    dom.window.close();
  }
};

// 10. One reply has usage, the next has none: real numbers plus estimates.
const testMixedUsage = async (base) => {
  state.mixedHits = 0;
  const { dom, window, doc } = await openChat(base, 'mock-mixed-usage', false);
  try {
    const idNum = (n) => new Intl.NumberFormat('id-ID').format(n);
    const est = (text) => Math.ceil(text.length / 4);
    const inUsed = () => doc.querySelector('[data-in-used]').textContent;
    const outUsed = () => doc.querySelector('[data-out-used]').textContent;
    const inLabel = () => doc.querySelector('[data-budget="in"] .budget-label').textContent;
    const outLabel = () => doc.querySelector('[data-budget="out"] .budget-label').textContent;

    send(doc, window, 'Pakai angka token server');
    await until(() => {
      const body = doc.querySelector('.msg-assistant .msg-body');
      return body && body.textContent.includes(USAGE_TEXT) && doc.getElementById('stopBtn').hidden;
    }, 'usage reply');

    assert.equal(inUsed(), idNum(USAGE.prompt_tokens), 'reply 1 uses the server prompt tokens');
    assert.equal(outUsed(), idNum(USAGE.completion_tokens), 'reply 1 uses the server completion tokens');
    assert.equal(inLabel(), 'Input', 'reply 1 input bar is not labelled as an estimate');
    assert.equal(outLabel(), 'Output', 'reply 1 output bar is not labelled as an estimate');

    send(doc, window, MIXED_USER);
    await until(() => {
      const bodies = doc.querySelectorAll('.msg-assistant .msg-body');
      const last = bodies[bodies.length - 1];
      return bodies.length === 2 && last.textContent.includes(MIXED_TEXT) && doc.getElementById('stopBtn').hidden;
    }, 'estimate reply');

    const expectedIn = USAGE.prompt_tokens + est(MIXED_USER);
    const expectedOut = USAGE.completion_tokens + est(MIXED_TEXT);
    const saved = historyOf(window);
    const chip = doc.querySelectorAll('.msg-assistant .msg-tokens')[1];

    assert.deepEqual(saved[1].usage, USAGE, 'reply 1 keeps the server usage');
    assert.equal(saved[3].usage, undefined, 'reply 2 saves no usage');
    assert.equal(inUsed(), idNum(expectedIn), 'the input bar adds the server number and the estimate for message 2');
    assert.equal(outUsed(), idNum(expectedOut), 'the output bar adds the server number and the estimate for reply 2');
    assert.equal(inLabel(), 'Input · perkiraan', 'the input bar is labelled as an estimate');
    assert.equal(outLabel(), 'Output · perkiraan', 'the output bar is labelled as an estimate');
    assert.ok(doc.querySelector('[data-budget="in"]').title.includes('Perkiraan'), 'the input tooltip says the number is an estimate');
    assert.ok(doc.querySelector('[data-budget="out"]').title.includes('Perkiraan'), 'the output tooltip says the number is an estimate');
    assert.ok(chip.textContent.includes(idNum(est(MIXED_TEXT))), 'reply 2 chip shows its estimated tokens');

    console.log('OK mixed usage test');
    console.log(`  reply 1 (server): ${idNum(USAGE.prompt_tokens)} in, ${idNum(USAGE.completion_tokens)} out, no estimate label`);
    console.log(`  reply 2 (estimate): ${idNum(expectedIn)} in, ${idNum(expectedOut)} out, labelled perkiraan`);
  } finally {
    dom.window.close();
  }
};

// 8. After a reload the key is gone, so the page asks for it and sends nothing.
const testKeyNeededAfterReload = async (base) => {
  const { dom, window, doc } = await openChat(base, 'mock-role', true, {
    withKey: false,
    history: [
      { role: 'user', content: 'Halo' },
      { role: 'assistant', content: 'Hai juga.' },
    ],
  });
  try {
    assert.equal(doc.getElementById('settings').hidden, true, 'settings start closed');
    assert.ok(doc.getElementById('chatStatus').textContent.includes('API key tidak tersimpan'),
      'the page asks for the key again');
    assert.equal(doc.getElementById('connText').textContent, 'Belum diatur', 'the connection is not ready');
    assert.equal(doc.querySelectorAll('.msg').length, 2, 'the saved conversation still shows');

    state.bodies = [];
    send(doc, window, 'Lanjut');
    await until(() => doc.getElementById('settings').hidden === false, 'settings open');

    assert.equal(state.bodies.length, 0, 'no request is sent without a key');
    assert.equal(historyOf(window).length, 2, 'the message is not added to history');
    assert.equal(doc.getElementById('chatStatus').textContent, 'Isi alamat server dan API key dulu.', 'the page asks for setup');

    console.log('OK key-after-reload test');
    console.log('  no request was sent and the page asked for the key again');
  } finally {
    dom.window.close();
  }
};

const main = async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;

  try {
    await testLongStream(base);
    await testFailureAndRetry(base);
    await testStopKeepsPartial(base);
    await testToolsOff(base);
    await testRoleOnlyChunk(base);
    await testBufferedToolsReply(base);
    await testUnknownModel(base);
    await testServerUsage(base);
    await testMixedUsage(base);
    await testKeyNeededAfterReload(base);
    console.log('OK chat tests');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
};

main().catch((err) => {
  console.error('FAIL chat tests');
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
