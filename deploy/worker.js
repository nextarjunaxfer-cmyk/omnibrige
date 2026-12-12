// Chat proxy: forwards /api/chat and /api/models to an OpenAI-compatible upstream
// using a server-side secret, so visitors never send their own key.
// NVIDIA: set NVIDIA_API_KEY (nvapi-...) — base defaults to https://integrate.api.nvidia.com/v1.
// Generic: set LLM_BASE_URL and LLM_API_KEY. Optional LLM_MODEL pins the model.
//
// Agent skills come from assets/agents.json, the same file the pages load, so the
// prompt and the dashboard cards cannot drift apart. The agent system prompt is
// built here, not in the browser. The client sends only the agent key and language.
// Any system/developer message from the client is dropped.

const DEFAULT_AGENT = 'recon';
const SKILLS_FILE = 'assets/agents.json';
const CLIENT_SYSTEM_ROLES = ['system', 'developer'];

// The Worker can be mounted under a subpath such as /omnibrige/. Keep the
// prefix that comes before /api/ so assets resolve next to the pages.
function mountPrefix(pathname) {
  const i = pathname.indexOf('/api/');
  return i > 0 ? pathname.slice(0, i) : '';
}

const isApiRoute = (pathname, name) => pathname.replace(/\/+$/, '').endsWith('/api/' + name);

let skillsPromise = null;

// Cache the parsed JSON per isolate. The file only changes with a new deploy.
function loadSkills(requestUrl, env) {
  if (!skillsPromise) {
    const assetUrl = new URL(mountPrefix(new URL(requestUrl).pathname) + '/' + SKILLS_FILE, new URL(requestUrl).origin);
    skillsPromise = (async () => {
      const res = await env.ASSETS.fetch(new Request(assetUrl.toString()));
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })().catch((e) => {
      skillsPromise = null;
      throw e;
    });
  }
  return skillsPromise;
}

const stripTags = (text) => String(text || '').replace(/<[^>]+>/g, '');

function buildSystemPrompt(skills, agentKey, lang) {
  const agent = skills && skills[agentKey];
  if (!agent) return null;
  const s = agent.skill[lang === 'en' ? 'en' : 'id'];
  const steps = s.steps.map((step, i) => (i + 1) + '. ' + stripTags(step)).join('\n');
  const name = s.name;
  const role = agent.role[lang === 'en' ? 'en' : 'id'] || agent.role.id;
  if (lang === 'en') {
    return 'You are ' + agent.name.en + ' (' + role + '), one agent in the OmniBridge Cybersecurity Command Center.\n'
      + 'Your skill: ' + name + '. ' + s.summary + '\n'
      + 'Work steps:\n' + steps + '\n'
      + 'Rules: help only with testing on systems the user is authorized to test. Never invent tool results or response codes. '
      + 'Say clearly when a step needs a real tool or permission you do not have. Answer in the language the user writes in. Keep answers short and clear.';
  }
  return 'Anda adalah ' + agent.name.id + ' (' + role + '), satu agen di Cybersecurity Command Center OmniBridge.\n'
    + 'Skill Anda: ' + name + '. ' + s.summary + '\n'
    + 'Langkah kerja:\n' + steps + '\n'
    + 'Aturan: bantu hanya untuk pengujian pada sistem yang pengguna punya izin. Jangan mengarang hasil alat atau response code. '
    + 'Sebutkan dengan jelas bila satu langkah butuh alat atau izin yang tidak tersedia. Jawab dalam bahasa yang dipakai pengguna. Jawab singkat dan jelas.';
}

function upstream(env) {
  const base = (env.LLM_BASE_URL || 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, '');
  const key = env.LLM_API_KEY || env.NVIDIA_API_KEY || '';
  return { base, key, model: env.LLM_MODEL || '' };
}

function withCors(request, res) {
  const headers = new Headers(res.headers);
  headers.set('Access-Control-Allow-Origin', request.headers.get('Origin') || '*');
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  headers.set('Vary', 'Origin');
  return new Response(res.body, { status: res.status, headers });
}

function jsonResponse(request, status, obj) {
  return withCors(request, new Response(JSON.stringify(obj), {
    status, headers: { 'Content-Type': 'application/json' },
  }));
}

function notConfigured(request) {
  return jsonResponse(request, 503, {
    error: { message: 'Chat proxy is not configured. Set LLM_API_KEY (or NVIDIA_API_KEY) plus LLM_BASE_URL=https://integrate.api.nvidia.com/v1 for NVIDIA, in Sites > Secrets.' },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { base, key, model } = upstream(env);
    const isChat = isApiRoute(url.pathname, 'chat');
    const isModels = isApiRoute(url.pathname, 'models');

    if ((isChat || isModels) && request.method === 'OPTIONS') {
      return withCors(request, new Response(null, { status: 204 }));
    }

    if (isChat && request.method === 'POST') {
      if (!key) return notConfigured(request);

      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse(request, 400, { error: { message: 'Body must be JSON.' } });
      }

      const agentKey = typeof body.agent === 'string' && body.agent ? body.agent : DEFAULT_AGENT;
      const lang = body.lang === 'en' ? 'en' : 'id';

      let skills;
      try {
        skills = await loadSkills(request.url, env);
      } catch (e) {
        return jsonResponse(request, 500, { error: { message: 'Agent skills are not available: ' + e.message } });
      }

      const system = buildSystemPrompt(skills, agentKey, lang);
      if (!system) return jsonResponse(request, 400, { error: { message: 'Unknown agent: ' + agentKey } });

      const clientMessages = Array.isArray(body.messages) ? body.messages : [];
      const history = clientMessages.filter((m) => m && m.role && !CLIENT_SYSTEM_ROLES.includes(m.role));

      const payload = {
        model: model || body.model,
        messages: [{ role: 'system', content: system }].concat(history),
        stream: body.stream !== false,
        temperature: typeof body.temperature === 'number' ? body.temperature : 0.7,
      };
      if (body.top_p !== undefined) payload.top_p = body.top_p;
      if (body.max_tokens !== undefined) payload.max_tokens = body.max_tokens;
      if (Array.isArray(body.tools) && body.tools.length) payload.tools = body.tools;

      try {
        const res = await fetch(base + '/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + key,
          },
          body: JSON.stringify(payload),
        });
        return withCors(request, res);
      } catch (e) {
        return jsonResponse(request, 502, { error: { message: 'Proxy error: ' + e.message } });
      }
    }

    if (isModels) {
      if (!key) return notConfigured(request);
      try {
        const res = await fetch(base + '/models', {
          headers: { Authorization: 'Bearer ' + key },
        });
        return withCors(request, res);
      } catch (e) {
        return jsonResponse(request, 502, { error: { message: 'Proxy error: ' + e.message } });
      }
    }

    return env.ASSETS.fetch(request);
  },
};
