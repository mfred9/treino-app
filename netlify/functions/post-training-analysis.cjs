const fetch = require('node-fetch');

async function callAI(prompt, cfg) {
  const{model,provider,apiKey}=cfg;
  let res,raw;
  if(provider==='google'){
    res=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{temperature:0.6,responseMimeType:'application/json',maxOutputTokens:4096}})});
    if(!res.ok)throw new Error(`Gemini ${res.status}`);
    const d=await res.json();raw=d.candidates?.[0]?.content?.parts?.[0]?.text||'';
  } else {
    const isGroq=provider==='groq';
    const endpoints={groq:'https://api.groq.com/openai/v1/chat/completions',mistral:'https://api.mistral.ai/v1/chat/completions',cerebras:'https://api.cerebras.ai/v1/chat/completions'};
    const body={model,messages:[{role:'user',content:prompt}],temperature:0.6};
    if(isGroq)body.max_completion_tokens=4096;else{body.max_tokens=4096;body.response_format={type:'json_object'};}
    res=await fetch(endpoints[provider],{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${apiKey}`},body:JSON.stringify(body)});
    if(!res.ok)throw new Error(`${provider} ${res.status}`);
    const d=await res.json();raw=d.choices?.[0]?.message?.content||'';
  }
  return JSON.parse(raw.replace(/```json/g,'').replace(/```/g,'').trim());
}

exports.handler = async(event)=>{
  const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type','Content-Type':'application/json'};
  if(event.httpMethod==='OPTIONS')return{statusCode:200,headers,body:''};
  const{executedWorkout,plannedWorkout,athleteData,model='gemini-2.5-flash',provider='google'}=JSON.parse(event.body||'{}');
  if(!executedWorkout)return{statusCode:400,headers,body:JSON.stringify({error:'Treino executado não fornecido.'})};
  const apiKey={google:process.env.GOOGLE_API_KEY,groq:process.env.GROQ_API_KEY,mistral:process.env.MISTRAL_API_KEY,cerebras:process.env.CEREBRAS_API_KEY}[provider];
  if(!apiKey)return{statusCode:500,headers,body:JSON.stringify({error:'API Key não configurada.'})};

  const execMins=Math.round((executedWorkout.moving_time||executedWorkout.elapsed_time||0)/60);
  const execNP=Math.round(executedWorkout.icu_weighted_avg_watts||0);
  const execTSS=Math.round(executedWorkout.icu_training_load||0);
  const execIF=executedWorkout.icu_intensity?executedWorkout.icu_intensity.toFixed(2):'n/d';
  const tsb=Math.round((athleteData?.ctl||0)-(athleteData?.atl||0));

  const prompt=`És um treinador de ciclismo XCO. Analisa o treino executado.
EXECUTADO: ${execMins}min, ${execNP}W NP, TSS ${execTSS}, IF ${execIF}${executedWorkout.perceived_exertion?', RPE '+executedWorkout.perceived_exertion:''}
${plannedWorkout?`PLANEADO: ${plannedWorkout.title}, ${plannedWorkout.duration}min, TSS ${plannedWorkout.tss}`:'SEM PLANEADO'}
ATLETA: CTL ${Math.round(athleteData?.ctl||0)}, ATL ${Math.round(athleteData?.atl||0)}, TSB ${tsb}, FTP ${athleteData?.ftp}W
RESPONDE JSON: {"nota_geral":"B+","resumo":"...","pontos_positivos":["..."],"pontos_melhoria":["..."],"impacto_carga":"...","recomendacao_proxima":"...","comparacao":${plannedWorkout?'"..."':'null'}}`;

  try {
    const result=await callAI(prompt,{model,provider,apiKey});
    return{statusCode:200,headers,body:JSON.stringify({analysis:result,executedAt:new Date().toISOString()})};
  } catch(err){
    return{statusCode:500,headers,body:JSON.stringify({error:err.message})};
  }
};
