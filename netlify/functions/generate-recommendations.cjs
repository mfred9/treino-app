const fetch = require('node-fetch');

// ─── Zonas ────────────────────────────────────────────────────────────────────
const ZONES = {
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

function randomBetween(min, max) {
  return Math.round(Math.random() * (max - min) + min);
}

function getZonePower(zona) {
  const z = ZONES[zona];
  return z ? randomBetween(z.min, z.max) : 60;
}

// ─── Validação e sanitização ──────────────────────────────────────────────────
function validateWorkout(w) {
  if (!w || typeof w.tipo !== 'string') return false;
  if (typeof w.duracao_total !== 'number') return false;
  if (typeof w.aquecimento !== 'number') return false;
  if (typeof w.arrefecimento !== 'number') return false;
  if (!Array.isArray(w.blocos) || w.blocos.length === 0) return false;
  for (const b of w.blocos) {
    if (typeof b.duracao !== 'number') return false;
    if (!ZONES[b.zona]) return false;
    if (b.descanso !== undefined && typeof b.descanso !== 'number') return false;
  }
  return true;
}

function calcTotal(w) {
  return w.aquecimento + w.blocos.reduce((s, b) => s + b.duracao + (b.descanso || 0), 0) + w.arrefecimento;
}

function sanitize(w, targetDuration) {
  const s = JSON.parse(JSON.stringify(w));
  s.aquecimento   = Math.min(Math.max(s.aquecimento || 8, 5), 10);
  s.arrefecimento = 5;
  s.blocos = s.blocos
    .filter(b => ZONES[b.zona])
    .map(b => ({
      zona: b.zona,
      duracao: Math.min(Math.max(b.duracao || 5, 1), 20),
      descanso: b.descanso !== undefined ? Math.min(Math.max(b.descanso, 0), 3) : 0
    }));

  let remaining = targetDuration - calcTotal(s);
  if (remaining !== 0 && s.blocos.length > 0) {
    for (let i = 0; i < s.blocos.length && remaining !== 0; i++) {
      const b = s.blocos[i];
      const canAdd = remaining > 0
        ? Math.min(remaining, 20 - b.duracao)
        : Math.max(remaining, 1 - b.duracao);
      b.duracao += canAdd;
      remaining -= canAdd;
    }
  }
  s.duracao_total = calcTotal(s);
  return s;
}

// ─── Build intervals ──────────────────────────────────────────────────────────
function buildIntervals(workout, ftp) {
  const intervals = [];
  intervals.push({ tipo: 'warmup', duracao: workout.aquecimento, ftp: 70, power: Math.round(ftp * 0.70) });
  workout.blocos.forEach(b => {
    const ftpPct = getZonePower(b.zona);
    intervals.push({ tipo: 'work', duracao: b.duracao, ftp: ftpPct, power: Math.round(ftp * ftpPct / 100), zona: b.zona });
    if (b.descanso && b.descanso > 0) {
      intervals.push({ tipo: 'recovery', duracao: b.descanso, ftp: 55, power: Math.round(ftp * 0.55) });
    }
  });
  intervals.push({ tipo: 'cooldown', duracao: workout.arrefecimento, ftp: 45, power: Math.round(ftp * 0.45) });
  return intervals;
}

function calcTSS(intervals) {
  return Math.round(intervals.reduce((s, i) => s + (i.duracao / 60) * Math.pow(i.ftp / 100, 2) * 100, 0));
}

function buildDescription(workout, intervals) {
  const warmup   = intervals.find(i => i.tipo === 'warmup');
  const works    = intervals.filter(i => i.tipo === 'work');
  const cooldown = intervals.find(i => i.tipo === 'cooldown');
  const desc0    = workout.blocos[0]?.descanso;
  let d = '';
  if (warmup)   d += `<strong>Aquecimento:</strong> ${warmup.duracao}min @ ${warmup.ftp}% FTP<br>`;
  if (works.length === 1) {
    d += `<strong>Principal:</strong> ${works[0].duracao}min @ ${works[0].ftp}% FTP<br>`;
  } else if (desc0 && desc0 > 0) {
    d += `<strong>Principal:</strong> ${works.length}x (${works[0].duracao}min @ ${works[0].ftp}% FTP + ${desc0}min descanso)<br>`;
  } else {
    d += `<strong>Principal:</strong> ${works.length}x ${works[0].duracao}min @ ${works[0].ftp}% FTP<br>`;
  }
  if (cooldown) d += `<strong>Retorno:</strong> ${cooldown.duracao}min @ ${cooldown.ftp}% FTP`;
  return d;
}

function toFrontend(workout, intervals, ftp, index, justificacao = '') {
  const total  = intervals.reduce((s, i) => s + i.duracao, 0);
  const tss    = calcTSS(intervals);
  const avgPow = Math.round(intervals.reduce((s, i) => s + i.power * i.duracao, 0) / total);
  const avgInt = Math.round(intervals.reduce((s, i) => s + i.ftp   * i.duracao, 0) / total);
  const typeMap = {
    'Recovery':'recovery','Endurance':'endurance','Tempo':'tempo',
    'Sweet Spot':'sweetspot','Threshold':'threshold','Over-Under':'overunder',
    'VO2 Max':'vo2max','Anaerobic':'anaerobic','Sprint':'sprint'
  };
  return {
    id: index + 1,
    type: typeMap[workout.tipo] || 'endurance',
    title: workout.tipo,
    description: buildDescription(workout, intervals),
    justificacao,
    duration: total,
    power: avgPow,
    tss,
    intensity: avgInt,
    rawIntervals: intervals
  };
}

// ─── Formatar dados de sono/recuperacao para o prompt ─────────────────────────
function formatWellnessForPrompt(w) {
  if (!w) return '';
  const lines = [];

  if (w.sleepSecs) {
    const h = Math.floor(w.sleepSecs / 3600);
    const m = Math.floor((w.sleepSecs % 3600) / 60);
    const sc = w.sleepScore   ? ' (score ' + w.sleepScore + '/100)'   : '';
    const sq = w.sleepQuality ? ' qualidade ' + w.sleepQuality + '/5' : '';
    lines.push('- Sono: ' + h + 'h' + m + 'min' + sc + sq);
  } else if (w.sleepScore) {
    lines.push('- Score sono: ' + w.sleepScore + '/100');
  }
  if (w.hrv)            lines.push('- HRV: ' + w.hrv + 'ms' + (w.hrvSDNN ? ' (SDNN ' + w.hrvSDNN + 'ms)' : ''));
  if (w.restingHR)      lines.push('- FC repouso: ' + w.restingHR + 'bpm');
  if (w.spO2)           lines.push('- SpO2: ' + w.spO2 + '%');
  if (w.physicalEnergy) lines.push('- Energia fisica: ' + w.physicalEnergy + '/10');
  if (w.mentalEnergy)   lines.push('- Energia mental: ' + w.mentalEnergy + '/10');
  if (w.mood)           lines.push('- Humor: ' + w.mood + '/10');
  if (w.motivation)     lines.push('- Motivacao: ' + w.motivation + '/10');

  if (!lines.length) return '';

  const alerts = [];
  if (w.sleepSecs      && w.sleepSecs < 21600)  alerts.push('sono insuficiente (<6h)');
  if (w.sleepScore     && w.sleepScore < 60)     alerts.push('qualidade de sono ma');
  if (w.hrv            && w.hrv < 40)            alerts.push('HRV baixo (stress elevado)');
  if (w.restingHR      && w.restingHR > 60)      alerts.push('FC repouso elevada');
  if (w.physicalEnergy && w.physicalEnergy <= 4) alerts.push('energia fisica muito baixa');
  if (w.motivation     && w.motivation <= 3)     alerts.push('motivacao muito baixa');

  let result = '\n\nESTADO DE RECUPERACAO (' + (w.date || 'hoje') + '):\n';
  result += lines.join('\n');
  if (alerts.length) result += '\n- ALERTAS: ' + alerts.join(', ') + ' -> treino mais leve';
  return result;
}

// ─── Prompt treinos (grupo de 3) ─────────────────────────────────────────────
function buildPromptTreinos(tipos, athleteData, recentWorkouts, duration, wellnessData = null) {
  const tsb = Math.round((athleteData.ctl || 0) - (athleteData.atl || 0));
  const workoutsText = recentWorkouts.slice(0, 5).map(w =>
    `- ${new Date(w.start_date_local).toLocaleDateString('pt-PT')}: ` +
    `${w.name || 'Treino'}, ${Math.round((w.moving_time||0)/60)}min, ` +
    `${Math.round(w.icu_weighted_avg_watts||0)}W, TSS ${Math.round(w.icu_training_load||0)}` +
    `${w.perceived_exertion ? ', RPE ' + w.perceived_exertion : ''}` +
    `${w.average_heartrate ? ', FC ' + Math.round(w.average_heartrate) + 'bpm' : ''}`
  ).join('\n') || '- Sem dados';

  return `És um treinador profissional de ciclismo. Gera exactamente ${tipos.length} treinos indoor.

DADOS DO ATLETA:
- FTP: ${athleteData.ftp}W | eFTP Intervals: ${athleteData.eftp ? athleteData.eftp + 'W' : 'n/d'}
- CTL: ${Math.round(athleteData.ctl||0)} | ATL: ${Math.round(athleteData.atl||0)} | TSB: ${tsb}
- Ramp Rate: ${athleteData.rampRate != null ? athleteData.rampRate.toFixed(1) + ' CTL/semana' : 'n/d'}${athleteData.rampRate > 5 ? ' ⚠️ carga elevada' : ''}
${tsb < -10 ? '- ATLETA FATIGADO: prioriza recuperação' : ''}
${tsb > 15  ? '- ATLETA RECUPERADO: pode suportar alta intensidade' : ''}

ÚLTIMOS TREINOS:
${workoutsText}${formatWellnessForPrompt(wellnessData)}

TIPOS A GERAR (exactamente estes ${tipos.length}): ${tipos.join(', ')}

════════════════════════════════════
REGRAS OBRIGATÓRIAS:
════════════════════════════════════

1. DURAÇÃO TOTAL = exatamente ${duration} minutos
   aquecimento + Σ(bloco.duracao + bloco.descanso) + arrefecimento = ${duration}
   VERIFICA a soma antes de responder!

2. AQUECIMENTO: entre 5 e 10 minutos
   Suaves (Recovery, Endurance) → 5-7min | Intensos → 8-10min

3. ARREFECIMENTO: sempre exactamente 5 minutos

4. BLOCOS DE TRABALHO: máximo 20 minutos cada

5. DESCANSO ENTRE BLOCOS: 0 a 3 minutos
   Recovery/Endurance → 0min | Tempo/Sweet Spot → 1-2min
   Threshold/Over-Under/VO2 Max/Anaerobic/Sprint → 2-3min
   ÚLTIMO BLOCO: descanso sempre 0

6. ZONAS: z1_recovery, z2_endurance, z3_tempo, z4_sweetspot,
   z5_threshold, z6_overunder, z7_vo2max, z8_anaerobic, z9_sprint

GUIA POR TIPO:
- Recovery   → z1_recovery, 10-15min/bloco, descanso 0
- Endurance  → z2_endurance, 10-15min/bloco, descanso 0
- Tempo      → z3_tempo, 8-12min/bloco, descanso 1-2min
- Sweet Spot → z4_sweetspot, 8-12min/bloco, descanso 1-2min
- Threshold  → z5_threshold, 6-10min/bloco, descanso 2-3min
- Over-Under → alternar z5_threshold e z7_vo2max, 3-5min/bloco, descanso 2-3min
- VO2 Max    → z7_vo2max, 3-5min/bloco, descanso 2-3min
- Anaerobic  → z8_anaerobic, 1-3min/bloco, descanso 2-3min
- Sprint     → z9_sprint, 1-2min/bloco, descanso 2-3min

RESPONDE APENAS COM JSON VÁLIDO, sem texto antes ou depois:
{
  "treinos": [
    {
      "tipo": "${tipos[0]}",
      "aquecimento": 8,
      "arrefecimento": 5,
      "duracao_total": ${duration},
      "blocos": [
        { "duracao": 10, "zona": "z1_recovery", "descanso": 0 }
      ]
    }
  ]
}`;
}

// ─── Prompt análise (4ª chamada) ─────────────────────────────────────────────
function buildPromptAnalise(athleteData, recentWorkouts, tiposDisponiveis, wellnessData = null) {
  const tsb = Math.round((athleteData.ctl || 0) - (athleteData.atl || 0));
  const workoutsText = recentWorkouts.slice(0, 7).map(w =>
    `- ${new Date(w.start_date_local).toLocaleDateString('pt-PT')}: ` +
    `${w.name || 'Treino'}, ${Math.round((w.moving_time||0)/60)}min, ` +
    `${Math.round(w.icu_weighted_avg_watts||0)}W, TSS ${Math.round(w.icu_training_load||0)}`
  ).join('\n') || '- Sem dados';

  return `És um treinador profissional de ciclismo experiente. Analisa os dados do atleta e faz recomendações.

DADOS DO ATLETA:
- FTP: ${athleteData.ftp}W
- CTL (fitness 30 dias): ${Math.round(athleteData.ctl||0)}
- ATL (fadiga 7 dias): ${Math.round(athleteData.atl||0)}
- TSB (forma): ${tsb} ${tsb > 10 ? '(bem recuperado)' : tsb < -10 ? '(fatigado)' : '(neutro)'}

HISTÓRICO RECENTE:
${workoutsText}${formatWellnessForPrompt(wellnessData)}

TREINOS DISPONÍVEIS HOJE: ${tiposDisponiveis.join(', ')}

TAREFA:
1. Analisa o estado actual do atleta (CTL, ATL, TSB, padrão dos últimos treinos)
2. Escolhe o treino mais adequado para HOJE
3. Justifica detalhadamente a escolha (mínimo 3 frases — analisa TSB, últimos treinos, e porquê este treino agora)
4. Para cada treino, escreve uma descrição rica (2-3 frases) que explique: o que trabalha, os benefícios fisiológicos, e quando é ideal fazer

RESPONDE APENAS COM JSON VÁLIDO, sem texto antes ou depois:
{
  "recomendado": "Sweet Spot",
  "justificacao_detalhada": "Com TSB de +9 estás bem recuperado mas sem fadiga excessiva. Os últimos 2 treinos foram de endurance, por isso é boa altura para aumentar a intensidade. O Sweet Spot consolida o FTP sem acumular demasiada fadiga — ideal para o teu objectivo de XCO.",
  "analise_geral": "Forma: Boa. CTL estável a 33, ATL baixa a 24. Bom momento para treino de qualidade.",
  "justificacoes": {
    "Recovery": "Pedalada suave a 50-60% FTP que acelera a recuperação activa sem stress adicional. Aumenta o fluxo sanguíneo para os músculos, reduz lactato e prepara o corpo para o próximo esforço. Ideal após treinos muito intensos ou quando sentes as pernas pesadas.",
    "Endurance": "Trabalho aeróbico base a 65-75% FTP que desenvolve a eficiência mitocondrial e a capacidade de queimar gordura. Constrói o motor aeróbico fundamental para XCO sem acumular fadiga significativa. Ideal para dias de volume ou quando o TSB está negativo.",
    "Tempo": "Esforço sustentado a 76-87% FTP que melhora o limiar aeróbico e a eficiência a ritmos de corrida. Desenvolve a capacidade de manter potências elevadas por longos períodos. Ideal para consolidar a base antes de passar a intensidades de threshold.",
    "Sweet Spot": "Zona de maior retorno por esforço — 88-94% FTP que eleva o FTP com stress moderado. Combina adaptações aeróbicas e de threshold numa sessão eficiente. Ideal quando tens boa forma e queres progredir sem comprometer a recuperação.",
    "Threshold": "Trabalho directamente no FTP (95-105%) que eleva o limiar funcional e a tolerância ao lactato. Sessão exigente que requer boa recuperação prévia. Ideal com TSB positivo e pelo menos 48h desde o último treino intenso.",
    "Over-Under": "Alternância entre threshold e VO2max que treina a capacidade de recuperar a altas intensidades. Simula os esforços explosivos e reacelerações típicos do XCO. Ideal para preparação específica de corrida.",
    "VO2 Max": "Intervalos curtos e intensos a 108-120% FTP que elevam o consumo máximo de oxigénio. Maior adaptação cardiovascular possível em treino. Requer boa recuperação — ideal com TSB > +10 e 72h desde o último esforço intenso.",
    "Anaerobic": "Esforços explosivos a 121-150% FTP que desenvolvem a capacidade anaeróbica e a potência de pico. Treina a capacidade de superar subidas rápidas e ataques em corrida. Ideal na fase de pré-competição com forma elevada.",
    "Sprint": "Sprints máximos acima de 150% FTP que desenvolvem o sistema neuromuscular e a potência explosiva. Melhora o recrutamento de fibras rápidas e a capacidade de sprint final. Ideal em fases de pico de forma com CTL elevado."
  }
}`;
}

// ─── Chamada multi-API com timeout 25s + retry ───────────────────────────────
async function callAI(prompt, config, tentativa = 0) {
  const { model, provider, apiKey } = config;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);

  try {
    let res, data, raw;

    if (provider === 'google') {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2, responseMimeType: 'application/json', maxOutputTokens: 8192 }
          })
        }
      );
      if ((res.status === 429 || res.status === 503) && tentativa < 2) {
        clearTimeout(timer);
        await new Promise(r => setTimeout(r, res.status === 429 ? 3000 : 2000));
        return callAI(prompt, config, tentativa + 1);
      }
      if (!res.ok) throw new Error(`Gemini ${res.status}`);
      data = await res.json();
      raw  = data.candidates?.[0]?.content?.parts?.[0]?.text || '';

    } else if (provider === 'groq') {
      res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.2,
          max_completion_tokens: 4096
        })
      });
      if ((res.status === 429 || res.status === 503) && tentativa < 2) {
        clearTimeout(timer);
        await new Promise(r => setTimeout(r, 3000));
        return callAI(prompt, config, tentativa + 1);
      }
      if (!res.ok) throw new Error(`Groq ${res.status}`);
      data = await res.json();
      raw  = data.choices?.[0]?.message?.content || '';

    } else if (provider === 'mistral') {
      res = await fetch('https://api.mistral.ai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.2,
          max_completion_tokens: 4096
        })
      });
      if ((res.status === 429 || res.status === 503) && tentativa < 2) {
        clearTimeout(timer);
        await new Promise(r => setTimeout(r, 3000));
        return callAI(prompt, config, tentativa + 1);
      }
      if (!res.ok) throw new Error(`Mistral ${res.status}`);
      data = await res.json();
      raw  = data.choices?.[0]?.message?.content || '';

    } else if (provider === 'cerebras') {
      res = await fetch('https://api.cerebras.ai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.2,
          max_completion_tokens: 4096
        })
      });
      if ((res.status === 429 || res.status === 503) && tentativa < 2) {
        clearTimeout(timer);
        await new Promise(r => setTimeout(r, 3000));
        return callAI(prompt, config, tentativa + 1);
      }
      if (!res.ok) throw new Error(`Cerebras ${res.status}`);
      data = await res.json();
      raw  = data.choices?.[0]?.message?.content || '';

    } else {
      throw new Error(`Provider desconhecido: ${provider}`);
    }

    const clean = raw.replace(/```json/g, '').replace(/```/g, '').trim();
    return JSON.parse(clean);

  } finally {
    clearTimeout(timer);
  }
}

// Compatibilidade retroactiva
async function callGemini(prompt, apiKey, tentativa = 0) {
  return callAI(prompt, { model: 'gemini-2.5-flash', provider: 'google', apiKey }, tentativa);
}

// ─── Fallback por tipo ────────────────────────────────────────────────────────
function getFallbackTreino(tipo, duration) {
  // warmup fixo 10min (intensos) ou 7min (suaves), cooldown fixo 5min
  const warmupMap = {
    'Recovery': 7, 'Endurance': 7, 'Tempo': 8, 'Sweet Spot': 8,
    'Threshold': 10, 'Over-Under': 10, 'VO2 Max': 10, 'Anaerobic': 10, 'Sprint': 10
  };
  const warmup   = warmupMap[tipo] || 8;
  const cooldown = 5;
  const workTime = duration - warmup - cooldown; // tempo disponível para trabalho

  function makeBlocos(zona, numBlocos, descanso) {
    // descanso só ENTRE blocos (numBlocos - 1 descansos)
    const totalDescanso = descanso * (numBlocos - 1);
    const totalWork     = workTime - totalDescanso;
    if (totalWork <= 0) return [{ duracao: workTime, zona, descanso: 0 }];
    const blockSize  = Math.min(Math.floor(totalWork / numBlocos), 20);
    const remainder  = totalWork - blockSize * numBlocos;
    const blocos = Array.from({ length: numBlocos }, (_, i) => ({
      duracao: i === 0 ? blockSize + remainder : blockSize,
      zona,
      descanso: i < numBlocos - 1 ? descanso : 0
    }));
    // Verificação: soma deve fechar exactamente
    const soma = warmup + blocos.reduce((s, b) => s + b.duracao + b.descanso, 0) + cooldown;
    if (soma !== duration && blocos.length > 0) {
      blocos[0].duracao += (duration - soma);
    }
    return blocos;
  }

  if (tipo === 'Over-Under') {
    // Alternar z5_threshold e z7_vo2max em pares de 4+3min com 3min descanso
    const pairWork    = 4 + 3; // trabalho por par
    const pairRest    = 3;     // descanso após par (excepto último)
    const pairTotal   = pairWork + pairRest;
    const pairs       = Math.max(1, Math.floor(workTime / pairTotal));
    const blocos      = [];
    for (let i = 0; i < pairs; i++) {
      blocos.push({ duracao: 4, zona: 'z5_threshold', descanso: 0 });
      blocos.push({ duracao: 3, zona: 'z7_vo2max',    descanso: i < pairs - 1 ? 3 : 0 });
    }
    // Fechar duração
    const soma = warmup + blocos.reduce((s, b) => s + b.duracao + b.descanso, 0) + cooldown;
    if (soma !== duration && blocos.length > 0) blocos[0].duracao += (duration - soma);
    return { tipo, aquecimento: warmup, arrefecimento: cooldown, duracao_total: duration, blocos };
  }

  const cfgMap = {
    'Recovery':   { zona: 'z1_recovery',  num: 3, desc: 0 },
    'Endurance':  { zona: 'z2_endurance', num: 3, desc: 0 },
    'Tempo':      { zona: 'z3_tempo',     num: 3, desc: 2 },
    'Sweet Spot': { zona: 'z4_sweetspot', num: 3, desc: 2 },
    'Threshold':  { zona: 'z5_threshold', num: 4, desc: 3 },
    'VO2 Max':    { zona: 'z7_vo2max',    num: 5, desc: 3 },
    'Anaerobic':  { zona: 'z8_anaerobic', num: 6, desc: 3 },
    'Sprint':     { zona: 'z9_sprint',    num: 8, desc: 2 }
  };
  const cfg = cfgMap[tipo] || cfgMap['Endurance'];

  return {
    tipo,
    aquecimento:  warmup,
    arrefecimento: cooldown,
    duracao_total: duration,
    blocos: makeBlocos(cfg.zona, cfg.num, cfg.desc)
  };
}

// ─── Processar grupo de treinos ───────────────────────────────────────────────
async function processGrupo(tipos, athleteData, recentWorkouts, duration, aiConfig, wellnessData = null) {
  const apiKey = aiConfig.apiKey;
  try {
    const prompt  = buildPromptTreinos(tipos, athleteData, recentWorkouts, duration, wellnessData);
    const parsed  = await callAI(prompt, aiConfig);
    const treinos = parsed.treinos || [];

    return tipos.map(tipo => {
      const encontrado = treinos.filter(validateWorkout).find(w => w.tipo === tipo);
      if (encontrado) return sanitize(encontrado, duration);
      console.log(`Fallback individual: ${tipo}`);
      const w = sanitize(getFallbackTreino(tipo, duration), duration);
      w.isFallback = true;
      return w;
    });
  } catch (err) {
    console.error(`Erro grupo [${tipos.join(', ')}]:`, err.message);
    return tipos.map(tipo => {
      const w = sanitize(getFallbackTreino(tipo, duration), duration);
      w.isFallback = true;
      return w;
    });
  }
}

// ─── Processar análise (4ª chamada) ──────────────────────────────────────────
async function processAnalise(athleteData, recentWorkouts, tiposDisponiveis, aiConfig, wellnessData = null) {
  const apiKey = aiConfig.apiKey;
  try {
    const prompt = buildPromptAnalise(athleteData, recentWorkouts, tiposDisponiveis, wellnessData);
    const parsed = await callAI(prompt, aiConfig);
    return parsed;
  } catch (err) {
    console.error('Erro na análise:', err.message);
    // Fallback da análise
    const tsb = Math.round((athleteData.ctl || 0) - (athleteData.atl || 0));
    let recomendado = 'Endurance';
    if (tsb < -10) recomendado = 'Recovery';
    else if (tsb > 15) recomendado = 'Threshold';
    else if (tsb > 5) recomendado = 'Sweet Spot';

    return {
      recomendado,
      justificacao_detalhada: `Com TSB de ${tsb > 0 ? '+' : ''}${tsb}, CTL de ${Math.round(athleteData.ctl||0)} e ATL de ${Math.round(athleteData.atl||0)}, o treino de ${recomendado} é o mais adequado para hoje.`,
      analise_geral: `TSB: ${tsb > 0 ? '+' : ''}${tsb} — ${tsb > 10 ? 'Boa forma, bom momento para treino de qualidade.' : tsb < -10 ? 'Alguma fadiga acumulada, privilegia recuperação.' : 'Estado neutro, mantém o plano habitual.'}`,
      justificacoes: {
      'Recovery': 'Pedalada suave a 50-60% FTP que acelera a recuperação activa sem stress adicional. Aumenta o fluxo sanguíneo para os músculos, reduz o lactato acumulado e prepara o corpo para o próximo esforço. Ideal após treinos muito intensos ou quando sentes as pernas pesadas.',
      'Endurance': 'Trabalho aeróbico base a 65-75% FTP que desenvolve a eficiência mitocondrial e a capacidade de queimar gordura como combustível. Constrói o motor aeróbico fundamental para XCO sem acumular fadiga significativa. Ideal para dias de volume ou quando o TSB está negativo.',
      'Tempo': 'Esforço sustentado a 76-87% FTP que melhora o limiar aeróbico e a eficiência a ritmos de corrida. Desenvolve a capacidade de manter potências elevadas por longos períodos com fadiga moderada. Ideal para consolidar a base antes de avançar para intensidades de threshold.',
      'Sweet Spot': 'Zona de maior retorno por esforço — 88-94% FTP que eleva o FTP com stress moderado. Combina adaptações aeróbicas e de threshold numa sessão eficiente com recuperação razoável. Ideal quando tens boa forma e queres progredir sem comprometer os treinos seguintes.',
      'Threshold': 'Trabalho directamente no FTP (95-105%) que eleva o limiar funcional e a tolerância ao lactato. Sessão exigente que requer boa recuperação prévia — pelo menos 48h desde o último treino intenso. Ideal com TSB positivo para maximizar as adaptações.',
      'Over-Under': 'Alternância entre threshold e VO2max que treina a capacidade de recuperar a altas intensidades. Simula os esforços explosivos e reacelerações típicos do XCO — sobe forte, recupera em cima do esforço. Ideal para preparação específica de corrida.',
      'VO2 Max': 'Intervalos curtos e intensos a 108-120% FTP que elevam o consumo máximo de oxigénio e a potência aeróbica máxima. Maior adaptação cardiovascular possível em treino estruturado. Requer boa recuperação — ideal com TSB > +10 e 72h desde o último esforço intenso.',
      'Anaerobic': 'Esforços explosivos a 121-150% FTP que desenvolvem a capacidade anaeróbica e a potência de pico. Treina a capacidade de superar subidas rápidas e ataques em corrida de XCO. Ideal na fase de pré-competição com forma elevada e CTL estável.',
      'Sprint': 'Sprints máximos acima de 150% FTP que desenvolvem o sistema neuromuscular e a potência explosiva de curta duração. Melhora o recrutamento de fibras rápidas e a capacidade de sprint final ou arranque. Ideal em fases de pico de forma com CTL elevado.'
    },
      isFallback: true
    };
  }
}

// ─── Handler principal ────────────────────────────────────────────────────────
exports.handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };

  let parsedBody;
  try {
    parsedBody = JSON.parse(event.body);
  } catch(e) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Body inválido' }) };
  }

  const { athleteData, recentWorkouts, duration = 60, model = 'gemini-2.5-flash', provider = 'google', wellnessData = null } = parsedBody;
  const ftp = athleteData?.ftp;

  if (!ftp || ftp < 100 || ftp > 500)
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'FTP inválido. Introduz o teu FTP no campo acima.' }) };

  const API_KEYS = {
    google:   process.env.GOOGLE_API_KEY,
    groq:     process.env.GROQ_API_KEY,
    mistral:  process.env.MISTRAL_API_KEY,
    cerebras: process.env.CEREBRAS_API_KEY
  };
  const apiKey = API_KEYS[provider];

  if (!apiKey)
    return { statusCode: 500, headers, body: JSON.stringify({ error: `API Key para ${provider} não configurada no servidor.` }) };

  const aiConfig = { model, provider, apiKey };

  const grupos = [
    ['Recovery', 'Endurance', 'Tempo'],
    ['Sweet Spot', 'Threshold', 'Over-Under'],
    ['VO2 Max', 'Anaerobic', 'Sprint']
  ];

  const todosOsTipos = grupos.flat();

  // Fase 1: Grupo 1 + Grupo 2 em paralelo
  const [g1, g2] = await Promise.all([
    processGrupo(grupos[0], athleteData, recentWorkouts || [], duration, aiConfig, wellnessData),
    processGrupo(grupos[1], athleteData, recentWorkouts || [], duration, aiConfig, wellnessData)
  ]);

  // Delay de 2s antes da fase 2 (evitar rate limit 429)
  await new Promise(r => setTimeout(r, 2000));

  // Fase 2: Grupo 3 + Análise em paralelo
  const [g3, analise] = await Promise.all([
    processGrupo(grupos[2], athleteData, recentWorkouts || [], duration, aiConfig, wellnessData),
    processAnalise(athleteData, recentWorkouts || [], todosOsTipos, aiConfig, wellnessData)
  ]);

  const todosTreinos = [...g1, ...g2, ...g3];

  // Juntar justificações da análise a cada treino
  const recommendations = todosTreinos.map((w, i) => {
    const justificacao = analise.justificacoes?.[w.tipo] || '';
    const intervals    = buildIntervals(w, ftp);
    const rec          = toFrontend(w, intervals, ftp, i, justificacao);
    // Marcar como fallback se treino ou análise usou fallback
    if (w.isFallback || analise.isFallback) rec.isFallback = true;
    return rec;
  });

  // Marcar o treino recomendado
  const recomendadoIdx = recommendations.findIndex(r => r.title === analise.recomendado);
  if (recomendadoIdx >= 0) {
    recommendations[recomendadoIdx].isRecomendado = true;
  }

  return {
    statusCode: 200,
    headers,
    body: JSON.stringify({
      recommendations,
      analise: {
        recomendado: analise.recomendado,
        justificacao_detalhada: analise.justificacao_detalhada,
        analise_geral: analise.analise_geral
      },
      debug: { total: recommendations.length, ftp, duration }
    })
  };
};
