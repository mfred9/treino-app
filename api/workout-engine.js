// ═══════════════════════════════════════════════════════════════════════════════
// WORKOUT ENGINE — ficheiro partilhado entre generate-recommendations e generate-plan7
// ═══════════════════════════════════════════════════════════════════════════════

function repairJSON(raw) {
  if (!raw || !raw.trim()) throw new Error('Resposta vazia da IA');
  let s = raw.replace(/```json/g, '').replace(/```/g, '').trim();

  // 1. Tentar parse directo
  try { return JSON.parse(s); } catch(_) {}

  // 2. Reparar chaves sem aspas: { key: "value" } → { "key": "value" }
  let repaired = s.replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)(\s*:)/g, '$1"$2"$3');
  try { return JSON.parse(repaired); } catch(_) {}

  // 3. JSON truncado — fechar estruturas abertas progressivamente
  let attempt = repaired;
  for (let cut = 0; cut <= 5; cut++) {
    let t = attempt;
    if (cut > 0) {
      const lines = t.split('\n');
      t = lines.slice(0, lines.length - cut).join('\n');
    }
    t = t.replace(/[,:\s]+$/, '');

    // Se termina numa string que parece ser uma CHAVE de propriedade incompleta
    // (i.e. número de aspas ímpar e a string não está seguida de ':'),
    // remover esse fragmento de chave + a abertura que o precede ('{' ou ',')
    const quotesBefore = (t.match(/(?<!\\)"/g) || []).length;
    if (quotesBefore % 2 !== 0) {
      // Remove a última string incompleta (chave sem valor) e o separador anterior
      t = t.replace(/[,{]\s*"[^"]*$/, m => m[0] === '{' ? '{' : '');
      t = t.replace(/,\s*$/, '');
    }

    // Caso B: termina numa string COMPLETA que é uma chave sem ':' depois
    // (ex: ..., "descanso") — remover essa chave + separador anterior
    const keyNoValue = t.match(/,\s*"[^"]*"$/);
    if (keyNoValue) {
      t = t.slice(0, t.length - keyNoValue[0].length);
    }

    // Fechar estruturas respeitando a ordem real de abertura (stack-based)
    const stack = [];
    let inString = false, escape = false;
    for (const ch of t) {
      if (escape) { escape = false; continue; }
      if (ch === '\\') { escape = true; continue; }
      if (ch === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (ch === '{' || ch === '[') stack.push(ch);
      else if (ch === '}') { if (stack[stack.length-1] === '{') stack.pop(); }
      else if (ch === ']') { if (stack[stack.length-1] === '[') stack.pop(); }
    }
    // Fechar do topo para a base
    for (let i = stack.length - 1; i >= 0; i--) {
      t += stack[i] === '{' ? '}' : ']';
    }
    try { return JSON.parse(t); } catch(_) {}
  }

  // 4. Tentar extrair JSON parcial válido do início
  const jsonMatch = s.match(/\{[\s\S]*/);
  if (jsonMatch) {
    let partial = jsonMatch[0];
    partial = partial.replace(/[,:\s]+$/, '');
    const quotes = (partial.match(/(?<!\\)"/g) || []).length;
    if (quotes % 2 !== 0) partial += '"';
    const opens  = (partial.match(/\{/g) || []).length;
    const closes = (partial.match(/\}/g) || []).length;
    const aOpens = (partial.match(/\[/g) || []).length;
    const aClose = (partial.match(/\]/g) || []).length;
    for (let i = 0; i < aOpens - aClose; i++) partial += ']';
    for (let i = 0; i < opens - closes;  i++) partial += '}';
    try { return JSON.parse(partial); } catch(_) {}
  }

  throw new Error(`JSON inválido da IA: ${s.slice(0, 100)}`);
}

// ─── Chamada IA — retry + fallback para todos os providers ────────────────────
export async function callAI(prompt, cfg, tentativa = 0, totalAttempts = 0) {
  const { model, provider, apiKey, maxTokens = 8192 } = cfg;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 55000);

  // Limite absoluto de tentativas — nunca mais de 3 chamadas reais à API no total
  if (totalAttempts >= 3) {
    clearTimeout(timer);
    throw new Error(`Limite de tentativas excedido (${totalAttempts}) — ${provider}/${model} indisponível`);
  }

  try {
    let res, raw;

    if (provider === 'google') {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.7, responseMimeType: 'application/json', maxOutputTokens: maxTokens }
          })
        }
      );

      // 429/503 no modelo principal (flash): 1 retry → depois fallback ÚNICO para Flash-Lite
      if ((res.status === 429 || res.status === 503) && tentativa < 1 && model !== 'gemini-2.5-flash-lite') {
        clearTimeout(timer);
        await new Promise(r => setTimeout(r, 2000));
        return callAI(prompt, cfg, tentativa + 1, totalAttempts + 1);
      }
      if ((res.status === 429 || res.status === 503) && model !== 'gemini-2.5-flash-lite') {
        const fallbackModel = 'gemini-2.5-flash-lite';
        console.log(`Gemini ${res.status} tentativa ${tentativa} — fallback: ${fallbackModel}`);
        clearTimeout(timer);
        return callAI(prompt, { ...cfg, model: fallbackModel }, 0, totalAttempts + 1);
      }
      // Se o PRÓPRIO Flash-Lite (fallback) também der 429/503 — não há mais para onde fugir, falhar já
      if ((res.status === 429 || res.status === 503) && model === 'gemini-2.5-flash-lite') {
        clearTimeout(timer);
        throw new Error(`Gemini ${res.status} (flash-lite também esgotado)`);
      }
      if (!res.ok) throw new Error(`Gemini ${res.status}`);

      const d = await res.json();
      raw = d.candidates?.[0]?.content?.parts?.[0]?.text || '';

    } else {
      // Groq, Mistral, Cerebras — mesma estrutura OpenAI
      const endpoints = {
        groq:     'https://api.groq.com/openai/v1/chat/completions',
        mistral:  'https://api.mistral.ai/v1/chat/completions',
        cerebras: 'https://api.cerebras.ai/v1/chat/completions'
      };
      const body = { model, messages: [{ role: 'user', content: prompt }], temperature: 0.7 };

      // Groq usa max_completion_tokens; outros usam max_tokens + response_format json
      if (provider === 'groq') {
        body.max_completion_tokens = maxTokens;
        // Groq tem limite de ~6000 tokens de input — truncar prompt se necessário
        if (prompt.length > 18000) {
          body.messages[0].content = prompt.slice(0, 18000) + '\n[prompt truncado para caber no limite]';
          console.log(`[callAI] Groq: prompt truncado de ${prompt.length} para 18000 chars`);
        }
      } else {
        body.max_tokens = maxTokens;
        body.response_format = { type: 'json_object' };
      }

      res = await fetch(endpoints[provider], {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        signal: controller.signal,
        body: JSON.stringify(body)
      });

      // Retry para providers não-Google — também respeita o limite absoluto
      if ((res.status === 429 || res.status === 503) && tentativa < 2) {
        clearTimeout(timer);
        await new Promise(r => setTimeout(r, 3000));
        return callAI(prompt, cfg, tentativa + 1, totalAttempts + 1);
      }
      if (!res.ok) throw new Error(`${provider} ${res.status}`);

      const d = await res.json();
      raw = d.choices?.[0]?.message?.content || '';
    }

    const clean = raw.replace(/```json/g, '').replace(/```/g, '').trim();
    return repairJSON(clean);

  } finally {
    clearTimeout(timer);
  }
}

// ─── Zonas de potência ────────────────────────────────────────────────────────
export const ZONES = {
  z1_recovery:  { min: 50,  max: 60  },
  z2_endurance: { min: 65,  max: 75  },
  z3_tempo:     { min: 76,  max: 87  },
  z4_sweetspot: { min: 88,  max: 94  },
  z5_threshold: { min: 95,  max: 105 },
  z6_overunder: { min: 90,  max: 110 },
  z7_vo2max:    { min: 108, max: 120 },
  z8_anaerobic: { min: 121, max: 150 },
  z9_sprint:    { min: 150, max: 300 }
};

export function randomBetween(min, max) {
  return Math.round(Math.random() * (max - min) + min);
}

export function getZonePower(zona) {
  const z = ZONES[zona];
  return z ? randomBetween(z.min, z.max) : 60;
}

// ─── Aquecimento padrão ───────────────────────────────────────────────────────
export function buildDefaultWarmupSteps(totalMin, tipo) {
  const isIntense = ['Threshold', 'Over-Under', 'VO2 Max', 'Anaerobic', 'Sprint'].includes(tipo);
  if (totalMin <= 5) return [{ duracao: totalMin, zona: 'z2_endurance' }];
  if (totalMin <= 7) return [
    { duracao: Math.floor(totalMin / 2), zona: 'z1_recovery' },
    { duracao: Math.ceil(totalMin / 2),  zona: 'z2_endurance' }
  ];
  const s1 = Math.round(totalMin * 0.35);
  const s2 = Math.round(totalMin * 0.35);
  const s3 = totalMin - s1 - s2;
  return isIntense
    ? [{ duracao: s1, zona: 'z1_recovery' }, { duracao: s2, zona: 'z2_endurance' }, { duracao: s3, zona: 'z3_tempo' }]
    : [{ duracao: s1, zona: 'z1_recovery' }, { duracao: s2, zona: 'z2_endurance' }, { duracao: s3, zona: 'z2_endurance' }];
}

// ─── Mapeamento de zonas alternativas devolvidas pela IA ─────────────────────
const ZONE_ALIASES = {
  // Nomes alternativos que a IA usa frequentemente
  'z1':            'z1_recovery',
  'z2':            'z2_endurance',
  'z3':            'z3_tempo',
  'z4':            'z4_sweetspot',
  'z4_threshold':  'z4_sweetspot',   // IA confunde z4 com threshold
  'z5':            'z5_threshold',
  'z5_sweetspot':  'z4_sweetspot',
  'z6':            'z6_overunder',
  'z7':            'z7_vo2max',
  'z8':            'z8_anaerobic',
  'z9':            'z9_sprint',
  'recovery':      'z1_recovery',
  'endurance':     'z2_endurance',
  'tempo':         'z3_tempo',
  'sweet_spot':    'z4_sweetspot',
  'sweetspot':     'z4_sweetspot',
  'threshold':     'z5_threshold',
  'over_under':    'z6_overunder',
  'overunder':     'z6_overunder',
  'over_under_pair': 'z6_overunder',
  'vo2max':        'z7_vo2max',
  'vo2_max':       'z7_vo2max',
  'anaerobic':     'z8_anaerobic',
  'sprint':        'z9_sprint',
  'zone1':         'z1_recovery',
  'zone2':         'z2_endurance',
  'zone3':         'z3_tempo',
  'zone4':         'z4_sweetspot',
  'zone5':         'z5_threshold',
  'zone6':         'z6_overunder',
  'zone7':         'z7_vo2max',
  'zone8':         'z8_anaerobic',
  'zone9':         'z9_sprint',
};

export function normalizeZona(zona) {
  if (!zona) return 'z2_endurance';
  if (ZONES[zona]) return zona;
  const lower = String(zona).toLowerCase().replace(/\s+/g,'_');
  return ZONE_ALIASES[lower] || ZONE_ALIASES[zona] || 'z2_endurance';
}

// ─── Normalizar estrutura completa devolvida pela IA ─────────────────────────
export function normalizeWorkout(w) {
  if (!w || typeof w !== 'object') return null;
  const n = { ...w };

  // Normalizar zonas no aquecimento
  if (Array.isArray(n.aquecimento)) {
    n.aquecimento = n.aquecimento.map(s => ({ ...s, zona: normalizeZona(s.zona) }));
  }
  // Normalizar zonas no arrefecimento
  if (Array.isArray(n.arrefecimento)) {
    n.arrefecimento = n.arrefecimento.map(s => ({ ...s, zona: normalizeZona(s.zona) }));
  }
  // Normalizar zonas nos blocos
  if (Array.isArray(n.blocos)) {
    n.blocos = n.blocos.map(b => ({ ...b, zona: normalizeZona(b.zona) }));
  }
  return n;
}

// ─── Validação ────────────────────────────────────────────────────────────────
export function validateWorkout(w) {
  if (!w || typeof w !== 'object') {
    console.log(`[validate] FALHOU: não é objecto`);
    return false;
  }
  if (typeof w.tipo !== 'string') {
    console.log(`[validate] FALHOU tipo: ${JSON.stringify(w.tipo)}`);
    return false;
  }
  if (typeof w.duracao_total !== 'number') {
    console.log(`[validate] FALHOU duracao_total (${w.tipo}): ${JSON.stringify(w.duracao_total)}`);
    return false;
  }
  if (typeof w.aquecimento !== 'number' && !Array.isArray(w.aquecimento)) {
    console.log(`[validate] FALHOU aquecimento (${w.tipo}): ${JSON.stringify(w.aquecimento)?.slice(0,100)}`);
    return false;
  }
  if (typeof w.arrefecimento !== 'number' && !Array.isArray(w.arrefecimento)) {
    console.log(`[validate] FALHOU arrefecimento (${w.tipo}): ${JSON.stringify(w.arrefecimento)?.slice(0,100)}`);
    return false;
  }
  if (!Array.isArray(w.blocos) || w.blocos.length === 0) {
    console.log(`[validate] FALHOU blocos (${w.tipo}): ${JSON.stringify(w.blocos)?.slice(0,100)}`);
    return false;
  }
  for (const b of w.blocos) {
    if (typeof b.duracao !== 'number') {
      console.log(`[validate] FALHOU bloco.duracao (${w.tipo}): ${JSON.stringify(b)}`);
      return false;
    }
    if (!ZONES[b.zona]) {
      console.log(`[validate] FALHOU bloco.zona (${w.tipo}): "${b.zona}" — válidas: ${Object.keys(ZONES).join(', ')}`);
      return false;
    }
  }
  if (Array.isArray(w.aquecimento)) {
    for (const s of w.aquecimento) {
      if (typeof s.duracao !== 'number') {
        console.log(`[validate] FALHOU aquecimento.duracao (${w.tipo}): ${JSON.stringify(s)}`);
        return false;
      }
      if (!ZONES[s.zona]) {
        console.log(`[validate] FALHOU aquecimento.zona (${w.tipo}): "${s.zona}"`);
        return false;
      }
    }
  }
  return true;
}

// ─── Sanitizar treino — garante duração exacta e blocos <= 20min ──────────────
export function sanitize(w, targetDuration) {
  const s = JSON.parse(JSON.stringify(w));

  // 1. Normalizar aquecimento
  if (Array.isArray(s.aquecimento)) {
    s.aquecimento = s.aquecimento.filter(x => ZONES[x.zona] && x.duracao >= 1);
    if (s.aquecimento.length === 0) s.aquecimento = buildDefaultWarmupSteps(8, s.tipo);
    const total = s.aquecimento.reduce((sum, x) => sum + x.duracao, 0);
    if (total < 5)  s.aquecimento[s.aquecimento.length - 1].duracao += (5 - total);
    if (total > 12) {
      const f = 12 / total;
      s.aquecimento = s.aquecimento.map(x => ({ ...x, duracao: Math.max(1, Math.round(x.duracao * f)) }));
    }
  } else {
    s.aquecimento = buildDefaultWarmupSteps(Math.min(Math.max(s.aquecimento || 8, 5), 12), s.tipo);
  }

  // 2. Normalizar arrefecimento — máx 5min total
  if (Array.isArray(s.arrefecimento)) {
    s.arrefecimento = s.arrefecimento.filter(x => ZONES[x.zona] && x.duracao >= 1);
    if (s.arrefecimento.length === 0) s.arrefecimento = [{ duracao: 5, zona: 'z1_recovery' }];
    const total = s.arrefecimento.reduce((sum, x) => sum + x.duracao, 0);
    if (total < 3) s.arrefecimento[s.arrefecimento.length - 1].duracao += (3 - total);
    if (total > 5) {
      // Reduzir proporcionalmente ao máximo de 5min
      const f = 5 / total;
      s.arrefecimento = s.arrefecimento.map(x => ({ ...x, duracao: Math.max(1, Math.round(x.duracao * f)) }));
    }
  } else {
    s.arrefecimento = [{ duracao: 5, zona: 'z1_recovery' }];
  }

  // 3. Normalizar blocos — máx 20min cada, descanso máx 3min
  const rawBlocos = (s.blocos || [])
    .filter(b => ZONES[b.zona])
    .map(b => ({
      zona:     b.zona,
      duracao:  Math.min(Math.max(b.duracao || 5, 1), 20),
      descanso: Math.min(Math.max(b.descanso || 0, 0), 3)
    }));

  if (rawBlocos.length === 0) rawBlocos.push({ zona: 'z2_endurance', duracao: 10, descanso: 0 });

  // 4. Calcular budget disponível para blocos
  const wuDur  = s.aquecimento.reduce((sum, x) => sum + x.duracao, 0);
  const cdDur  = s.arrefecimento.reduce((sum, x) => sum + x.duracao, 0);
  const budget = targetDuration - wuDur - cdDur;

  if (budget <= 2) {
    // Aquecimento+arrefecimento já excedem o target — reduzir proporcionalmente
    const scale = (targetDuration - 2) / (wuDur + cdDur);
    s.aquecimento   = s.aquecimento.map(x => ({ ...x, duracao: Math.max(1, Math.round(x.duracao * scale)) }));
    s.arrefecimento = [{ duracao: Math.min(5, Math.max(1, Math.round(cdDur * scale))), zona: 'z1_recovery' }];
    s.blocos = [{ zona: rawBlocos[0].zona, duracao: Math.max(1, targetDuration - s.aquecimento.reduce((sum,x)=>sum+x.duracao,0) - s.arrefecimento[0].duracao), descanso: 0 }];
  } else {
    // 5. Calcular número exacto de blocos que cabem no budget
    const blocoRef        = rawBlocos[0];
    const durRef          = Math.min(blocoRef.duracao, 20);
    const descRef         = blocoRef.descanso || 0;
    const duracaoPorBloco = durRef + descRef;
    let numBlocos = duracaoPorBloco > 0 ? Math.max(1, Math.floor(budget / duracaoPorBloco)) : 1;

    // Reconstruir array limpo
    s.blocos = Array.from({ length: numBlocos }, (_, i) => ({
      zona:     blocoRef.zona,
      duracao:  durRef,
      descanso: i < numBlocos - 1 ? descRef : 0  // último bloco sem descanso
    }));

    // 6. Ajuste fino — distribuir minutos restantes de forma EQUILIBRADA
    let remaining = budget - s.blocos.reduce((sum, b) => sum + b.duracao + b.descanso, 0);

    if (remaining > 0 && s.blocos.length > 1) {
      // Distribuir 1min de cada vez por todos os blocos com espaço (mais uniforme)
      let guard = 0;
      while (remaining > 0 && guard < 500) {
        let added = false;
        for (let i = 0; i < s.blocos.length && remaining > 0; i++) {
          if (s.blocos[i].duracao < 20) {
            s.blocos[i].duracao += 1;
            remaining -= 1;
            added = true;
          }
        }
        guard++;
        if (!added) break; // todos os blocos já estão a 20min
      }
      // Se ainda sobrar (todos os blocos a 20min), adicionar ao primeiro disponível
      for (let i = 0; i < s.blocos.length && remaining !== 0; i++) {
        const b = s.blocos[i];
        const canAdd = Math.min(remaining, 20 - b.duracao);
        b.duracao += canAdd;
        remaining -= canAdd;
      }
    } else {
      // Resto negativo ou só 1 bloco — comportamento anterior
      for (let i = 0; i < s.blocos.length && remaining !== 0; i++) {
        const b = s.blocos[i];
        const canAdd = remaining > 0
          ? Math.min(remaining, 20 - b.duracao)
          : Math.max(remaining, 1 - b.duracao);
        b.duracao += canAdd;
        remaining -= canAdd;
      }
    }

    // 7. Ajuste final — minutos restantes vão para os blocos, NUNCA para o arrefecimento
    //    (arrefecimento já está fixado em <=5min desde o passo 2)
    remaining = targetDuration - wuDur
      - s.blocos.reduce((sum, b) => sum + b.duracao + b.descanso, 0)
      - s.arrefecimento.reduce((sum, x) => sum + x.duracao, 0);

    if (remaining > 0) {
      // Distribuir o excesso pelos blocos existentes (até 20min cada)
      for (let i = 0; i < s.blocos.length && remaining > 0; i++) {
        const b = s.blocos[i];
        const canAdd = Math.min(remaining, 20 - b.duracao);
        b.duracao += canAdd;
        remaining -= canAdd;
      }
      // Se ainda sobrar, adicionar blocos extra do mesmo tipo (até esgotar)
      while (remaining > 0) {
        const dur = Math.min(remaining, 20);
        s.blocos.push({ zona: s.blocos[0].zona, duracao: dur, descanso: 0 });
        remaining -= dur;
      }
    } else if (remaining < 0) {
      // Faltam minutos — reduzir o último bloco (nunca abaixo de 1min)
      for (let i = s.blocos.length - 1; i >= 0 && remaining < 0; i--) {
        const b = s.blocos[i];
        const canRemove = Math.min(-remaining, b.duracao - 1);
        b.duracao -= canRemove;
        remaining += canRemove;
      }
    }
  }

  s.duracao_total = targetDuration;
  return s;
}

// ─── Construir intervalos ─────────────────────────────────────────────────────
export function buildIntervals(workout, ftp) {
  const intervals = [];

  const warmupSteps = Array.isArray(workout.aquecimento)
    ? workout.aquecimento
    : buildDefaultWarmupSteps(workout.aquecimento || 8, workout.tipo);

  warmupSteps.forEach((step, i) => {
    const ftpPct = getZonePower(step.zona);
    intervals.push({ tipo: 'warmup', duracao: step.duracao, ftp: ftpPct, power: Math.round(ftp * ftpPct / 100), step: i + 1 });
  });

  workout.blocos.forEach(b => {
    const ftpPct = getZonePower(b.zona);
    intervals.push({ tipo: 'work', duracao: b.duracao, ftp: ftpPct, power: Math.round(ftp * ftpPct / 100), zona: b.zona });
    if (b.descanso && b.descanso > 0) {
      intervals.push({ tipo: 'recovery', duracao: b.descanso, ftp: 55, power: Math.round(ftp * 0.55) });
    }
  });

  const cooldownSteps = Array.isArray(workout.arrefecimento)
    ? workout.arrefecimento
    : [{ duracao: workout.arrefecimento || 5, zona: 'z1_recovery' }];

  cooldownSteps.forEach((step, i) => {
    const ftpPct = getZonePower(step.zona);
    intervals.push({ tipo: 'cooldown', duracao: step.duracao, ftp: ftpPct, power: Math.round(ftp * ftpPct / 100), step: i + 1 });
  });

  return intervals;
}

// ─── Cálculo TSS ─────────────────────────────────────────────────────────────
export function calcTSS(intervals) {
  return Math.round(intervals.reduce((s, i) => s + (i.duracao / 60) * Math.pow(i.ftp / 100, 2) * 100, 0));
}

// ─── Descrição textual do treino ──────────────────────────────────────────────
export function buildDescription(workout, intervals) {
  const wu   = intervals.filter(i => i.tipo === 'warmup');
  const cd   = intervals.filter(i => i.tipo === 'cooldown');
  let d = '';

  if (wu.length === 1) {
    d += `<strong>Aquecimento:</strong> ${wu[0].duracao}min @ ${wu[0].ftp}% FTP<br>`;
  } else if (wu.length > 1) {
    d += `<strong>Aquecimento:</strong> ${wu.map(s => `${s.duracao}min @ ${s.ftp}%`).join(' → ')} FTP<br>`;
  }

  // Trabalhar com a secção "principal" completa (work + recovery), na ordem real
  const principal = intervals.filter(i => i.tipo === 'work' || i.tipo === 'recovery');
  const work       = principal.filter(i => i.tipo === 'work');
  const recoveries = principal.filter(i => i.tipo === 'recovery');
  const hasRecovery = recoveries.length > 0;
  const allSameDuration = work.length > 0 && work.every(w => w.duracao === work[0].duracao);
  const allSameRecovery = recoveries.every(r => r.duracao === recoveries[0]?.duracao);
  // Uniforme "Nx (work + descanso)" só é válido se houver exactamente N-1 descansos (um entre cada par)
  const isRegularPattern = allSameDuration && allSameRecovery && recoveries.length === work.length - 1;

  if (work.length === 1 && !hasRecovery) {
    d += `<strong>Principal:</strong> ${work[0].duracao}min @ ${work[0].ftp}% FTP<br>`;
  } else if (isRegularPattern && hasRecovery) {
    const recDur = recoveries[0].duracao;
    d += `<strong>Principal:</strong> ${work.length}x ${work[0].duracao}min @ ${work[0].ftp}% FTP (${recDur}min descanso entre blocos)<br>`;
  } else if (allSameDuration && !hasRecovery) {
    d += `<strong>Principal:</strong> ${work.length}x ${work[0].duracao}min @ ${work[0].ftp}% FTP<br>`;
  } else {
    // Padrão irregular — listar a sequência completa e real
    d += `<strong>Principal:</strong> ` + principal.map(s =>
      s.tipo === 'recovery'
        ? `${s.duracao}min descanso`
        : `${s.duracao}min @ ${s.ftp}%`
    ).join(' + ') + ` FTP<br>`;
  }

  if (cd.length === 1) {
    d += `<strong>Retorno:</strong> ${cd[0].duracao}min @ ${cd[0].ftp}% FTP`;
  } else if (cd.length > 1) {
    d += `<strong>Retorno:</strong> ${cd.map(s => `${s.duracao}min @ ${s.ftp}%`).join(' → ')} FTP`;
  }

  return d;
}

// ─── Gerar ficheiro ZWO ───────────────────────────────────────────────────────
export function buildZWO(workout, intervals, ftp, label) {
  const name = typeof label === 'number'
    ? `${label}_7_${workout.tipo.replace(/\s+/g, '_')}_FTP${ftp}W`
    : `${workout.tipo.replace(/\s+/g, '_')}_FTP${ftp}W`;

  const steps = intervals.map(i => {
    const pct  = (i.ftp / 100).toFixed(2);
    const lo   = ((i.ftp - 3) / 100).toFixed(2);
    const hi   = ((i.ftp + 3) / 100).toFixed(2);
    const dur  = i.duracao * 60;
    return `  <SteadyState Duration="${dur}" Power="${pct}" PowerLow="${lo}" PowerHigh="${hi}"/>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<workout_file>
  <author>Treino App</author>
  <name>${name}</name>
  <description>${workout.tipo} — ${intervals.reduce((s,i)=>s+i.duracao,0)}min @ FTP ${ftp}W</description>
  <sportType>bike</sportType>
  <tags/>
  <workout>
${steps}
  </workout>
</workout_file>`;
}

// ─── Converter para formato frontend ─────────────────────────────────────────
export function toFrontend(workout, intervals, ftp, index, justificacao = '') {
  const total  = intervals.reduce((s, i) => s + i.duracao, 0);
  const tss    = calcTSS(intervals);
  const avgPow = Math.round(intervals.reduce((s, i) => s + i.power * i.duracao, 0) / total);
  const avgInt = Math.round(intervals.reduce((s, i) => s + i.ftp   * i.duracao, 0) / total);
  const typeMap = {
    'Recovery':'recovery', 'Endurance':'endurance', 'Tempo':'tempo',
    'Sweet Spot':'sweetspot', 'Threshold':'threshold', 'Over-Under':'overunder',
    'VO2 Max':'vo2max', 'Anaerobic':'anaerobic', 'Sprint':'sprint'
  };
  const zwoContent = buildZWO(workout, intervals, ftp);
  return {
    id:               index + 1,
    type:             typeMap[workout.tipo] || 'endurance',
    title:            workout.tipo,
    description:      buildDescription(workout, intervals),
    justificacao,
    explicacao_blocos: workout.explicacao_blocos || '',
    duration:         total,
    power:            avgPow,
    tss,
    intensity:        avgInt,
    rawIntervals:     intervals,
    zwoContent,
    zwoName:          `${workout.tipo.replace(/\s+/g,'_')}_FTP${ftp}W.zwo`
  };
}

// ─── Formatar dados de recuperação para prompt ────────────────────────────────
export function formatWellnessForPrompt(w) {
  if (!w) return '';
  const lines = [];
  if (w.sleepSecs) {
    const h = Math.floor(w.sleepSecs / 3600);
    const m = Math.floor((w.sleepSecs % 3600) / 60);
    lines.push(`- Sono: ${h}h${m}min${w.sleepScore ? ' (score ' + w.sleepScore + '/100)' : ''}${w.sleepQuality ? ' qualidade ' + w.sleepQuality + '/5' : ''}`);
  } else if (w.sleepScore) {
    lines.push(`- Score sono: ${w.sleepScore}/100`);
  }
  if (w.hrv)            lines.push(`- HRV: ${w.hrv}ms`);
  if (w.restingHR)      lines.push(`- FC repouso: ${w.restingHR}bpm`);
  if (w.spO2)           lines.push(`- SpO2: ${w.spO2}%`);
  if (w.physicalEnergy) lines.push(`- Energia física: ${w.physicalEnergy}/10`);
  if (w.mentalEnergy)   lines.push(`- Energia mental: ${w.mentalEnergy}/10`);
  if (w.mood)           lines.push(`- Humor: ${w.mood}/10`);
  if (w.motivation)     lines.push(`- Motivação: ${w.motivation}/10`);
  if (!lines.length) return '';

  const alerts = [];
  if (w.sleepSecs  && w.sleepSecs < 21600)  alerts.push('sono insuficiente (<6h)');
  if (w.sleepScore && w.sleepScore < 60)     alerts.push('qualidade de sono má');
  if (w.hrv        && w.hrv < 40)            alerts.push('HRV baixo (stress elevado)');
  if (w.restingHR  && w.restingHR > 60)      alerts.push('FC repouso elevada');
  if (w.physicalEnergy && w.physicalEnergy <= 4) alerts.push('energia física muito baixa');
  if (w.motivation && w.motivation <= 3)     alerts.push('motivação muito baixa');

  let result = `\n\nESTADO DE RECUPERAÇÃO (${w.date || 'hoje'}):\n` + lines.join('\n');
  if (alerts.length) result += '\n- ALERTAS: ' + alerts.join(', ') + ' → treino mais leve';
  return result;
}

// ─── Fallback por tipo (sem chamada à IA) ─────────────────────────────────────
export function getFallbackTreino(tipo, duration) {
  const warmupMap = {
    'Recovery': 5, 'Endurance': 7, 'Tempo': 9, 'Sweet Spot': 9,
    'Threshold': 10, 'Over-Under': 10, 'VO2 Max': 10, 'Anaerobic': 10, 'Sprint': 12
  };
  const warmupTotal   = warmupMap[tipo] || 8;
  const cooldown      = 5;
  const workTime      = duration - warmupTotal - cooldown;
  const aquecimento   = buildDefaultWarmupSteps(warmupTotal, tipo);
  const arrefecimento = [{ duracao: 5, zona: 'z1_recovery' }];

  function makeBlocos(zona, numBlocos, descanso) {
    const totalDescanso = descanso * (numBlocos - 1);
    const totalWork     = workTime - totalDescanso;
    if (totalWork <= 0) return [{ duracao: Math.max(1, workTime), zona, descanso: 0 }];
    const blockSize = Math.min(Math.floor(totalWork / numBlocos), 20);
    const remainder = totalWork - blockSize * numBlocos;
    return Array.from({ length: numBlocos }, (_, i) => ({
      duracao:  i === 0 ? blockSize + remainder : blockSize,
      zona,
      descanso: i < numBlocos - 1 ? descanso : 0
    }));
  }

  let blocos;
  if (tipo === 'Over-Under') {
    const pairWork  = 4 + 3;
    const pairRest  = 3;
    const pairs     = Math.max(1, Math.floor(workTime / (pairWork + pairRest)));
    blocos = [];
    for (let i = 0; i < pairs; i++) {
      blocos.push({ duracao: 4, zona: 'z5_threshold', descanso: 0 });
      blocos.push({ duracao: 3, zona: 'z7_vo2max',    descanso: i < pairs - 1 ? 3 : 0 });
    }
    const soma = warmupTotal + blocos.reduce((s, b) => s + b.duracao + b.descanso, 0) + cooldown;
    if (soma !== duration && blocos.length > 0) blocos[0].duracao += (duration - soma);
  } else {
    const cfgMap = {
      'Recovery':   { zona: 'z1_recovery',  num: 1, desc: 0 },
      'Endurance':  { zona: 'z2_endurance', num: 2, desc: 0 },
      'Tempo':      { zona: 'z3_tempo',     num: 3, desc: 2 },
      'Sweet Spot': { zona: 'z4_sweetspot', num: 3, desc: 2 },
      'Threshold':  { zona: 'z5_threshold', num: 4, desc: 3 },
      'VO2 Max':    { zona: 'z7_vo2max',    num: 5, desc: 3 },
      'Anaerobic':  { zona: 'z8_anaerobic', num: 6, desc: 3 },
      'Sprint':     { zona: 'z9_sprint',    num: 8, desc: 3 }
    };
    const c = cfgMap[tipo] || cfgMap['Endurance'];
    blocos = makeBlocos(c.zona, c.num, c.desc);
  }

  return { tipo, aquecimento, arrefecimento, duracao_total: duration, blocos };
}
