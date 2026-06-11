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

function rnd(min,max) { return Math.round(Math.random()*(max-min)+min); }
function zonePower(z) { const z2=ZONES[z]; return z2?rnd(z2.min,z2.max):60; }

function buildWarmupSteps(total, tipo) {
  const intense = ['Threshold','Over-Under','VO2 Max','Anaerobic','Sprint'].includes(tipo);
  if (total<=5) return [{duracao:total,zona:'z2_endurance'}];
  const s1=Math.round(total*0.35), s2=Math.round(total*0.35), s3=total-s1-s2;
  return intense
    ? [{duracao:s1,zona:'z1_recovery'},{duracao:s2,zona:'z2_endurance'},{duracao:s3,zona:'z3_tempo'}]
    : [{duracao:s1,zona:'z1_recovery'},{duracao:s2,zona:'z2_endurance'},{duracao:s3,zona:'z2_endurance'}];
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

  const { athleteData, recentWorkouts=[], duration=60, model='gemini-2.5-flash', provider='google', wellnessData=null } = req.body;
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

  const recentText = recentWorkouts.slice(0,7).map(w => {
    const IF = w.icu_intensity?w.icu_intensity.toFixed(2):null;
    const zona = !IF?'':IF>=0.95?'[threshold+]':IF>=0.88?'[sweet spot]':IF>=0.76?'[tempo]':IF>=0.65?'[endurance]':'[recovery]';
    return `- ${new Date(w.start_date_local).toLocaleDateString('pt-PT')}: ${Math.round((w.moving_time||0)/60)}min, NP ${Math.round(w.icu_weighted_avg_watts||0)}W, TSS ${Math.round(w.icu_training_load||0)}${IF?`, IF ${IF} ${zona}`:''}`;
  }).join('\n') || '- Sem dados';

  const prompt = `És um treinador profissional de ciclismo XCO. Cria um plano de treino de 7 dias personalizado.

DADOS DO ATLETA:
- FTP: ${ftp}W | Peso: ${athleteData.weight?athleteData.weight+'kg':'n/d'} | W/kg: ${athleteData.weight?(ftp/athleteData.weight).toFixed(2):'n/d'}
- CTL: ${Math.round(athleteData.ctl||0)} | ATL: ${Math.round(athleteData.atl||0)} | TSB: ${tsb}
- Ramp Rate: ${athleteData.rampRate?athleteData.rampRate.toFixed(1)+' CTL/sem':'n/d'}
${tsb<-10?'- ATLETA FATIGADO: começa com recuperação, aumenta gradualmente':''}
${tsb>10?'- ATLETA RECUPERADO: pode começar com qualidade':''}

ÚLTIMOS TREINOS:
${recentText}

DIAS DA SEMANA (começando hoje):
${days.map((d,i)=>`Dia ${i+1}: ${d}`).join('\n')}

DURAÇÃO PREFERIDA: ${duration} minutos (excepto dias de descanso)

REGRAS:
1. Planeia 7 dias — decide quais são de treino e quais de descanso (mínimo 1, máximo 2 dias de descanso)
2. Para dias de treino: gera aquecimento progressivo (array de degraus), blocos principais, arrefecimento
3. Varia os tipos de treino ao longo da semana — não repitas o mesmo tipo consecutivamente
4. Respeita a fadiga actual do atleta (TSB ${tsb})
5. Duração total de cada treino = exactamente ${duration} minutos
6. Para dias de descanso: coloca tipo "Descanso" e blocos vazio

ZONAS: z1_recovery(50-60%), z2_endurance(65-75%), z3_tempo(76-87%), z4_sweetspot(88-94%), z5_threshold(95-105%), z7_vo2max(108-120%), z8_anaerobic(121-150%)

RESPONDE APENAS COM JSON:
{
  "plano": [
    {
      "dia": 1,
      "tipo": "Recovery",
      "descanso": false,
      "justificacao": "Com TSB de -15, começar com recuperação activa é essencial.",
      "aquecimento": [{"duracao":3,"zona":"z1_recovery"},{"duracao":2,"zona":"z2_endurance"}],
      "arrefecimento": [{"duracao":3,"zona":"z2_endurance"},{"duracao":2,"zona":"z1_recovery"}],
      "duracao_total": ${duration},
      "blocos": [{"duracao":15,"zona":"z1_recovery","descanso":0}]
    },
    {
      "dia": 2,
      "tipo": "Descanso",
      "descanso": true,
      "justificacao": "Dia de recuperação completa.",
      "aquecimento": [],
      "arrefecimento": [],
      "duracao_total": 0,
      "blocos": []
    }
  ]
}`;

  try {
    const parsed = await callAI(prompt, {model, provider, apiKey});
    const plano  = parsed.plano || [];

    const result = plano.map(day => {
      if (day.descanso) return { dia: day.dia, tipo: 'Descanso', descanso: true, justificacao: day.justificacao };

      const intervals = buildIntervals(day, ftp);
      const total     = intervals.reduce((s,i)=>s+i.duracao,0);
      const tss2      = calcTSS(intervals);
      const avgPow    = Math.round(intervals.reduce((s,i)=>s+i.power*i.duracao,0)/total);
      const avgInt    = Math.round(intervals.reduce((s,i)=>s+i.ftp*i.duracao,0)/total);
      const zwo       = buildZWO(day, intervals, ftp, day.dia);

      return {
        dia: day.dia,
        tipo: day.tipo,
        descanso: false,
        justificacao: day.justificacao,
        description: buildDescription(day, intervals),
        duration: total,
        power: avgPow,
        tss: tss2,
        intensity: avgInt,
        rawIntervals: intervals,
        zwoContent: zwo,
        zwoName: `${day.dia}_7_${day.tipo.replace(/\s+/g,'_')}_FTP${ftp}W.zwo`
      };
    });

    return res.status(200).json({ plano: result, days });
  } catch(err) {
    console.error('generate-plan7:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
