const fetch = require('node-fetch');

// ─── Chamada multi-API ────────────────────────────────────────────────────────
async function callAI(prompt, cfg, tentativa = 0) {
  const { model, provider, apiKey } = cfg;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    let res, raw;
    const fetchOpts = (url, body, extraHeaders = {}) => ({
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...extraHeaders },
      signal: controller.signal,
      body: JSON.stringify(body)
    });

    if (provider === 'google') {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        fetchOpts(null, { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.7, responseMimeType: 'application/json', maxOutputTokens: 8192 } })
      );
      if ((res.status === 429 || res.status === 503) && tentativa < 2) { clearTimeout(timer); await new Promise(r => setTimeout(r, 3000)); return callAI(prompt, cfg, tentativa+1); }
      if (!res.ok) throw new Error(`Gemini ${res.status}`);
      const d = await res.json();
      raw = d.candidates?.[0]?.content?.parts?.[0]?.text || '';
    } else {
      const isGroq = provider === 'groq';
      const endpoints = { groq: 'https://api.groq.com/openai/v1/chat/completions', mistral: 'https://api.mistral.ai/v1/chat/completions', cerebras: 'https://api.cerebras.ai/v1/chat/completions' };
      const body = { model, messages: [{ role: 'user', content: prompt }], temperature: 0.7 };
      if (isGroq) { body.max_completion_tokens = 8192; }
      else        { body.max_tokens = 8192; body.response_format = { type: 'json_object' }; }
      res = await fetch(endpoints[provider], fetchOpts(null, body, { 'Authorization': `Bearer ${apiKey}` }));
      if ((res.status === 429 || res.status === 503) && tentativa < 2) { clearTimeout(timer); await new Promise(r => setTimeout(r, 3000)); return callAI(prompt, cfg, tentativa+1); }
      if (!res.ok) throw new Error(`${provider} ${res.status}`);
      const d = await res.json();
      raw = d.choices?.[0]?.message?.content || '';
    }
    const clean = raw.replace(/```json/g,'').replace(/```/g,'').trim();
    return JSON.parse(clean);
  } finally { clearTimeout(timer); }
}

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

function randomBetween(min, max) { return Math.round(Math.random() * (max - min) + min); }
function getZonePower(zona) { const z = ZONES[zona]; return z ? randomBetween(z.min, z.max) : 60; }

// ─── Validação ────────────────────────────────────────────────────────────────
function validateWorkout(w) {
  if (!w || typeof w.tipo !== 'string') return false;
  if (typeof w.duracao_total !== 'number') return false;
  if (typeof w.aquecimento !== 'number' && !Array.isArray(w.aquecimento)) return false;
  if (typeof w.arrefecimento !== 'number' && !Array.isArray(w.arrefecimento)) return false;
  if (!Array.isArray(w.blocos) || w.blocos.length === 0) return false;
  for (const b of w.blocos) {
    if (typeof b.duracao !== 'number') return false;
    if (!ZONES[b.zona]) return false;
    if (b.descanso !== undefined && typeof b.descanso !== 'number') return false;
  }
  if (Array.isArray(w.aquecimento)) {
    for (const s of w.aquecimento) {
      if (typeof s.duracao !== 'number' || !ZONES[s.zona]) return false;
    }
  }
  return true;
}

function warmupDuration(w) {
  if (typeof w.aquecimento === 'number') return w.aquecimento;
  if (Array.isArray(w.aquecimento)) return w.aquecimento.reduce((s, x) => s + (x.duracao || 0), 0);
  return 0;
}

function cooldownDuration(w) {
  if (typeof w.arrefecimento === 'number') return w.arrefecimento;
  if (Array.isArray(w.arrefecimento)) return w.arrefecimento.reduce((s, x) => s + (x.duracao || 0), 0);
  return 5;
}

function calcTotal(w) {
  return warmupDuration(w) + w.blocos.reduce((s, b) => s + b.duracao + (b.descanso || 0), 0) + cooldownDuration(w);
}

function buildDefaultWarmupSteps(totalMin, tipo) {
  const isIntense = ['Threshold','Over-Under','VO2 Max','Anaerobic','Sprint'].includes(tipo);
  if (totalMin <= 5) return [{ duracao: totalMin, zona: 'z2_endurance' }];
  if (totalMin <= 7) return [
    { duracao: Math.floor(totalMin / 2), zona: 'z1_recovery' },
    { duracao: Math.ceil(totalMin / 2),  zona: 'z2_endurance' }
  ];
  const s1 = Math.round(totalMin * 0.35);
  const s2 = Math.round(totalMin * 0.35);
  const s3 = totalMin - s1 - s2;
  if (isIntense) {
    return [
      { duracao: s1, zona: 'z1_recovery' },
      { duracao: s2, zona: 'z2_endurance' },
      { duracao: s3, zona: 'z3_tempo' }
    ];
  }
  return [
    { duracao: s1, zona: 'z1_recovery' },
    { duracao: s2, zona: 'z2_endurance' },
    { duracao: s3, zona: 'z2_endurance' }
  ];
}

function sanitize(w, targetDuration) {
  const s = JSON.parse(JSON.stringify(w));
  if (Array.isArray(s.aquecimento)) {
    s.aquecimento = s.aquecimento.filter(x => ZONES[x.zona] && x.duracao >= 1);
    if (s.aquecimento.length === 0) s.aquecimento = [{ duracao: 8, zona: 'z2_endurance' }];
    const total = s.aquecimento.reduce((sum, x) => sum + x.duracao, 0);
    if (total < 5) s.aquecimento[s.aquecimento.length - 1].duracao += (5 - total);
    if (total > 12) {
      const factor = 12 / total;
      s.aquecimento = s.aquecimento.map(x => ({ ...x, duracao: Math.max(1, Math.round(x.duracao * factor)) }));
    }
  } else {
    const dur = Math.min(Math.max(s.aquecimento || 8, 5), 10);
    s.aquecimento = buildDefaultWarmupSteps(dur, s.tipo);
  }
  if (Array.isArray(s.arrefecimento)) {
    s.arrefecimento = s.arrefecimento.filter(x => ZONES[x.zona] && x.duracao >= 1);
    if (s.arrefecimento.length === 0) s.arrefecimento = [{ duracao: 5, zona: 'z1_recovery' }];
    const total = s.arrefecimento.reduce((sum, x) => sum + x.duracao, 0);
    if (total < 3) s.arrefecimento[s.arrefecimento.length - 1].duracao += (3 - total);
    if (total > 8) {
      const factor = 8 / total;
      s.arrefecimento = s.arrefecimento.map(x => ({ ...x, duracao: Math.max(1, Math.round(x.duracao * factor)) }));
    }
  } else {
    s.arrefecimento = [{ duracao: 5, zona: 'z1_recovery' }];
  }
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
      const canAdd = remaining > 0 ? Math.min(remaining, 20 - b.duracao) : Math.max(remaining, 1 - b.duracao);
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

function calcTSS(intervals) {
  return Math.round(intervals.reduce((s, i) => s + (i.duracao / 60) * Math.pow(i.ftp / 100, 2) * 100, 0));
}

function buildDescription(workout, intervals) {
  const warmupIntervals   = intervals.filter(i => i.tipo === 'warmup');
  const works             = intervals.filter(i => i.tipo === 'work');
  const cooldownIntervals = intervals.filter(i => i.tipo === 'cooldown');
  const desc0 = workout.blocos[0]?.descanso;
  let d = '';
  if (warmupIntervals.length === 1) {
    d += `<strong>Aquecimento:</strong> ${warmupIntervals[0].duracao}min @ ${warmupIntervals[0].ftp}% FTP<br>`;
  } else if (warmupIntervals.length > 1) {
    const steps = warmupIntervals.map(s => `${s.duracao}min @ ${s.ftp}% FTP`).join(' → ');
    d += `<strong>Aquecimento:</strong> ${steps}<br>`;
  }
  if (works.length === 1) {
    d += `<strong>Principal:</strong> ${works[0].duracao}min @ ${works[0].ftp}% FTP<br>`;
  } else if (desc0 && desc0 > 0) {
    d += `<strong>Principal:</strong> ${works.length}x (${works[0].duracao}min @ ${works[0].ftp}% FTP + ${desc0}min descanso)<br>`;
  } else {
    d += `<strong>Principal:</strong> ${works.length}x ${works[0].duracao}min @ ${works[0].ftp}% FTP<br>`;
  }
  if (cooldownIntervals.length === 1) {
    d += `<strong>Retorno:</strong> ${cooldownIntervals[0].duracao}min @ ${cooldownIntervals[0].ftp}% FTP`;
  } else if (cooldownIntervals.length > 1) {
    const steps = cooldownIntervals.map(s => `${s.duracao}min @ ${s.ftp}% FTP`).join(' → ');
    d += `<strong>Retorno:</strong> ${steps}`;
  }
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
  return { id: index + 1, type: typeMap[workout.tipo] || 'endurance', title: workout.tipo,
    description: buildDescription(workout, intervals), justificacao, explicacao_blocos: workout.explicacao_blocos || '', duration: total,
    power: avgPow, tss, intensity: avgInt, rawIntervals: intervals };
}

// ─── Wellness ─────────────────────────────────────────────────────────────────
function formatWellnessForPrompt(w) {
  if (!w) return '';
  const lines = [];
  if (w.sleepSecs) {
    const h = Math.floor(w.sleepSecs / 3600);
    const m = Math.floor((w.sleepSecs % 3600) / 60);
    lines.push('- Sono: ' + h + 'h' + m + 'min' + (w.sleepScore ? ' (score ' + w.sleepScore + '/100)' : ''));
  } else if (w.sleepScore) { lines.push('- Score sono: ' + w.sleepScore + '/100'); }
  if (w.hrv)            lines.push('- HRV: ' + w.hrv + 'ms');
  if (w.restingHR)      lines.push('- FC repouso: ' + w.restingHR + 'bpm');
  if (w.physicalEnergy) lines.push('- Energia fisica: ' + w.physicalEnergy + '/10');
  if (w.motivation)     lines.push('- Motivacao: ' + w.motivation + '/10');
  if (!lines.length) return '';
  const alerts = [];
  if (w.sleepSecs && w.sleepSecs < 21600) alerts.push('sono insuficiente (<6h)');
  if (w.hrv && w.hrv < 40) alerts.push('HRV baixo');
  if (w.physicalEnergy && w.physicalEnergy <= 4) alerts.push('energia fisica muito baixa');
  let result = '\n\nESTADO DE RECUPERACAO:\n' + lines.join('\n');
  if (alerts.length) result += '\n- ALERTAS: ' + alerts.join(', ') + ' -> treino mais leve';
  return result;
}

// ─── Prompt treinos ───────────────────────────────────────────────────────────
function buildPromptTreinos(tipos, athleteData, recentWorkouts, duration, wellnessData) {
  const tsb = Math.round((athleteData.ctl || 0) - (athleteData.atl || 0));
  const workoutsText = recentWorkouts.slice(0, 5).map(w => {
    const mins = Math.round((w.moving_time||0)/60);
    const tss  = Math.round(w.icu_training_load||0);
    const np   = Math.round(w.icu_weighted_avg_watts||0);
    const IF   = w.icu_intensity ? w.icu_intensity.toFixed(2) : null;
    const elev = w.total_elevation_gain ? Math.round(w.total_elevation_gain) + 'm D+' : null;
    const zona = !IF ? '' :
      IF >= 1.05 ? ' [acima threshold]' :
      IF >= 0.95 ? ' [threshold]' :
      IF >= 0.88 ? ' [sweet spot]' :
      IF >= 0.76 ? ' [tempo]' :
      IF >= 0.65 ? ' [endurance Z2]' : ' [recovery Z1]';
    return `- ${new Date(w.start_date_local).toLocaleDateString('pt-PT')}: ` +
      `${mins}min, NP ${np}W, TSS ${tss}` +
      (IF ? `, IF ${IF}${zona}` : '') +
      (elev ? `, ${elev}` : '') +
      (w.perceived_exertion ? `, RPE ${w.perceived_exertion}` : '') +
      (w.average_heartrate ? `, FC ${Math.round(w.average_heartrate)}bpm` : '');
  }).join('\n') || '- Sem dados';

  const tiposGuia = {
    'Recovery': { personalidade: 'Pedalada completamente suave e contínua, cadência alta (95+rpm), sem qualquer esforço. É descanso activo.', estrutura: 'Um único bloco longo a z1_recovery. Sem intervalos.', aquecimento_nota: 'Aquecimento muito suave z1, 3-5min.', blocos_guia: '1 bloco único de z1_recovery. Descanso: 0.' },
    'Endurance': { personalidade: 'Base aeróbica estável a Z2. Pode ter variações subtis dentro da zona para evitar monotonia.', estrutura: '2-3 blocos longos a z2_endurance. Transições suaves.', aquecimento_nota: 'Aquecimento progressivo z1→z2, 2 degraus, total 7-8min.', blocos_guia: '2-3 blocos de z2_endurance, 12-18min cada, descanso 0-1min.' },
    'Tempo': { personalidade: 'Esforço sustentado "comfortably hard". Pressão constante sem entrar em lactato.', estrutura: 'Blocos médios-longos a z3_tempo com descanso curto.', aquecimento_nota: 'Aquecimento progressivo z1→z2→z3, 3 degraus, total 8-10min.', blocos_guia: '3-4 blocos de z3_tempo, 8-12min cada, descanso 1-2min.' },
    'Sweet Spot': { personalidade: 'Zona de maior eficiência. Pode ter progressão de intensidade ao longo da sessão (88%→91%→94%).', estrutura: 'Blocos médios a z4_sweetspot com potência crescente.', aquecimento_nota: 'Aquecimento progressivo z1→z2→z3, 3 degraus, total 8-10min.', blocos_guia: '3-5 blocos de z4_sweetspot, 8-15min cada. Descanso 1-2min.' },
    'Threshold': { personalidade: 'Trabalho no limite do lactato. Pode incluir progressão dentro dos blocos (95%→105%). Exige concentração total.', estrutura: 'Blocos fortes a z5_threshold com boa recuperação.', aquecimento_nota: 'Aquecimento progressivo z1→z2→z3→z4, 3-4 degraus, total 10min.', blocos_guia: '3-5 blocos de z5_threshold, 6-12min cada. Descanso 2-3min.' },
    'Over-Under': { personalidade: 'Resistência ao lactato — alternar abaixo e acima do threshold. Simula acelerações e reacelerações do XCO.', estrutura: 'Alternância rigorosa z5_threshold (under) e z7_vo2max (over) em blocos curtos.', aquecimento_nota: 'Aquecimento progressivo z1→z2→z3→z4, 3-4 degraus, total 10min.', blocos_guia: 'Pares alternados: z5_threshold 2-4min + z7_vo2max 1-3min, repetidos 4-8x. Descanso 0 dentro do par, 2-3min entre pares.' },
    'VO2 Max': { personalidade: 'Intervalos que elevam o consumo de oxigénio ao máximo. Muito intenso mas curto. Recuperação completa entre repetições.', estrutura: 'Intervalos curtos e muito intensos a z7_vo2max com recuperação total.', aquecimento_nota: 'Aquecimento progressivo z1→z2→z3→z4, 3-4 degraus, total 10-12min.', blocos_guia: '5-8 blocos de z7_vo2max, 2-5min cada. Descanso 2-3min.' },
    'Anaerobic': { personalidade: 'Potência explosiva acima do VO2max. Curto, intenso. Simula as subidas explosivas do XCO.', estrutura: 'Muitos intervalos curtos a z8_anaerobic. Pode variar comprimento dos blocos.', aquecimento_nota: 'Aquecimento progressivo z1→z2→z3→z4, total 10-12min.', blocos_guia: '6-12 blocos de z8_anaerobic, 1-3min cada, descanso 2-3min.' },
    'Sprint': { personalidade: 'Sprints neuromusculares máximos. Muito curtos, máxima potência. Recuperação longa para manter qualidade.', estrutura: 'Sprints curtos a z9_sprint com recuperação muito mais longa.', aquecimento_nota: 'Aquecimento progressivo z1→z2→z3, total 12-15min.', blocos_guia: '6-10 blocos de z9_sprint, 1min cada, descanso 3min.' },
  };

  const tiposInfo = tipos.map(t => {
    const g = tiposGuia[t] || {};
    return `\nTREINO: ${t}\n- Personalidade: ${g.personalidade}\n- Estrutura: ${g.estrutura}\n- Aquecimento: ${g.aquecimento_nota}\n- Blocos: ${g.blocos_guia}`;
  }).join('\n');

  return `És um treinador profissional de ciclismo XCO. Gera exactamente ${tipos.length} treinos indoor DISTINTOS e estimulantes.

DADOS DO ATLETA:
- FTP: ${athleteData.ftp}W | eFTP: ${athleteData.eftp ? athleteData.eftp + 'W' : 'n/d'}
- Peso: ${athleteData.weight ? athleteData.weight + 'kg | W/kg: ' + (athleteData.ftp / athleteData.weight).toFixed(2) : 'n/d'}
- CTL: ${Math.round(athleteData.ctl||0)} | ATL: ${Math.round(athleteData.atl||0)} | TSB: ${tsb}
- Ramp Rate: ${athleteData.rampRate != null ? athleteData.rampRate.toFixed(1) + ' CTL/semana' : 'n/d'}${athleteData.rampRate > 5 ? ' ⚠️ carga elevada' : ''}
${tsb < -10 ? '- ATLETA FATIGADO: usa potências no limite inferior de cada zona' : ''}
${tsb > 15  ? '- ATLETA RECUPERADO: usa potências no limite superior de cada zona' : ''}

ÚLTIMOS TREINOS:
${workoutsText}${formatWellnessForPrompt(wellnessData)}

TIPOS A GERAR (exactamente estes ${tipos.length}): ${tipos.join(', ')}

════════════════════════════════════
REGRAS OBRIGATÓRIAS:
════════════════════════════════════

1. DURAÇÃO TOTAL = exactamente ${duration} minutos
   Σ(aquecimento[].duracao) + Σ(bloco.duracao + bloco.descanso) + Σ(arrefecimento[].duracao) = ${duration}
   VERIFICA a soma ANTES de responder!

2. AQUECIMENTO PROGRESSIVO: array de degraus com zona crescente
   - Cada degrau: {"duracao": N, "zona": "z_nome"}
   - Zonas crescentes (ex: z1→z2→z3) — NUNCA começa directamente em zona de trabalho
   - Total: 5-12min

3. ARREFECIMENTO: array de degraus decrescentes, total 4-6min

4. BLOCOS: máximo 20min cada. ÚLTIMO BLOCO: descanso sempre 0.

5. DESCANSO ENTRE BLOCOS: 0 a 3 minutos.

6. ZONAS válidas: z1_recovery, z2_endurance, z3_tempo, z4_sweetspot, z5_threshold, z6_overunder, z7_vo2max, z8_anaerobic, z9_sprint

GUIA POR TREINO:
${tiposInfo}

7. EXPLICAÇÃO DOS BLOCOS: inclui "explicacao_blocos" em cada treino com 1-2 frases sobre a lógica dos intervalos específicos gerados.

RESPONDE APENAS COM JSON VÁLIDO:
{"treinos":[{"tipo":"${tipos[0]}","aquecimento":[{"duracao":3,"zona":"z1_recovery"},{"duracao":3,"zona":"z2_endurance"},{"duracao":2,"zona":"z3_tempo"}],"arrefecimento":[{"duracao":3,"zona":"z2_endurance"},{"duracao":2,"zona":"z1_recovery"}],"duracao_total":${duration},"blocos":[{"duracao":10,"zona":"z4_sweetspot","descanso":2},{"duracao":10,"zona":"z4_sweetspot","descanso":0}]}]}`;
}

// ─── Prompt análise ───────────────────────────────────────────────────────────
function buildPromptAnalise(athleteData, recentWorkouts, tiposDisponiveis, wellnessData) {
  const tsb = Math.round((athleteData.ctl || 0) - (athleteData.atl || 0));
  const workoutsText = recentWorkouts.slice(0, 7).map(w => {
    const mins = Math.round((w.moving_time||0)/60);
    const tss  = Math.round(w.icu_training_load||0);
    const np   = Math.round(w.icu_weighted_avg_watts||0);
    const IF   = w.icu_intensity ? w.icu_intensity.toFixed(2) : null;
    const elev = w.total_elevation_gain ? Math.round(w.total_elevation_gain) + 'm D+' : null;
    const zona = !IF ? '' :
      IF >= 1.05 ? ' [acima threshold]' :
      IF >= 0.95 ? ' [threshold]' :
      IF >= 0.88 ? ' [sweet spot]' :
      IF >= 0.76 ? ' [tempo]' :
      IF >= 0.65 ? ' [endurance Z2]' : ' [recovery Z1]';
    return `- ${new Date(w.start_date_local).toLocaleDateString('pt-PT')}: ` +
      `${mins}min, NP ${np}W, TSS ${tss}` +
      (IF ? `, IF ${IF}${zona}` : '') +
      (elev ? `, ${elev}` : '') +
      (w.perceived_exertion ? `, RPE ${w.perceived_exertion}` : '');
  }).join('\n') || '- Sem dados';

  return `És um treinador de ciclismo. Analisa os dados e faz recomendações.

DADOS: FTP ${athleteData.ftp}W${athleteData.weight ? ' (' + (athleteData.ftp/athleteData.weight).toFixed(2) + ' W/kg)' : ''}, Peso ${athleteData.weight ? athleteData.weight + 'kg' : 'n/d'}, CTL ${Math.round(athleteData.ctl||0)}, ATL ${Math.round(athleteData.atl||0)}, TSB ${tsb}
TREINOS RECENTES:\n${workoutsText}${formatWellnessForPrompt(wellnessData)}
TREINOS DISPONÍVEIS: ${tiposDisponiveis.join(', ')}

Responde APENAS com JSON:
{"recomendado":"Sweet Spot","justificacao_detalhada":"...mínimo 3 frases...","analise_geral":"...","justificacoes":{"Recovery":"...","Endurance":"...","Tempo":"...","Sweet Spot":"...","Threshold":"...","Over-Under":"...","VO2 Max":"...","Anaerobic":"...","Sprint":"..."}}`;
}

// ─── Fallback ─────────────────────────────────────────────────────────────────
function getFallbackTreino(tipo, duration) {
  const warmupMap = { 'Recovery':5,'Endurance':7,'Tempo':9,'Sweet Spot':9,'Threshold':10,'Over-Under':10,'VO2 Max':10,'Anaerobic':10,'Sprint':12 };
  const warmupTotal = warmupMap[tipo] || 8;
  const cooldown = 5;
  const workTime = duration - warmupTotal - cooldown;
  const aquecimento = buildDefaultWarmupSteps(warmupTotal, tipo);
  const arrefecimento = [{ duracao: 5, zona: 'z1_recovery' }];

  function makeBlocos(zona, numBlocos, descanso) {
    const totalDescanso = descanso * (numBlocos - 1);
    const totalWork = workTime - totalDescanso;
    if (totalWork <= 0) return [{ duracao: workTime, zona, descanso: 0 }];
    const blockSize = Math.min(Math.floor(totalWork / numBlocos), 20);
    const remainder = totalWork - blockSize * numBlocos;
    return Array.from({ length: numBlocos }, (_, i) => ({
      duracao: i === 0 ? blockSize + remainder : blockSize,
      zona,
      descanso: i < numBlocos - 1 ? descanso : 0
    }));
  }

  let blocos;
  if (tipo === 'Over-Under') {
    const pairs = Math.max(1, Math.floor(workTime / 10));
    blocos = [];
    for (let i = 0; i < pairs; i++) {
      blocos.push({ duracao: 4, zona: 'z5_threshold', descanso: 0 });
      blocos.push({ duracao: 3, zona: 'z7_vo2max', descanso: i < pairs - 1 ? 3 : 0 });
    }
    const soma = warmupTotal + blocos.reduce((s, b) => s + b.duracao + b.descanso, 0) + cooldown;
    if (soma !== duration && blocos.length > 0) blocos[0].duracao += (duration - soma);
  } else {
    const cfgMap = { 'Recovery':{zona:'z1_recovery',num:1,desc:0},'Endurance':{zona:'z2_endurance',num:2,desc:0},'Tempo':{zona:'z3_tempo',num:3,desc:2},'Sweet Spot':{zona:'z4_sweetspot',num:3,desc:2},'Threshold':{zona:'z5_threshold',num:4,desc:3},'VO2 Max':{zona:'z7_vo2max',num:5,desc:3},'Anaerobic':{zona:'z8_anaerobic',num:6,desc:3},'Sprint':{zona:'z9_sprint',num:8,desc:3} };
    const cfg = cfgMap[tipo] || cfgMap['Endurance'];
    blocos = makeBlocos(cfg.zona, cfg.num, cfg.desc);
  }
  return { tipo, aquecimento, arrefecimento, duracao_total: duration, blocos };
}

// ─── Processar grupo ──────────────────────────────────────────────────────────
async function processGrupo(tipos, athleteData, recentWorkouts, duration, aiConfig, wellnessData) {
  try {
    const prompt = buildPromptTreinos(tipos, athleteData, recentWorkouts, duration, wellnessData);
    const parsed = await callAI(prompt, aiConfig);
    const treinos = parsed.treinos || [];
    return tipos.map(tipo => {
      const encontrado = treinos.filter(validateWorkout).find(w => w.tipo === tipo);
      if (encontrado) return sanitize(encontrado, duration);
      const w = sanitize(getFallbackTreino(tipo, duration), duration);
      w.isFallback = true;
      return w;
    });
  } catch (err) {
    console.error(`Erro grupo [${tipos.join(', ')}]:`, err.message);
    return tipos.map(tipo => { const w = sanitize(getFallbackTreino(tipo, duration), duration); w.isFallback = true; return w; });
  }
}

async function processAnalise(athleteData, recentWorkouts, tiposDisponiveis, aiConfig, wellnessData) {
  try {
    const prompt = buildPromptAnalise(athleteData, recentWorkouts, tiposDisponiveis, wellnessData);
    return await callAI(prompt, aiConfig);
  } catch (err) {
    const tsb = Math.round((athleteData.ctl || 0) - (athleteData.atl || 0));
    let recomendado = tsb < -10 ? 'Recovery' : tsb > 15 ? 'Threshold' : tsb > 5 ? 'Sweet Spot' : 'Endurance';
    return { recomendado, justificacao_detalhada: `TSB ${tsb}: ${recomendado} recomendado.`, analise_geral: `TSB: ${tsb}`, justificacoes: { 'Recovery':'Recuperação activa.','Endurance':'Base aeróbica.','Tempo':'Limiar aeróbico.','Sweet Spot':'Eficiência máxima.','Threshold':'Limiar funcional.','Over-Under':'Resistência ao lactato.','VO2 Max':'Consumo de oxigénio.','Anaerobic':'Potência explosiva.','Sprint':'Sistema neuromuscular.' }, isFallback: true };
  }
}

// ─── Handler ──────────────────────────────────────────────────────────────────
exports.handler = async function(event, context) {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Content-Type': 'application/json' };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers, body: JSON.stringify({ error: 'Método não permitido' }) };

  const parsedBody = JSON.parse(event.body || '{}');
  const { athleteData, recentWorkouts, duration = 60, model = 'gemini-2.5-flash', provider = 'google', wellnessData = null } = parsedBody;
  const ftp = athleteData?.ftp;

  const API_KEYS = { google: process.env.GOOGLE_API_KEY, groq: process.env.GROQ_API_KEY, mistral: process.env.MISTRAL_API_KEY, cerebras: process.env.CEREBRAS_API_KEY };
  const apiKey = API_KEYS[provider];
  const aiConfig = { model, provider, apiKey };

  if (!ftp || ftp < 100 || ftp > 500) return { statusCode: 400, headers, body: JSON.stringify({ error: 'FTP inválido.' }) };
  if (!apiKey) return { statusCode: 500, headers, body: JSON.stringify({ error: `API Key para ${provider} não configurada.` }) };

  const grupos = [['Recovery','Endurance','Tempo'],['Sweet Spot','Threshold','Over-Under'],['VO2 Max','Anaerobic','Sprint']];
  const todosOsTipos = grupos.flat();

  const [g1, g2] = await Promise.all([
    processGrupo(grupos[0], athleteData, recentWorkouts||[], duration, aiConfig, wellnessData),
    processGrupo(grupos[1], athleteData, recentWorkouts||[], duration, aiConfig, wellnessData)
  ]);
  await new Promise(r => setTimeout(r, 2000));
  const [g3, analise] = await Promise.all([
    processGrupo(grupos[2], athleteData, recentWorkouts||[], duration, aiConfig, wellnessData),
    processAnalise(athleteData, recentWorkouts||[], todosOsTipos, aiConfig, wellnessData)
  ]);

  const todosTreinos = [...g1, ...g2, ...g3];
  const recommendations = todosTreinos.map((w, i) => {
    const justificacao = analise.justificacoes?.[w.tipo] || '';
    const intervals = buildIntervals(w, ftp);
    const rec = toFrontend(w, intervals, ftp, i, justificacao);
    if (w.isFallback || analise.isFallback) rec.isFallback = true;
    return rec;
  });

  const recomendadoIdx = recommendations.findIndex(r => r.title === analise.recomendado);
  if (recomendadoIdx >= 0) recommendations[recomendadoIdx].isRecomendado = true;

  return { statusCode: 200, headers, body: JSON.stringify({ recommendations, analise: { recomendado: analise.recomendado, justificacao_detalhada: analise.justificacao_detalhada, analise_geral: analise.analise_geral }, debug: { total: recommendations.length, ftp, duration } }) };
};
