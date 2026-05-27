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
    // descanso é opcional (último bloco não tem)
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

  // Garantir limites
  s.aquecimento   = Math.min(Math.max(s.aquecimento || 8, 5), 10);
  s.arrefecimento = 5;
  s.blocos = s.blocos
    .filter(b => ZONES[b.zona])
    .map(b => ({
      zona: b.zona,
      duracao: Math.min(Math.max(b.duracao || 5, 1), 20),
      descanso: b.descanso !== undefined ? Math.min(Math.max(b.descanso, 0), 3) : undefined
    }));

  // Ajustar duração total para bater certo
  const current = calcTotalFromWorkout(s);
  const diff = targetDuration - current;

  if (Math.abs(diff) > 0 && s.blocos.length > 0) {
    // Distribuir diferença pelos blocos de trabalho
    let remaining = diff;
    for (let i = 0; i < s.blocos.length && remaining !== 0; i++) {
      const b = s.blocos[i];
      const maxAdd = 20 - b.duracao;
      const canAdd = remaining > 0 ? Math.min(remaining, maxAdd) : Math.max(remaining, 1 - b.duracao);
      b.duracao += canAdd;
      remaining -= canAdd;
    }
  }

  s.duracao_total = calcTotalFromWorkout(s);
  return s;
}

function buildIntervals(workout, ftp) {
  const intervals = [];

  // Aquecimento
  intervals.push({
    tipo: 'warmup',
    duracao: workout.aquecimento,
    ftp: 70,
    power: Math.round(ftp * 0.70)
  });

  // Blocos de trabalho + descansos
  workout.blocos.forEach((b, i) => {
    const ftpPct = getZonePower(b.zona);
    intervals.push({
      tipo: 'work',
      duracao: b.duracao,
      ftp: ftpPct,
      power: Math.round(ftp * ftpPct / 100),
      zona: b.zona
    });
    // Descanso após bloco (excepto se for 0 ou último bloco sem descanso)
    if (b.descanso && b.descanso > 0) {
      intervals.push({
        tipo: 'recovery',
        duracao: b.descanso,
        ftp: 55,
        power: Math.round(ftp * 0.55)
      });
    }
  });

  // Arrefecimento
  intervals.push({
    tipo: 'cooldown',
    duracao: workout.arrefecimento,
    ftp: 45,
    power: Math.round(ftp * 0.45)
  });

  return intervals;
}

function calcTSS(intervals, ftp) {
  return Math.round(
    intervals.reduce((s, i) => s + (i.duracao / 60) * Math.pow(i.ftp / 100, 2) * 100, 0)
  );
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
  } else if (firstDescanso) {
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
  const avgInt = Math.round(intervals.reduce((s, i) => s + i.ftp  * i.duracao, 0) / total);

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

function buildPrompt(athleteData, recentWorkouts, duration) {
  const tsb = Math.round((athleteData.ctl || 0) - (athleteData.atl || 0));
  const workoutsText = recentWorkouts.slice(0, 5).map(w =>
    `- ${new Date(w.start_date_local).toLocaleDateString('pt-PT')}: ${w.name || 'Treino'}, ` +
    `${Math.round((w.moving_time||0) / 60)}min, ${Math.round(w.icu_weighted_avg_watts||0)}W, ` +
    `TSS ${Math.round(w.icu_training_load||0)}`
  ).join('\n') || '- Sem dados';

  return `És um treinador profissional de ciclismo. Gera 9 treinos indoor.

DADOS DO ATLETA:
- FTP: ${athleteData.ftp}W
- CTL: ${Math.round(athleteData.ctl||0)} | ATL: ${Math.round(athleteData.atl||0)} | TSB: ${tsb}
${tsb < -10 ? '- ATLETA FATIGADO: prioriza recuperação e intensidade baixa' : ''}
${tsb > 15  ? '- ATLETA RECUPERADO: pode suportar alta intensidade' : ''}

ÚLTIMOS TREINOS:
${workoutsText}

════════════════════════════════════════
REGRAS OBRIGATÓRIAS (não podem ser violadas):
════════════════════════════════════════

1. DURAÇÃO TOTAL = exatamente ${duration} minutos
   A soma de: aquecimento + todos os blocos + todos os descansos + arrefecimento
   deve ser EXATAMENTE ${duration}.

2. AQUECIMENTO: entre 5 e 10 minutos (a IA escolhe conforme intensidade do treino)
   Treinos suaves (Recovery, Endurance) → 5-7min
   Treinos intensos (Threshold, VO2 Max, Sprint) → 8-10min

3. ARREFECIMENTO: sempre exatamente 5 minutos

4. BLOCOS DE TRABALHO: máximo 20 minutos cada

5. DESCANSO ENTRE BLOCOS: 0 a 3 minutos (a IA escolhe)
   Recovery/Endurance → sem descanso (0) ou 1min
   Tempo/Sweet Spot → 1-2min
   Threshold/Over-Under → 2-3min
   VO2 Max/Anaerobic/Sprint → 2-3min
   ATENÇÃO: o último bloco NÃO tem descanso (descanso: 0)

6. VERIFICAÇÃO OBRIGATÓRIA antes de responder:
   Soma = aquecimento + sum(bloco.duracao + bloco.descanso) + arrefecimento
   Se soma ≠ ${duration} → ajusta os blocos até fechar!

EXEMPLO para ${duration}min (apenas como referência de estrutura):
- aquecimento: 8
- bloco 1: duracao 12, descanso 3
- bloco 2: duracao 12, descanso 3
- bloco 3: duracao 12, descanso 3
- bloco 4: duracao 12, descanso 0
- arrefecimento: 5
- TOTAL: 8 + (12+3) + (12+3) + (12+3) + (12+0) + 5 = ${duration}? → verifica!

TIPOS DE TREINO (gerar exatamente estes 9):
1. Recovery    → z1_recovery (blocos longos e contínuos, pouco ou sem descanso)
2. Endurance   → z2_endurance (blocos longos e contínuos)
3. Tempo       → z3_tempo
4. Sweet Spot  → z4_sweetspot
5. Threshold   → z5_threshold
6. Over-Under  → alternar z5_threshold e z7_vo2max em blocos de 3-5min
7. VO2 Max     → z7_vo2max (blocos curtos 3-5min)
8. Anaerobic   → z8_anaerobic (blocos curtos 1-3min)
9. Sprint      → z9_sprint (blocos muito curtos 1-2min)

ZONAS DISPONÍVEIS: z1_recovery, z2_endurance, z3_tempo, z4_sweetspot, z5_threshold, z6_overunder, z7_vo2max, z8_anaerobic, z9_sprint

FORMATO JSON (responde APENAS com JSON válido, sem texto):
{
  "treinos": [
    {
      "tipo": "Recovery",
      "aquecimento": 7,
      "arrefecimento": 5,
      "duracao_total": ${duration},
      "blocos": [
        { "duracao": 15, "zona": "z1_recovery", "descanso": 0 },
        { "duracao": 15, "zona": "z1_recovery", "descanso": 0 },
        { "duracao": 13, "zona": "z1_recovery", "descanso": 0 }
      ]
    }
  ]
}`;
}

function getFallback(ftp, duration) {
  // Calcular blocos que fecham exactamente na duração
  function makeBlocos(zona, warmup, numBlocos, descanso) {
    const workTime = duration - warmup - 5; // 5 = cooldown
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

  return { treinos: [
    { tipo:'Recovery',   aquecimento:7,  arrefecimento:5, duracao_total:duration, blocos: makeBlocos('z1_recovery',  7, 3, 0) },
    { tipo:'Endurance',  aquecimento:7,  arrefecimento:5, duracao_total:duration, blocos: makeBlocos('z2_endurance', 7, 3, 0) },
    { tipo:'Tempo',      aquecimento:8,  arrefecimento:5, duracao_total:duration, blocos: makeBlocos('z3_tempo',     8, 3, 2) },
    { tipo:'Sweet Spot', aquecimento:8,  arrefecimento:5, duracao_total:duration, blocos: makeBlocos('z4_sweetspot', 8, 3, 2) },
    { tipo:'Threshold',  aquecimento:10, arrefecimento:5, duracao_total:duration, blocos: makeBlocos('z5_threshold',10, 4, 3) },
    { tipo:'Over-Under', aquecimento:10, arrefecimento:5, duracao_total:duration, blocos: (() => {
        const workTime = duration - 10 - 5;
        const pairs = Math.floor(workTime / (4+3+3)); // bloco+bloco+descanso
        const blocos = [];
        for (let i = 0; i < pairs; i++) {
          blocos.push({ duracao:4, zona:'z5_threshold', descanso:0 });
          blocos.push({ duracao:3, zona:'z7_vo2max',    descanso: i < pairs-1 ? 3 : 0 });
        }
        return blocos;
      })()
    },
    { tipo:'VO2 Max',   aquecimento:10, arrefecimento:5, duracao_total:duration, blocos: makeBlocos('z7_vo2max',   10, 5, 3) },
    { tipo:'Anaerobic', aquecimento:10, arrefecimento:5, duracao_total:duration, blocos: makeBlocos('z8_anaerobic',10, 6, 3) },
    { tipo:'Sprint',    aquecimento:10, arrefecimento:5, duracao_total:duration, blocos: makeBlocos('z9_sprint',   10, 8, 2) }
  ]};
}

exports.handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode:200, headers, body:'' };

  let parsedBody;
  try {
    parsedBody = JSON.parse(event.body);
  } catch(e) {
    return { statusCode:400, headers, body: JSON.stringify({ error:'Body inválido' }) };
  }

  const { athleteData, recentWorkouts, duration = 60 } = parsedBody;
  const apiKey = process.env.GOOGLE_API_KEY;
  const ftp = athleteData?.ftp;

  if (!ftp || ftp < 100 || ftp > 500) {
    return { statusCode:400, headers, body: JSON.stringify({ error:'FTP inválido. Introduz o teu FTP no campo acima.' }) };
  }

  if (!apiKey) {
    return { statusCode:500, headers, body: JSON.stringify({ error:'Google API Key não configurada no Netlify.' }) };
  }

  let pack;
  let usedFallback = false;

  try {
    const prompt = buildPrompt(athleteData, recentWorkouts || [], duration);
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
            maxOutputTokens: 6000
          }
        })
      }
    );

    if (!res.ok) throw new Error(`Gemini ${res.status}`);
    const geminiData = await res.json();
    const raw = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const clean = raw.replace(/```json/g,'').replace(/```/g,'').trim();
    pack = JSON.parse(clean);

  } catch (aiErr) {
    console.error('IA error, usando fallback:', aiErr.message);
    pack = getFallback(ftp, duration);
    usedFallback = true;
  }

  if (!Array.isArray(pack?.treinos) || pack.treinos.length === 0) {
    pack = getFallback(ftp, duration);
    usedFallback = true;
  }

  const recommendations = pack.treinos
    .filter(validateWorkout)
    .slice(0, 9)
    .map((w, i) => {
      const safe = sanitize(w, duration);
      const intervals = buildIntervals(safe, ftp);
      return toFrontend(safe, intervals, ftp, i);
    });

  // Se não houver treinos válidos, usar fallback
  if (recommendations.length === 0) {
    const fallback = getFallback(ftp, duration);
    fallback.treinos.forEach((w, i) => {
      const safe = sanitize(w, duration);
      const intervals = buildIntervals(safe, ftp);
      recommendations.push(toFrontend(safe, intervals, ftp, i));
    });
    usedFallback = true;
  }

  return {
    statusCode: 200,
    headers,
    body: JSON.stringify({
      recommendations,
      debug: { total: recommendations.length, ftp, duration, fallback: usedFallback }
    })
  };
};
