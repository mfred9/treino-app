export const config = { api: { bodyParser: true } };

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
      if ((res.status === 429 || res.status === 503) && tentativa < 1) {
        clearTimeout(timer);
        await new Promise(r => setTimeout(r, 2000));
        return callAI(prompt, cfg, tentativa+1);
      }
      // Fallback para Flash-Lite se continua a falhar
      if ((res.status === 429 || res.status === 503) && tentativa >= 1) {
        const fallbackModel = 'gemini-2.5-flash-lite';
        console.log(`Gemini ${res.status} tentativa ${tentativa} — fallback: ${fallbackModel}`);
        const fallbackCfg = { ...cfg, model: fallbackModel };
        clearTimeout(timer);
        return callAI(prompt, fallbackCfg, 0);
      }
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

function randomBetween(min, max) {
  return Math.round(Math.random() * (max - min) + min);
}

function getZonePower(zona) {
  const z = ZONES[zona];
  return z ? randomBetween(z.min, z.max) : 60;
}

// ─── Validação ────────────────────────────────────────────────────────────────
// aquecimento pode ser number (legado) ou array de degraus [{duracao, zona}]
function validateWorkout(w) {
  if (!w || typeof w.tipo !== 'string') return false;
  if (typeof w.duracao_total !== 'number') return false;
  // aquecimento: number ou array
  if (typeof w.aquecimento !== 'number' && !Array.isArray(w.aquecimento)) return false;
  if (typeof w.arrefecimento !== 'number' && !Array.isArray(w.arrefecimento)) return false;
  if (!Array.isArray(w.blocos) || w.blocos.length === 0) return false;
  for (const b of w.blocos) {
    if (typeof b.duracao !== 'number') return false;
    if (!ZONES[b.zona]) return false;
    if (b.descanso !== undefined && typeof b.descanso !== 'number') return false;
  }
  // validar degraus de aquecimento se for array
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

function sanitize(w, targetDuration) {
  const s = JSON.parse(JSON.stringify(w));

  // Normalizar aquecimento: se array, validar zonas; se number, converter para degraus padrão
  if (Array.isArray(s.aquecimento)) {
    s.aquecimento = s.aquecimento.filter(x => ZONES[x.zona] && x.duracao >= 1);
    if (s.aquecimento.length === 0) s.aquecimento = [{ duracao: 8, zona: 'z2_endurance' }];
    // limitar total aquecimento a 5-12min
    const total = s.aquecimento.reduce((sum, x) => sum + x.duracao, 0);
    if (total < 5) s.aquecimento[s.aquecimento.length - 1].duracao += (5 - total);
    if (total > 12) {
      const factor = 12 / total;
      s.aquecimento = s.aquecimento.map(x => ({ ...x, duracao: Math.max(1, Math.round(x.duracao * factor)) }));
    }
  } else {
    const dur = Math.min(Math.max(s.aquecimento || 8, 5), 10);
    // converter number em degraus simples
    s.aquecimento = buildDefaultWarmupSteps(dur, s.tipo);
  }

  // Normalizar arrefecimento: se array, manter; se number, converter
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

  // Se não há blocos válidos, criar um bloco padrão
  if (s.blocos.length === 0) {
    s.blocos = [{ zona: 'z2_endurance', duracao: 10, descanso: 0 }];
  }

  // Calcular espaço disponível para blocos
  const wuDur   = s.aquecimento.reduce((sum, x) => sum + x.duracao, 0);
  const cdDur   = s.arrefecimento.reduce((sum, x) => sum + x.duracao, 0);
  const workBudget = targetDuration - wuDur - cdDur;

  if (workBudget <= 0) {
    // Aquecimento + arrefecimento já excedem o target — reduzir ambos
    const scale = targetDuration / (wuDur + cdDur + 5);
    s.aquecimento = s.aquecimento.map(x => ({ ...x, duracao: Math.max(1, Math.round(x.duracao * scale)) }));
    s.arrefecimento = [{ duracao: Math.max(1, Math.round(cdDur * scale)), zona: 'z1_recovery' }];
    s.blocos = [{ zona: s.blocos[0].zona, duracao: targetDuration - s.aquecimento.reduce((sum,x)=>sum+x.duracao,0) - s.arrefecimento[0].duracao, descanso: 0 }];
  } else {
    // Ajustar número de blocos para caber no workBudget
    const blocoRef = s.blocos[0];
    const duracaoPorBloco = blocoRef.duracao + (blocoRef.descanso || 0);

    if (duracaoPorBloco > 0) {
      // Quantos blocos cabem exactamente?
      let numBlocos = Math.floor(workBudget / duracaoPorBloco);
      if (numBlocos < 1) numBlocos = 1;

      // Reconstruir blocos com o número correcto
      const zonaRef = s.blocos[0].zona;
      const descRef = s.blocos[0].descanso || 0;
      const durRef  = Math.min(blocoRef.duracao, 20);

      s.blocos = Array.from({ length: numBlocos }, (_, i) => ({
        zona:     zonaRef,
        duracao:  durRef,
        descanso: i < numBlocos - 1 ? descRef : 0  // último bloco sem descanso
      }));

      // Ajuste fino para fechar exactamente o target
      let remaining = targetDuration - wuDur - cdDur
        - s.blocos.reduce((sum, b) => sum + b.duracao + b.descanso, 0);

      // Distribuir remaining pelos blocos
      for (let i = 0; i < s.blocos.length && remaining !== 0; i++) {
        const b = s.blocos[i];
        const canAdd = remaining > 0
          ? Math.min(remaining, 20 - b.duracao)
          : Math.max(remaining, 1 - b.duracao);
        b.duracao += canAdd;
        remaining -= canAdd;
      }

      // Se ainda sobra, adicionar ao arrefecimento
      remaining = targetDuration - wuDur - s.blocos.reduce((sum,b)=>sum+b.duracao+b.descanso,0) - cdDur;
      if (remaining !== 0 && s.arrefecimento.length > 0) {
        s.arrefecimento[s.arrefecimento.length-1].duracao = Math.max(1,
          s.arrefecimento[s.arrefecimento.length-1].duracao + remaining);
      }
    }
  }

  s.duracao_total = targetDuration;
  s.duracao_total = calcTotal(s);
  return s;
}

// Gerar degraus de aquecimento padrão quando a IA não devolveu array
function buildDefaultWarmupSteps(totalMin, tipo) {
  const isIntense = ['Threshold','Over-Under','VO2 Max','Anaerobic','Sprint'].includes(tipo);
  if (totalMin <= 5) return [{ duracao: totalMin, zona: 'z2_endurance' }];
  if (totalMin <= 7) return [
    { duracao: Math.floor(totalMin / 2), zona: 'z1_recovery' },
    { duracao: Math.ceil(totalMin / 2),  zona: 'z2_endurance' }
  ];
  // 8-12min: 3 degraus progressivos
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

// ─── Build intervals ──────────────────────────────────────────────────────────
function buildIntervals(workout, ftp) {
  const intervals = [];

  // Aquecimento progressivo (array de degraus)
  const warmupSteps = Array.isArray(workout.aquecimento)
    ? workout.aquecimento
    : buildDefaultWarmupSteps(workout.aquecimento || 8, workout.tipo);

  warmupSteps.forEach((step, i) => {
    const ftpPct = getZonePower(step.zona);
    intervals.push({ tipo: 'warmup', duracao: step.duracao, ftp: ftpPct, power: Math.round(ftp * ftpPct / 100), step: i + 1 });
  });

  // Blocos principais
  workout.blocos.forEach(b => {
    const ftpPct = getZonePower(b.zona);
    intervals.push({ tipo: 'work', duracao: b.duracao, ftp: ftpPct, power: Math.round(ftp * ftpPct / 100), zona: b.zona });
    if (b.descanso && b.descanso > 0) {
      intervals.push({ tipo: 'recovery', duracao: b.descanso, ftp: 55, power: Math.round(ftp * 0.55) });
    }
  });

  // Arrefecimento (pode ser array ou número)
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
  const warmupIntervals  = intervals.filter(i => i.tipo === 'warmup');
  const works            = intervals.filter(i => i.tipo === 'work');
  const cooldownIntervals = intervals.filter(i => i.tipo === 'cooldown');
  const desc0 = workout.blocos[0]?.descanso;

  let d = '';

  // Aquecimento progressivo
  if (warmupIntervals.length === 1) {
    d += `<strong>Aquecimento:</strong> ${warmupIntervals[0].duracao}min @ ${warmupIntervals[0].ftp}% FTP<br>`;
  } else if (warmupIntervals.length > 1) {
    const steps = warmupIntervals.map(s => `${s.duracao}min @ ${s.ftp}% FTP`).join(' → ');
    d += `<strong>Aquecimento:</strong> ${steps}<br>`;
  }

  // Principal
  if (works.length === 1) {
    d += `<strong>Principal:</strong> ${works[0].duracao}min @ ${works[0].ftp}% FTP<br>`;
  } else if (desc0 && desc0 > 0) {
    d += `<strong>Principal:</strong> ${works.length}x (${works[0].duracao}min @ ${works[0].ftp}% FTP + ${desc0}min descanso)<br>`;
  } else {
    d += `<strong>Principal:</strong> ${works.length}x ${works[0].duracao}min @ ${works[0].ftp}% FTP<br>`;
  }

  // Arrefecimento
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
  return {
    id: index + 1,
    type: typeMap[workout.tipo] || 'endurance',
    title: workout.tipo,
    description: buildDescription(workout, intervals),
    justificacao,
    explicacao_blocos: workout.explicacao_blocos || '',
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
  const workoutsText = recentWorkouts.slice(0, 5).map(w => {
    const mins = Math.round((w.moving_time||0)/60);
    const tss  = Math.round(w.icu_training_load||0);
    const np   = Math.round(w.icu_weighted_avg_watts||0);
    const IF   = w.icu_intensity ? w.icu_intensity.toFixed(2) : null;
    const elev = w.total_elevation_gain ? Math.round(w.total_elevation_gain) + 'm D+' : null;
    // Inferir intensidade pelo IF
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
    'Recovery': {
      personalidade: 'Pedalada completamente suave e contínua, sem qualquer esforço. Cadência alta (95+rpm), sem variação de intensidade. É descanso activo, não treino.',
      estrutura: 'Um único bloco longo contínuo a z1_recovery. Sem intervalos, sem variação. Aquecimento e arrefecimento também a z1.',
      aquecimento_nota: 'Aquecimento muito suave em z1_recovery, 3-5min. Directo e simples.',
      blocos_guia: '1 bloco único de z1_recovery que preenche quase todo o tempo (menos aquecimento+arrefecimento). Descanso: 0.',
    },
    'Endurance': {
      personalidade: 'Base aeróbica de longo prazo. Estável e constante a Z2. Pode ter variações subtis de intensidade dentro da zona para evitar monotonia, mas sem esforços acima de Z2.',
      estrutura: '2-3 blocos longos a z2_endurance, podendo variar entre 65% e 75% FTP. Transições suaves.',
      aquecimento_nota: 'Aquecimento progressivo z1→z2, 2-3 degraus, total 7-8min.',
      blocos_guia: '2-3 blocos de z2_endurance, 12-18min cada, descanso 0-1min.',
    },
    'Tempo': {
      personalidade: 'Esforço sustentado "comfortably hard". Sensação de pressão constante sem nunca entrar em lactato. Blocos longos e estáveis a Z3.',
      estrutura: 'Blocos médios-longos a z3_tempo com descanso curto. Potência estável e consistente.',
      aquecimento_nota: 'Aquecimento progressivo z1→z2→z3, 3 degraus, total 8-10min.',
      blocos_guia: '3-4 blocos de z3_tempo, 8-12min cada, descanso 1-2min.',
    },
    'Sweet Spot': {
      personalidade: 'A zona de maior eficiência — alta intensidade com fadiga moderada. Pode ter variações entre 88% e 94% para simular ritmo de corrida XCO. Blocos que "mordem" mas são sustentáveis.',
      estrutura: 'Blocos médios a z4_sweetspot com potência que sobe ligeiramente ao longo da sessão (ex: 88% → 91% → 94%). Descanso curto.',
      aquecimento_nota: 'Aquecimento progressivo z1→z2→z3, 3 degraus, total 8-10min.',
      blocos_guia: '3-5 blocos de z4_sweetspot, 8-15min cada (pode aumentar ou diminuir ao longo). Descanso 1-2min.',
    },
    'Threshold': {
      personalidade: 'Trabalho directamente no limite do lactato. Blocos que exigem concentração total. Pode incluir progressão de potência dentro dos blocos (começar a 95% e terminar a 105%) para simular fadiga acumulada de corrida.',
      estrutura: 'Blocos fortes a z5_threshold com boa recuperação entre eles. Potência precisa, sem desvios.',
      aquecimento_nota: 'Aquecimento progressivo z1→z2→z3→z4, 3-4 degraus, total 10min.',
      blocos_guia: '3-5 blocos de z5_threshold, 6-12min cada. Descanso 2-3min.',
    },
    'Over-Under': {
      personalidade: 'Treino de resistência ao lactato — alternar abaixo e acima do threshold para treinar a capacidade de recuperar em movimento. Simula acelerações e reacelerações do XCO.',
      estrutura: 'Alternância rigorosa entre z5_threshold (under) e z7_vo2max (over) em blocos curtos e iguais. Ex: 3min threshold + 2min VO2max repetido.',
      aquecimento_nota: 'Aquecimento progressivo z1→z2→z3→z4, 3-4 degraus, total 10min.',
      blocos_guia: 'Pares alternados: z5_threshold 2-4min depois z7_vo2max 1-3min, repetidos 4-8x. Descanso 0 DENTRO do par, 2-3min ENTRE pares.',
    },
    'VO2 Max': {
      personalidade: 'Intervalos que elevam o consumo de oxigénio ao máximo. Muito intenso mas curto. Sensação de "não consigo respirar mais". Completo entre repetições.',
      estrutura: 'Intervalos curtos e muito intensos a z7_vo2max com recuperação completa. Tempo de trabalho = tempo de recuperação ou mais.',
      aquecimento_nota: 'Aquecimento progressivo z1→z2→z3→z4, 3-4 degraus mais 1-2 activações curtas a z7 (30seg), total 10-12min.',
      blocos_guia: '5-8 blocos de z7_vo2max, 2-5min cada. Descanso 2-3min entre blocos.',
    },
    'Anaerobic': {
      personalidade: 'Potência explosiva acima do VO2max. Curto, intenso, recuperação relativamente curta para acumular stress metabólico. Simula as subidas explosivas do XCO.',
      estrutura: 'Muitos intervalos curtos a z8_anaerobic com recuperação moderada. Pode incluir variação de comprimento (alguns 1min, alguns 2min).',
      aquecimento_nota: 'Aquecimento progressivo z1→z2→z3→z4, com 2-3 activações a z8 de 15-20seg no final. Total 10-12min.',
      blocos_guia: '6-12 blocos de z8_anaerobic, 1-3min cada, descanso 2-3min. Pode variar duração dos blocos.',
    },
    'Sprint': {
      personalidade: 'Sprints neuromusculares máximos. Muito curtos, máxima potência possível. Recuperação longa para manter qualidade do sprint. Cada sprint deve ser dado ao máximo.',
      estrutura: 'Sprints curtos a z9_sprint com recuperação muito mais longa que o sprint. Qualidade > quantidade.',
      aquecimento_nota: 'Aquecimento progressivo z1→z2→z3, depois 3-4 sprints de activação curtos (10-15seg) com 2min descanso. Total 12-15min.',
      blocos_guia: '6-10 blocos de z9_sprint, 0.5-1min cada (usa 1 para ter números inteiros), descanso 3min.',
    },
  };

  const tiposInfo = tipos.map(t => {
    const g = tiposGuia[t] || {};
    return `
TREINO: ${t}
- Personalidade: ${g.personalidade || ''}
- Estrutura: ${g.estrutura || ''}
- Aquecimento: ${g.aquecimento_nota || 'Progressivo z1→z2, 2-3 degraus'}
- Blocos: ${g.blocos_guia || ''}`;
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
   VERIFICA a soma ANTES de responder! Se não fechar, ajusta o último bloco.

2. AQUECIMENTO PROGRESSIVO: array de degraus com zona crescente
   - Cada degrau: {"duracao": N, "zona": "z_nome"}
   - Zonas crescentes (ex: z1 → z2 → z3) — NUNCA começa directamente em zona de trabalho
   - Total: 5-12min dependendo da intensidade (ver guia abaixo)

3. ARREFECIMENTO: array de degraus decrescentes
   - Pode ser 1 degrau ou múltiplos (ex: z2 → z1)
   - Total: 4-6min

4. BLOCOS DE TRABALHO: máximo 20 minutos cada

5. DESCANSO ENTRE BLOCOS: 0 a 3 minutos. ÚLTIMO BLOCO: descanso sempre 0.

6. ZONAS válidas: z1_recovery, z2_endurance, z3_tempo, z4_sweetspot,
   z5_threshold, z6_overunder, z7_vo2max, z8_anaerobic, z9_sprint

GUIA POR TREINO:
${tiposInfo}

7. EXPLICAÇÃO DOS BLOCOS: para cada treino, inclui um campo "explicacao_blocos" com 1-2 frases que expliquem a lógica dos intervalos específicos gerados — porquê esse número de repetições, essa duração, essa intensidade.

RESPONDE APENAS COM JSON VÁLIDO, sem texto antes ou depois:
{
  "treinos": [
    {
      "tipo": "${tipos[0]}",
      "explicacao_blocos": "3 blocos de 15min porque permitem acumular tempo significativo em sweet spot sem fadiga excessiva. A progressão de potência (88%→92%→94%) simula a fadiga acumulada de corrida XCO.",
      "aquecimento": [
        {"duracao": 3, "zona": "z1_recovery"},
        {"duracao": 3, "zona": "z2_endurance"},
        {"duracao": 2, "zona": "z3_tempo"}
      ],
      "arrefecimento": [
        {"duracao": 3, "zona": "z2_endurance"},
        {"duracao": 2, "zona": "z1_recovery"}
      ],
      "duracao_total": ${duration},
      "blocos": [
        {"duracao": 10, "zona": "z4_sweetspot", "descanso": 2},
        {"duracao": 10, "zona": "z4_sweetspot", "descanso": 0}
      ]
    }
  ]
}`;
}

// ─── Prompt análise (4ª chamada) ─────────────────────────────────────────────
function buildPromptAnalise(athleteData, recentWorkouts, tiposDisponiveis, wellnessData = null) {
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

  const wpkg = athleteData.weight ? (athleteData.ftp / athleteData.weight).toFixed(2) : null;

  return `És um treinador profissional de ciclismo experiente. Analisa os dados do atleta e faz recomendações.

DADOS DO ATLETA:
- FTP: ${athleteData.ftp}W${wpkg ? ' (' + wpkg + ' W/kg)' : ''} | eFTP: ${athleteData.eftp ? athleteData.eftp + 'W' : 'n/d'}
- Peso: ${athleteData.weight ? athleteData.weight + 'kg' : 'n/d'}
- CTL (fitness 30 dias): ${Math.round(athleteData.ctl||0)}
- ATL (fadiga 7 dias): ${Math.round(athleteData.atl||0)}
- TSB (forma): ${tsb} ${tsb > 10 ? '(bem recuperado)' : tsb < -10 ? '(fatigado)' : '(neutro)'}
- Ramp Rate: ${athleteData.rampRate != null ? athleteData.rampRate.toFixed(1) + ' CTL/semana' : 'n/d'}${athleteData.rampRate > 5 ? ' ⚠️ carga elevada' : ''}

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

// ─── Fallback por tipo ────────────────────────────────────────────────────────
function getFallbackTreino(tipo, duration) {
  const warmupMap = {
    'Recovery': 5, 'Endurance': 7, 'Tempo': 9, 'Sweet Spot': 9,
    'Threshold': 10, 'Over-Under': 10, 'VO2 Max': 10, 'Anaerobic': 10, 'Sprint': 12
  };
  const warmupTotal = warmupMap[tipo] || 8;
  const cooldown    = 5;
  const workTime    = duration - warmupTotal - cooldown;

  // Aquecimento progressivo por tipo
  const aquecimento = buildDefaultWarmupSteps(warmupTotal, tipo);
  // Arrefecimento simples
  const arrefecimento = [{ duracao: 5, zona: 'z1_recovery' }];

  function makeBlocos(zona, numBlocos, descanso) {
    const totalDescanso = descanso * (numBlocos - 1);
    const totalWork     = workTime - totalDescanso;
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
    const pairWork  = 4 + 3;
    const pairRest  = 3;
    const pairTotal = pairWork + pairRest;
    const pairs     = Math.max(1, Math.floor(workTime / pairTotal));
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
    const cfg = cfgMap[tipo] || cfgMap['Endurance'];
    blocos = makeBlocos(cfg.zona, cfg.num, cfg.desc);
  }

  return { tipo, aquecimento, arrefecimento, duracao_total: duration, blocos };
}

// ─── Processar grupo de treinos ───────────────────────────────────────────────
async function processGrupo(tipos, athleteData, recentWorkouts, duration, aiConfig, wellnessData = null) {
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
  try {
    const prompt = buildPromptAnalise(athleteData, recentWorkouts, tiposDisponiveis, wellnessData);
    const parsed = await callAI(prompt, aiConfig);
    return parsed;
  } catch (err) {
    console.error('Erro na análise:', err.message);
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
        'Recovery': 'Pedalada suave a 50-60% FTP que acelera a recuperação activa sem stress adicional.',
        'Endurance': 'Trabalho aeróbico base a 65-75% FTP que desenvolve a eficiência mitocondrial.',
        'Tempo': 'Esforço sustentado a 76-87% FTP que melhora o limiar aeróbico.',
        'Sweet Spot': 'Zona de maior retorno por esforço — 88-94% FTP que eleva o FTP com stress moderado.',
        'Threshold': 'Trabalho directamente no FTP (95-105%) que eleva o limiar funcional.',
        'Over-Under': 'Alternância entre threshold e VO2max que treina a recuperação a altas intensidades.',
        'VO2 Max': 'Intervalos curtos e intensos a 108-120% FTP que elevam o consumo máximo de oxigénio.',
        'Anaerobic': 'Esforços explosivos a 121-150% FTP que desenvolvem a capacidade anaeróbica.',
        'Sprint': 'Sprints máximos acima de 150% FTP que desenvolvem o sistema neuromuscular.'
      },
      isFallback: true
    };
  }
}

// ─── Handler principal ────────────────────────────────────────────────────────
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  const parsedBody = req.body;
  if (!parsedBody) return res.status(400).json({ error: 'Body inválido' });

  const { athleteData, recentWorkouts, duration = 60, model = 'gemini-2.5-flash', provider = 'google', wellnessData = null } = parsedBody;
  const ftp = athleteData?.ftp;

  const API_KEYS = { google: process.env.GOOGLE_API_KEY, groq: process.env.GROQ_API_KEY, mistral: process.env.MISTRAL_API_KEY, cerebras: process.env.CEREBRAS_API_KEY };
  const apiKey = API_KEYS[provider];
  const aiConfig = { model, provider, apiKey };

  if (!ftp || ftp < 100 || ftp > 500)
    return res.status(400).json({ error: 'FTP inválido. Introduz o teu FTP no campo acima.' });

  if (!apiKey)
    return res.status(500).json({ error: `API Key para ${provider} não configurada.` });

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

  const recommendations = todosTreinos.map((w, i) => {
    const justificacao = analise.justificacoes?.[w.tipo] || '';
    const intervals    = buildIntervals(w, ftp);
    const rec          = toFrontend(w, intervals, ftp, i, justificacao);
    if (w.isFallback || analise.isFallback) rec.isFallback = true;
    return rec;
  });

  const recomendadoIdx = recommendations.findIndex(r => r.title === analise.recomendado);
  if (recomendadoIdx >= 0) {
    recommendations[recomendadoIdx].isRecomendado = true;
  }

  return res.status(200).json({
    recommendations,
    analise: {
      recomendado: analise.recomendado,
      justificacao_detalhada: analise.justificacao_detalhada,
      analise_geral: analise.analise_geral
    },
    debug: { total: recommendations.length, ftp, duration }
  });
}
