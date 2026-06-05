// Contador de pedidos via Upstash Redis
// Guarda pedidos por API por dia — reset automático à meia-noite

const MODELS = {
  'gemini-2.5-flash':      { name: 'Gemini 2.5 Flash',       provider: 'google',   limit: 250  },
  'gemini-2.5-flash-lite': { name: 'Gemini 2.5 Flash-Lite',  provider: 'google',   limit: 1000 },
  'llama-4-scout':         { name: 'Groq — Llama 4 Scout',   provider: 'groq',     limit: 1000 },
  'openai/gpt-oss-120b':   { name: 'Groq — GPT-OSS 120B',    provider: 'groq',     limit: 1000 },
  'mistral-small-latest':  { name: 'Mistral Small',          provider: 'mistral',  limit: 500  },
  'llama-3.3-70b':          { name: 'Cerebras — Llama 3.3 70B',provider:'cerebras', limit: 9999 }
};

async function redisCommand(url, token, command) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(command)
  });
  if (!res.ok) throw new Error(`Redis error: ${res.status}`);
  return res.json();
}

function todayKey(model) {
  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  return `treino:${model}:${date}`;
}

exports.handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin':  '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };

  try {
    const body   = JSON.parse(event.body);
    const secret = process.env.UPLOAD_SECRET;
    if (!secret || body.secret !== secret)
      return { statusCode: 401, headers, body: JSON.stringify({ error: 'Não autorizado.' }) };

    const redisUrl   = process.env.UPSTASH_REDIS_REST_URL;
    const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

    if (!redisUrl || !redisToken) {
      // Sem Redis — devolver zeros
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          counters: Object.fromEntries(Object.keys(MODELS).map(k => [k, 0])),
          models: MODELS,
          redisAvailable: false
        })
      };
    }

    const { action, model } = body;

    // ── Histórico de análises IA ─────────────────────────────
    const HISTORY_KEY = 'treino:ai_analysis_history';

    if (action === 'save_history' && body.entry) {
      const existing = await redisCommand(redisUrl, redisToken, ['GET', HISTORY_KEY])
        .then(r => JSON.parse(r.result || '[]')).catch(() => []);
      existing.push(body.entry);
      const trimmed = existing.slice(-30);
      await redisCommand(redisUrl, redisToken, ['SET', HISTORY_KEY, JSON.stringify(trimmed)]);
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
    }

    if (action === 'get_history') {
      const history = await redisCommand(redisUrl, redisToken, ['GET', HISTORY_KEY])
        .then(r => JSON.parse(r.result || '[]')).catch(() => []);
      return { statusCode: 200, headers, body: JSON.stringify({ history: history.reverse() }) };
    }

    if (action === 'increment' && model && MODELS[model]) {
      const key = todayKey(model);
      // INCR + expirar ao fim do dia (86400s)
      await redisCommand(redisUrl, redisToken, ['INCR', key]);
      await redisCommand(redisUrl, redisToken, ['EXPIRE', key, 86400]);
    }

    // Buscar todos os contadores do dia
    const keys    = Object.keys(MODELS);
    const values  = await Promise.all(
      keys.map(k => redisCommand(redisUrl, redisToken, ['GET', todayKey(k)])
        .then(r => r.result || 0)
        .catch(() => 0))
    );

    const counters = Object.fromEntries(keys.map((k, i) => [k, parseInt(values[i]) || 0]));

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ counters, models: MODELS, redisAvailable: true })
    };

  } catch (err) {
    console.error('ai-counter error:', err.message);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: err.message })
    };
  }
};
