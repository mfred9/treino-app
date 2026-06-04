import crypto from 'crypto';
export const config = { api: { bodyParser: true } };

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const body = req.body;
    if (!process.env.UPLOAD_SECRET || body.secret !== process.env.UPLOAD_SECRET)
      return res.status(401).json({ error: 'Não autorizado.' });

    const { workoutId } = body;
    if (!workoutId) return res.status(400).json({ error: 'workoutId obrigatório.' });

    // Login
    const loginRes = await fetch('https://services.mywhoosh.com/http-service/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        Username: process.env.MYWHOOSH_EMAIL,
        Password: process.env.MYWHOOSH_PASSWORD,
        Platform: 'Android', Action: 1001,
        DeviceId: 'web-' + crypto.randomUUID(),
        CorrelationId: crypto.randomUUID()
      })
    });
    if (!loginRes.ok) throw new Error(`Login falhou: ${loginRes.status}`);
    const loginData = await loginRes.json();
    if (!loginData.Success) throw new Error(`Login falhou: ${loginData.Message}`);

    const token    = loginData.AccessToken;
    const whooshId = loginData.WhooshId;

    const baseHeaders = {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Origin':   'https://workout.mywhoosh.com',
      'Referer':  'https://workout.mywhoosh.com/',
      'x-whoosh-user-id': whooshId
    };

    // Endpoints a testar — baseados no prefixo /client/ que funciona no upload
    const tentativas = [
      // Mesmo prefixo do upload
      { method: 'DELETE', url: `https://coaching.mywhoosh.com/api/v2/client/custom-workout-upload/${workoutId}` },
      // Variação sem "upload"
      { method: 'DELETE', url: `https://coaching.mywhoosh.com/api/v2/client/custom-workouts/${workoutId}` },
      // Variação plural + upload
      { method: 'DELETE', url: `https://coaching.mywhoosh.com/api/v2/client/custom-workout-uploads/${workoutId}` },
      // Endpoint workout-builder com método correcto
      { method: 'DELETE', url: `https://coaching.mywhoosh.com/api/v2/workout-builder/workout/${workoutId}` },
      // POST para delete com body
      { method: 'POST', url: `https://coaching.mywhoosh.com/api/v2/client/custom-workout-upload/delete`,
        body: JSON.stringify({ id: workoutId, workoutId, userId: whooshId, sportsModeType: 0 }) },
      // PUT com deleted:true (padrão soft-delete)
      { method: 'PUT', url: `https://coaching.mywhoosh.com/api/v2/client/custom-workout-upload/${workoutId}`,
        body: JSON.stringify({ deleted: true, id: workoutId }) },
    ];

    const resultados = [];

    for (const t of tentativas) {
      const fetchOpts = { method: t.method, headers: baseHeaders };
      if (t.body) fetchOpts.body = t.body;

      const r    = await fetch(t.url, fetchOpts);
      const text = await r.text();
      console.log(`${t.method} ${t.url} → ${r.status}: ${text.substring(0, 150)}`);

      resultados.push({ method: t.method, url: t.url, status: r.status, body: text.substring(0, 150) });

      if (r.ok) {
        return res.status(200).json({ success: true, message: 'Treino eliminado.', endpoint: t.url });
      }

      // Se 405 Method Not Allowed — o endpoint existe mas método errado, útil saber
      if (r.status === 405) {
        console.log(`⚠️ 405 em ${t.url} — endpoint existe, método errado`);
      }
    }

    // Nenhuma funcionou — devolver diagnóstico para análise
    return res.status(500).json({ error: 'Endpoint de delete não encontrado.', resultados, whooshId });

  } catch (err) {
    console.error('mywhoosh-delete:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
