const fetch = require('node-fetch');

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

function calcTotalFromWorkout(w) {
  const work = w.blocos.reduce((s, b) => s + b.duracao + (b.descanso || 0), 0);
  return w.aquecimento + work + w.arrefecimento;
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

  // Ajustar para fechar na duração certa
  let remaining = targetDuration - calcTotalFromWorkout(s);
  if (remaining !== 0 && s.blocos.length > 0) {
    for (let i = 0; i < s.blocos.length && remaining !== 0; i++) {
      const b = s.blocos[i];
      const maxAdd = 20 - b.duracao;
      const canAdd = remaining > 0
        ? Math.min(remaining, maxAdd)
        : Math.max(remaining, 1 - b.duracao);
      b.duracao += canAdd;
      remaining -= canAdd;
    }
  }

  s.duracao_total = calcTotalFromWorkout(s);
  return s;
}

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

function calcTSS(intervals, ftp) {
  return Math.round(intervals.reduce((s, i) => s + (i.duracao / 60) * Math.pow(i.ftp / 100, 2) * 100, 0));
}

function buildDescription(workout, intervals) {
  const warmup   = intervals.find(i => i.tipo === 'warmup');
  const works    = intervals.filter(i => i.tipo === 'work');
  const cooldown = intervals.find(i => i.tipo === 'cooldown');
  const firstDescanso = workout.blocos[0]?.descanso;
  let d = '';
  if (warmup) d += `<strong>Aquecimento:</strong> ${warmup.duracao}min @ ${warmup.ftp}% FTP<br>`;
  if (works.length === 1) {
    d += `<strong>Principal:</strong> ${works[0].duracao}min @ ${works[0].ftp}% FTP<br>`;
  } else if (firstDescanso && firstDescanso > 0) {
    d += `<strong>Principal:</strong> ${works.length}x (${works[0].duracao}min @ ${works[0].ftp}% FTP + ${firstDescanso}min descanso)<br>`;
  } else {
    d += `<strong>Principal:</strong> ${works.length}x ${works[0].duracao}min @ ${works[0].ftp}% FTP<br>`;
  }
  if (cooldown) d += `<strong>Retorno:</strong> ${cooldown.duracao}min @ ${cooldown.ftp}% FTP`;
  return d;
}

function toFrontend(workout, intervals, ftp, index) {
  const total  = intervals.reduce((s, i) => s + i.duracao, 0);
  const tss    = calcTSS(intervals, ftp);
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
    duration: total,
    power: avgPow,
    tss,
    intensity: avgInt,
    rawIntervals: intervals
  };
}

// ─── Prompt para grupo de 3 treinos ───────────────────────────────────────────
function buildPrompt(tipos, athleteData, recentWorkouts, duration) {
  const tsb = Math.round((athleteData.ctl || 0) - (athleteData.atl || 0));
  const workoutsText = recentWorkouts.slice(0, 5).map(w =>
    `- ${new Date(w.start_date_local).toLocaleDateString('pt-PT')}: ` +
    `${w.name || 'Treino'}, ${Math.round((w.moving_time||0)/60)}min, ` +
    `${Math.round(w.icu_weighted_avg_watts||0)}W, TSS ${Math.round(w.icu_training_load||0)}`
  ).join('\n') || '- Sem dados';

  const tiposStr = tipos.join(', ');

  return `És um treinador profissional de ciclismo. Gera exactamente ${tipos.length} treinos indoor.

DADOS DO ATLETA:
- FTP: ${athleteData.ftp}W
- CTL: ${Math.round(athleteData.ctl||0)} | ATL: ${Math.round(athleteData.atl||0)} | TSB: ${tsb}
${tsb < -10 ? '- ATLETA FATIGADO: prioriza recuperação e intensidade baixa' : ''}
${tsb > 15  ? '- ATLETA RECUPERADO: pode suportar alta intensidade' : ''}

ÚLTIMOS TREINOS:
${workoutsText}

TIPOS A GERAR (exactamente estes ${tipos.length}): ${tiposStr}

════════════════════════════════════════
REGRAS OBRIGATÓRIAS:
════════════════════════════════════════

1. DURAÇÃO TOTAL = exatamente ${duration} minutos
   aquecimento + Σ(bloco.duracao + bloco.descanso) + arrefecimento = ${duration}
   VERIFICA a soma antes de responder!

2. AQUECIMENTO: entre 5 e 10 minutos
   Treinos suaves (Recovery, Endurance) → 5-7min
   Treinos intensos (Threshold, VO2 Max, Sprint) → 8-10min

3. ARREFECIMENTO: sempre exatamente 5 minutos

4. BLOCOS DE TRABALHO: máximo 20 minutos cada

5. DESCANSO ENTRE BLOCOS: 0 a 3 minutos
   Recovery/Endurance → 0-1min
   Tempo/Sweet Spot → 1-2min
   Threshold/Over-Under → 2-3min
   VO2 Max/Anaerobic/Sprint → 2-3min
   ÚLTIMO BLOCO: descanso sempre 0

6. ZONAS: z1_recovery, z2_endurance, z3_tempo, z4_sweetspot, z5_threshold, z6_overunder, z7_vo2max, z8_anaerobic, z9_sprint

GUIA POR TIPO:
- Recovery    → z1_recovery, blocos de 10-15min, descanso 0
- Endurance   → z2_endurance, blocos de 10-15min, descanso 0-1min
- Tempo       → z3_tempo, blocos de 8-12min, descanso 1-2min
- Sweet Spot  → z4_sweetspot, blocos de 8-12min, descanso 1-2min
- Threshold   → z5_threshold, blocos de 6-10min, descanso 2-3min
- Over-Under  → alternar z5_threshold e z7_vo2max, blocos de 3-5min, descanso 2-3min
- VO2 Max     → z7_vo2max, blocos de 3-5min, descanso 2-3min
- Anaerobic   → z8_anaerobic, blocos de 1-3min, descanso 2-3min
- Sprint      → z9_sprint, blocos de 1-2min, descanso 2-3min

RESPONDE APENAS COM JSON VÁLIDO, sem texto:
{
  "treinos": [
    {
      "tipo": "Recovery",
      "aquecimento": 7,
      "arrefecimento": 5,
      "duracao_total": ${duration},
      "blocos": [
        { "duracao": 15, "zona": "z1_recovery", "descanso": 0 },
        { "duracao": 15, "zona": "z1_recovery", "descanso": 0 }
      ]
    }
  ]
}`;
}

// ─── Chamada Gemini com timeout ───────────────────────────────────────────────
async function callGemini(prompt, apiKey) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000); // 20s timeout

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
            maxOutputTokens: 8192
          }
        })
      }
    );

    if (!res.ok) throw new Error(`Gemini ${res.status}`);

    const data = await res.json();
    const raw  = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const clean = raw.replace(/```json/g, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(clean);
    return parsed.treinos || [];

  } finally {
    clearTimeout(timeout);
  }
}

// ─── Fallback por tipo ────────────────────────────────────────────────────────
function getFallbackTreino(tipo, duration) {
  const cooldown = 5;

  function makeBlocos(zona, warmup, numBlocos, descanso) {
    const workTime = duration - warmup - cooldown;
    const totalDescanso = descanso * (numBlocos - 1);
    const totalWork = workTime - totalDescanso;
    const blockSize = Math.min(Math.floor(totalWork / numBlocos), 20);
    const remainder = totalWork - blockSize * numBlocos;
    return Array.from({ length: numBlocos }, (_, i) => ({
      duracao: i === 0 ? blockSize + remainder : blockSize,
      zona,
      descanso: i < numBlocos - 1 ? descanso : 0
    }));
  }

  const map = {
    'Recovery':    { warmup: 7,  zona: 'z1_recovery',  num: 3, desc: 0 },
    'Endurance':   { warmup: 7,  zona: 'z2_endurance', num: 3, desc: 0 },
    'Tempo':       { warmup: 8,  zona: 'z3_tempo',     num: 3, desc: 2 },
    'Sweet Spot':  { warmup: 8,  zona: 'z4_sweetspot', num: 3, desc: 2 },
    'Threshold':   { warmup: 10, zona: 'z5_threshold', num: 4, desc: 3 },
    'VO2 Max':     { warmup: 10, zona: 'z7_vo2max',    num: 5, desc: 3 },
    'Anaerobic':   { warmup: 10, zona: 'z8_anaerobic', num: 6, desc: 3 },
    'Sprint':      { warmup: 10, zona: 'z9_sprint',    num: 8, desc: 2 },
  };

  if (tipo === 'Over-Under') {
    const warmup = 10;
    const workTime = duration - warmup - cooldown;
    const pairDuration = 4 + 3 + 3; // 2 blocos + 1 descanso
    const pairs = Math.floor(workTime / pairDuration);
    const blocos = [];
    for (let i = 0; i < pairs; i++) {
      blocos.push({ duracao: 4, zona: 'z5_threshold', descanso: 0 });
      blocos.push({ duracao: 3, zona: 'z7_vo2max',    descanso: i < pairs - 1 ? 3 : 0 });
    }
    return { tipo, aquecimento: warmup, arrefecimento: cooldown, duracao_total: duration, blocos };
  }

  const cfg = map[tipo] || map['Endurance'];
  return {
    tipo,
    aquecimento: cfg.warmup,
    arrefecimento: cooldown,
    duracao_total: duration,
    blocos: makeBlocos(cfg.zona, cfg.warmup, cfg.num, cfg.desc)
  };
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

  const { athleteData, recentWorkouts, duration = 60 } = parsedBody;
  const apiKey = process.env.GOOGLE_API_KEY;
  const ftp = athleteData?.ftp;

  if (!ftp || ftp < 100 || ftp > 500)
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'FTP inválido. Introduz o teu FTP no campo acima.' }) };

  if (!apiKey)
    return { statusCode: 500, headers, body: JSON.stringify({ error: 'Google API Key não configurada no Netlify.' }) };

  // 3 grupos de 3 treinos cada
  const grupos = [
    ['Recovery', 'Endurance', 'Tempo'],
    ['Sweet Spot', 'Threshold', 'Over-Under'],
    ['VO2 Max', 'Anaerobic', 'Sprint']
  ];

  const todosTreinos = [];
  let fallbackCount = 0;

  for (const grupo of grupos) {
    try {
      const prompt  = buildPrompt(grupo, athleteData, recentWorkouts || [], duration);
      const treinos = await callGemini(prompt, apiKey);

      // Validar e sanitizar cada treino do grupo
      const validos = treinos.filter(validateWorkout).map(w => sanitize(w, duration));

      // Se IA não devolveu todos os treinos do grupo, completar com fallback
      for (const tipo of grupo) {
        const encontrado = validos.find(w => w.tipo === tipo);
        if (encontrado) {
          todosTreinos.push(encontrado);
        } else {
          console.log(`Fallback para ${tipo} (não devolvido pela IA)`);
          todosTreinos.push(sanitize(getFallbackTreino(tipo, duration), duration));
          fallbackCount++;
        }
      }

    } catch (err) {
      console.error(`IA error no grupo [${grupo.join(', ')}], fallback:`, err.message);
      // Grupo todo em fallback
      for (const tipo of grupo) {
        todosTreinos.push(sanitize(getFallbackTreino(tipo, duration), duration));
        fallbackCount++;
      }
    }
  }

  // Converter para formato frontend
  const recommendations = todosTreinos.map((w, i) => {
    const intervals = buildIntervals(w, ftp);
    return toFrontend(w, intervals, ftp, i);
  });

  return {
    statusCode: 200,
    headers,
    body: JSON.stringify({
      recommendations,
      debug: {
        total: recommendations.length,
        ftp,
        duration,
        fallback: fallbackCount > 0,
        fallbackCount
      }
    })
  };
};
