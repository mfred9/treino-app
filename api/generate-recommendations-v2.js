export const config = { api: { bodyParser: true } };

import {
  callAI, ZONES, sanitize, buildIntervals, calcTSS,
  buildDescription, buildZWO, toFrontend,
  formatWellnessForPrompt, validateWorkout, normalizeWorkout, getFallbackTreino
} from './workout-engine-v2.js';

async function redisCommand(url, token, command) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command)
  });
  const data = await res.json();
  return data.result;
}

const KEY_HISTORICO_TIPOS = 'treino_historico_tipos';

// ─── Personalidades dos treinos (prompt) ──────────────────────────────────────
export const TIPO_GUIA = {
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

// Intervals.icu). Fallback: aproximação ATL/CTL quando não há histórico
// suficiente. Bandas de risco segundo o modelo de Gabbett.
function bandaACWR(acwr) {
  if (acwr < 0.8)       return { banda: 'destreino',    nota: 'carga abaixo do habitual — janela para aumentar estímulo' };
  if (acwr <= 1.3)      return { banda: 'zona segura',  nota: 'carga aguda proporcional à crónica' };
  if (acwr <= 1.5)      return { banda: 'atenção',      nota: 'subida de carga a aproximar-se do limite — moderar intensidade' };
  return                       { banda: 'RISCO ELEVADO', nota: 'carga aguda muito acima da crónica — risco de lesão/overreaching, reduzir volume e intensidade hoje' };
}

// Série de {dataISO, tss} a partir do histórico bruto (workoutHistory), 1 valor por dia (soma se houver 2 treinos no mesmo dia)
function dailyTssSeries(workoutHistory) {
  const map = {};
  (workoutHistory || []).forEach(w => {
    if (!w.date) return;
    const dia = w.date.slice(0, 10);
    map[dia] = (map[dia] || 0) + (w.tss || 0);
  });
  return map;
}

function computeACWR(athleteData, workoutHistory) {
  // Preferência: soma real 7d vs 28d (mais fiel ao Gabbett original) quando há histórico suficiente.
  if (workoutHistory && workoutHistory.length) {
    const map = dailyTssSeries(workoutHistory);
    const hoje = new Date(); hoje.setHours(0,0,0,0);
    let acute = 0, chronic = 0, diasComDados = 0;
    for (let i = 0; i < 28; i++) {
      const d = new Date(hoje); d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const tss = map[key] || 0;
      chronic += tss;
      if (i < 7) acute += tss;
      if (map[key] !== undefined) diasComDados++;
    }
    if (diasComDados >= 14) { // só usar o método real se houver histórico suficiente
      const acuteAvg   = acute / 7;
      const chronicAvg = chronic / 28;
      if (chronicAvg > 0) {
        const acwr = acuteAvg / chronicAvg;
        return { valor: Math.round(acwr * 100) / 100, metodo: '7d/28d real', ...bandaACWR(acwr) };
      }
    }
  }
  // Fallback: aproximação por ATL/CTL (menos dados necessários)
  const ctl = athleteData.ctl, atl = athleteData.atl;
  if (!ctl || ctl <= 0 || !atl) return null;
  const acwr = atl / ctl;
  return { valor: Math.round(acwr * 100) / 100, metodo: 'ATL/CTL aprox.', ...bandaACWR(acwr) };
}

// ─── NOVO: Monotonia & Strain (Foster) ────────────────────────────────────────
// Monotonia alta = semana "sempre igual", mesmo com TSB ok, aumenta risco de
// lesão/doença. Precisa de TSS diário dos últimos 7 dias (0 nos dias de descanso).
function computeMonotonyStrain(workoutHistory) {
  if (!workoutHistory || !workoutHistory.length) return null;
  const map = dailyTssSeries(workoutHistory);
  const hoje = new Date(); hoje.setHours(0,0,0,0);
  const valores = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(hoje); d.setDate(d.getDate() - i);
    valores.push(map[d.toISOString().slice(0, 10)] || 0);
  }
  const n     = valores.length;
  const media = valores.reduce((a,b) => a+b, 0) / n;
  if (media === 0) return null; // semana sem dados/sem treinos, não avaliar
  const variancia = valores.reduce((s,v) => s + Math.pow(v - media, 2), 0) / n;
  const dp = Math.sqrt(variancia);
  const monotonia = dp > 0 ? media / dp : media; // dp=0 → carga idêntica todos os dias → monotonia "máxima"
  const strain = media * n * monotonia;
  let banda, nota;
  if (monotonia < 1.5)      { banda = 'saudável';      nota = 'boa variação de carga ao longo da semana'; }
  else if (monotonia <= 2.0){ banda = 'atenção';        nota = 'semana pouco variada — considerar mais contraste entre dias fáceis e difíceis'; }
  else                       { banda = 'RISCO ELEVADO'; nota = 'carga demasiado uniforme — risco aumentado de lesão/doença mesmo que a fadiga pareça controlada; introduzir claramente um dia fácil ou um dia difícil'; }
  return { monotonia: Math.round(monotonia*100)/100, strain: Math.round(strain), banda, nota };
}

// ─── NOVO: TID / Polarização (Seiler) ─────────────────────────────────────────
// Usa icu_zone_times (segundos por zona, já devolvidos pelo Intervals.icu) dos
// últimos 14 dias. Mapeamento aproximado para o modelo de 3 zonas de Seiler:
// baixa = z1+z2, moderada ("zona cinzenta") = z3+z4, alta = z5+z6+z7.
function computeTID(workoutHistory, janelaDias = 14) {
  if (!workoutHistory || !workoutHistory.length) return null;
  const hoje = new Date(); hoje.setHours(0,0,0,0);
  const corte = new Date(hoje); corte.setDate(corte.getDate() - janelaDias);
  let baixa = 0, moderada = 0, alta = 0, total = 0;
  workoutHistory.forEach(w => {
    if (!w.date || !Array.isArray(w.zones) || !w.zones.length) return;
    const d = new Date(w.date.slice(0,10));
    if (d < corte) return;
    w.zones.forEach((seg, i) => {
      seg = seg || 0;
      if (i <= 1) baixa += seg;
      else if (i <= 3) moderada += seg;
      else alta += seg;
      total += seg;
    });
  });
  if (total < 3600) return null; // menos de 1h de dados na janela, não vale a pena avaliar
  const pctBaixa = Math.round((baixa/total)*100);
  const pctMod   = Math.round((moderada/total)*100);
  const pctAlta  = 100 - pctBaixa - pctMod;
  let nota = null;
  if (pctMod > 25) nota = `${pctMod}% do tempo em zona moderada ("zona cinzenta") nas últimas ${janelaDias}d — nem fácil o suficiente para recuperar bem, nem intenso o suficiente para estímulo forte. Considera hoje um treino claramente polarizado (Recovery/Endurance puro, ou Threshold/VO2max/Anaerobic bem definido), evitando Tempo/Sweet Spot ambíguo, salvo se TSB/ACWR desaconselharem intensidade.`;
  return { pctBaixa, pctMod, pctAlta, janelaDias, nota };
}

// ─── NOVO: contexto de táper para prova ───────────────────────────────────────
function computeTaperInfo(raceDate) {
  if (!raceDate) return null;
  const hoje = new Date(); hoje.setHours(0,0,0,0);
  const prova = new Date(raceDate); prova.setHours(0,0,0,0);
  const dias = Math.round((prova - hoje) / 86400000);
  if (dias < 0 || dias > 21) return null; // fora da janela de táper relevante

  let fase, instrucao;
  if (dias === 0) {
    fase = 'DIA DA PROVA';
    instrucao = 'É o dia da prova. NÃO sugerir treino de esforço — apenas um aquecimento muito leve e curto (10-15min, z1-z2, 2-3 activações curtas a z5/z7 de 20-30seg) se for pedido algo.';
  } else if (dias <= 3) {
    fase = `TÁPER FINAL (${dias}d para a prova)`;
    instrucao = 'Volume muito reduzido (30-45min). Sem fadiga residual — apenas "openers": 2-4 activações curtas de alta intensidade (20-40seg a z7/z8) com recuperação completa entre elas. Nunca gerar Recovery puro nem nada que deixe as pernas pesadas.';
  } else if (dias <= 7) {
    fase = `TÁPER (${dias}d para a prova)`;
    instrucao = 'Reduzir volume ~40-50% face ao habitual, manter 1-2 toques curtos de intensidade (z5-z7, blocos curtos) para preservar sensação de velocidade, sem acumular fadiga.';
  } else {
    fase = `PRÉ-TÁPER (${dias}d para a prova)`;
    instrucao = 'Reduzir volume ~20-30% face ao habitual. Pode manter qualidade normal, mas evitar sessões muito longas ou com TSS muito elevado.';
  }
  return { dias, fase, instrucao };
}


// ─── NOVO: faixa-alvo de TSS, calculada aqui (não pela IA) ────────────────────
// Baseline = TSS do treino de fallback determinístico para este tipo/duração
// (a mesma estrutura de referência já usada quando a IA falha a gerar). As
// bandas de ACWR/Monotonia aplicam um factor a essa baseline, dando à IA uma
// MARGEM dentro da qual continua a decidir livremente a estrutura — não um
// valor fixo. Se a IA sair fora da margem, tratamos como falha de geração e
// usamos o fallback, tal como já fazemos para outras falhas de validação.
export function computeAlvoTSS(tipo, duration, ftp, acwr, monotony) {
  // getFallbackTreino tem variação aleatória nos blocos (para não ser sempre
  // igual) — para a baseline ser uma referência ESTÁVEL (não uma lotaria a
  // cada pedido), usamos a média de várias amostras em vez de uma só.
  const amostras = Array.from({ length: 12 }, () => calcTSS(buildIntervals(getFallbackTreino(tipo, duration), ftp)));
  const baseline = Math.round(amostras.reduce((a, b) => a + b, 0) / amostras.length);

  let fMin = 0.90, fMax = 1.10; // variação criativa normal, sem sinal de risco/margem

  if (acwr?.banda === 'RISCO ELEVADO')   { fMin = 0.70; fMax = 0.80; }
  else if (acwr?.banda === 'atenção')    { fMin = 0.85; fMax = 0.90; }
  else if (acwr?.banda === 'destreino')  { fMin = 1.10; fMax = 1.15; }

  // Monotonia em risco tem prioridade sobre um eventual sinal de "margem" do
  // ACWR — nunca aumentar carga se a semana já está demasiado uniforme.
  if (monotony?.banda === 'RISCO ELEVADO') { fMax = Math.min(fMax, 0.90); fMin = Math.min(fMin, 0.75); }
  else if (monotony?.banda === 'atenção')  { fMax = Math.min(fMax, 0.97); }

  return {
    baseline,
    tssMin: Math.round(baseline * fMin),
    tssMax: Math.round(baseline * fMax)
  };
}

export function buildPromptTreinos(tipos, athleteData, recentWorkouts, duration, wellnessData = null, focoCadencia = null, raceDate = null, workoutHistory = null) {
  const tsb = Math.round((athleteData.ctl || 0) - (athleteData.atl || 0));
  const acwr     = computeACWR(athleteData, workoutHistory);
  const taper    = computeTaperInfo(raceDate);
  const monotony = computeMonotonyStrain(workoutHistory);
  const tid      = computeTID(workoutHistory);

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

  const cadenciaNota = focoCadencia === 'baixa'
    ? `\n\nFOCO OBRIGATÓRIO EM CADÊNCIA BAIXA (FORÇA): este treino tem de ser desenhado à volta de trabalho de força/cadência baixa. Usa "cadencia" entre 50-65rpm em TODOS (ou quase todos) os blocos do segmento_principal que estejam em zona ≥ z2_endurance — não só 1-2 blocos como é habitual. Explica isso claramente em "explicacao_blocos" e "contexto_hoje".`
    : focoCadencia === 'alta'
    ? `\n\nFOCO OBRIGATÓRIO EM CADÊNCIA ALTA (ROTAÇÃO): este treino tem de ser desenhado à volta de trabalho de rotação/cadência alta. Usa "cadencia" entre 95-110rpm em TODOS (ou quase todos) os blocos do segmento_principal que estejam em zona ≥ z2_endurance — não só 1-2 blocos como é habitual. Explica isso claramente em "explicacao_blocos" e "contexto_hoje".`
    : '';

  const acwrLinha = acwr ? ` | ACWR ${acwr.valor} (${acwr.banda})` : '';
  const acwrNota  = acwr
    ? (acwr.banda === 'RISCO ELEVADO'
        ? `\n\nSINAL DE RISCO — ACWR ${acwr.valor} (RISCO ELEVADO): ${acwr.nota}. OBRIGATÓRIO: reduz o TSS-alvo em pelo menos 20-30% face ao habitual para este tipo, e considera despromover para um tipo mais suave (ex.: Sweet Spot→Endurance, Threshold→Tempo). Isto tem prioridade sobre o TSB isolado.`
      : acwr.banda === 'atenção'
        ? `\n\nSINAL DE ATENÇÃO — ACWR ${acwr.valor} (atenção): ${acwr.nota}. OBRIGATÓRIO: reduz o TSS-alvo em 10-15% face ao habitual para este tipo (menos duração ou menos picos de intensidade), mesmo que o TSB pareça bom.`
      : acwr.banda === 'destreino'
        ? `\n\nSINAL DE MARGEM — ACWR ${acwr.valor} (destreino): ${acwr.nota}. Isto é uma OPORTUNIDADE, não um risco: se o TSB e o wellness também permitirem, podes AUMENTAR o TSS-alvo em 10-15% face ao habitual para este tipo (mais duração, um pico extra, ou intensidade ligeiramente mais alta) em vez de gerares um treino "standard". Não ignores este sinal — usa-o para justificar um treino um pouco mais exigente do que farias sem ele.`
      : '') // zona segura — sem ajuste especial
    : '';

  const taperLinha = taper ? ` | PROVA em ${taper.dias}d (${taper.fase})` : '';
  const taperNota  = taper ? `\n\nCONTEXTO DE PROVA — ${taper.fase}: ${taper.instrucao}` : '';

  const monotonyLinha = monotony ? ` | Monotonia ${monotony.monotonia} (${monotony.banda})` : '';
  const monotonyNota  = monotony && monotony.banda !== 'saudável'
    ? `\n\nMONOTONIA DA SEMANA — ${monotony.banda}: ${monotony.nota}. OBRIGATÓRIO: ${monotony.banda === 'RISCO ELEVADO' ? 'este treino tem de contrastar claramente com os últimos dias — se os últimos treinos foram moderados/duros, faz hoje algo nitidamente mais fácil (reduz TSS-alvo ~20%); se foram todos fáceis, um estímulo mais definido' : 'introduz mais contraste face aos últimos dias (reduz ou aumenta o TSS-alvo em ~10% conforme o padrão recente)'}.`
    : '';

  const tidLinha = tid ? ` | TID(${tid.janelaDias}d) baixa ${tid.pctBaixa}% / moderada ${tid.pctMod}% / alta ${tid.pctAlta}%` : '';
  const tidNota  = tid && tid.nota ? `\n\nPOLARIZAÇÃO (TID) — ${tid.nota}` : '';

  // Faixa-alvo de TSS — calculada por nós (não pela IA), ver computeAlvoTSS acima.
  const alvo = computeAlvoTSS(tipos[0], duration, athleteData.ftp, acwr, monotony);
  const alvoLinha = `\n\nTSS-ALVO: entre ${alvo.tssMin} e ${alvo.tssMax} (referência habitual para "${tipos[0]}" a ${duration}min: ~${alvo.baseline} TSS). Desenha o segmento_principal livremente, mas o TSS final do treino TEM de cair dentro desta faixa — usa a duração/intensidade dos blocos para lá chegar.`;

  const textoPrompt = `És um treinador de ciclismo XCO. Gera exactamente ${tipos.length} treinos personalizados.

ATLETA: FTP ${athleteData.ftp}W${wpkg} | CTL ${Math.round(athleteData.ctl||0)} | ATL ${Math.round(athleteData.atl||0)} | TSB ${tsb}${tsb < -10 ? ' (FATIGADO)' : tsb > 10 ? ' (RECUPERADO)' : ''}${acwrLinha}${taperLinha}${monotonyLinha}${tidLinha}
TREINOS RECENTES:\n${workoutsText}${formatWellnessForPrompt(wellnessData)}${cadenciaNota}${acwrNota}${taperNota}${monotonyNota}${tidNota}${alvoLinha}

DURAÇÃO: ${duration}min por treino
${tiposInfo}

REGRAS CRÍTICAS:
1. Duração total = EXACTAMENTE ${duration}min (aquecimento + segmento_principal + arrefecimento)
2. Cada passo do segmento_principal ≤ 20min
3. segmento_principal é uma SEQUÊNCIA LIVRE — usa SEMPRE pelo menos 3 zonas diferentes. NUNCA repitas o mesmo bloco com a mesma zona e duração 3+ vezes seguidas. Isso é monótono e inaceitável.
4. Varia: duração dos esforços, duração dos descansos, zonas entre blocos. Cada treino deve ter uma "assinatura" visual própria.
5. Aquecimento e arrefecimento como arrays de degraus [{duracao, zona}]
6. PROGRESSÃO CRESCENTE (obrigatório para Threshold, Sweet Spot, VO2 Max, Anaerobic, Sprint): os esforços mais intensos e longos ficam sempre na segunda metade do treino. O atleta deve sentir que o treino "cresce" — nunca começa no máximo. Para Recovery, Endurance, Tempo e Over-Under, mantém a lógica própria de cada tipo.
7. "contexto_hoje" TEM de referir explicitamente, sempre que existam, o TSB, o ACWR, a monotonia/TID e o contexto de prova/táper — não apenas um deles. Se houver qualquer sinal de risco (ACWR alto, monotonia elevada, excesso de zona cinzenta) ou táper activo, isso tem prioridade sobre a intensidade normal do tipo pedido, mesmo que a sacrifique.
8. OBRIGATÓRIO — RESPEITAR O TSS-ALVO indicado acima (entre ${alvo.tssMin} e ${alvo.tssMax}). Tens liberdade total para escolher a estrutura, as zonas e a progressão — mas o TSS final tem de cair dentro desta faixa. Não é suficiente mencionar o ACWR/Monotonia na explicação se o TSS final ficar fora da faixa.

EXEMPLOS DE SEGMENTO_PRINCIPAL por tipo (os exemplos abaixo foram desenhados para um treino de 60min total, com aquecimento+arrefecimento típicos de 12min, logo segmento_principal=48min — escala proporcionalmente para ${duration}min). ATENÇÃO CRÍTICA: aquecimento + segmento_principal + arrefecimento TEM de somar EXACTAMENTE ${duration}min no total — confirma esta soma antes de responder. Usa os exemplos como referência de estrutura e progressão, gera variações criativas mas nunca encurtes o segmento_principal a ponto de o treino total ficar abaixo de ${duration}min:

Recovery: [{zona:z1_recovery,dur:30,cad:98},{zona:z1_recovery,dur:13},{zonaInicial:z1_recovery,zonaFinal:z2_endurance,dur:5}]
Endurance: [{zona:z2_endurance,dur:12},{zona:z3_tempo,dur:3},{zona:z2_endurance,dur:15,cad:80},{zona:z3_tempo,dur:2},{zona:z2_endurance,dur:10,cad:95},{zona:z2_endurance,dur:6}]
Tempo: [{zona:z3_tempo,dur:10},{zona:z2_endurance,dur:2},{zona:z3_tempo,dur:12},{zona:z7_vo2max,dur:1},{zona:z3_tempo,dur:8},{zonaInicial:z3_tempo,zonaFinal:z4_sweetspot,dur:5},{zona:z3_tempo,dur:10}]
Sweet Spot: [{zona:z4_sweetspot,dur:10,cad:85},{zona:z8_anaerobic,dur:1},{zona:z4_sweetspot,dur:7,cad:60},{zona:z7_vo2max,dur:0.5},{zona:z3_tempo,dur:3},{zona:z4_sweetspot,dur:8,cad:95},{zona:z8_anaerobic,dur:0.33},{zona:z4_sweetspot,dur:10},{zona:z8_anaerobic,dur:1},{zona:z4_sweetspot,dur:7},{zona:z7_vo2max,dur:0.17}]
Threshold: [{zona:z5_threshold,dur:9},{zona:z7_vo2max,dur:1},{zona:z3_tempo,dur:3},{zonaInicial:z4_sweetspot,zonaFinal:z5_threshold,dur:7},{zona:z7_vo2max,dur:0.5},{zona:z5_threshold,dur:8},{zona:z3_tempo,dur:2},{zona:z5_threshold,dur:9},{zona:z7_vo2max,dur:0.5},{zona:z5_threshold,dur:8}]
Over-Under: [{zona:z4_sweetspot,dur:4},{zona:z5_threshold,dur:4,cad:65},{zona:z7_vo2max,dur:2},{zona:z1_recovery,dur:3},{zona:z5_threshold,dur:5},{zona:z8_anaerobic,dur:0.5},{zona:z1_recovery,dur:2},{zona:z5_threshold,dur:4,cad:70},{zona:z7_vo2max,dur:3},{zona:z1_recovery,dur:3},{zona:z4_sweetspot,dur:5},{zona:z5_threshold,dur:4},{zona:z8_anaerobic,dur:0.5},{zona:z1_recovery,dur:2},{zona:z5_threshold,dur:3,cad:68},{zona:z7_vo2max,dur:3}]
VO2 Max: [{zona:z7_vo2max,dur:4},{zona:z1_recovery,dur:2},{zona:z8_anaerobic,dur:5},{zona:z1_recovery,dur:2},{zona:z7_vo2max,dur:4},{zona:z1_recovery,dur:2},{zona:z8_anaerobic,dur:5},{zona:z1_recovery,dur:2},{zona:z7_vo2max,dur:4},{zona:z1_recovery,dur:2},{zona:z8_anaerobic,dur:5},{zona:z1_recovery,dur:2},{zona:z7_vo2max,dur:4},{zona:z1_recovery,dur:2},{zona:z8_anaerobic,dur:3}]
Anaerobic: [{zona:z8_anaerobic,dur:2,cad:55},{zona:z1_recovery,dur:2},{zona:z8_anaerobic,dur:1,cad:110},{zona:z1_recovery,dur:2},{zona:z8_anaerobic,dur:2,cad:58},{zona:z1_recovery,dur:2},{zona:z8_anaerobic,dur:1,cad:105},{zona:z1_recovery,dur:2},{zona:z8_anaerobic,dur:2,cad:55},{zona:z1_recovery,dur:2},{zona:z8_anaerobic,dur:1,cad:112},{zona:z1_recovery,dur:2},{zona:z4_sweetspot,dur:5},{zona:z1_recovery,dur:2},{zona:z8_anaerobic,dur:1,cad:58},{zona:z1_recovery,dur:2},{zona:z4_sweetspot,dur:5},{zona:z1_recovery,dur:2},{zona:z8_anaerobic,dur:1,cad:60},{zona:z1_recovery,dur:3},{zona:z4_sweetspot,dur:2},{zona:z1_recovery,dur:4}]
Sprint: [{zona:z9_sprint,dur:0.5,cad:55},{zona:z1_recovery,dur:3},{zona:z9_sprint,dur:0.33,cad:115},{zona:z1_recovery,dur:3},{zona:z4_sweetspot,dur:5},{zona:z9_sprint,dur:0.5,cad:58},{zona:z1_recovery,dur:4},{zona:z9_sprint,dur:0.33,cad:110},{zona:z1_recovery,dur:5},{zona:z9_sprint,dur:0.5,cad:55},{zona:z1_recovery,dur:3},{zona:z9_sprint,dur:0.33,cad:115},{zona:z1_recovery,dur:3},{zona:z4_sweetspot,dur:5},{zona:z9_sprint,dur:0.5,cad:58},{zona:z1_recovery,dur:3},{zona:z4_sweetspot,dur:5},{zona:z1_recovery,dur:4},{zona:z9_sprint,dur:0.5,cad:60},{zona:z1_recovery,dur:1.5}]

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
      "contexto_hoje": "Frase curta (2-3 linhas) a explicar porquê este treino faz sentido HOJE — refere TSB, ACWR (se existir sinal) e táper/prova (se aplicável).",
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

  return { texto: textoPrompt, alvo };
}

async function gerarTipoUnico(tipo, athleteData, recentWorkouts, duration, aiConfig, wellnessData, focoCadencia, raceDate, workoutHistory) {
  const ftp = athleteData.ftp;
  const { texto: prompt, alvo } = buildPromptTreinos([tipo], athleteData, recentWorkouts, duration, wellnessData, focoCadencia, raceDate, workoutHistory);

  // Folga de 20% — a quantização em minutos inteiros afasta o TSS do alvo
  // mais do que 8%, especialmente em tipos complexos (Over-Under, VO2 Max, Anaerobic).
  const folga = (alvo.tssMax - alvo.tssMin) * 0.20 + alvo.tssMax * 0.20;

  // Lista de providers a tentar em sequência. Reservas só entram se tiverem
  // key configurada no ambiente (process.env.CEREBRAS_API_KEY).
  const reservas = [
    { provider: 'cerebras', model: 'llama-3.3-70b', apiKey: process.env.CEREBRAS_API_KEY },
  ].filter(r => r.apiKey);

  const configs = [aiConfig, ...reservas];

  for (let i = 0; i < configs.length; i++) {
    const cfg      = configs[i];
    const etiqueta = i === 0 ? 'principal' : `reserva-${i} (${cfg.provider})`;
    try {
      const parsed  = await callAI(prompt, cfg);
      const treinos = parsed.treinos || [];
      const raw     = treinos.find(w => w.tipo === tipo);
      const norm    = raw ? normalizeWorkout(raw) : null;
      const found   = norm && validateWorkout(norm) ? norm : null;

      if (found) {
        const tssReal = calcTSS(buildIntervals(found, ftp));
        if (tssReal >= alvo.tssMin - folga && tssReal <= alvo.tssMax + folga) {
          console.log(`[v2] ${tipo} OK via ${etiqueta}: TSS ${tssReal} dentro de [${alvo.tssMin}-${alvo.tssMax}] ±folga`);
          return sanitize(found, duration);
        }
        console.log(`[v2] TSS fora da faixa para ${tipo} via ${etiqueta}: gerado ${tssReal}, alvo [${alvo.tssMin}-${alvo.tssMax}] — a tentar próximo`);
      } else {
        console.log(`[v2] ${tipo} via ${etiqueta}: treino inválido ou tipo não encontrado na resposta`);
      }
    } catch (err) {
      console.error(`[v2] Erro ao gerar ${tipo} via ${etiqueta}:`, err.message);
    }
  }

  console.log(`[v2] Todos os providers falharam para ${tipo} — a usar fallback estático`);
  const w = sanitize(getFallbackTreino(tipo, duration), duration);
  w.isFallback = true;
  return w;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  const { athleteData, recentWorkouts = [], duration = 60, model = 'gemini-2.5-flash', provider = 'google', wellnessData = null, tipoUnico = null, modo = null, tipos = [], focoCadencia = null, tipoRegistar = null, raceDate = null, workoutHistory = null } = req.body || {};

  // ── MODO ping: apenas para confirmar qual versão do código está a correr,
  //    sem precisar de FTP, Redis ou IA nenhuma. ──────────────────────────────
  if (modo === 'ping') {
    return res.status(200).json({ ok: true, versaoApi: 'v152-acwr-tss-alvo-taper', temLogTipo: true });
  }

  // ── MODO log-tipo: regista no Redis que um treino de um dado tipo foi
  //    aceite/exportado — usado para calcular a rotação de tipos. Não precisa
  //    de FTP nem de IA. ─────────────────────────────────────────────────────
  if (modo === 'log-tipo') {
    const redisUrl   = process.env.UPSTASH_REDIS_REST_URL;
    const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!redisUrl || !redisToken) return res.status(200).json({ ok: false, redisAvailable: false });
    if (!tipoRegistar) return res.status(400).json({ error: 'tipoRegistar obrigatório.' });
    try {
      const entrada = JSON.stringify({ tipo: tipoRegistar, ts: Date.now() });
      await redisCommand(redisUrl, redisToken, ['RPUSH', KEY_HISTORICO_TIPOS, entrada]);
      await redisCommand(redisUrl, redisToken, ['LTRIM', KEY_HISTORICO_TIPOS, -60, -1]);
      return res.status(200).json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: 'Erro ao registar tipo: ' + err.message });
    }
  }

  // ── MODO historico-tipos: devolve o histórico recente de tipos registados ──
  if (modo === 'historico-tipos') {
    const redisUrl   = process.env.UPSTASH_REDIS_REST_URL;
    const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!redisUrl || !redisToken) return res.status(200).json({ historico: [], redisAvailable: false });
    try {
      const lista = await redisCommand(redisUrl, redisToken, ['LRANGE', KEY_HISTORICO_TIPOS, 0, -1]);
      const historico = (lista || []).map(s => { try { return JSON.parse(s); } catch(_) { return null; } }).filter(Boolean);
      return res.status(200).json({ historico });
    } catch (err) {
      return res.status(500).json({ error: 'Erro ao ler histórico: ' + err.message });
    }
  }

  const ftp = athleteData?.ftp;

  if (!ftp || ftp < 100 || ftp > 500) return res.status(400).json({ error: 'FTP inválido.' });

  // ── MODO DRAFTS: gera rascunhos locais SEM IA (instantâneo) ────────────────
  if (modo === 'drafts') {
    if (!Array.isArray(tipos) || tipos.length === 0) return res.status(400).json({ error: 'Lista de tipos vazia.' });
    const drafts = tipos.map((tipo, i) => {
      const w         = sanitize(getFallbackTreino(tipo, duration), duration);
      const intervals = buildIntervals(w, ftp);
      const rec       = toFrontend(w, intervals, ftp, i, '');
      rec.isDraft     = true;
      return rec;
    });
    return res.status(200).json({ drafts });
  }

  const apiKey = { google: process.env.GOOGLE_API_KEY, groq: process.env.GROQ_API_KEY, mistral: process.env.MISTRAL_API_KEY, cerebras: process.env.CEREBRAS_API_KEY }[provider];
  if (!apiKey) return res.status(500).json({ error: `API Key para ${provider} não configurada.` });

  const aiConfig = { model, provider, apiKey };

  // ── MODO SINGLE: gera apenas 1 tipo via IA (botão "Criar" ou treino recomendado) ──
  if (tipoUnico) {
    const resultado = await gerarTipoUnico(tipoUnico, athleteData, recentWorkouts, duration, aiConfig, wellnessData, focoCadencia, raceDate, workoutHistory);
    const intervals = buildIntervals(resultado, ftp);
    const rec       = toFrontend(resultado, intervals, ftp, 0, '');
    if (resultado.isFallback) rec.isFallback = true;

    const acwr     = computeACWR(athleteData, workoutHistory);
    const taper    = computeTaperInfo(raceDate);
    const monotony = computeMonotonyStrain(workoutHistory);
    const tid      = computeTID(workoutHistory);
    return res.status(200).json({ recommendation: rec, acwr, taper, monotony, tid });
  }

  return res.status(400).json({ error: 'Modo não reconhecido. Usa modo=drafts ou tipoUnico.' });
}
