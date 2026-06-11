export const config = { api: { bodyParser: true } };

async function callAI(prompt, cfg) {
  const { model, provider, apiKey } = cfg;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 55000);
  try {
    let res, raw;
    if (provider === 'google') {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        { method:'POST', headers:{'Content-Type':'application/json'}, signal: controller.signal,
          body: JSON.stringify({ contents:[{parts:[{text:prompt}]}], generationConfig:{temperature:0.7,responseMimeType:'application/json',maxOutputTokens:16000}}) }
      );
      if (res.status === 503 || res.status === 429) {
      console.log(`Gemini ${res.status} — fallback para flash-lite`);
      const fb = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${apiKey}`,
        { method:'POST', headers:{'Content-Type':'application/json'}, signal: controller.signal,
          body: JSON.stringify({ contents:[{parts:[{text:prompt}]}], generationConfig:{temperature:0.7,responseMimeType:'application/json',maxOutputTokens:16000}}) }
      );
      if (!fb.ok) throw new Error(`Gemini fallback ${fb.status}`);
      const fd = await fb.json();
      raw = fd.candidates?.[0]?.content?.parts?.[0]?.text || '';
    } else if (!res.ok) throw new Error(`Gemini ${res.status}: ${await res.text()}`);
      const d = await res.json();
      raw = d.candidates?.[0]?.content?.parts?.[0]?.text || '';
    } else {
      const isGroq = provider === 'groq';
      const endpoints = { groq:'https://api.groq.com/openai/v1/chat/completions', mistral:'https://api.mistral.ai/v1/chat/completions', cerebras:'https://api.cerebras.ai/v1/chat/completions' };
      const body = { model, messages:[{role:'user',content:prompt}], temperature:0.7 };
      if (isGroq) body.max_completion_tokens = 16000;
      else { body.max_tokens = 16000; body.response_format = {type:'json_object'}; }
      res = await fetch(endpoints[provider], { method:'POST', headers:{'Content-Type':'application/json','Authorization':`Bearer ${apiKey}`}, signal:controller.signal, body:JSON.stringify(body) });
      if (!res.ok) throw new Error(`${provider} ${res.status}`);
      const d = await res.json();
      raw = d.choices?.[0]?.message?.content || '';
    }
    const clean = raw.replace(/```json/g,'').replace(/```/g,'').trim();
    return JSON.parse(clean);
  } finally { clearTimeout(timer); }
}

const ZONES = {
  z1_recovery:{min:50,max:60}, z2_endurance:{min:65,max:75}, z3_tempo:{min:76,max:87},
  z4_sweetspot:{min:88,max:94}, z5_threshold:{min:95,max:105}, z6_overunder:{min:90,max:110},
  z7_vo2max:{min:108,max:120}, z8_anaerobic:{min:121,max:150}, z9_sprint:{min:150,max:300}
};

function sanitizeDay(day, targetDuration) {
  const s = JSON.parse(JSON.stringify(day));

  // Normalizar aquecimento
  if (!Array.isArray(s.aquecimento) || s.aquecimento.length === 0) {
    s.aquecimento = buildWarmupSteps(8, s.tipo);
  }
  s.aquecimento = s.aquecimento.filter(x => ZONES[x.zona] && x.duracao >= 1);
  if (s.aquecimento.length === 0) s.aquecimento = [{duracao:5, zona:'z2_endurance'}];
  const wuTotal = s.aquecimento.reduce((sum,x) => sum+x.duracao, 0);
  if (wuTotal < 5)  s.aquecimento[s.aquecimento.length-1].duracao += (5 - wuTotal);
  if (wuTotal > 12) { const f=12/wuTotal; s.aquecimento=s.aquecimento.map(x=>({...x,duracao:Math.max(1,Math.round(x.duracao*f))})); }

  // Normalizar arrefecimento
  if (!Array.isArray(s.arrefecimento) || s.arrefecimento.length === 0) {
    s.arrefecimento = [{duracao:5, zona:'z1_recovery'}];
  }
  s.arrefecimento = s.arrefecimento.filter(x => ZONES[x.zona] && x.duracao >= 1);
  if (s.arrefecimento.length === 0) s.arrefecimento = [{duracao:5, zona:'z1_recovery'}];
  const cdTotal = s.arrefecimento.reduce((sum,x) => sum+x.duracao, 0);
  if (cdTotal < 3) s.arrefecimento[s.arrefecimento.length-1].duracao += (3 - cdTotal);
  if (cdTotal > 8) { const f=8/cdTotal; s.arrefecimento=s.arrefecimento.map(x=>({...x,duracao:Math.max(1,Math.round(x.duracao*f))})); }

  // Normalizar blocos — máx 20min cada
  if (!Array.isArray(s.blocos) || s.blocos.length === 0) {
    const workTime = targetDuration - s.aquecimento.reduce((sum,x)=>sum+x.duracao,0) - s.arrefecimento.reduce((sum,x)=>sum+x.duracao,0);
    s.blocos = [{duracao: workTime, zona:'z2_endurance', descanso:0}];
  }
  s.blocos = s.blocos.filter(b => ZONES[b.zona]).map(b => ({
    zona: b.zona,
    duracao: Math.min(Math.max(b.duracao||5, 1), 20),
    descanso: b.descanso !== undefined ? Math.min(Math.max(b.descanso, 0), 3) : 0
  }));
  if (s.blocos.length === 0) s.blocos = [{duracao:10, zona:'z2_endurance', descanso:0}];
  // Último bloco sem descanso
  s.blocos[s.blocos.length-1].descanso = 0;

  // Calcular total actual
  const calcTotal = () =>
    s.aquecimento.reduce((sum,x)=>sum+x.duracao,0) +
    s.blocos.reduce((sum,b)=>sum+b.duracao+(b.descanso||0),0) +
    s.arrefecimento.reduce((sum,x)=>sum+x.duracao,0);

  // Ajustar blocos para fechar a duração exacta
  let remaining = targetDuration - calcTotal();
  if (remaining !== 0 && s.blocos.length > 0) {
    for (let i = 0; i < s.blocos.length && remaining !== 0; i++) {
      const b = s.blocos[i];
      const canAdd = remaining > 0
        ? Math.min(remaining, 20 - b.duracao)
        : Math.max(remaining, 1 - b.duracao);
      b.duracao += canAdd;
      remaining -= canAdd;
    }
  }

  s.duracao_total = calcTotal();
  return s;
}


function zonePower(z) { const z2=ZONES[z]; return z2?rnd(z2.min,z2.max):60; }

function buildWarmupSteps(total, tipo) {
  const intense = ['Threshold','Over-Under','VO2 Max','Anaerobic','Sprint'].includes(tipo);
  if (total<=5) return [{duracao:total,zona:'z2_endurance'}];
  const s1=Math.round(total*0.35), s2=Math.round(total*0.35), s3=total-s1-s2;
  return intense
    ? [{duracao:s1,zona:'z1_recovery'},{duracao:s2,zona:'z2_endurance'},{duracao:s3,zona:'z3_tempo'}]
    : [{duracao:s1,zona:'z1_recovery'},{duracao:s2,zona:'z2_endurance'},{duracao:s3,zona:'z2_endurance'}];
}

function sanitizePlan(day, targetDuration) {
  const s = JSON.parse(JSON.stringify(day));
  if (s.descanso) return s;

  // Normalizar aquecimento
  if (!Array.isArray(s.aquecimento) || s.aquecimento.length === 0) {
    s.aquecimento = buildWarmupSteps(8, s.tipo);
  }
  s.aquecimento = s.aquecimento.filter(x => ZONES[x.zona] && x.duracao >= 1);
  const wuTotal = s.aquecimento.reduce((sum, x) => sum + x.duracao, 0);
  if (wuTotal > 12) {
    const f = 12 / wuTotal;
    s.aquecimento = s.aquecimento.map(x => ({ ...x, duracao: Math.max(1, Math.round(x.duracao * f)) }));
  }

  // Normalizar arrefecimento
  if (!Array.isArray(s.arrefecimento) || s.arrefecimento.length === 0) {
    s.arrefecimento = [{ duracao: 5, zona: 'z1_recovery' }];
  }
  s.arrefecimento = s.arrefecimento.filter(x => ZONES[x.zona] && x.duracao >= 1);
  if (s.arrefecimento.length === 0) s.arrefecimento = [{ duracao: 5, zona: 'z1_recovery' }];

  // Normalizar blocos — máx 20min
  s.blocos = (s.blocos || [])
    .filter(b => ZONES[b.zona])
    .map(b => ({ zona: b.zona, duracao: Math.min(Math.max(b.duracao || 5, 1), 20), descanso: Math.min(Math.max(b.descanso || 0, 0), 3) }));

  if (s.blocos.length === 0) s.blocos = [{ zona: 'z2_endurance', duracao: 10, descanso: 0 }];

  // Calcular total actual
  const calcT = (w) => w.aquecimento.reduce((s,x)=>s+x.duracao,0)
    + w.blocos.reduce((s,b)=>s+b.duracao+(b.descanso||0),0)
    + w.arrefecimento.reduce((s,x)=>s+x.duracao,0);

  let remaining = targetDuration - calcT(s);

  // Ajustar blocos existentes primeiro
  for (let i = 0; i < s.blocos.length && remaining !== 0; i++) {
    const b = s.blocos[i];
    const canAdd = remaining > 0 ? Math.min(remaining, 20 - b.duracao) : Math.max(remaining, 1 - b.duracao);
    b.duracao += canAdd;
    remaining -= canAdd;
  }

  // Se ainda sobrar, adicionar novos blocos
  if (remaining > 0) {
    const zonaRef = s.blocos[s.blocos.length - 1]?.zona || 'z2_endurance';
    const descRef = s.blocos.length > 1 ? (s.blocos[0].descanso || 0) : 0;
    while (remaining > 0) {
      const newDur = Math.min(remaining, 20);
      s.blocos.splice(s.blocos.length - 1, 0, { zona: zonaRef, duracao: newDur, descanso: descRef });
      remaining -= newDur + descRef;
    }
  }

  // Último ajuste no arrefecimento se necessário
  remaining = targetDuration - calcT(s);
  if (remaining !== 0 && s.arrefecimento.length > 0) {
    s.arrefecimento[s.arrefecimento.length - 1].duracao = Math.max(1,
      s.arrefecimento[s.arrefecimento.length - 1].duracao + remaining);
  }

  s.duracao_total = targetDuration;
  return s;
}

function buildIntervals(workout, ftp) {
  const intervals = [];
  const warmup = Array.isArray(workout.aquecimento) ? workout.aquecimento : buildWarmupSteps(workout.aquecimento||8, workout.tipo);
  warmup.forEach((s,i) => {
    const p = zonePower(s.zona);
    intervals.push({tipo:'warmup',duracao:s.duracao,ftp:p,power:Math.round(ftp*p/100),step:i+1});
  });
  workout.blocos.forEach(b => {
    const p = zonePower(b.zona);
    intervals.push({tipo:'work',duracao:b.duracao,ftp:p,power:Math.round(ftp*p/100),zona:b.zona});
    if (b.descanso>0) intervals.push({tipo:'recovery',duracao:b.descanso,ftp:55,power:Math.round(ftp*0.55)});
  });
  const cool = Array.isArray(workout.arrefecimento) ? workout.arrefecimento : [{duracao:workout.arrefecimento||5,zona:'z1_recovery'}];
  cool.forEach((s,i) => {
    const p = zonePower(s.zona);
    intervals.push({tipo:'cooldown',duracao:s.duracao,ftp:p,power:Math.round(ftp*p/100),step:i+1});
  });
  return intervals;
}

function calcTSS(intervals) {
  return Math.round(intervals.reduce((s,i) => s+(i.duracao/60)*Math.pow(i.ftp/100,2)*100, 0));
}

function buildDescription(workout, intervals) {
  const wu = intervals.filter(i=>i.tipo==='warmup');
  const wk = intervals.filter(i=>i.tipo==='work');
  const cd = intervals.filter(i=>i.tipo==='cooldown');
  const desc0 = workout.blocos[0]?.descanso;
  let d = '';
  if (wu.length===1) d+=`<strong>Aquecimento:</strong> ${wu[0].duracao}min @ ${wu[0].ftp}% FTP<br>`;
  else if (wu.length>1) d+=`<strong>Aquecimento:</strong> ${wu.map(s=>`${s.duracao}min @ ${s.ftp}%`).join(' → ')}<br>`;
  if (wk.length===1) d+=`<strong>Principal:</strong> ${wk[0].duracao}min @ ${wk[0].ftp}% FTP<br>`;
  else if (desc0>0) d+=`<strong>Principal:</strong> ${wk.length}x (${wk[0].duracao}min @ ${wk[0].ftp}% + ${desc0}min descanso)<br>`;
  else d+=`<strong>Principal:</strong> ${wk.length}x ${wk[0].duracao}min @ ${wk[0].ftp}%<br>`;
  if (cd.length===1) d+=`<strong>Retorno:</strong> ${cd[0].duracao}min @ ${cd[0].ftp}% FTP`;
  else if (cd.length>1) d+=`<strong>Retorno:</strong> ${cd.map(s=>`${s.duracao}min @ ${s.ftp}%`).join(' → ')}`;
  return d;
}

function buildZWO(workout, intervals, ftp, dayNum) {
  const name = `${dayNum}_7_${workout.tipo.replace(/\s+/g,'_')}_FTP${ftp}W`;
  const steps = intervals.map(i => {
    const lo = Math.round(ftp * (i.ftp - 3) / 100 * 100) / 100;
    const hi = Math.round(ftp * (i.ftp + 3) / 100 * 100) / 100;
    const dur = i.duracao * 60;
    return `  <SteadyState Duration="${dur}" Power="${(i.ftp/100).toFixed(2)}" PowerLow="${lo}" PowerHigh="${hi}"/>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<workout_file>
  <author>Treino App</author>
  <name>${name}</name>
  <description>Dia ${dayNum}/7 - ${workout.tipo}</description>
  <sportType>bike</sportType>
  <tags/>
  <workout>
${steps}
  </workout>
</workout_file>`;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  if (req.method==='OPTIONS') return res.status(200).end();
  if (req.method!=='POST') return res.status(405).json({error:'Método não permitido'});

  const { athleteData, recentWorkouts=[], duration=60, model='gemini-2.5-flash', provider='google' } = req.body;
  const ftp = athleteData?.ftp;
  if (!ftp||ftp<100||ftp>500) return res.status(400).json({error:'FTP inválido.'});

  const apiKey = {google:process.env.GOOGLE_API_KEY, groq:process.env.GROQ_API_KEY, mistral:process.env.MISTRAL_API_KEY, cerebras:process.env.CEREBRAS_API_KEY}[provider];
  if (!apiKey) return res.status(500).json({error:`API Key para ${provider} não configurada.`});

  const tsb = Math.round((athleteData.ctl||0)-(athleteData.atl||0));
  const today = new Date();
  const days = Array.from({length:7},(_,i)=>{
    const d = new Date(today); d.setDate(today.getDate()+i);
    return d.toLocaleDateString('pt-PT',{weekday:'long',day:'2-digit',month:'2-digit'});
  });

  const recentText = recentWorkouts.slice(0,5).map(w => {
    const IF = w.icu_intensity?w.icu_intensity.toFixed(2):null;
    const zona = !IF?'':IF>=0.95?'[threshold+]':IF>=0.88?'[sweet spot]':IF>=0.76?'[tempo]':IF>=0.65?'[endurance]':'[recovery]';
    return `- ${new Date(w.start_date_local).toLocaleDateString('pt-PT')}: ${Math.round((w.moving_time||0)/60)}min, TSS ${Math.round(w.icu_training_load||0)}${IF?`, IF ${IF} ${zona}`:''}`;
  }).join('\n') || '- Sem dados';

  const atletaInfo = `FTP: ${ftp}W | CTL: ${Math.round(athleteData.ctl||0)} | ATL: ${Math.round(athleteData.atl||0)} | TSB: ${tsb}${tsb<-10?' (FATIGADO)':tsb>10?' (RECUPERADO)':''}
Duração: ${duration}min | Zonas: z1_recovery(50-60%), z2_endurance(65-75%), z3_tempo(76-87%), z4_sweetspot(88-94%), z5_threshold(95-105%), z7_vo2max(108-120%)
Treinos recentes:\n${recentText}`;

  function buildPrompt(diasNums, diasLabels, contextoDias='') {
    return `Treinador XCO. Plano parcial de treino — gera EXACTAMENTE os dias indicados.
${atletaInfo}
${contextoDias}
DIAS A GERAR: ${diasNums.map((n,i)=>`Dia ${n}: ${diasLabels[n-1]}`).join(', ')}
Regras: varia tipos, não repitas consecutivos, mínimo 1 descanso no total dos 7 dias, duração=${duration}min.
JSON: {"plano":[{"dia":${diasNums[0]},"tipo":"Recovery","descanso":false,"justificacao":"...","aquecimento":[{"duracao":3,"zona":"z1_recovery"},{"duracao":2,"zona":"z2_endurance"}],"arrefecimento":[{"duracao":5,"zona":"z1_recovery"}],"duracao_total":${duration},"blocos":[{"duracao":${duration-10},"zona":"z1_recovery","descanso":0}]}]}`;
  }

  try {
    // 2 chamadas paralelas: dias 1-4 e dias 5-7
    const [r1, r2] = await Promise.all([
      callAI(buildPrompt([1,2,3,4], days), {model, provider, apiKey}),
      callAI(buildPrompt([5,6,7], days), {model, provider, apiKey})
    ]);

    const planoRaw = [...(r1.plano||[]), ...(r2.plano||[])].sort((a,b)=>a.dia-b.dia);

    const result = planoRaw.map(day => {
      if (day.descanso) return { dia: day.dia, tipo: 'Descanso', descanso: true, justificacao: day.justificacao };
      const sanitized = sanitizePlan(day, duration);
      const intervals = buildIntervals(sanitized, ftp);
      const total     = intervals.reduce((s,i)=>s+i.duracao,0);
      return {
        dia:         day.dia,
        tipo:        sanitized.tipo,
        descanso:    false,
        justificacao:day.justificacao,
        description: buildDescription(sanitized, intervals),
        duration:    total,
        power:       Math.round(intervals.reduce((s,i)=>s+i.power*i.duracao,0)/total),
        tss:         calcTSS(intervals),
        intensity:   Math.round(intervals.reduce((s,i)=>s+i.ftp*i.duracao,0)/total),
        rawIntervals:intervals,
        zwoContent:  buildZWO(sanitized, intervals, ftp, day.dia),
        zwoName:     `${day.dia}_7_${sanitized.tipo.replace(/\s+/g,'_')}_FTP${ftp}W.zwo`
      };
    });

    return res.status(200).json({ plano: result, days });
  } catch(err) {
    console.error('generate-plan7:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
