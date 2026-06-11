const fetch = require('node-fetch');

const ZONES = {
  z1_recovery:{min:50,max:60}, z2_endurance:{min:65,max:75}, z3_tempo:{min:76,max:87},
  z4_sweetspot:{min:88,max:94}, z5_threshold:{min:95,max:105}, z6_overunder:{min:90,max:110},
  z7_vo2max:{min:108,max:120}, z8_anaerobic:{min:121,max:150}, z9_sprint:{min:150,max:300}
};

function rnd(min,max){return Math.round(Math.random()*(max-min)+min);}
function zonePower(z){const z2=ZONES[z];return z2?rnd(z2.min,z2.max):60;}

function buildWarmupSteps(total,tipo){
  const intense=['Threshold','Over-Under','VO2 Max','Anaerobic','Sprint'].includes(tipo);
  if(total<=5)return[{duracao:total,zona:'z2_endurance'}];
  const s1=Math.round(total*0.35),s2=Math.round(total*0.35),s3=total-s1-s2;
  return intense?[{duracao:s1,zona:'z1_recovery'},{duracao:s2,zona:'z2_endurance'},{duracao:s3,zona:'z3_tempo'}]
    :[{duracao:s1,zona:'z1_recovery'},{duracao:s2,zona:'z2_endurance'},{duracao:s3,zona:'z2_endurance'}];
}

function buildIntervals(workout,ftp){
  const intervals=[];
  const warmup=Array.isArray(workout.aquecimento)?workout.aquecimento:buildWarmupSteps(workout.aquecimento||8,workout.tipo);
  warmup.forEach((s,i)=>{const p=zonePower(s.zona);intervals.push({tipo:'warmup',duracao:s.duracao,ftp:p,power:Math.round(ftp*p/100),step:i+1});});
  workout.blocos.forEach(b=>{
    const p=zonePower(b.zona);
    intervals.push({tipo:'work',duracao:b.duracao,ftp:p,power:Math.round(ftp*p/100),zona:b.zona});
    if(b.descanso>0)intervals.push({tipo:'recovery',duracao:b.descanso,ftp:55,power:Math.round(ftp*0.55)});
  });
  const cool=Array.isArray(workout.arrefecimento)?workout.arrefecimento:[{duracao:workout.arrefecimento||5,zona:'z1_recovery'}];
  cool.forEach((s,i)=>{const p=zonePower(s.zona);intervals.push({tipo:'cooldown',duracao:s.duracao,ftp:p,power:Math.round(ftp*p/100),step:i+1});});
  return intervals;
}

function calcTSS(intervals){return Math.round(intervals.reduce((s,i)=>s+(i.duracao/60)*Math.pow(i.ftp/100,2)*100,0));}

function buildDescription(workout,intervals){
  const wu=intervals.filter(i=>i.tipo==='warmup'),wk=intervals.filter(i=>i.tipo==='work'),cd=intervals.filter(i=>i.tipo==='cooldown');
  const desc0=workout.blocos[0]?.descanso;
  let d='';
  if(wu.length===1)d+=`<strong>Aquecimento:</strong> ${wu[0].duracao}min @ ${wu[0].ftp}% FTP<br>`;
  else if(wu.length>1)d+=`<strong>Aquecimento:</strong> ${wu.map(s=>`${s.duracao}min @ ${s.ftp}%`).join(' → ')}<br>`;
  if(wk.length===1)d+=`<strong>Principal:</strong> ${wk[0].duracao}min @ ${wk[0].ftp}% FTP<br>`;
  else if(desc0>0)d+=`<strong>Principal:</strong> ${wk.length}x (${wk[0].duracao}min @ ${wk[0].ftp}% + ${desc0}min descanso)<br>`;
  else d+=`<strong>Principal:</strong> ${wk.length}x ${wk[0].duracao}min @ ${wk[0].ftp}%<br>`;
  if(cd.length===1)d+=`<strong>Retorno:</strong> ${cd[0].duracao}min @ ${cd[0].ftp}% FTP`;
  else if(cd.length>1)d+=`<strong>Retorno:</strong> ${cd.map(s=>`${s.duracao}min @ ${s.ftp}%`).join(' → ')}`;
  return d;
}

function buildZWO(workout,intervals,ftp,dayNum){
  const name=`${dayNum}_7_${workout.tipo.replace(/\s+/g,'_')}_FTP${ftp}W`;
  const steps=intervals.map(i=>`  <SteadyState Duration="${i.duracao*60}" Power="${(i.ftp/100).toFixed(2)}" PowerLow="${Math.round(ftp*(i.ftp-3)/100*100)/100}" PowerHigh="${Math.round(ftp*(i.ftp+3)/100*100)/100}"/>`).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>\n<workout_file>\n  <author>Treino App</author>\n  <name>${name}</name>\n  <description>Dia ${dayNum}/7 - ${workout.tipo}</description>\n  <sportType>bike</sportType>\n  <tags/>\n  <workout>\n${steps}\n  </workout>\n</workout_file>`;
}

async function callAI(prompt,cfg){
  const{model,provider,apiKey}=cfg;
  let res,raw;
  if(provider==='google'){
    res=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{temperature:0.7,responseMimeType:'application/json',maxOutputTokens:16000}})});
    if(!res.ok)throw new Error(`Gemini ${res.status}`);
    const d=await res.json();raw=d.candidates?.[0]?.content?.parts?.[0]?.text||'';
  } else {
    const isGroq=provider==='groq';
    const endpoints={groq:'https://api.groq.com/openai/v1/chat/completions',mistral:'https://api.mistral.ai/v1/chat/completions',cerebras:'https://api.cerebras.ai/v1/chat/completions'};
    const body={model,messages:[{role:'user',content:prompt}],temperature:0.7};
    if(isGroq)body.max_completion_tokens=16000;else{body.max_tokens=16000;body.response_format={type:'json_object'};}
    res=await fetch(endpoints[provider],{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${apiKey}`},body:JSON.stringify(body)});
    if(!res.ok)throw new Error(`${provider} ${res.status}`);
    const d=await res.json();raw=d.choices?.[0]?.message?.content||'';
  }
  return JSON.parse(raw.replace(/```json/g,'').replace(/```/g,'').trim());
}

exports.handler = async(event)=>{
  const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json'};
  if(event.httpMethod==='OPTIONS')return{statusCode:200,headers,body:''};
  const{athleteData,recentWorkouts=[],duration=60,model='gemini-2.5-flash',provider='google'}=JSON.parse(event.body||'{}');
  const ftp=athleteData?.ftp;
  if(!ftp||ftp<100||ftp>500)return{statusCode:400,headers,body:JSON.stringify({error:'FTP inválido.'})};
  const apiKey={google:process.env.GOOGLE_API_KEY,groq:process.env.GROQ_API_KEY,mistral:process.env.MISTRAL_API_KEY,cerebras:process.env.CEREBRAS_API_KEY}[provider];
  if(!apiKey)return{statusCode:500,headers,body:JSON.stringify({error:`API Key não configurada.`})};

  const tsb=Math.round((athleteData.ctl||0)-(athleteData.atl||0));
  const today=new Date();
  const days=Array.from({length:7},(_,i)=>{const d=new Date(today);d.setDate(today.getDate()+i);return d.toLocaleDateString('pt-PT',{weekday:'long',day:'2-digit',month:'2-digit'});});
  const recentText=recentWorkouts.slice(0,7).map(w=>`- ${new Date(w.start_date_local).toLocaleDateString('pt-PT')}: ${Math.round((w.moving_time||0)/60)}min, TSS ${Math.round(w.icu_training_load||0)}`).join('\n')||'- Sem dados';

  const prompt=`És um treinador de ciclismo XCO. Cria plano de 7 dias.
FTP: ${ftp}W | CTL: ${Math.round(athleteData.ctl||0)} | ATL: ${Math.round(athleteData.atl||0)} | TSB: ${tsb}
TREINOS RECENTES:\n${recentText}
DIAS: ${days.map((d,i)=>`Dia ${i+1}: ${d}`).join(', ')}
DURAÇÃO: ${duration}min. Mínimo 1 dia descanso.
ZONAS: z1_recovery(50-60%), z2_endurance(65-75%), z3_tempo(76-87%), z4_sweetspot(88-94%), z5_threshold(95-105%), z7_vo2max(108-120%)
RESPONDE JSON: {"plano":[{"dia":1,"tipo":"Recovery","descanso":false,"justificacao":"...","aquecimento":[{"duracao":3,"zona":"z1_recovery"}],"arrefecimento":[{"duracao":5,"zona":"z1_recovery"}],"duracao_total":${duration},"blocos":[{"duracao":50,"zona":"z1_recovery","descanso":0}]},{"dia":2,"tipo":"Descanso","descanso":true,"justificacao":"...","aquecimento":[],"arrefecimento":[],"duracao_total":0,"blocos":[]}]}`;

  try {
    const parsed=await callAI(prompt,{model,provider,apiKey});
    const plano=parsed.plano||[];
    const result=plano.map(day=>{
      if(day.descanso)return{dia:day.dia,tipo:'Descanso',descanso:true,justificacao:day.justificacao};
      const intervals=buildIntervals(day,ftp);
      const total=intervals.reduce((s,i)=>s+i.duracao,0);
      return{dia:day.dia,tipo:day.tipo,descanso:false,justificacao:day.justificacao,description:buildDescription(day,intervals),duration:total,power:Math.round(intervals.reduce((s,i)=>s+i.power*i.duracao,0)/total),tss:calcTSS(intervals),intensity:Math.round(intervals.reduce((s,i)=>s+i.ftp*i.duracao,0)/total),rawIntervals:intervals,zwoContent:buildZWO(day,intervals,ftp,day.dia),zwoName:`${day.dia}_7_${day.tipo.replace(/\s+/g,'_')}_FTP${ftp}W.zwo`};
    });
    return{statusCode:200,headers,body:JSON.stringify({plano:result,days})};
  } catch(err){
    return{statusCode:500,headers,body:JSON.stringify({error:err.message})};
  }
};
