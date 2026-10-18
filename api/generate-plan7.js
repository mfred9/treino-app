export const config = { api: { bodyParser: true } };

import {
  callAI, ZONES, sanitize, buildIntervals, calcTSS,
  buildDescription, buildZWO, formatWellnessForPrompt,
  getFallbackTreino, normalizeWorkout, validateWorkout
} from './workout-engine-v2.js';

import { buildPromptTreinos, TIPO_GUIA } from './generate-recommendations-v2.js';

// ─── Prompt parcial (dias 1-4 ou dias 5-7) ───────────────────────────────────
function buildPromptDias(diasNums, days, athleteData, recentWorkouts, duration, wellnessData = null) {
  const tsb = Math.round((athleteData.ctl || 0) - (athleteData.atl || 0));

  const recentText = recentWorkouts.slice(0, 5).map(w => {
    const mins = Math.round((w.moving_time || 0) / 60);
    const tss  = Math.round(w.icu_training_load || 0);
    const IF   = w.icu_intensity ? w.icu_intensity.toFixed(2) : null;
    const zona = !IF ? '' : IF >= 0.95 ? ' [threshold+]' : IF >= 0.88 ? ' [sweet spot]' : IF >= 0.76 ? ' [tempo]' : IF >= 0.65 ? ' [endurance]' : ' [recovery]';
    return `- ${new Date(w.start_date_local).toLocaleDateString('pt-PT')}: ${mins}min, TSS ${tss}${IF ? `, IF ${IF}${zona}` : ''}`;
  }).join('\n') || '- Sem dados';

  const diasLabels = diasNums.map(n => `Dia ${n}: ${days[n - 1]}`).join('\n');
  const wpkg = athleteData.weight ? ` (${(athleteData.ftp / athleteData.weight).toFixed(2)} W/kg)` : '';

  return `És um treinador profissional de ciclismo XCO. Cria um plano parcial de treino para os dias indicados, com treinos cativantes, variados e progressivos.

ATLETA: FTP ${athleteData.ftp}W${wpkg} | CTL ${Math.round(athleteData.ctl||0)} | ATL ${Math.round(athleteData.atl||0)} | TSB ${tsb}${tsb < -10 ? ' (FATIGADO — começa suave)' : tsb > 10 ? ' (RECUPERADO — pode qualidade)' : ''}${athleteData.contextoCompeticao || ''}
DURAÇÃO: ${duration}min (excepto dias de descanso)
TREINOS RECENTES:\n${recentText}${formatWellnessForPrompt(wellnessData)}

DIAS A GERAR:
${diasLabels}

REGRAS CRÍTICAS:
1. Varia os tipos — não repitas consecutivamente. Tipos disponíveis: Recovery, Endurance, Tempo, Sweet Spot, Threshold, Over-Under, VO2 Max, Anaerobic, Sprint.
2. Inclui pelo menos 1 dia de descanso no total dos 7 dias.
3. Duração = EXACTAMENTE ${duration}min por dia de treino.
4. Usa SEMPRE pelo menos 3 zonas diferentes por treino. NUNCA repitas o mesmo bloco com a mesma zona e duração 3+ vezes seguidas.
5. Aquecimento e arrefecimento como arrays [{duracao, zona}].
6. Zonas disponíveis: z1_recovery(50-60%), z2_endurance(65-75%), z3_tempo(76-87%), z4_sweetspot(88-94%), z5_threshold(95-105%), z6_over_under(alternância), z7_vo2max(108-120%), z8_anaerobic(121-150%), z9_sprint(>150%).
7. PROGRESSÃO CRESCENTE (obrigatório para Threshold, Sweet Spot, VO2 Max, Anaerobic, Sprint): os esforços mais intensos ficam sempre na segunda metade do treino.
8. Para Recovery, Endurance, Tempo e Over-Under: mantém a lógica própria de cada tipo.
9. Cada bloco ≤ 20min. Descanso activo ≤ 3min.
10. Inclui "cadencia" em 1-2 blocos por treino (ex: 60rpm para força, 95-100rpm para rotação).

GUIA DETALHADO POR TIPO (segue rigorosamente para cada dia):
${Object.entries(TIPO_GUIA).map(([tipo, guia]) => `• ${tipo}: ${guia.blocos_guia}`).join('\n')}

RESPONDE APENAS JSON:
{
  "plano": [
    {
      "dia": ${diasNums[0]},
      "tipo": "Sweet Spot",
      "descanso": false,
      "justificacao": "Porquê este tipo neste dia (1-2 frases).",
      "contexto_hoje": "Frase curta a explicar porquê este treino faz sentido hoje com base no TSB/CTL/ATL.",
      "motivacao": "Frase motivacional curta e personalizada. Directa, sem clichés.",
      "aquecimento": [{"duracao": 3, "zona": "z1_recovery"}, {"duracao": 3, "zona": "z2_endurance"}, {"duracao": 2, "zona": "z3_tempo"}],
      "blocos": [{"duracao": 8, "zona": "z4_sweetspot"}, {"duracao": 1, "zona": "z7_vo2max"}, {"duracao": 12, "zona": "z4_sweetspot"}],
      "arrefecimento": [{"duracao": 5, "zona": "z1_recovery"}],
      "duracao_total": ${duration}
    },
    {
      "dia": ${diasNums[1] || diasNums[0] + 1},
      "tipo": "Descanso",
      "descanso": true,
      "justificacao": "Recuperação completa.",
      "contexto_hoje": "",
      "motivacao": "",
      "aquecimento": [], "blocos": [], "arrefecimento": [], "duracao_total": 0
    }
  ]
}`;
}


// ─── Handler ──────────────────────────────────────────────────────────────────
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')   return res.status(405).json({ error: 'Método não permitido' });

  const { athleteData, recentWorkouts = [], duration = 60, model = 'gemini-2.5-flash', provider = 'google', wellnessData = null } = req.body || {};
  const ftp    = athleteData?.ftp;
  const apiKey = { google: process.env.GOOGLE_API_KEY, groq: process.env.GROQ_API_KEY, mistral: process.env.MISTRAL_API_KEY, cerebras: process.env.CEREBRAS_API_KEY }[provider];

  if (!ftp || ftp < 100 || ftp > 500) return res.status(400).json({ error: 'FTP inválido.' });
  if (!apiKey) return res.status(500).json({ error: `API Key para ${provider} não configurada.` });

  const aiConfig = { model, provider, apiKey, maxTokens: 8192 };
  const today    = new Date();
  const days     = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today); d.setDate(today.getDate() + i);
    return d.toLocaleDateString('pt-PT', { weekday: 'long', day: '2-digit', month: '2-digit' });
  });

  try {
    // 2 chamadas paralelas: dias 1-4 e dias 5-7
    const [r1, r2] = await Promise.all([
      callAI(buildPromptDias([1,2,3,4], days, athleteData, recentWorkouts, duration, wellnessData), aiConfig),
      callAI(buildPromptDias([5,6,7],   days, athleteData, recentWorkouts, duration, wellnessData), aiConfig)
    ]);

    const planoRaw = [...(r1.plano || []), ...(r2.plano || [])].sort((a, b) => a.dia - b.dia);

    const result = planoRaw.map(day => {
      // Dia de descanso
      if (day.descanso) {
        return { dia: day.dia, tipo: 'Descanso', descanso: true, justificacao: day.justificacao || '' };
      }

      // Sanitizar e construir
      const normalized = normalizeWorkout(day);
      const sanitized  = sanitize(normalized || day, duration);
      const intervals  = buildIntervals(sanitized, ftp);
      const total      = intervals.reduce((s, i) => s + i.duracao, 0);
      const tss        = calcTSS(intervals);
      const avgPow     = Math.round(intervals.reduce((s, i) => s + i.power * i.duracao, 0) / total);
      const avgInt     = Math.round(intervals.reduce((s, i) => s + i.ftp   * i.duracao, 0) / total);
      const zwoContent = buildZWO(sanitized, intervals, ftp, day.dia);

      return {
        dia:           day.dia,
        tipo:          sanitized.tipo,
        descanso:      false,
        justificacao:  day.justificacao  || '',
        contexto_hoje: day.contexto_hoje || '',
        motivacao:     day.motivacao     || '',
        description:   buildDescription(sanitized, intervals),
        duration:      total,
        power:         avgPow,
        tss,
        intensity:     avgInt,
        rawIntervals:  intervals,
        zwoContent,
        zwoName:       `${day.dia}_7_${sanitized.tipo.replace(/\s+/g, '_')}-${total}min-${ftp}W.zwo`
      };
    });

    return res.status(200).json({ plano: result, days });

  } catch (err) {
    console.error('generate-plan7:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
