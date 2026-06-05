export const config = { api: { bodyParser: true } };

const MODELS = {
  'gemini-2.5-flash':      { name: 'Gemini 2.5 Flash',        provider: 'google',   limit: 250  },
  'gemini-2.5-flash-lite': { name: 'Gemini 2.5 Flash-Lite',   provider: 'google',   limit: 1000 },
  'meta-llama/llama-4-scout-17b-16e-instruct': { name: 'Groq — Llama 4 Scout', provider: 'groq', limit: 1000 },
  'llama-4-maverick':      { name: 'Groq — Llama 4 Maverick', provider: 'groq',     limit: 1000 },
  'mistral-small-latest':  { name: 'Mistral Small',           provider: 'mistral',  limit: 500  },
  'llama-3.3-70b':          { name: 'Cerebras — Llama 3.3 70B',provider: 'cerebras', limit: 9999 }
};

async function redisCommand(url, token, command) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command)
  });
  if (!res.ok) throw new Error(`Redis error: ${res.status}`);
  return res.json();
}

function todayKey(model) {
  const d    = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  return `treino:${model}:${date}`;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin',  '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')   return res.status(405).json({ error: 'Método não permitido' });

  try {
    const body       = req.body;
    const secret     = process.env.UPLOAD_SECRET;
    if (!secret || body.secret !== secret) return res.status(401).json({ error: 'Não autorizado.' });

    const redisUrl   = process.env.UPSTASH_REDIS_REST_URL;
    const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

    if (!redisUrl || !redisToken) {
      return res.status(200).json({
        counters: Object.fromEntries(Object.keys(MODELS).map(k => [k, 0])),
        models: MODELS,
        redisAvailable: false
      });
    }

    const { action, model } = body;

    // ── Histórico de análises IA ─────────────────────────────
    const HISTORY_KEY = 'treino:ai_analysis_history';

    if (action === 'save_history' && body.entry) {
      const existing = await redisCommand(redisUrl, redisToken, ['GET', HISTORY_KEY])
        .then(r => JSON.parse(r.result || '[]')).catch(() => []);
      existing.push(body.entry);
      // Guardar últimas 30 análises
      const trimmed = existing.slice(-30);
      await redisCommand(redisUrl, redisToken, ['SET', HISTORY_KEY, JSON.stringify(trimmed)]);
      return res.status(200).json({ ok: true });
    }

    if (action === 'get_history') {
      const history = await redisCommand(redisUrl, redisToken, ['GET', HISTORY_KEY])
        .then(r => JSON.parse(r.result || '[]')).catch(() => []);
      return res.status(200).json({ history: history.reverse() }); // mais recentes primeiro
    }

    if (action === 'increment' && model && MODELS[model]) {
      const key = todayKey(model);
      await redisCommand(redisUrl, redisToken, ['INCR', key]);
      await redisCommand(redisUrl, redisToken, ['EXPIRE', key, 86400]);
    }

    const keys   = Object.keys(MODELS);
    const values = await Promise.all(
      keys.map(k => redisCommand(redisUrl, redisToken, ['GET', todayKey(k)])
        .then(r => r.result || 0).catch(() => 0))
    );

    const counters = Object.fromEntries(keys.map((k, i) => [k, parseInt(values[i]) || 0]));

    return res.status(200).json({ counters, models: MODELS, redisAvailable: true });

  } catch (err) {
    console.error('ai-counter:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
