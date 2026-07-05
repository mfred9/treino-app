export const config = { api: { bodyParser: true } };

async function redisCommand(url, token, command) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command)
  });
  const data = await res.json();
  return data.result;
}

// ── AI Counter ────────────────────────────────────────────────────────────────
const MODELS = {
  'gemini-2.5-flash':      { name: 'Gemini 2.5 Flash',        provider: 'google',   limit: 250,  rpm: 10 },
  'gemini-2.5-flash-lite': { name: 'Gemini 2.5 Flash-Lite',   provider: 'google',   limit: 1000, rpm: 15 },
  'meta-llama/llama-4-scout-17b-16e-instruct': { name: 'Groq — Llama 4 Scout', provider: 'groq', limit: 1000, rpm: 30 },
  'openai/gpt-oss-120b':   { name: 'Groq — GPT-OSS 120B',     provider: 'groq',     limit: 1000, rpm: 30 },
  'mistral-small-latest':  { name: 'Mistral Small',           provider: 'mistral',  limit: null, rpm: null },
  'gpt-oss-120b':          { name: 'Cerebras — GPT-OSS 120B',  provider: 'cerebras', limit: 9999, rpm: 30 }
};

function todayKey(model) {
  const d = new Date();
  return `treino:${model}:${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function minuteKey(model) {
  return `treino:rpm:${model}:${Math.floor(Date.now() / 60000)}`;
}

// ── HR Correction ─────────────────────────────────────────────────────────────
const keyHrCorrection = (activityId) => `hr_correction:${activityId}`;
const TTL_30_DIAS = 60 * 60 * 24 * 30;

// ── Handler ───────────────────────────────────────────────────────────────────
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const { recurso } = req.query || {};
  const redisUrl    = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken  = process.env.UPSTASH_REDIS_REST_TOKEN;

  // ══ HR CORRECTION ══════════════════════════════════════════════════════════
  if (recurso === 'hr') {
    if (!redisUrl || !redisToken) return res.status(200).json({ redisAvailable: false, corrections: {} });

    if (req.method === 'GET') {
      try {
        const keys = await redisCommand(redisUrl, redisToken, ['KEYS', 'hr_correction:*']);
        if (!keys || keys.length === 0) return res.status(200).json({ corrections: {} });
        const corrections = {};
        for (const key of keys) {
          const raw = await redisCommand(redisUrl, redisToken, ['GET', key]);
          if (raw) {
            const activityId = key.replace('hr_correction:', '');
            corrections[activityId] = typeof raw === 'string' ? JSON.parse(raw) : raw;
          }
        }
        return res.status(200).json({ corrections });
      } catch (err) { return res.status(500).json({ error: err.message }); }
    }

    if (req.method === 'POST') {
      const { activityId, avgHr, maxHr } = req.body || {};
      if (!activityId) return res.status(400).json({ error: 'activityId obrigatório.' });
      const correction = { activityId, avgHr: avgHr ? parseInt(avgHr) : null, maxHr: maxHr ? parseInt(maxHr) : null, savedAt: new Date().toISOString() };
      try {
        await redisCommand(redisUrl, redisToken, ['SET', keyHrCorrection(activityId), JSON.stringify(correction), 'EX', TTL_30_DIAS]);
        return res.status(200).json({ ok: true, correction });
      } catch (err) { return res.status(500).json({ error: err.message }); }
    }

    if (req.method === 'DELETE') {
      const { activityId } = req.body || {};
      if (!activityId) return res.status(400).json({ error: 'activityId obrigatório.' });
      try {
        await redisCommand(redisUrl, redisToken, ['DEL', keyHrCorrection(activityId)]);
        return res.status(200).json({ ok: true });
      } catch (err) { return res.status(500).json({ error: err.message }); }
    }
  }

  // ══ AI COUNTER ═════════════════════════════════════════════════════════════
  if (!redisUrl || !redisToken) {
    return res.status(200).json({ counters: Object.fromEntries(Object.keys(MODELS).map(k=>[k,0])), rpmCounters: Object.fromEntries(Object.keys(MODELS).map(k=>[k,0])), models: MODELS, redisAvailable: false });
  }

  const HISTORY_KEY = 'treino:ai_analysis_history';
  const body   = req.body || {};
  const secret = process.env.UPLOAD_SECRET;
  if (!secret || body.secret !== secret) return res.status(401).json({ error: 'Não autorizado.' });

  const { action, model } = body;

  if (action === 'save_history' && body.entry) {
    const existing = await redisCommand(redisUrl, redisToken, ['GET', HISTORY_KEY])
      .then(r => JSON.parse(r || '[]')).catch(() => []);
    existing.push(body.entry);
    await redisCommand(redisUrl, redisToken, ['SET', HISTORY_KEY, JSON.stringify(existing.slice(-30))]);
    return res.status(200).json({ ok: true });
  }

  if (action === 'get_history') {
    const history = await redisCommand(redisUrl, redisToken, ['GET', HISTORY_KEY])
      .then(r => JSON.parse(r || '[]')).catch(() => []);
    return res.status(200).json({ history: history.reverse() });
  }

  if (action === 'increment' && model && MODELS[model]) {
    const key = todayKey(model);
    await redisCommand(redisUrl, redisToken, ['INCR', key]);
    await redisCommand(redisUrl, redisToken, ['EXPIRE', key, 86400]);
    const mKey = minuteKey(model);
    await redisCommand(redisUrl, redisToken, ['INCR', mKey]);
    await redisCommand(redisUrl, redisToken, ['EXPIRE', mKey, 65]);
  }

  const keys      = Object.keys(MODELS);
  const values    = await Promise.all(keys.map(k => redisCommand(redisUrl, redisToken, ['GET', todayKey(k)]).then(r => r || 0).catch(() => 0)));
  const rpmValues = await Promise.all(keys.map(k => redisCommand(redisUrl, redisToken, ['GET', minuteKey(k)]).then(r => r || 0).catch(() => 0)));

  return res.status(200).json({
    counters:    Object.fromEntries(keys.map((k,i) => [k, parseInt(values[i])||0])),
    rpmCounters: Object.fromEntries(keys.map((k,i) => [k, parseInt(rpmValues[i])||0])),
    models: MODELS,
    redisAvailable: true
  });
}
