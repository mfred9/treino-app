import crypto from 'crypto';

export const config = { api: { bodyParser: true } };

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin',  '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')   return res.status(405).json({ error: 'Método não permitido' });

  try {
    const body   = req.body;
    const secret = process.env.UPLOAD_SECRET;
    if (!secret || body.secret !== secret) return res.status(401).json({ error: 'Não autorizado.' });

    const { workoutId, whooshId } = body;
    if (!workoutId || !whooshId) return res.status(400).json({ error: 'workoutId e whooshId são obrigatórios.' });

    const email    = process.env.MYWHOOSH_EMAIL;
    const password = process.env.MYWHOOSH_PASSWORD;

    const loginRes  = await fetch('https://services.mywhoosh.com/http-service/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Username: email, Password: password, Platform: 'Android', Action: 1001,
        DeviceId: 'web-' + crypto.randomUUID(), CorrelationId: crypto.randomUUID() })
    });
    if (!loginRes.ok) throw new Error(`Login falhou: ${loginRes.status}`);
    const loginData = await loginRes.json();
    if (!loginData.Success) throw new Error(`Login falhou: ${loginData.Message}`);

        // Delete via workout-builder
    const delRes = await fetch(
      `https://coaching.mywhoosh.com/api/v2/workout-builder/my-workouts/${workoutId}`,
      {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer \${loginData.AccessToken}`,
          'Content-Type': 'application/json',
          'Origin': 'https://workout.mywhoosh.com',
          'Referer': 'https://workout.mywhoosh.com/'
        }
      }
    );
    if (!delRes.ok) throw new Error(`Erro ao eliminar: ${delRes.status}`);
    const delData = await delRes.json();

    return res.status(200).json({ success: true, message: delData.message || 'Treino eliminado.' });

  } catch (err) {
    console.error('mywhoosh-delete:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
