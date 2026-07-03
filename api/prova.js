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

const KEY_PROVA = 'prova_activa';
const KEY_PLANO = 'plano_prova';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const redisUrl   = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!redisUrl || !redisToken) return res.status(200).json({ redisAvailable: false });

  // ── GET — carregar prova e plano ────────────────────────────────────────────
  if (req.method === 'GET') {
    try {
      const provaRaw = await redisCommand(redisUrl, redisToken, ['GET', KEY_PROVA]);
      const planoRaw = await redisCommand(redisUrl, redisToken, ['GET', KEY_PLANO]);
      const prova = provaRaw ? (typeof provaRaw === 'string' ? JSON.parse(provaRaw) : provaRaw) : null;
      const plano = planoRaw ? (typeof planoRaw === 'string' ? JSON.parse(planoRaw) : planoRaw) : null;
      return res.status(200).json({ prova, plano });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // ── POST — guardar prova e/ou gerar plano via IA ────────────────────────────
  if (req.method === 'POST') {
    const { prova, gerarPlano, model, provider } = req.body || {};

    // Guardar prova
    if (prova) {
      try {
        await redisCommand(redisUrl, redisToken, ['SET', KEY_PROVA, JSON.stringify(prova)]);
      } catch (err) {
        return res.status(500).json({ error: err.message });
      }
    }

    // Gerar plano via IA
    if (gerarPlano && prova) {
      const prov = provider || 'google';
      const providerKey = { google: process.env.GOOGLE_API_KEY, groq: process.env.GROQ_API_KEY, cerebras: process.env.CEREBRAS_API_KEY }[prov];
      if (!providerKey) return res.status(500).json({ error: 'API Key não configurada.' });

      const hoje = new Date();
      const dataProva = new Date(prova.data + 'T00:00:00');
      const diasRestantes = Math.ceil((dataProva - hoje) / 86400000);
      const semanasRestantes = Math.ceil(diasRestantes / 7);

      // Calcular fases dinamicamente
      let fases = '';
      if (semanasRestantes <= 2) {
        fases = `Tapering (${semanasRestantes} semanas) — redução de volume, activação leve`;
      } else if (semanasRestantes <= 4) {
        fases = `Pico (${semanasRestantes - 1} sem) → Tapering (1 sem)`;
      } else if (semanasRestantes <= 8) {
        const build = Math.ceil(semanasRestantes / 2);
        const taper = semanasRestantes - build;
        fases = `Construção (${build} sem) → Pico/Tapering (${taper} sem)`;
      } else {
        const base  = Math.round(semanasRestantes * 0.4);
        const build = Math.round(semanasRestantes * 0.4);
        const taper = semanasRestantes - base - build;
        fases = `Base (${base} sem) → Construção (${build} sem) → Pico/Tapering (${taper} sem)`;
      }

      const dificuldadeLabel = { 1: 'Fácil', 2: 'Moderada', 3: 'Difícil', 4: 'Muito difícil', 5: 'Extrema' }[prova.dificuldade] || prova.dificuldade;
      const tipoLabel = prova.tipo === 'resistencia' ? 'Resistência (circuito em loop)' : 'XCO (cross-country olímpico)';

      const prompt = `És um treinador profissional de ciclismo XCO. Gera um plano de preparação detalhado para a prova abaixo.

PROVA: ${prova.nome}
Data: ${new Date(prova.data + 'T00:00:00').toLocaleDateString('pt-PT')} (${diasRestantes} dias / ${semanasRestantes} semanas)
Distância: ${prova.distancia}km
Desnível: ${prova.desnivel}m
Dificuldade: ${dificuldadeLabel}
Tipo: ${tipoLabel}

FASES SUGERIDAS: ${fases}

ATLETA: FTP ${prova.ftp || 240}W | CTL ${prova.ctl || 50} | TSB ${prova.tsb || 0}

Gera um plano SEMANA A SEMANA com:
- Fase em que está (Base/Construção/Pico/Tapering)
- Foco principal da semana
- Tipos de treino recomendados (ciclismo, corrida, ginásio, mobilidade)
- Volume estimado (TSS semanal alvo)
- Notas específicas para este tipo de prova

Escreve em português europeu. Tom directo, de treinador. Sem introduções longas.`;

      try {
        let texto = '';
        const mdl = model || 'gemini-2.5-flash';
        if (prov === 'google') {
          const gRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${mdl}:generateContent?key=${providerKey}`,
            { method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.7, maxOutputTokens: 2048 } }) }
          );
          const gData = await gRes.json();
          texto = gData.candidates?.[0]?.content?.parts?.[0]?.text || '';
        } else {
          const endpoints = { groq: 'https://api.groq.com/openai/v1/chat/completions', cerebras: 'https://api.cerebras.ai/v1/chat/completions' };
          const body = { model: mdl, messages: [{ role: 'user', content: prompt }], temperature: 0.7 };
          if (prov === 'groq') body.max_completion_tokens = 1500; else body.max_tokens = 1500;
          const oRes = await fetch(endpoints[prov], { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${providerKey}` }, body: JSON.stringify(body) });
          const oData = await oRes.json();
          texto = oData.choices?.[0]?.message?.content || '';
        }
        const plano = { texto: texto.trim(), geradoEm: new Date().toISOString(), diasRestantes, semanasRestantes, fases };
        await redisCommand(redisUrl, redisToken, ['SET', KEY_PLANO, JSON.stringify(plano)]);
        return res.status(200).json({ prova, plano });
      } catch (err) {
        return res.status(500).json({ error: 'Erro na IA: ' + err.message });
      }
    }

    return res.status(200).json({ ok: true });
  }

  // ── DELETE — apagar prova e plano ───────────────────────────────────────────
  if (req.method === 'DELETE') {
    try {
      await redisCommand(redisUrl, redisToken, ['DEL', KEY_PROVA]);
      await redisCommand(redisUrl, redisToken, ['DEL', KEY_PLANO]);
      return res.status(200).json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  return res.status(405).json({ error: 'Método não permitido' });
}
