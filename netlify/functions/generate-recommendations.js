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
  if (typeof w.duracao !== 'number') return false;
  if (!Array.isArray(w.work_blocks) || w.work_blocks.length === 0) return false;
  for (const b of w.work_blocks) {
    if (typeof b.duracao !== 'number') return false;
    if (!ZONES[b.zona]) return false;
  }
  return true;
}

function sanitize(w, targetDuration) {
  const s = JSON.parse(JSON.stringify(w));
  s.duracao = targetDuration; // forçar duração escolhida
  s.work_blocks = s.work_blocks
    .filter(b => ZONES[b.zona])
    .map(b => ({ zona: b.zona, duracao: Math.min(Math.max(b.duracao || 1, 1), 15) }));
  return s;
}

function buildIntervals(workout, ftp) {
  const intervals = [];

  intervals.push({ tipo: 'warmup', duracao: 10, ftp: 70, power: Math.round(ftp * 0.70) });

  workout.work_blocks.forEach((b, i) => {
    const ftpPct = getZonePower(b.zona);
    intervals.push({ tipo: 'work', duracao: b.duracao, ftp: ftpPct, power: Math.round(ftp * ftpPct / 100), zona: b.zona });
    if (i < workout.work_blocks.length - 1) {
      intervals.push({ tipo: 'recovery', duracao: 3, ftp: 60, power: Math.round(ftp * 0.60) });
    }
  });

  intervals.push({ tipo: 'cooldown', duracao: 5, ftp: 45, power: Math.round(ftp * 0.45) });
  return intervals;
}

function calcTSS(intervals, ftp) {
  return Math.round(intervals.reduce((s, i) => s + (i.duracao / 60) * Math.pow(i.ftp / 100, 2) * 100, 0));
}

function buildDescription(intervals) {
  const warmup   = intervals.find(i => i.tipo === 'warmup');
  const works    = intervals.filter(i => i.tipo === 'work');
  const cooldown = intervals.find(i => i.tipo === 'cooldown');
  let d = '';
  if (warmup)   d += `<strong>Aquecimento:</strong> ${warmup.duracao}min @ ${warmup.ftp}% FTP<br>`;
  if (works.length === 1) {
    d += `<strong>Principal:</strong> ${works[0].duracao}min @ ${works[0].ftp}% FTP<br>`;
  } else {
    d += `<strong>Principal:</strong> ${works.length}x (${works[0].duracao}min @ ${works[0].ftp}% FTP + 3min recuperação)<br>`;
  }
  if (cooldown) d += `<strong>Retorno:</strong> ${cooldown.duracao}min @ ${cooldown.ftp}% FTP`;
  return d;
}

function toFrontend(workout, intervals, ftp, index) {
  const total   = intervals.reduce((s, i) => s + i.duracao, 0);
  const tss     = calcTSS(intervals, ftp);
  const avgPow  = Math.round(intervals.reduce((s, i) => s + i.power * i.duracao, 0) / total);
  const avgInt  = Math.round(intervals.reduce((s, i) => s + i.ftp * i.duracao, 0) / total);
  const typeMap = {
    'Recovery': 'recovery', 'Endurance': 'endurance', 'Tempo': 'tempo',
    'Sweet Spot': 'sweetspot', 'Threshold': 'threshold', 'Over-Under': 'overunder',
    'VO2 Max': 'vo2max', 'Anaerobic': 'anaerobic', 'Sprint': 'sprint'
  };
  return {
    id: index + 1,
    type: typeMap[workout.tipo] || 'endurance',
    title: workout.tipo,
    description: buildDescription(intervals),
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
    `${Math.round(w.moving_time / 60)}min, ${Math.round(w.icu_weighted_avg_watts)}W, ` +
    `TSS ${Math.round(w.icu_training_load)}`
  ).join('\n');

  return `És um treinador profissional de ciclismo.

DADOS DO ATLETA:
- FTP: ${athleteData.ftp}W
- CTL: ${Math.round(athleteData.ctl || 0)}
- ATL: ${Math.round(athleteData.atl || 0)}
- TSB: ${tsb}${tsb < -10 ? ' ⚠️ atleta fatigado' : tsb > 15 ? ' ✅ bem recuperado' : ''}

ÚLTIMOS TREINOS:
${workoutsText || '- Sem dados disponíveis'}

DURAÇÃO ALVO: ${duration} minutos (inclui warmup 10min + cooldown 5min = ${duration - 15}min de trabalho disponível)

OBJETIVO: Gerar 9 treinos diferentes adaptados ao estado do atleta.

TIPOS OBRIGATÓRIOS (exatamente estes 9):
1. Recovery
2. Endurance
3. Tempo
4. Sweet Spot
5. Threshold
6. Over-Under
7. VO2 Max
8. Anaerobic
9. Sprint

REGRAS:
- duracao de cada treino: exatamente ${duration}
- NÃO incluir warmup nem cooldown (são adicionados automaticamente)
- NÃO incluir recovery entre intervalos (é adicionado automaticamente)
- Apenas work_blocks com blocos de trabalho
- Cada bloco máximo 15 minutos
- Usar APENAS estas zonas: z1_recovery, z2_endurance, z3_tempo, z4_sweetspot, z5_threshold, z6_overunder, z7_vo2max, z8_anaerobic, z9_sprint
- Over-Under: alternar z5_threshold e z7_vo2max em blocos de 3-4min
- Sprint: blocos curtos de 1-2min @ z9_sprint
- Se TSB < -10: Recovery e Endurance com mais peso

RESPONDE APENAS COM JSON VÁLIDO, sem texto antes ou depois:
{
  "treinos": [
    {
      "id": "recovery_1",
      "tipo": "Recovery",
      "duracao": ${duration},
      "work_blocks": [{"duracao": 5, "zona": "z1_recovery"}]
    }
  ]
}`;
}

function getFallback(ftp, duration) {
  const workMin = duration - 15;
  return {
    treinos: [
      { id:'r1', tipo:'Recovery',   duracao:duration, work_blocks:[{duracao:workMin, zona:'z1_recovery'}] },
      { id:'r2', tipo:'Endurance',  duracao:duration, work_blocks:[{duracao:workMin, zona:'z2_endurance'}] },
      { id:'r3', tipo:'Tempo',      duracao:duration, work_blocks:Array(Math.floor(workMin/8)).fill({duracao:Math.min(8,workMin), zona:'z3_tempo'}).slice(0,4) },
      { id:'r4', tipo:'Sweet Spot', duracao:duration, work_blocks:Array(3).fill({duracao:Math.min(10,Math.floor(workMin/3)), zona:'z4_sweetspot'}) },
      { id:'r5', tipo:'Threshold',  duracao:duration, work_blocks:Array(4).fill({duracao:Math.min(8,Math.floor(workMin/4)), zona:'z5_threshold'}) },
      { id:'r6', tipo:'Over-Under', duracao:duration, work_blocks:[
          {duracao:4,zona:'z5_threshold'},{duracao:3,zona:'z7_vo2max'},
          {duracao:4,zona:'z5_threshold'},{duracao:3,zona:'z7_vo2max'},
          {duracao:4,zona:'z5_threshold'},{duracao:3,zona:'z7_vo2max'}
        ]
      },
      { id:'r7', tipo:'VO2 Max',    duracao:duration, work_blocks:Array(5).fill({duracao:3, zona:'z7_vo2max'}) },
      { id:'r8', tipo:'Anaerobic',  duracao:duration, work_blocks:Array(6).fill({duracao:2, zona:'z8_anaerobic'}) },
      { id:'r9', tipo:'Sprint',     duracao:duration, work_blocks:Array(8).fill({duracao:1, zona:'z9_sprint'}) }
    ]
  };
}

exports.handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };

  try {
    const { athleteData, recentWorkouts, duration = 60 } = JSON.parse(event.body);
    const apiKey = process.env.GOOGLE_API_KEY;
    const ftp = athleteData?.ftp;

    if (!ftp || ftp < 100 || ftp > 500) throw new Error('FTP inválido');
    if (!apiKey) throw new Error('Google API Key não configurada');

    let pack;

    try {
      const prompt = buildPrompt(athleteData, recentWorkouts || [], duration);

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.3, responseMimeType: 'application/json', maxOutputTokens: 4000 }
          })
        }
      );

      if (!res.ok) throw new Error(`Gemini ${res.status}`);
      const geminiData = await res.json();
      const raw = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const clean = raw.replace(/```json/g, '').replace(/```/g, '').trim();
      pack = JSON.parse(clean);

    } catch (aiErr) {
      console.error('IA error, fallback:', aiErr.message);
      pack = getFallback(ftp, duration);
    }

    if (!Array.isArray(pack?.treinos)) pack = getFallback(ftp, duration);

    const valid = pack.treinos
      .filter(validateWorkout)
      .map(w => sanitize(w, duration))
      .slice(0, 9);

    if (valid.length === 0) {
      pack = getFallback(ftp, duration);
      valid.push(...pack.treinos.map(w => sanitize(w, duration)));
    }

    const recommendations = valid.map((w, i) => {
      const intervals = buildIntervals(w, ftp);
      return toFrontend(w, intervals, ftp, i);
    });

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        recommendations,
        debug: { total: recommendations.length, ftp, duration, fallback: false }
      })
    };

  } catch (err) {
    console.error('Pipeline error:', err);
    // Emergency fallback
    try {
      const { athleteData, duration = 60 } = JSON.parse(event.body);
      const ftp = athleteData?.ftp || 200;
      const pack = getFallback(ftp, duration);
      const recommendations = pack.treinos.map((w, i) => {
        const intervals = buildIntervals(sanitize(w, duration), ftp);
        return toFrontend(w, intervals, ftp, i);
      });
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ recommendations, debug: { fallback: true, error: err.message } })
      };
    } catch(e2) {
      return { statusCode: 500, headers, body: JSON.stringify({ error: err.message }) };
    }
  }
};
