const fetch = require('node-fetch');

// ============================================================================
// AI CYCLING COACH SYSTEM V4 - NETLIFY VERSION
// Arquitectura melhorada com validação robusta e decision engine
// ============================================================================

/******************************************************************************
 * 1. ZONES CONFIGURATION (% FTP)
 ******************************************************************************/
const ZONES = {
  z1_recovery:   { min: 50,  max: 60  },
  z2_endurance:  { min: 65,  max: 75  },
  z3_tempo:      { min: 76,  max: 87  },
  z4_sweetspot:  { min: 88,  max: 94  },
  z5_threshold:  { min: 95,  max: 105 },
  z6_overunder:  { min: 90,  max: 110 },
  z7_vo2max:     { min: 108, max: 120 },
  z8_anaerobic:  { min: 121, max: 150 },
  z9_sprint:     { min: 150, max: 300 }
};

/******************************************************************************
 * 2. AI PROMPT BUILDER
 ******************************************************************************/
function buildWorkoutPackPrompt(athleteData, recentWorkouts) {
  const tsb = Math.round(athleteData.ctl - athleteData.atl);
  
  const workoutsText = recentWorkouts.slice(0, 5).map(w => 
    `- ${new Date(w.start_date_local).toLocaleDateString('pt-PT')}: ${w.name || 'Treino'}, ${Math.round(w.moving_time / 60)}min, ${Math.round(w.icu_weighted_avg_watts)}W, TSS ${Math.round(w.icu_training_load)}`
  ).join('\n');

  return `És um treinador profissional de ciclismo.

DADOS DO ATLETA:
- FTP: ${athleteData.ftp}W
- CTL (Fitness 30d): ${Math.round(athleteData.ctl)}
- ATL (Fadiga 7d): ${Math.round(athleteData.atl)}
- TSB (Forma): ${tsb}
${tsb < -10 ? '⚠️ ATLETA FATIGADO - Priorizar recuperação!' : ''}
${tsb > 15 ? '✅ ATLETA BEM RECUPERADO - Pode fazer treino intenso!' : ''}

ÚLTIMOS TREINOS:
${workoutsText}

OBJETIVO:
Gerar biblioteca com 5 treinos diferentes.

TIPOS DE TREINO:
1. Recovery - Recuperação ativa
2. Endurance - Resistência Z2
3. Sweet Spot - 88-94% FTP
4. Threshold - 95-105% FTP
5. VO2 Max - 108-120% FTP

REGRAS CRÍTICAS:
- Duração total entre 45 e 90 minutos
- NÃO incluir warmup (será adicionado automaticamente)
- NÃO incluir cooldown (será adicionado automaticamente)
- NÃO incluir recovery entre intervalos (será adicionado automaticamente)
- Apenas gerar blocos de trabalho (work_blocks)
- Cada bloco máximo 15 minutos
- Usar APENAS estas zonas: z1_recovery, z2_endurance, z3_tempo, z4_sweetspot, z5_threshold, z6_overunder, z7_vo2max, z8_anaerobic, z9_sprint

FORMATO JSON OBRIGATÓRIO:
{
  "treinos": [
    {
      "id": "recovery_1",
      "tipo": "Recovery",
      "duracao": 45,
      "work_blocks": [
        {
          "duracao": 30,
          "zona": "z1_recovery"
        }
      ]
    },
    {
      "id": "endurance_1",
      "tipo": "Endurance",
      "duracao": 75,
      "work_blocks": [
        {
          "duracao": 60,
          "zona": "z2_endurance"
        }
      ]
    },
    {
      "id": "sweetspot_1",
      "tipo": "Sweet Spot",
      "duracao": 60,
      "work_blocks": [
        {
          "duracao": 10,
          "zona": "z4_sweetspot"
        },
        {
          "duracao": 10,
          "zona": "z4_sweetspot"
        },
        {
          "duracao": 10,
          "zona": "z4_sweetspot"
        }
      ]
    },
    {
      "id": "threshold_1",
      "tipo": "Threshold",
      "duracao": 60,
      "work_blocks": [
        {
          "duracao": 8,
          "zona": "z5_threshold"
        },
        {
          "duracao": 8,
          "zona": "z5_threshold"
        },
        {
          "duracao": 8,
          "zona": "z5_threshold"
        },
        {
          "duracao": 8,
          "zona": "z5_threshold"
        }
      ]
    },
    {
      "id": "vo2max_1",
      "tipo": "VO2 Max",
      "duracao": 60,
      "work_blocks": [
        {
          "duracao": 3,
          "zona": "z7_vo2max"
        },
        {
          "duracao": 3,
          "zona": "z7_vo2max"
        },
        {
          "duracao": 3,
          "zona": "z7_vo2max"
        },
        {
          "duracao": 3,
          "zona": "z7_vo2max"
        },
        {
          "duracao": 3,
          "zona": "z7_vo2max"
        }
      ]
    }
  ]
}

IMPORTANTE:
- NÃO escrever texto antes ou depois do JSON
- APENAS JSON válido
- Duração em MINUTOS (não segundos)
- Usar zonas da lista acima
`;
}

/******************************************************************************
 * 3. HELPERS
 ******************************************************************************/
function randomBetween(min, max) {
  return Math.round(Math.random() * (max - min) + min);
}

function getZonePower(zona) {
  const z = ZONES[zona];
  if (!z) return 60;
  return randomBetween(z.min, z.max);
}

/******************************************************************************
 * 4. SCHEMA VALIDATION
 ******************************************************************************/
function validateWorkoutSchema(workout) {
  if (!workout) return false;
  if (typeof workout.tipo !== "string") return false;
  if (typeof workout.duracao !== "number") return false;
  if (!Array.isArray(workout.work_blocks)) return false;

  for (const block of workout.work_blocks) {
    if (typeof block.duracao !== "number") return false;
    if (typeof block.zona !== "string") return false;
    if (!ZONES[block.zona]) return false;
  }

  return true;
}

/******************************************************************************
 * 5. SANITIZER
 ******************************************************************************/
function sanitizeWorkout(workout) {
  const safe = JSON.parse(JSON.stringify(workout));

  safe.duracao = Math.min(Math.max(safe.duracao || 60, 45), 90);

  safe.work_blocks = safe.work_blocks
    .filter(b => ZONES[b.zona])
    .map(b => ({
      zona: b.zona,
      duracao: Math.min(Math.max(b.duracao || 1, 1), 15)
    }));

  return safe;
}

/******************************************************************************
 * 6. BUILD INTERVALS WITH AUTO RECOVERY
 ******************************************************************************/
function buildIntervals(workout, ftp) {
  const intervalos = [];

  // Warmup automático
  intervalos.push({
    tipo: "warmup",
    duracao: 10,
    ftp: 70,
    power: Math.round(ftp * 0.70)
  });

  // Work blocks com recovery automático
  workout.work_blocks.forEach((block, idx) => {
    const ftpPercent = getZonePower(block.zona);
    
    intervalos.push({
      tipo: "work",
      duracao: block.duracao,
      ftp: ftpPercent,
      power: Math.round(ftp * (ftpPercent / 100)),
      zona: block.zona
    });

    // Recovery automático entre intervalos
    if (idx < workout.work_blocks.length - 1) {
      intervalos.push({
        tipo: "recovery",
        duracao: 3,
        ftp: 60,
        power: Math.round(ftp * 0.60)
      });
    }
  });

  // Cooldown automático
  intervalos.push({
    tipo: "cooldown",
    duracao: 5,
    ftp: 45,
    power: Math.round(ftp * 0.45)
  });

  return intervalos;
}

/******************************************************************************
 * 7. CALCULATE TSS
 ******************************************************************************/
function calculateTSS(intervalos, ftp) {
  let tss = 0;
  
  intervalos.forEach(interval => {
    const hours = interval.duracao / 60;
    const intensity = interval.ftp / 100;
    tss += hours * intensity * intensity * 100;
  });
  
  return Math.round(tss);
}

/******************************************************************************
 * 8. BUILD DESCRIPTION
 ******************************************************************************/
function buildDescription(intervalos) {
  const warmup = intervalos.find(i => i.tipo === 'warmup');
  const cooldown = intervalos.find(i => i.tipo === 'cooldown');
  const workBlocks = intervalos.filter(i => i.tipo === 'work');
  
  let desc = '';
  
  if (warmup) {
    desc += `<strong>Aquecimento:</strong> ${warmup.duracao}min @ ${warmup.ftp}% FTP<br>`;
  }
  
  desc += `<strong>Principal:</strong> `;
  if (workBlocks.length === 1) {
    desc += `${workBlocks[0].duracao}min @ ${workBlocks[0].ftp}% FTP<br>`;
  } else {
    desc += `${workBlocks.length}x (${workBlocks[0].duracao}min @ ${workBlocks[0].ftp}% FTP + 3min recuperação)<br>`;
  }
  
  if (cooldown) {
    desc += `<strong>Retorno:</strong> ${cooldown.duracao}min @ ${cooldown.ftp}% FTP`;
  }
  
  return desc;
}

/******************************************************************************
 * 9. CONVERT TO FRONTEND FORMAT
 ******************************************************************************/
function convertToFrontendFormat(workout, intervalos, ftp, index) {
  const totalDuration = intervalos.reduce((sum, i) => sum + i.duracao, 0);
  const tss = calculateTSS(intervalos, ftp);
  const avgPower = Math.round(
    intervalos.reduce((sum, i) => sum + i.power * i.duracao, 0) / totalDuration
  );
  const avgIntensity = Math.round(
    intervalos.reduce((sum, i) => sum + i.ftp * i.duracao, 0) / totalDuration
  );

  const typeMap = {
    'Recovery': 'recovery',
    'Endurance': 'endurance',
    'Sweet Spot': 'sweetspot',
    'Threshold': 'threshold',
    'VO2 Max': 'vo2max'
  };

  return {
    id: index + 1,
    type: typeMap[workout.tipo] || 'endurance',
    title: workout.tipo,
    description: buildDescription(intervalos),
    duration: totalDuration,
    power: avgPower,
    tss: tss,
    intensity: avgIntensity,
    structure: {
      warmup: intervalos.find(i => i.tipo === 'warmup') || { duration: 0, power: 0 },
      intervals: intervalos.filter(i => i.tipo === 'work').map(i => ({
        duration: i.duracao * 60,
        power: i.ftp / 100,
        rest: 180,
        restPower: 0.60
      })),
      main: { duration: 0, power: 0 },
      cooldown: intervalos.find(i => i.tipo === 'cooldown') || { duration: 0, power: 0 }
    },
    rawIntervals: intervalos
  };
}

/******************************************************************************
 * 10. GOOGLE GEMINI API CALL
 ******************************************************************************/
async function callGeminiAPI(prompt, apiKey) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [{ text: prompt }]
        }],
        generationConfig: {
          temperature: 0.3,
          responseMimeType: "application/json",
          maxOutputTokens: 4000
        }
      })
    }
  );

  if (!response.ok) {
    throw new Error(`Gemini API Error: ${response.status}`);
  }

  const data = await response.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
}

/******************************************************************************
 * 11. FALLBACK WORKOUTS
 ******************************************************************************/
function getFallbackWorkouts(ftp) {
  return {
    treinos: [
      {
        id: "recovery_fallback",
        tipo: "Recovery",
        duracao: 45,
        work_blocks: [{ duracao: 30, zona: "z1_recovery" }]
      },
      {
        id: "endurance_fallback",
        tipo: "Endurance",
        duracao: 75,
        work_blocks: [{ duracao: 60, zona: "z2_endurance" }]
      },
      {
        id: "sweetspot_fallback",
        tipo: "Sweet Spot",
        duracao: 60,
        work_blocks: [
          { duracao: 10, zona: "z4_sweetspot" },
          { duracao: 10, zona: "z4_sweetspot" },
          { duracao: 10, zona: "z4_sweetspot" }
        ]
      },
      {
        id: "threshold_fallback",
        tipo: "Threshold",
        duracao: 60,
        work_blocks: [
          { duracao: 8, zona: "z5_threshold" },
          { duracao: 8, zona: "z5_threshold" },
          { duracao: 8, zona: "z5_threshold" },
          { duracao: 8, zona: "z5_threshold" }
        ]
      },
      {
        id: "vo2max_fallback",
        tipo: "VO2 Max",
        duracao: 60,
        work_blocks: [
          { duracao: 3, zona: "z7_vo2max" },
          { duracao: 3, zona: "z7_vo2max" },
          { duracao: 3, zona: "z7_vo2max" },
          { duracao: 3, zona: "z7_vo2max" },
          { duracao: 3, zona: "z7_vo2max" }
        ]
      }
    ]
  };
}

/******************************************************************************
 * 12. MAIN HANDLER
 ******************************************************************************/
exports.handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' };
  }

  try {
    const { athleteData, recentWorkouts } = JSON.parse(event.body);
    const apiKey = process.env.GOOGLE_API_KEY;
    const ftp = athleteData.ftp;

    if (!apiKey) {
      throw new Error('Google API Key não configurada');
    }

    if (!ftp || ftp < 100 || ftp > 500) {
      throw new Error('FTP inválido');
    }

    // Build prompt
    const prompt = buildWorkoutPackPrompt(athleteData, recentWorkouts);

    let pack;
    
    try {
      // Call IA
      const response = await callGeminiAPI(prompt, apiKey);
      
      // Clean markdown
      const clean = response
        .replace(/```json/g, '')
        .replace(/```/g, '')
        .trim();
      
      // Parse
      pack = JSON.parse(clean);
      
    } catch (aiError) {
      console.error('IA Error, using fallback:', aiError);
      pack = getFallbackWorkouts(ftp);
    }

    // Validate and sanitize
    if (!Array.isArray(pack.treinos)) {
      pack = getFallbackWorkouts(ftp);
    }

    const validWorkouts = pack.treinos
      .filter(validateWorkoutSchema)
      .map(sanitizeWorkout)
      .slice(0, 5); // Máximo 5 treinos

    if (validWorkouts.length === 0) {
      pack = getFallbackWorkouts(ftp);
      validWorkouts.push(...pack.treinos.map(sanitizeWorkout));
    }

    // Build final recommendations
    const recommendations = validWorkouts.map((workout, index) => {
      const intervalos = buildIntervals(workout, ftp);
      return convertToFrontendFormat(workout, intervalos, ftp, index);
    });

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        recommendations,
        debug: {
          total_workouts: validWorkouts.length,
          ftp: ftp,
          tsb: Math.round(athleteData.ctl - athleteData.atl)
        }
      })
    };

  } catch (error) {
    console.error('Pipeline Error:', error);
    
    // Emergency fallback
    const { athleteData } = JSON.parse(event.body);
    const ftp = athleteData?.ftp || 200;
    const pack = getFallbackWorkouts(ftp);
    
    const recommendations = pack.treinos.map((workout, index) => {
      const intervalos = buildIntervals(workout, ftp);
      return convertToFrontendFormat(workout, intervalos, ftp, index);
    });

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        recommendations,
        debug: {
          error: error.message,
          fallback: true
        }
      })
    };
  }
};
