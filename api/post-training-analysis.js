export const config = { api: { bodyParser: true } };

async function callAI(prompt, cfg) {
  const { model, provider, apiKey } = cfg;
  let res, raw;
  if (provider === 'google') {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      { method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({contents:[{parts:[{text:prompt}]}], generationConfig:{temperature:0.6,responseMimeType:'application/json',maxOutputTokens:4096}}) }
    );
    // Fallback para Gemini Flash-Lite se 503 ou 429
    if (res.status === 503 || res.status === 429) {
      const fallbackModel = 'gemini-2.5-flash-lite';
      console.log(`Gemini ${res.status} — a tentar fallback: ${fallbackModel}`);
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${fallbackModel}:generateContent?key=${apiKey}`,
        { method:'POST', headers:{'Content-Type':'application/json'},
          body: JSON.stringify({contents:[{parts:[{text:prompt}]}], generationConfig:{temperature:0.6,responseMimeType:'application/json',maxOutputTokens:4096}}) }
      );
    }
    if (!res.ok) throw new Error(`Gemini ${res.status}`);
    const d = await res.json();
    raw = d.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else {
    const isGroq = provider === 'groq';
    const endpoints = { groq:'https://api.groq.com/openai/v1/chat/completions', mistral:'https://api.mistral.ai/v1/chat/completions', cerebras:'https://api.cerebras.ai/v1/chat/completions' };
    const body = { model, messages:[{role:'user',content:prompt}], temperature:0.6 };
    if (isGroq) body.max_completion_tokens = 4096;
    else { body.max_tokens = 4096; body.response_format = {type:'json_object'}; }
    res = await fetch(endpoints[provider], { method:'POST', headers:{'Content-Type':'application/json','Authorization':`Bearer ${apiKey}`}, body:JSON.stringify(body) });
    if (!res.ok) throw new Error(`${provider} ${res.status}`);
    const d = await res.json();
    raw = d.choices?.[0]?.message?.content || '';
  }
  const clean = raw.replace(/```json/gi,'').replace(/```/g,'').trim();
  const primeiraChave = clean.indexOf('{');
  const ultimaChave   = clean.lastIndexOf('}');
  const jsonStr = (primeiraChave !== -1 && ultimaChave !== -1 && ultimaChave > primeiraChave)
    ? clean.slice(primeiraChave, ultimaChave + 1)
    : clean;
  return JSON.parse(jsonStr);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  if (req.method==='OPTIONS') return res.status(200).end();
  if (req.method!=='POST') return res.status(405).json({error:'Método não permitido'});

  const { executedWorkout, plannedWorkout, athleteData, model='gemini-2.5-flash', provider='google' } = req.body;
  if (!executedWorkout) return res.status(400).json({error:'Treino executado não fornecido.'});

  const apiKey = {google:process.env.GOOGLE_API_KEY, groq:process.env.GROQ_API_KEY, mistral:process.env.MISTRAL_API_KEY, cerebras:process.env.CEREBRAS_API_KEY}[provider];
  if (!apiKey) return res.status(500).json({error:`API Key para ${provider} não configurada.`});

  const execMins = Math.round((executedWorkout.moving_time || executedWorkout.elapsed_time || 0) / 60);
  const execNP   = Math.round(executedWorkout.icu_weighted_avg_watts || 0);
  const execTSS  = Math.round(executedWorkout.icu_training_load || 0);
  const execIF   = executedWorkout.icu_intensity ? executedWorkout.icu_intensity.toFixed(2) : 'n/d';
  const execRPE  = executedWorkout.perceived_exertion || null;
  const execHR   = executedWorkout.average_heartrate ? Math.round(executedWorkout.average_heartrate) : null;
  const execElev = executedWorkout.total_elevation_gain ? Math.round(executedWorkout.total_elevation_gain) : null;

  const tsb = Math.round((athleteData?.ctl||0) - (athleteData?.atl||0));

  const prompt = `És um treinador profissional de ciclismo XCO. Analisa o treino executado e dá feedback detalhado.

TREINO EXECUTADO (${new Date(executedWorkout.start_date_local).toLocaleDateString('pt-PT')}):
- Nome: ${executedWorkout.name || 'Treino'}
- Duração: ${execMins}min
- Potência Normalizada: ${execNP}W
- TSS: ${execTSS}
- Intensity Factor: ${execIF}
${execRPE ? `- RPE (esforço percebido): ${execRPE}/10` : ''}
${execHR ? `- FC média: ${execHR}bpm` : ''}
${execElev ? `- Desnível: ${execElev}m` : ''}

${plannedWorkout ? `TREINO PLANEADO (para comparação):
- Tipo: ${plannedWorkout.title}
- Duração planeada: ${plannedWorkout.duration}min
- TSS estimado: ${plannedWorkout.tss}
- Intensidade: ${plannedWorkout.intensity}%
- Potência média: ${plannedWorkout.power}W` : 'TREINO PLANEADO: não disponível'}

ESTADO ACTUAL DO ATLETA:
- CTL: ${Math.round(athleteData?.ctl||0)} | ATL: ${Math.round(athleteData?.atl||0)} | TSB: ${tsb}
- FTP: ${athleteData?.ftp}W

RESPONDE APENAS COM JSON:
{
  "nota_geral": "B+",
  "resumo": "Treino bem executado com boa gestão da intensidade.",
  "pontos_positivos": ["Duração respeitada", "IF adequado para o estado de fadiga"],
  "pontos_melhoria": ["RPE elevado sugere acumulação de fadiga", "Considerar reduzir intensidade no próximo treino"],
  "impacto_carga": "Este treino adicionou ${execTSS} TSS, elevando ligeiramente a ATL. TSB deve melhorar com descanso.",
  "recomendacao_proxima": "Recuperação activa ou endurance leve amanhã para absorver o estímulo.",
  "comparacao": ${plannedWorkout ? '"Executado dentro do esperado — duração e TSS próximos do planeado."' : 'null'}
}`;

  try {
    const result = await callAI(prompt, {model, provider, apiKey});
    return res.status(200).json({ analysis: result, executedAt: new Date().toISOString() });
  } catch(err) {
    console.error('post-training-analysis:', err.message);
    return res.status(500).json({error: err.message});
  }
}
