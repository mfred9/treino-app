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

    const token = loginData.AccessToken;

    // Endpoint confirmado via DevTools: DELETE /api/v2/client/custom-workout-upload/0/{WorkoutId}
    // WorkoutId é o campo numérico (ex: 7683523), não o _id MongoDB
    const url = `https://coaching.mywhoosh.com/api/v2/client/custom-workout-upload/0/${workoutId}`;
    console.log('DELETE:', url);

    const delRes = await fetch(url, {
      method: 'DELETE',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Origin':  'https://workout.mywhoosh.com',
        'Referer': 'https://workout.mywhoosh.com/'
      }
    });

    const delText = await delRes.text();
    console.log('Delete status:', delRes.status, '— body:', delText.substring(0, 200));

    if (!delRes.ok) throw new Error(`Erro ao eliminar: HTTP ${delRes.status} — ${delText.substring(0, 200)}`);

    return res.status(200).json({ success: true, message: 'Treino eliminado.' });

  } catch (err) {
    console.error('mywhoosh-delete:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
