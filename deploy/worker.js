// Chat proxy: forwards /api/chat and /api/models to an OpenAI-compatible upstream
// using a server-side secret, so visitors never send their own key.
// NVIDIA: set NVIDIA_API_KEY (nvapi-...) — base defaults to https://integrate.api.nvidia.com/v1.
// Generic: set LLM_BASE_URL and LLM_API_KEY. Optional LLM_MODEL pins the model.
function upstream(env) {
  const base = (env.LLM_BASE_URL || (env.NVIDIA_API_KEY ? 'https://integrate.api.nvidia.com/v1' : 'https://api.openai.com/v1')).replace(/\/+$/, '');
  const key = env.LLM_API_KEY || env.NVIDIA_API_KEY || env.FREELLMAPI_KEY || env.OPENAI_API_KEY || '';
  return { base, key, model: env.LLM_MODEL || '' };
}

function withCors(request, res) {
  const headers = new Headers(res.headers);
  headers.set('Access-Control-Allow-Origin', request.headers.get('Origin') || '*');
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  headers.set('Access-Control-Expose-Headers', 'Content-Type');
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
    const isChat = url.pathname === '/api/chat';
    const isModels = url.pathname === '/api/models';

    if ((isChat || isModels) && request.method === 'OPTIONS') {
      return withCors(request, new Response(null, { status: 204 }));
    }

    if (isChat && request.method === 'POST') {
      if (!key) return notConfigured(request);
      try {
        const body = await request.json();
        if (model) body.model = model;
        const res = await fetch(base + '/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + key,
          },
          body: JSON.stringify(body),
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
