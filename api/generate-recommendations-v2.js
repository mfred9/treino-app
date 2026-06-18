export const config = { api: { bodyParser: true } };

import {
  callAI, ZONES, sanitize, buildIntervals, calcTSS,
  buildDescription, buildZWO, toFrontend,
  formatWellnessForPrompt, validateWorkout, normalizeWorkout, getFallbackTreino
} from './workout-engine-v2.js';

// ─── Personalidades dos treinos (prompt) ──────────────────────────────────────
const TIPO_GUIA = {
  'Recovery': {
    personalidade: 'Pedalada completamente suave e contínua, sem qualquer esforço. Cadência alta (95+rpm). É descanso activo, não treino.',
    estrutura: 'Um único bloco longo contínuo a z1_recovery. Sem intervalos, sem variação.',
    aquecimento_nota: 'Aquecimento muito suave em z1_recovery, 3-5min.',
    blocos_guia: '1 bloco único de z1_recovery que preenche quase todo o tempo. Descanso: 0.',
  },
  'Endurance': {
    personalidade: 'Base aeróbica de longo prazo. Estável e constante a Z2.',
    estrutura: '2-3 blocos longos a z2_endurance.',
    aquecimento_nota: 'Aquecimento progressivo z1→z2, 2-3 degraus, total 7-8min.',
    blocos_guia: '2-3 blocos de z2_endurance, 12-18min cada, descanso 0-1min.',
  },
  'Tempo': {
    personalidade: 'Esforço sustentado "comfortably hard". Blocos longos e estáveis a Z3.',
    estrutura: 'Blocos médios-longos a z3_tempo com descanso curto.',
    aquecimento_nota: 'Aquecimento progressivo z1→z2→z3, 3 degraus, total 8-10min.',
    blocos_guia: '3-4 blocos de z3_tempo, 8-12min cada, descanso 1-2min.',
  },
  'Sweet Spot': {
    personalidade: 'A zona de maior eficiência — 88-94% FTP. Sessão com identidade própria, não uma repetição mecânica de blocos iguais.',
    estrutura: 'Base de sweet spot sustentado, combinada com PELO MENOS 3 zonas diferentes ao longo da sessão (ex: z4_sweetspot + z3_tempo + z7_vo2max + z8_anaerobic) — nunca apenas sweetspot+1 outra zona. Picos curtos (15-90seg) de intensidade mais alta intercalados, variando o padrão: por vezes um pico isolado, por vezes 2 picos consecutivos de intensidades diferentes (ex: 1 pico vo2max seguido de 1 pico anaeróbico mais curto), por vezes uma pequena escada a subir (tempo → sweetspot → pico).',
    aquecimento_nota: 'Aquecimento progressivo z1→z2→z3, 3 degraus, total 8-10min.',
    blocos_guia: 'Sequência de passos com duração total a preencher o tempo principal: secções de z4_sweetspot de 4-12min, interrompidas por 3-5 picos curtos VARIADOS de z7_vo2max ou z8_anaerobic (15-90seg cada, intensidades diferentes entre si). Inclui obrigatoriamente pelo menos 1 secção a z3_tempo (transição/recuperação activa, não z1) para teres 3+ zonas na sessão. Considera 1 momento com 2 picos consecutivos de zonas diferentes sem voltar à base entre eles. Nunca repetir o mesmo padrão de bloco 3+ vezes seguidas. Considera também variar a cadência em 1-2 secções de sweetspot (ex: 60rpm para trabalho de força, ou 95-100rpm para um troço mais leve) — usa o campo opcional "cadencia".',
  },
  'Threshold': {
    personalidade: 'Trabalho directamente no limite do lactato. Blocos que exigem concentração total.',
    estrutura: 'Blocos fortes a z5_threshold com boa recuperação entre eles.',
    aquecimento_nota: 'Aquecimento progressivo z1→z2→z3→z4, 3-4 degraus, total 10min.',
    blocos_guia: '3-5 blocos de z5_threshold, 6-12min cada. Descanso 2-3min.',
  },
  'Over-Under': {
    personalidade: 'Resistência ao lactato — alternância abaixo e acima do threshold.',
    estrutura: 'Alternância rigorosa entre z5_threshold (under) e z7_vo2max (over).',
    aquecimento_nota: 'Aquecimento progressivo z1→z2→z3→z4, total 10min.',
    blocos_guia: 'Pares alternados: z5_threshold 2-4min + z7_vo2max 1-3min, 4-8x. Descanso 2-3min entre pares.',
  },
  'VO2 Max': {
    personalidade: 'Intervalos que elevam o consumo de oxigénio ao máximo.',
    estrutura: 'Intervalos curtos e muito intensos a z7_vo2max com recuperação completa.',
    aquecimento_nota: 'Aquecimento progressivo z1→z2→z3→z4, total 10-12min.',
    blocos_guia: '5-8 blocos de z7_vo2max, 2-5min cada. Descanso 2-3min.',
  },
  'Anaerobic': {
    personalidade: 'Potência explosiva acima do VO2max. Simula subidas explosivas do XCO — irregulares, nunca um metrónomo perfeito.',
    estrutura: 'Esforços a z8_anaerobic de duração variável (não todos iguais), com recuperação que também varia (mais curta entre esforços próximos, mais longa a meio da sessão). PELO MENOS 3 zonas diferentes na sessão: combina z8_anaerobic com secções de z3_tempo ou z4_sweetspot entre grupos de esforços (simulando trechos de subida sustida), e considera 1-2 picos de z9_sprint ou z7_vo2max para variar ainda mais a intensidade dos esforços (não todos exactamente ao mesmo nível). Inclui pelo menos 1 momento com 2 esforços intensos consecutivos (sem recuperação completa entre eles) para simular uma secção mais dura da subida.',
    aquecimento_nota: 'Aquecimento z1→z2→z3→z4 com 2-3 activações a z8 de 15-20seg. Total 10-12min.',
    blocos_guia: 'Sequência de 6-10 esforços (a maioria z8_anaerobic, mas considera variar 1-2 para z9_sprint ou z7_vo2max), durações entre 30seg-2min que variam entre si, recuperações a z1_recovery entre 1-3min (também variáveis). Agrupa os esforços em 2-3 blocos, com secções de 3-6min a z3_tempo ou z4_sweetspot a separar os grupos. Pelo menos um par de esforços deve ficar consecutivo com recuperação curta (<1min) entre eles. Considera baixar a cadência para 50-60rpm nalguns esforços anaeróbicos (simula força em subida) e usar cadência alta 100+rpm noutros (simula explosão neuromuscular) — usa o campo opcional "cadencia".',
  },
  'Sprint': {
    personalidade: 'Sprints neuromusculares máximos. Qualidade > quantidade.',
    estrutura: 'Sprints curtos a z9_sprint com recuperação muito mais longa.',
    aquecimento_nota: 'Aquecimento z1→z2→z3 depois 3-4 sprints de activação. Total 12-15min.',
    blocos_guia: '6-10 blocos de z9_sprint, 1min cada, descanso 3min.',
  },
};

function buildPromptTreinos(tipos, athleteData, recentWorkouts, duration, wellnessData = null) {
  const tsb = Math.round((athleteData.ctl || 0) - (athleteData.atl || 0));
  const workoutsText = recentWorkouts.slice(0, 5).map(w => {
    const mins = Math.round((w.moving_time || 0) / 60);
    const tss  = Math.round(w.icu_training_load || 0);
    const np   = Math.round(w.icu_weighted_avg_watts || 0);
    const IF   = w.icu_intensity ? w.icu_intensity.toFixed(2) : null;
    const zona = !IF ? '' : IF >= 0.95 ? ' [threshold+]' : IF >= 0.88 ? ' [sweet spot]' : IF >= 0.76 ? ' [tempo]' : IF >= 0.65 ? ' [endurance]' : ' [recovery]';
    return `- ${new Date(w.start_date_local).toLocaleDateString('pt-PT')}: ${mins}min, NP ${np}W, TSS ${tss}${IF ? `, IF ${IF}${zona}` : ''}${w.perceived_exertion ? `, RPE ${w.perceived_exertion}` : ''}`;
  }).join('\n') || '- Sem dados';

  const tiposInfo = tipos.map(t => {
    const g = TIPO_GUIA[t] || {};
    return `\nTREINO: ${t}
- Personalidade: ${g.personalidade || ''}
- Estrutura: ${g.estrutura || ''}
- Aquecimento: ${g.aquecimento_nota || ''}
- Blocos: ${g.blocos_guia || ''}`;
  }).join('\n');

  const wpkg = athleteData.weight ? ` (${(athleteData.ftp / athleteData.weight).toFixed(2)} W/kg)` : '';

  return `És um treinador de ciclismo XCO. Gera exactamente ${tipos.length} treinos personalizados.

ATLETA: FTP ${athleteData.ftp}W${wpkg} | CTL ${Math.round(athleteData.ctl||0)} | ATL ${Math.round(athleteData.atl||0)} | TSB ${tsb}${tsb < -10 ? ' (FATIGADO)' : tsb > 10 ? ' (RECUPERADO)' : ''}
TREINOS RECENTES:\n${workoutsText}${formatWellnessForPrompt(wellnessData)}

DURAÇÃO: ${duration}min por treino
${tiposInfo}

REGRAS CRÍTICAS:
1. Duração total = EXACTAMENTE ${duration}min (aquecimento + segmento_principal + arrefecimento)
2. Cada passo do segmento_principal ≤ 20min
3. segmento_principal é uma SEQUÊNCIA LIVRE de passos {duracao, zona} — não tens de repetir o mesmo bloco várias vezes. Podes intercalar zonas diferentes, variar duração entre passos, e usar z1_recovery como qualquer outro passo da sequência (não é um campo separado)
4. Cria variedade real dentro da sessão: evita 3+ passos consecutivos com a mesma zona e duração — isso parece monótono. Varia a duração dos esforços e dos descansos
5. Aquecimento e arrefecimento como arrays de degraus [{duracao, zona}]

RESPONDE APENAS JSON:
{
  "treinos": [
    {
      "tipo": "${tipos[0]}",
      "aquecimento": [{"duracao": 3, "zona": "z1_recovery"}, {"duracao": 2, "zona": "z2_endurance"}],
      "segmento_principal": [
        {"duracao": 8, "zona": "z4_sweetspot", "cadencia": 85},
        {"duracao": 1, "zona": "z8_anaerobic"},
        {"duracao": 0.17, "zona": "z9_sprint"},
        {"duracao": 6, "zonaInicial": "z3_tempo", "zonaFinal": "z4_sweetspot"},
        {"duracao": 1, "zona": "z1_recovery"}
      ],
      "arrefecimento": [{"duracao": 5, "zona": "z1_recovery"}],
      "duracao_total": ${duration},
      "explicacao_blocos": "Motivo da estrutura escolhida."
    }
  ]
}

NOTAS sobre o segmento_principal:
- "cadencia": campo OPCIONAL (rpm) em qualquer passo. Omite quando não é relevante (maioria dos casos). Usa para dar textura extra: 50-60rpm em blocos de força/torque, 95-105rpm em activação neuromuscular.
- Passos muito curtos (picos de sprint/activação): podes usar duracao fraccionária em minutos, ex: 0.17 = 10seg, 0.33 = 20seg, 0.5 = 30seg. Útil para picos neuromusculares muito breves e intensos (z9_sprint).
- "zonaInicial"+"zonaFinal" em vez de "zona": cria uma RAMPA — a potência sobe (ou desce) gradualmente da zonaInicial até à zonaFinal ao longo da duração do passo, em vez de ser constante. Usa isto com moderação (no máximo 1-2 vezes por treino) para criar um efeito de "build" progressivo, normalmente num bloco mais longo (4-6min) a fechar uma secção.`;
}

function buildPromptAnalise(athleteData, recentWorkouts, tiposDisponiveis, wellnessData = null) {
  const tsb = Math.round((athleteData.ctl || 0) - (athleteData.atl || 0));
  const workoutsText = recentWorkouts.slice(0, 5).map(w => {
    const mins = Math.round((w.moving_time || 0) / 60);
    const tss  = Math.round(w.icu_training_load || 0);
    const IF   = w.icu_intensity ? w.icu_intensity.toFixed(2) : null;
    const zona = !IF ? '' : IF >= 0.95 ? ' [threshold+]' : IF >= 0.88 ? ' [sweet spot]' : IF >= 0.76 ? ' [tempo]' : IF >= 0.65 ? ' [endurance]' : ' [recovery]';
    return `- ${new Date(w.start_date_local).toLocaleDateString('pt-PT')}: ${mins}min, TSS ${tss}${IF ? `, IF ${IF}${zona}` : ''}${w.perceived_exertion ? `, RPE ${w.perceived_exertion}` : ''}`;
  }).join('\n') || '- Sem dados';

  const wpkg = athleteData.weight ? ` (${(athleteData.ftp / athleteData.weight).toFixed(2)} W/kg)` : '';

  return `És um treinador profissional de ciclismo XCO. Analisa os dados e recomenda o treino mais adequado para hoje.

ATLETA: FTP ${athleteData.ftp}W${wpkg} | CTL ${Math.round(athleteData.ctl||0)} | ATL ${Math.round(athleteData.atl||0)} | TSB ${tsb}
Ramp Rate: ${athleteData.rampRate != null ? athleteData.rampRate.toFixed(1) + ' CTL/sem' : 'n/d'}${athleteData.rampRate > 5 ? ' ⚠️ carga elevada' : ''}
TREINOS RECENTES:\n${workoutsText}${formatWellnessForPrompt(wellnessData)}

TREINOS DISPONÍVEIS: ${tiposDisponiveis.join(', ')}

RESPONDE APENAS JSON:
{
  "recomendado": "Sweet Spot",
  "justificacao_detalhada": "Análise detalhada (mínimo 3 frases) explicando TSB, últimos treinos e porquê este treino hoje.",
  "analise_geral": "Resumo do estado do atleta em 1-2 frases.",
  "justificacoes": {
    "Recovery": "Descrição de 2-3 frases do treino Recovery.",
    "Endurance": "...",
    "Tempo": "...",
    "Sweet Spot": "...",
    "Threshold": "...",
    "Over-Under": "...",
    "VO2 Max": "...",
    "Anaerobic": "...",
    "Sprint": "..."
  }
}`;
}

async function processGrupo(tipos, athleteData, recentWorkouts, duration, aiConfig, wellnessData = null) {
  try {
    const prompt   = buildPromptTreinos(tipos, athleteData, recentWorkouts, duration, wellnessData);
    const parsed   = await callAI(prompt, aiConfig);
    const treinos  = parsed.treinos || [];
    return tipos.map(tipo => {
      const raw   = treinos.find(w => w.tipo === tipo);
      const norm  = raw ? normalizeWorkout(raw) : null;
      const found = norm && validateWorkout(norm) ? norm : null;
      if (found) return sanitize(found, duration);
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

async function processAnalise(athleteData, recentWorkouts, tiposDisponiveis, aiConfig, wellnessData = null) {
  try {
    return await callAI(buildPromptAnalise(athleteData, recentWorkouts, tiposDisponiveis, wellnessData), aiConfig);
  } catch (err) {
    console.error('Erro na análise:', err.message);
    const tsb = Math.round((athleteData.ctl || 0) - (athleteData.atl || 0));
    const recomendado = tsb < -10 ? 'Recovery' : tsb > 15 ? 'Threshold' : tsb > 5 ? 'Sweet Spot' : 'Endurance';
    return {
      recomendado,
      justificacao_detalhada: `Com TSB de ${tsb > 0 ? '+' : ''}${tsb}, CTL ${Math.round(athleteData.ctl||0)} e ATL ${Math.round(athleteData.atl||0)}, o treino de ${recomendado} é o mais adequado.`,
      analise_geral: `TSB: ${tsb > 0 ? '+' : ''}${tsb} — ${tsb > 10 ? 'Boa forma.' : tsb < -10 ? 'Fadiga acumulada.' : 'Estado neutro.'}`,
      justificacoes: {
        'Recovery': 'Pedalada suave a 50-60% FTP para recuperação activa.',
        'Endurance': 'Base aeróbica a 65-75% FTP.',
        'Tempo': 'Esforço sustentado a 76-87% FTP.',
        'Sweet Spot': 'Zona de maior eficiência — 88-94% FTP.',
        'Threshold': 'Trabalho no FTP (95-105%).',
        'Over-Under': 'Alternância threshold/VO2max.',
        'VO2 Max': 'Intervalos a 108-120% FTP.',
        'Anaerobic': 'Esforços explosivos a 121-150% FTP.',
        'Sprint': 'Sprints máximos acima de 150% FTP.'
      },
      isFallback: true
    };
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  const { athleteData, recentWorkouts = [], duration = 60, model = 'gemini-2.5-flash', provider = 'google', wellnessData = null } = req.body || {};
  const ftp    = athleteData?.ftp;
  const apiKey = { google: process.env.GOOGLE_API_KEY, groq: process.env.GROQ_API_KEY, mistral: process.env.MISTRAL_API_KEY, cerebras: process.env.CEREBRAS_API_KEY }[provider];

  if (!ftp || ftp < 100 || ftp > 500) return res.status(400).json({ error: 'FTP inválido.' });
  if (!apiKey) return res.status(500).json({ error: `API Key para ${provider} não configurada.` });

  const aiConfig = { model, provider, apiKey };
  const grupos   = [
    ['Recovery', 'Endurance', 'Tempo'],
    ['Sweet Spot', 'Threshold', 'Over-Under'],
    ['VO2 Max', 'Anaerobic', 'Sprint']
  ];

  // Sequencial com pausa reduzida — sequencial já respeita o RPM do Gemini (1 chamada de cada vez)
  const g1 = await processGrupo(grupos[0], athleteData, recentWorkouts, duration, aiConfig, wellnessData);
  await new Promise(r => setTimeout(r, 1500));
  const g2 = await processGrupo(grupos[1], athleteData, recentWorkouts, duration, aiConfig, wellnessData);
  await new Promise(r => setTimeout(r, 1500));
  const [g3, analise] = await Promise.all([
    processGrupo(grupos[2], athleteData, recentWorkouts, duration, aiConfig, wellnessData),
    processAnalise(athleteData, recentWorkouts, grupos.flat(), aiConfig, wellnessData)
  ]);

  const recommendations = [...g1, ...g2, ...g3].map((w, i) => {
    const justificacao = analise.justificacoes?.[w.tipo] || '';
    const intervals    = buildIntervals(w, ftp);
    const rec          = toFrontend(w, intervals, ftp, i, justificacao);
    if (w.isFallback || analise.isFallback) rec.isFallback = true;
    return rec;
  });

  const recIdx = recommendations.findIndex(r => r.title === analise.recomendado);
  if (recIdx >= 0) recommendations[recIdx].isRecomendado = true;

  return res.status(200).json({
    recommendations,
    analise: {
      recomendado:           analise.recomendado,
      justificacao_detalhada: analise.justificacao_detalhada,
      analise_geral:         analise.analise_geral
    },
    debug: { total: recommendations.length, ftp, duration }
  });
}
