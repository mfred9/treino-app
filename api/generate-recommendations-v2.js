export const config = { api: { bodyParser: true } };

import {
  callAI, ZONES, sanitize, buildIntervals, calcTSS,
  buildDescription, buildZWO, toFrontend,
  formatWellnessForPrompt, validateWorkout, normalizeWorkout, getFallbackTreino
} from './workout-engine-v2.js';

// ─── Personalidades dos treinos (prompt) ──────────────────────────────────────
const TIPO_GUIA = {
  'Recovery': {
    personalidade: 'Descanso activo — pedalada completamente suave, sem qualquer esforço real. Cadência alta (95+rpm). O objectivo é recuperar, não treinar.',
    estrutura: 'Base contínua a z1_recovery com cadência alta. Pode incluir 1 rampa suave (z1→z2) no final para não ser completamente plano, mas nunca sair de z2. Sem picos, sem zonas altas.',
    aquecimento_nota: 'Entrada muito suave em z1_recovery, 3-5min.',
    blocos_guia: 'Sequência simples: 1 bloco longo a z1_recovery (com cadência 95-100rpm), opcionalmente 1 rampa suave z1→z2 nos últimos 3-5min. NUNCA usar z3 ou superior. Usa o campo "cadencia" para marcar 95-100rpm nos blocos principais.',
  },
  'Endurance': {
    personalidade: 'Base aeróbica — estável e constante a Z2, mas com textura suficiente para não adormecer. 3+ zonas diferentes ao longo da sessão.',
    estrutura: 'Base de z2_endurance com 1-2 incursões curtas em z3_tempo ou z4_sweetspot para dar textura sem comprometer o objectivo aeróbico. Cadência pode variar entre 80-95rpm.',
    aquecimento_nota: 'Aquecimento progressivo z1→z2, 2-3 degraus, total 7-8min.',
    blocos_guia: 'Sequência de blocos z2_endurance (8-15min cada), intercalados com 1-2 incursões de 2-4min a z3_tempo. Considera 1 rampa z2→z3 num bloco. Nunca subir a z5+. Usa "cadencia" em 1-2 blocos (ex: 80rpm para força, 95rpm para rotação). 3 zonas mínimo: z1+z2+z3.',
  },
  'Tempo': {
    personalidade: 'Esforço sustentado "comfortably hard" a Z3 como base, mas com identidade própria — nunca 4 blocos idênticos em sequência.',
    estrutura: 'Blocos z3_tempo de durações ligeiramente diferentes, com 1-2 picos curtos de z5_threshold ou z7_vo2max. Cadência 85-95rpm. 3+ zonas: z2+z3+z5 (ou z7).',
    aquecimento_nota: 'Aquecimento progressivo z1→z2→z3, 3 degraus, total 8-10min.',
    blocos_guia: 'Sequência de 3-4 blocos de z3_tempo com durações variáveis (ex: 8, 10, 12, 8min). Intercalar 1-2 picos curtos de z5_threshold (1-2min) ou z7_vo2max (30-60seg). Considera 1 rampa z3→z4 num bloco. Descanso 1-2min, pode ser z2 em vez de z1. Usa "cadencia" em 1-2 blocos.',
  },
  'Sweet Spot': {
    personalidade: 'A zona de maior eficiência — 88-94% FTP. Sessão com identidade própria, não uma repetição mecânica de blocos iguais.',
    estrutura: 'Base de sweet spot sustentado com PELO MENOS 3 zonas diferentes (ex: z4_sweetspot + z3_tempo + z7_vo2max + z8_anaerobic). Picos curtos (15-90seg) intercalados, variando o padrão: isolado, consecutivo, ou em escada.',
    aquecimento_nota: 'Aquecimento progressivo z1→z2→z3, 3 degraus, total 8-10min.',
    blocos_guia: 'Secções de z4_sweetspot de 4-12min, interrompidas por 3-5 picos curtos VARIADOS de z7_vo2max ou z8_anaerobic (15-90seg). Inclui obrigatoriamente 1 secção a z3_tempo. Considera 1 momento com 2 picos consecutivos sem voltar à base. Nunca repetir o mesmo padrão 3+ vezes. Usa "cadencia" em 1-2 secções (ex: 60rpm para força, 95-100rpm para rotação). PROGRESSÃO CRESCENTE OBRIGATÓRIA: cada bloco de z4_sweetspot deve ser ligeiramente mais longo ou com pico mais intenso que o anterior — o esforço máximo fica sempre na segunda metade do treino.',
  },
  'Threshold': {
    personalidade: 'Trabalho directamente no limite do lactato — blocos que exigem concentração total, mas com variedade de estímulo.',
    estrutura: 'Base de z5_threshold com 1-2 picos curtos de z7_vo2max dentro de alguns blocos. Descanso activo a z3_tempo. Rampa de build para 1 bloco (z4→z5). 3+ zonas.',
    aquecimento_nota: 'Aquecimento progressivo z1→z2→z3→z4, 3-4 degraus, total 10min.',
    blocos_guia: 'Sequência de 3-5 blocos de z5_threshold com durações variáveis (ex: 7, 9, 7, 9min). Intercalar 1-2 picos curtos de z7_vo2max (30-60seg) dentro de blocos mais longos. Considera 1 rampa z4→z5 num bloco. Descanso pode ser z3_tempo (2-3min). Nunca todos os blocos iguais. Usa "cadencia" em 1-2 blocos (ex: 85-90rpm). PROGRESSÃO CRESCENTE OBRIGATÓRIA: os blocos de threshold devem aumentar progressivamente em duração ou intensidade — o bloco mais exigente fica sempre nos últimos 40% do treino.',
  },
  'Over-Under': {
    personalidade: 'Resistência ao lactato — alternância abaixo e acima do threshold, simulando acelerações e quebras de ritmo do XCO.',
    estrutura: 'Alternância z5_threshold (under) e z7_vo2max (over), com 1 entrada em z4_sweetspot e 1-2 picos micro de z8_anaerobic no final de alguns "over". Cadência baixa em "overs" para simular subida.',
    aquecimento_nota: 'Aquecimento progressivo z1→z2→z3→z4, total 10min.',
    blocos_guia: 'Padrão base: pares z5_threshold (2-4min) + z7_vo2max (1-3min), 4-8x. Variações: começar com 1 bloco de z4_sweetspot, variar a duração dos "over", adicionar 1-2 picos micro de z8_anaerobic (15-30seg) no final de 1-2 "overs". Descanso 2-3min entre grupos. Usa "cadencia" baixa (60-70rpm) em alguns "overs".',
  },
  'VO2 Max': {
    personalidade: 'Intervalos que elevam o consumo de oxigénio ao máximo — durações variáveis, nunca todos iguais.',
    estrutura: 'Intervalos z7_vo2max de durações variáveis, com 1-2 picos micro de z8_anaerobic intercalados. Rampa z5→z7 para 1 bloco. Descanso variável. 3+ zonas.',
    aquecimento_nota: 'Aquecimento progressivo z1→z2→z3→z4, total 10-12min.',
    blocos_guia: 'Sequência de 5-8 blocos de z7_vo2max com durações variáveis (ex: 3, 4, 2, 5, 3min). Intercalar 1-2 picos curtos de z8_anaerobic (20-45seg) entre alguns blocos. Considera 1 rampa z5→z7 num bloco. Descanso variável. Usa "cadencia" em 1-2 blocos (ex: 95-100rpm para activação, 70rpm para força). 3+ zonas: z4+z7+z8. PROGRESSÃO CRESCENTE OBRIGATÓRIA: os intervalos de VO2max devem aumentar em duração ou intensidade ao longo da sessão — os mais longos e exigentes ficam na segunda metade, o último grupo é sempre o mais duro.',
  },
  'Anaerobic': {
    personalidade: 'Potência explosiva acima do VO2max. Simula subidas explosivas do XCO — irregulares, nunca um metrónomo perfeito.',
    estrutura: 'Esforços a z8_anaerobic de duração variável com recuperação que também varia. PELO MENOS 3 zonas: z8 + z3_tempo ou z4_sweetspot + z9_sprint ou z7_vo2max. Inclui 1 momento com 2 esforços intensos consecutivos.',
    aquecimento_nota: 'Aquecimento z1→z2→z3→z4 com 2-3 activações a z8 de 15-20seg. Total 10-12min.',
    blocos_guia: 'Sequência de 6-10 esforços (maioria z8_anaerobic, variando 1-2 para z9_sprint ou z7_vo2max), durações entre 30seg-2min variáveis, recuperações a z1_recovery entre 1-3min variáveis. Agrupa em 2-3 blocos, com secções de 3-6min a z3_tempo ou z4_sweetspot a separar os grupos. Pelo menos 1 par de esforços consecutivos com recuperação curta (<1min). Usa "cadencia": 50-60rpm para força, 100+rpm para explosão. PROGRESSÃO CRESCENTE OBRIGATÓRIA: cada grupo de esforços deve ser mais intenso que o anterior — o primeiro grupo é o mais suave, o último é o mais duro, com os esforços mais longos ou os picos de z9_sprint concentrados no final.',
  },
  'Sprint': {
    personalidade: 'Sprints neuromusculares máximos — qualidade acima de quantidade, com identidade XCO: sprints irregulares, não um metrónomo perfeito.',
    estrutura: 'Sprints z9_sprint com durações variáveis (10-30seg), cadência muito variada (55rpm para força, 110+rpm para explosão), e 1-2 secções de z4_sweetspot ou z3_tempo entre grupos. 3+ zonas.',
    aquecimento_nota: 'Aquecimento z1→z2→z3 com 3-4 sprints de activação de 10-15seg. Total 12-15min.',
    blocos_guia: 'Sequência de 6-10 sprints z9_sprint com durações variáveis (ex: 0.17min=10s, 0.33min=20s, 0.5min=30s). Recuperação variável a z1_recovery (2-4min). Agrupar em 2-3 blocos, com 1 secção de 4-6min a z4_sweetspot ou z3_tempo a separar os grupos. Usar "cadencia": 55-60rpm em sprints de força, 110+rpm em sprints de explosão. Pelo menos 1 par de sprints consecutivos com recuperação curta (<1min). 3+ zonas: z1+z4+z9. PROGRESSÃO CRESCENTE OBRIGATÓRIA: o primeiro grupo de sprints é mais curto e suave (força, 55rpm), o último grupo é o mais explosivo e rápido (110+rpm), com os sprints mais longos concentrados no bloco final.',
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
3. segmento_principal é uma SEQUÊNCIA LIVRE — usa SEMPRE pelo menos 3 zonas diferentes. NUNCA repitas o mesmo bloco com a mesma zona e duração 3+ vezes seguidas. Isso é monótono e inaceitável.
4. Varia: duração dos esforços, duração dos descansos, zonas entre blocos. Cada treino deve ter uma "assinatura" visual própria.
5. Aquecimento e arrefecimento como arrays de degraus [{duracao, zona}]
6. PROGRESSÃO CRESCENTE (obrigatório para Threshold, Sweet Spot, VO2 Max, Anaerobic, Sprint): os esforços mais intensos e longos ficam sempre na segunda metade do treino. O atleta deve sentir que o treino "cresce" — nunca começa no máximo. Para Recovery, Endurance, Tempo e Over-Under, mantém a lógica própria de cada tipo.

EXEMPLOS DE SEGMENTO_PRINCIPAL por tipo (usa como inspiração, NÃO copies exactamente — gera variações criativas):

Recovery: [{zona:z1_recovery,dur:30,cad:98},{zona:z1_recovery,dur:20},{zonaInicial:z1_recovery,zonaFinal:z2_endurance,dur:5}]
Endurance: [{zona:z2_endurance,dur:12},{zona:z3_tempo,dur:3},{zona:z2_endurance,dur:15,cad:80},{zona:z3_tempo,dur:2},{zona:z2_endurance,dur:10,cad:95}]
Tempo: [{zona:z3_tempo,dur:10},{zona:z2_endurance,dur:2},{zona:z3_tempo,dur:12},{zona:z7_vo2max,dur:1},{zona:z3_tempo,dur:8},{zonaInicial:z3_tempo,zonaFinal:z4_sweetspot,dur:5}]
Sweet Spot: [{zona:z4_sweetspot,dur:10,cad:85},{zona:z8_anaerobic,dur:1},{zona:z4_sweetspot,dur:7,cad:60},{zona:z7_vo2max,dur:0.5},{zona:z3_tempo,dur:3},{zona:z4_sweetspot,dur:8,cad:95},{zona:z8_anaerobic,dur:0.33}]
Threshold: [{zona:z5_threshold,dur:9},{zona:z7_vo2max,dur:1},{zona:z3_tempo,dur:3},{zonaInicial:z4_sweetspot,zonaFinal:z5_threshold,dur:7},{zona:z7_vo2max,dur:0.5},{zona:z5_threshold,dur:8}]
Over-Under: [{zona:z4_sweetspot,dur:3},{zona:z5_threshold,dur:3,cad:65},{zona:z7_vo2max,dur:2},{zona:z5_threshold,dur:4},{zona:z8_anaerobic,dur:0.33},{zona:z1_recovery,dur:3},{zona:z5_threshold,dur:3,cad:70},{zona:z7_vo2max,dur:2}]
VO2 Max: [{zona:z7_vo2max,dur:4},{zona:z1_recovery,dur:3},{zona:z8_anaerobic,dur:0.5},{zona:z1_recovery,dur:2},{zonaInicial:z5_threshold,zonaFinal:z7_vo2max,dur:5},{zona:z1_recovery,dur:3},{zona:z7_vo2max,dur:3},{zona:z8_anaerobic,dur:0.33}]
Anaerobic: [{zona:z8_anaerobic,dur:1.5,cad:55},{zona:z1_recovery,dur:2},{zona:z8_anaerobic,dur:1,cad:110},{zona:z1_recovery,dur:1},{zona:z4_sweetspot,dur:5},{zona:z8_anaerobic,dur:2,cad:58},{zona:z9_sprint,dur:0.33,cad:115},{zona:z1_recovery,dur:3}]
Sprint: [{zona:z9_sprint,dur:0.33,cad:55},{zona:z1_recovery,dur:3},{zona:z9_sprint,dur:0.17,cad:115},{zona:z1_recovery,dur:2},{zona:z4_sweetspot,dur:5},{zona:z9_sprint,dur:0.5,cad:58},{zona:z1_recovery,dur:4},{zona:z9_sprint,dur:0.17,cad:110},{zona:z9_sprint,dur:0.33,cad:60}]

RESPONDE APENAS JSON:
{
  "treinos": [
    {
      "tipo": "${tipos[0]}",
      "aquecimento": [{"duracao": 3, "zona": "z1_recovery"}, {"duracao": 4, "zona": "z2_endurance"}],
      "segmento_principal": [
        {"duracao": 10, "zona": "ZONA_PRINCIPAL_DO_TIPO"},
        {"duracao": 2, "zona": "ZONA_DIFERENTE"},
        {"duracao": 8, "zona": "ZONA_PRINCIPAL_DO_TIPO", "cadencia": 85},
        {"duracao": 0.5, "zona": "ZONA_PICO"},
        {"duracao": 6, "zonaInicial": "ZONA_A", "zonaFinal": "ZONA_B"}
      ],
      "arrefecimento": [{"duracao": 5, "zona": "z1_recovery"}],
      "duracao_total": ${duration},
      "contexto_hoje": "Frase curta (1-2 linhas) a explicar porquê este treino faz sentido HOJE para este atleta, com base no TSB/CTL/ATL e treinos recentes.",
      "motivacao": "Frase motivacional curta e personalizada. Directa, sem clichés. Ex: Hoje o teu corpo está pronto — vai buscar esse limiar.",
      "explicacao_blocos": "Motivo da estrutura escolhida."
    }
  ]
}

NOTAS:
- "cadencia" (rpm): OPCIONAL. 50-60rpm = força/subida. 100+rpm = explosão/activação.
- duração fraccionária: 0.17=10s, 0.33=20s, 0.5=30s — para picos curtos intensos.
- "zonaInicial"+"zonaFinal": RAMPA gradual. Máximo 1-2 por treino, blocos de 4-8min.
- Zonas válidas: z1_recovery, z2_endurance, z3_tempo, z4_sweetspot, z5_threshold, z7_vo2max, z8_anaerobic, z9_sprint`;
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

  const { athleteData, recentWorkouts = [], duration = 60, model = 'gemini-2.5-flash', provider = 'google', wellnessData = null, tipoUnico = null, modo = null, tipos = [] } = req.body || {};
  const ftp    = athleteData?.ftp;

  console.log('[DIAGNÓSTICO] modo recebido:', JSON.stringify(modo), '| tipos:', JSON.stringify(tipos), '| tipoUnico:', JSON.stringify(tipoUnico), '| body keys:', Object.keys(req.body || {}));

  if (!ftp || ftp < 100 || ftp > 500) return res.status(400).json({ error: 'FTP inválido.' });

  // ── MODO DRAFTS: gera rascunhos locais SEM IA (instantâneo) ────────────────
  // Usado pela ideia #2 — popula os tipos não-recomendados com valores
  // estimados (TSS/duração/%FTP), sem gastar chamadas de IA.
  if (modo === 'drafts') {
    if (!Array.isArray(tipos) || tipos.length === 0) return res.status(400).json({ error: 'Lista de tipos vazia.' });
    const drafts = tipos.map((tipo, i) => {
      const w         = sanitize(getFallbackTreino(tipo, duration), duration);
      const intervals = buildIntervals(w, ftp);
      const rec        = toFrontend(w, intervals, ftp, i, '');
      rec.isDraft      = true; // marca explícita: valores estimados, ainda não gerados pela IA
      return rec;
    });
    return res.status(200).json({ drafts });
  }

  const apiKey = { google: process.env.GOOGLE_API_KEY, groq: process.env.GROQ_API_KEY, mistral: process.env.MISTRAL_API_KEY, cerebras: process.env.CEREBRAS_API_KEY }[provider];
  if (!apiKey) return res.status(500).json({ error: `API Key para ${provider} não configurada.` });

  const aiConfig = { model, provider, apiKey };

  // ── MODO SINGLE: gera apenas 1 tipo via IA (botão "Criar" de um rascunho) ──
  // Usado pela ideia #2 — reduz chamadas à IA gerando só o que o utilizador
  // efectivamente pede, em vez dos 9 tipos de uma vez.
  if (tipoUnico) {
    const [resultado] = await processGrupo([tipoUnico], athleteData, recentWorkouts, duration, aiConfig, wellnessData);
    const intervals = buildIntervals(resultado, ftp);
    const rec       = toFrontend(resultado, intervals, ftp, 0, '');
    if (resultado.isFallback) rec.isFallback = true;
    return res.status(200).json({ recommendation: rec });
  }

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
