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

const KEY_PREFS = 'corrida_prefs';
const KEY_PLANO = 'corrida_plano';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const redisUrl   = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!redisUrl || !redisToken) return res.status(200).json({ redisAvailable: false });

  // ── GET — carregar prefs e plano ────────────────────────────────────────────
  if (req.method === 'GET') {
    try {
      const prefsRaw = await redisCommand(redisUrl, redisToken, ['GET', KEY_PREFS]);
      const planoRaw = await redisCommand(redisUrl, redisToken, ['GET', KEY_PLANO]);
      const prefs = prefsRaw ? (typeof prefsRaw === 'string' ? JSON.parse(prefsRaw) : prefsRaw) : null;
      const plano = planoRaw ? (typeof planoRaw === 'string' ? JSON.parse(planoRaw) : planoRaw) : null;
      return res.status(200).json({ prefs, plano });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // ── POST — guardar prefs e/ou gerar plano ───────────────────────────────────
  if (req.method === 'POST') {
    const { prefs, gerarPlano, tssSemanaCiclismo, recentRuns, model, provider } = req.body || {};

    if (prefs) {
      try { await redisCommand(redisUrl, redisToken, ['SET', KEY_PREFS, JSON.stringify(prefs)]); }
      catch (err) { return res.status(500).json({ error: err.message }); }
    }

    if (gerarPlano && prefs) {
      const prov = provider || 'google';
      const providerKey = { google: process.env.GOOGLE_API_KEY, groq: process.env.GROQ_API_KEY, cerebras: process.env.CEREBRAS_API_KEY }[prov];
      if (!providerKey) return res.status(500).json({ error: 'API Key não configurada.' });

      const tss = tssSemanaCiclismo || 0;
      const alertaCarga = tss > 250;
      const diasNomes = ['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'];
      const diasDisponiveis = (prefs.dias || []).map(d => diasNomes[d]).join(', ');
      const tipoLabel = prefs.tipo === 'trail' ? 'Trail' : 'Estrada';

      const recentRunsText = (recentRuns || []).slice(0, 5).map(r => {
        const km = (r.distance / 1000).toFixed(1);
        const mins = Math.round(r.moving_time / 60);
        return `- ${new Date(r.start_date_local).toLocaleDateString('pt-PT')}: ${km}km em ${mins}min`;
      }).join('\n') || '- Sem corridas recentes';

      const prompt = `És um treinador de corrida experiente. Gera um plano semanal de corrida estruturado por dia.

ATLETA:
- Distância alvo: ${prefs.distancia}km
- Ritmo actual: ${prefs.ritmo || 'não definido'} min/km
- Tipo: ${tipoLabel}
- Dias disponíveis: ${diasDisponiveis}
- TSS de ciclismo esta semana: ${tss}${alertaCarga ? ' ⚠️ CARGA ELEVADA — reduz volume de corrida' : ''}

CORRIDAS RECENTES:
${recentRunsText}

${alertaCarga ? 'ATENÇÃO: O atleta tem carga de ciclismo elevada esta semana. Ajusta o plano de corrida com volume reduzido e ritmos mais lentos para evitar sobrecarga.' : ''}

Gera o plano APENAS para os dias disponíveis (${diasDisponiveis}). Para cada dia, define:
- Tipo de treino (fácil/intervalo/longo/recuperação)
- Distância em km
- Ritmo alvo em min/km
- Nota curta de orientação

Responde APENAS em JSON:
{
  "alertaCarga": ${alertaCarga},
  "diasTreino": [
    {
      "dia": "Segunda",
      "tipo": "Fácil",
      "distancia": 5,
      "ritmo": "6:00",
      "nota": "Corrida leve para activação"
    }
  ]
}`;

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
        const clean = texto.replace(/```json|```/gi, '').trim();
        const primeiraChave = clean.indexOf('{');
        const ultimaChave   = clean.lastIndexOf('}');
        let jsonStr = (primeiraChave !== -1 && ultimaChave !== -1 && ultimaChave > primeiraChave)
          ? clean.slice(primeiraChave, ultimaChave + 1)
          : clean;
        try { JSON.parse(jsonStr); } catch(e) {
          jsonStr = jsonStr.replace(/,\s*$/, '');
          if (!jsonStr.endsWith('}') && !jsonStr.endsWith(']')) jsonStr += '"nota": ""}';
          const opens = (jsonStr.match(/\{/g)||[]).length - (jsonStr.match(/\}/g)||[]).length;
          const openArr = (jsonStr.match(/\[/g)||[]).length - (jsonStr.match(/\]/g)||[]).length;
          for (let i = 0; i < openArr; i++) jsonStr += ']';
          for (let i = 0; i < opens; i++) jsonStr += '}';
        }
        const plano = { ...JSON.parse(jsonStr), geradoEm: new Date().toISOString() };
        await redisCommand(redisUrl, redisToken, ['SET', KEY_PLANO, JSON.stringify(plano)]);
        return res.status(200).json({ plano });
      } catch (err) {
        return res.status(500).json({ error: 'Erro na IA: ' + err.message });
      }
    }

    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ error: 'Método não permitido' });
}
