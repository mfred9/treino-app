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

const keyReceita  = (id) => `receita:${id}`;
const KEY_INDEX   = 'receitas_index';
const keyResumoMensal = (yyyymm) => `resumo_mensal:${yyyymm}`;
const KEY_RESUMOS_INDEX = 'resumos_mensais_index';
const KEY_PROVA       = 'prova_activa';
const KEY_PLANO_PROVA = 'plano_prova';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const redisUrl   = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!redisUrl || !redisToken) return res.status(200).json({ redisAvailable: false, receitas: [] });

  const { recurso } = req.query || {};

  // ── GET — carregar prova e plano ───────────────────────────────────────────
  if (req.method === 'GET' && recurso === 'prova') {
    try {
      const provaRaw = await redisCommand(redisUrl, redisToken, ['GET', KEY_PROVA]);
      const planoRaw = await redisCommand(redisUrl, redisToken, ['GET', KEY_PLANO_PROVA]);
      const prova = provaRaw ? (typeof provaRaw === 'string' ? JSON.parse(provaRaw) : provaRaw) : null;
      const plano = planoRaw ? (typeof planoRaw === 'string' ? JSON.parse(planoRaw) : planoRaw) : null;
      return res.status(200).json({ prova, plano });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // ── GET — listar resumos mensais guardados ──────────────────────────────────
  if (req.method === 'GET' && recurso === 'resumos') {
    try {
      const ids = await redisCommand(redisUrl, redisToken, ['SMEMBERS', KEY_RESUMOS_INDEX]);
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

  // ── GET — listar todas as receitas ──────────────────────────────────────────
  if (req.method === 'GET') {
    try {
      const ids = await redisCommand(redisUrl, redisToken, ['SMEMBERS', KEY_INDEX]);
      if (!ids || ids.length === 0) return res.status(200).json({ receitas: [] });
      const receitas = [];
      for (const id of ids) {
        const raw = await redisCommand(redisUrl, redisToken, ['GET', keyReceita(id)]);
        if (raw) receitas.push(typeof raw === 'string' ? JSON.parse(raw) : raw);
      }
      receitas.sort((a, b) => (b.criadoEm || '').localeCompare(a.criadoEm || ''));
      return res.status(200).json({ receitas });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // ── POST — criar/actualizar receita ou sugerir via IA ──────────────────────
  if (req.method === 'POST') {
    const { id, titulo, ingredientes, modoPreparacao, categoria, modo, ftp, tss, tipo, duracao, model, provider, prompt, mes, salvar } = req.body || {};

    // Modo prova — guardar prova e/ou gerar plano via IA
    if (modo === 'prova') {
      const { prova, gerarPlano } = req.body || {};
      if (prova) {
        try { await redisCommand(redisUrl, redisToken, ['SET', KEY_PROVA, JSON.stringify(prova)]); }
        catch (err) { return res.status(500).json({ error: err.message }); }
      }
      if (gerarPlano && prova) {
        const prov = provider || 'google';
        const providerKey = { google: process.env.GOOGLE_API_KEY, groq: process.env.GROQ_API_KEY, cerebras: process.env.CEREBRAS_API_KEY }[prov];
        if (!providerKey) return res.status(500).json({ error: 'API Key não configurada.' });
        const hoje = new Date();
        const dataProva = new Date(prova.data + 'T00:00:00');
        const diasRestantes = Math.ceil((dataProva - hoje) / 86400000);
        const semanasRestantes = Math.ceil(diasRestantes / 7);
        let fases = '';
        if (semanasRestantes <= 2) fases = `Tapering (${semanasRestantes} semanas)`;
        else if (semanasRestantes <= 4) fases = `Pico (${semanasRestantes - 1} sem) → Tapering (1 sem)`;
        else if (semanasRestantes <= 8) { const b = Math.ceil(semanasRestantes/2); fases = `Construção (${b} sem) → Pico/Tapering (${semanasRestantes-b} sem)`; }
        else { const base = Math.round(semanasRestantes*0.4); const build = Math.round(semanasRestantes*0.4); fases = `Base (${base} sem) → Construção (${build} sem) → Pico/Tapering (${semanasRestantes-base-build} sem)`; }
        const dificuldadeLabel = { 1:'Fácil',2:'Moderada',3:'Difícil',4:'Muito difícil',5:'Extrema' }[prova.dificuldade] || prova.dificuldade;
        const tipoLabel = prova.tipo === 'resistencia' ? 'Resistência (circuito em loop)' : 'XCO (cross-country olímpico)';
        const promptProva = `És um treinador profissional de ciclismo XCO. Gera um plano de preparação detalhado para a prova abaixo.\n\nPROVA: ${prova.nome}\nData: ${new Date(prova.data+'T00:00:00').toLocaleDateString('pt-PT')} (${diasRestantes} dias / ${semanasRestantes} semanas)\nDistância: ${prova.distancia}km\nDesnível: ${prova.desnivel}m\nDificuldade: ${dificuldadeLabel}\nTipo: ${tipoLabel}\nFASES: ${fases}\nATLETA: FTP ${prova.ftp||240}W | CTL ${prova.ctl||50} | TSB ${prova.tsb||0}\n\nGera um plano SEMANA A SEMANA com: fase, foco principal, tipos de treino (ciclismo, corrida, ginásio, mobilidade), TSS semanal alvo, notas específicas.\nPortuguês europeu. Tom directo, de treinador. Sem introduções longas.`;
        try {
          let texto = '';
          const mdl = model || 'gemini-2.5-flash';
          if (prov === 'google') {
            const gRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${mdl}:generateContent?key=${providerKey}`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({contents:[{parts:[{text:promptProva}]}],generationConfig:{temperature:0.7,maxOutputTokens:2048}}) });
            const gData = await gRes.json();
            texto = gData.candidates?.[0]?.content?.parts?.[0]?.text || '';
          } else {
            const endpoints = { groq:'https://api.groq.com/openai/v1/chat/completions', cerebras:'https://api.cerebras.ai/v1/chat/completions' };
            const body2 = { model: mdl, messages:[{role:'user',content:promptProva}], temperature:0.7 };
            if (prov==='groq') body2.max_completion_tokens=1500; else body2.max_tokens=1500;
            const oRes = await fetch(endpoints[prov], {method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${providerKey}`},body:JSON.stringify(body2)});
            const oData = await oRes.json();
            texto = oData.choices?.[0]?.message?.content || '';
          }
          const plano = { texto: texto.trim(), geradoEm: new Date().toISOString(), diasRestantes, semanasRestantes, fases };
          await redisCommand(redisUrl, redisToken, ['SET', KEY_PLANO_PROVA, JSON.stringify(plano)]);
          return res.status(200).json({ prova, plano });
        } catch (err) { return res.status(500).json({ error: 'Erro na IA: ' + err.message }); }
      }
      return res.status(200).json({ ok: true });
    }

    // Modo resumo_mensal — gerar texto livre via IA e opcionalmente guardar
    if (modo === 'resumo_mensal') {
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
          await redisCommand(redisUrl, redisToken, ['SADD', KEY_RESUMOS_INDEX, mes]);
          return res.status(200).json({ texto, guardado: true });
        }
        return res.status(200).json({ texto });
      } catch (err) {
        return res.status(500).json({ error: 'Erro na IA: ' + err.message });
      }
    }

    // Modo resumo — gerar texto livre via IA (sem forçar JSON)
    if (modo === 'resumo') {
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
              body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.8, maxOutputTokens: 512 } }) }
          );
          const gData = await gRes.json();
          texto = gData.candidates?.[0]?.content?.parts?.[0]?.text || '';
        } else {
          const endpoints = { groq: 'https://api.groq.com/openai/v1/chat/completions', cerebras: 'https://api.cerebras.ai/v1/chat/completions' };
          const body = { model: mdl, messages: [{ role: 'user', content: prompt }], temperature: 0.8, max_tokens: 256 };
          if (prov === 'groq') { delete body.max_tokens; body.max_completion_tokens = 256; }
          const oRes = await fetch(endpoints[prov], { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${providerKey}` }, body: JSON.stringify(body) });
          const oData = await oRes.json();
          texto = oData.choices?.[0]?.message?.content || '';
        }
        return res.status(200).json({ texto: texto.trim() });
      } catch (err) {
        return res.status(500).json({ error: 'Erro na IA: ' + err.message });
      }
    }

    // Modo story-photo — gerar imagem de fundo fotorrealista + legenda (Gemini image, num único pedido)
    if (modo === 'story-photo') {
      const { contextoImagem, promptLegenda } = req.body || {};
      const apiKey = process.env.GOOGLE_API_KEY;
      if (!apiKey) return res.status(500).json({ error: 'GOOGLE_API_KEY não configurada.' });
      if (!contextoImagem) return res.status(400).json({ error: 'contextoImagem obrigatório.' });

      const promptFinal = `${contextoImagem}

Depois de gerares a imagem, escreve também uma legenda curta como texto normal (fora da imagem): ${promptLegenda || 'uma frase motivadora de 1-2 linhas sobre o treino, em português europeu, sem aspas nem hashtags.'}`;

      try {
        const gRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: promptFinal }] }],
              generationConfig: {
                responseModalities: ['TEXT', 'IMAGE'],
                imageConfig: { aspectRatio: '9:16' }
              }
            })
          }
        );
        const gData = await gRes.json();
        if (!gRes.ok) throw new Error(gData.error?.message || `Erro Gemini image (status ${gRes.status})`);

        const parts = gData.candidates?.[0]?.content?.parts || [];
        let imagemBase64 = null, mimeType = 'image/png', legenda = '';
        for (const p of parts) {
          if (p.inlineData?.data) { imagemBase64 = p.inlineData.data; mimeType = p.inlineData.mimeType || mimeType; }
          if (p.text) legenda += p.text;
        }
        if (!imagemBase64) throw new Error('Resposta sem imagem.');
        return res.status(200).json({ imagemBase64, mimeType, legenda: legenda.trim() });
      } catch (err) {
        console.error('[story-photo] erro:', err.message);
        return res.status(500).json({ error: 'Erro na geração de imagem: ' + err.message });
      }
    }

    // Modo sugerir — chamar IA e devolver receita sem guardar
    if (modo === 'sugerir') {      const catSugerida = tss > 80 ? 'pós-treino' : tss > 40 ? 'pré-treino' : 'refeição normal';
      const prompt = `És um nutricionista especializado em ciclismo de alta performance. Sugere uma receita para um atleta de XCO MTB com FTP ${ftp||240}W.\n\nContexto do treino mais recente: ${tipo||'Treino'}, ${duracao||60}min, TSS ${tss||0}.\nCategoria a sugerir: ${catSugerida}.\n\nResponde APENAS JSON sem markdown:\n{\n  "titulo": "Nome apelativo da receita",\n  "categoria": "${catSugerida}",\n  "ingredientes": "- ingrediente 1\\n- ingrediente 2",\n  "modoPreparacao": "1. Passo um\\n2. Passo dois"\n}`;

      const providerKey = { google: process.env.GOOGLE_API_KEY, groq: process.env.GROQ_API_KEY, cerebras: process.env.CEREBRAS_API_KEY }[provider || 'google'];
      if (!providerKey) return res.status(500).json({ error: 'API Key não configurada.' });

      try {
        const { callAI } = await import('./workout-engine-v2.js');
        const parsed = await callAI(prompt, { model: model || 'gemini-2.5-flash', provider: provider || 'google', apiKey: providerKey });
        return res.status(200).json({ receita: parsed });
      } catch (err) {
        return res.status(500).json({ error: 'Erro na IA: ' + err.message });
      }
    }
    if (!titulo) return res.status(400).json({ error: 'Título obrigatório.' });
    const receitaId = id || `r_${Date.now()}`;
    const receita = {
      id: receitaId,
      titulo,
      ingredientes:    ingredientes    || '',
      modoPreparacao:  modoPreparacao  || '',
      categoria:       categoria       || 'refeição normal',
      criadoEm:        id ? undefined : new Date().toISOString(),
      atualizadoEm:    new Date().toISOString()
    };
    // Preservar criadoEm se for actualização
    if (id) {
      const raw = await redisCommand(redisUrl, redisToken, ['GET', keyReceita(id)]);
      if (raw) {
        const prev = typeof raw === 'string' ? JSON.parse(raw) : raw;
        receita.criadoEm = prev.criadoEm;
      }
    }
    try {
      await redisCommand(redisUrl, redisToken, ['SET', keyReceita(receitaId), JSON.stringify(receita)]);
      await redisCommand(redisUrl, redisToken, ['SADD', KEY_INDEX, receitaId]);
      return res.status(200).json({ ok: true, receita });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // ── DELETE — apagar receita ──────────────────────────────────────────────────
  if (req.method === 'DELETE') {
    const { id } = req.body || {};
    if (!id) return res.status(400).json({ error: 'id obrigatório.' });
    try {
      await redisCommand(redisUrl, redisToken, ['DEL', keyReceita(id)]);
      await redisCommand(redisUrl, redisToken, ['SREM', KEY_INDEX, id]);
      return res.status(200).json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // ── DELETE prova ─────────────────────────────────────────────────────────────
  if (req.method === 'DELETE' && recurso === 'prova') {
    try {
      await redisCommand(redisUrl, redisToken, ['DEL', KEY_PROVA]);
      await redisCommand(redisUrl, redisToken, ['DEL', KEY_PLANO_PROVA]);
      return res.status(200).json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  return res.status(405).json({ error: 'Método não permitido' });
}
