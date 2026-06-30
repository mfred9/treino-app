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

const keyResumoMensal = (yyyymm) => `resumo_mensal:${yyyymm}`;
const KEY_INDEX = 'resumos_mensais_index';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const redisUrl   = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!redisUrl || !redisToken) return res.status(200).json({ redisAvailable: false, resumos: [] });

  // ── GET — listar resumos mensais guardados ──────────────────────────────────
  if (req.method === 'GET') {
    try {
      const ids = await redisCommand(redisUrl, redisToken, ['SMEMBERS', KEY_INDEX]);
      if (!ids || ids.length === 0) return res.status(200).json({ resumos: [] });
      const resumos = [];
      for (const id of ids) {
        const raw = await redisCommand(redisUrl, redisToken, ['GET', keyResumoMensal(id)]);
        if (raw) resumos.push(typeof raw === 'string' ? JSON.parse(raw) : raw);
      }
      resumos.sort((a, b) => (b.mes || '').localeCompare(a.mes || ''));
      return res.status(200).json({ resumos });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // ── POST — gerar (via IA) e guardar resumo mensal, ou só gerar texto ────────
  if (req.method === 'POST') {
    const { mes, prompt, model, provider, salvar } = req.body || {};
    if (!prompt) return res.status(400).json({ error: 'prompt obrigatório.' });

    const prov = provider || 'google';
    const providerKey = { google: process.env.GOOGLE_API_KEY, groq: process.env.GROQ_API_KEY, cerebras: process.env.CEREBRAS_API_KEY }[prov];
    if (!providerKey) return res.status(500).json({ error: 'API Key não configurada.' });

    try {
      let texto = '';
      const mdl = model || 'gemini-2.5-flash';
      if (prov === 'google') {
        const gRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${mdl}:generateContent?key=${providerKey}`,
          { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.8, maxOutputTokens: 768 } }) }
        );
        const gData = await gRes.json();
        texto = gData.candidates?.[0]?.content?.parts?.[0]?.text || '';
      } else {
        const endpoints = { groq: 'https://api.groq.com/openai/v1/chat/completions', cerebras: 'https://api.cerebras.ai/v1/chat/completions' };
        const body = { model: mdl, messages: [{ role: 'user', content: prompt }], temperature: 0.8 };
        if (prov === 'groq') body.max_completion_tokens = 512; else body.max_tokens = 512;
        const oRes = await fetch(endpoints[prov], { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${providerKey}` }, body: JSON.stringify(body) });
        const oData = await oRes.json();
        texto = oData.choices?.[0]?.message?.content || '';
      }
      texto = texto.trim();

      if (salvar && mes) {
        const resumo = { mes, texto, geradoEm: new Date().toISOString() };
        await redisCommand(redisUrl, redisToken, ['SET', keyResumoMensal(mes), JSON.stringify(resumo)]);
        await redisCommand(redisUrl, redisToken, ['SADD', KEY_INDEX, mes]);
        return res.status(200).json({ texto, guardado: true });
      }

      return res.status(200).json({ texto });
    } catch (err) {
      return res.status(500).json({ error: 'Erro na IA: ' + err.message });
    }
  }

  return res.status(405).json({ error: 'Método não permitido' });
}
