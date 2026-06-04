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

    const { workoutId } = body;
    if (!workoutId) return res.status(400).json({ error: 'workoutId é obrigatório.' });

    const email    = process.env.MYWHOOSH_EMAIL;
    const password = process.env.MYWHOOSH_PASSWORD;

    // Login
    const loginRes = await fetch('https://services.mywhoosh.com/http-service/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Username: email, Password: password, Platform: 'Android', Action: 1001,
        DeviceId: 'web-' + crypto.randomUUID(), CorrelationId: crypto.randomUUID() })
    });
    if (!loginRes.ok) throw new Error(`Login falhou: ${loginRes.status}`);
    const loginData = await loginRes.json();
    if (!loginData.Success) throw new Error(`Login falhou: ${loginData.Message}`);

    const token    = loginData.AccessToken;
    const whooshId = loginData.WhooshId;
    const headers  = {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Origin': 'https://workout.mywhoosh.com',
      'Referer': 'https://workout.mywhoosh.com/'
    };

    // Tentativa 1: endpoint workout-builder (usado na listagem)
    const url1 = `https://coaching.mywhoosh.com/api/v2/workout-builder/my-workouts/${workoutId}`;
    console.log('DELETE tentativa 1:', url1);
    const del1 = await fetch(url1, { method: 'DELETE', headers });
    const body1 = await del1.text();
    console.log('Tentativa 1 — status:', del1.status, '— body:', body1.substring(0, 300));

    if (del1.ok) {
      return res.status(200).json({ success: true, message: 'Treino eliminado.' });
    }

    // Tentativa 2: endpoint client (mesmo prefixo do upload)
    const url2 = `https://coaching.mywhoosh.com/api/v2/client/custom-workout/${workoutId}`;
    console.log('DELETE tentativa 2:', url2);
    const del2 = await fetch(url2, { method: 'DELETE', headers });
    const body2 = await del2.text();
    console.log('Tentativa 2 — status:', del2.status, '— body:', body2.substring(0, 300));

    if (del2.ok) {
      return res.status(200).json({ success: true, message: 'Treino eliminado.' });
    }

    // Tentativa 3: endpoint com whooshId como parâmetro
    const url3 = `https://coaching.mywhoosh.com/api/v2/workout-builder/my-workouts/${workoutId}?userId=${whooshId}`;
    console.log('DELETE tentativa 3:', url3);
    const del3 = await fetch(url3, { method: 'DELETE', headers });
    const body3 = await del3.text();
    console.log('Tentativa 3 — status:', del3.status, '— body:', body3.substring(0, 300));

    if (del3.ok) {
      return res.status(200).json({ success: true, message: 'Treino eliminado.' });
    }

    // Tentativa 4: POST para um endpoint de delete explícito
    const url4 = `https://coaching.mywhoosh.com/api/v2/workout-builder/delete-workout`;
    console.log('DELETE tentativa 4 (POST):', url4);
    const del4 = await fetch(url4, {
      method: 'POST', headers,
      body: JSON.stringify({ workoutId, userId: whooshId, sportsModeType: 0 })
    });
    const body4 = await del4.text();
    console.log('Tentativa 4 — status:', del4.status, '— body:', body4.substring(0, 300));

    if (del4.ok) {
      return res.status(200).json({ success: true, message: 'Treino eliminado.' });
    }

    // Todas falharam — devolver diagnóstico completo
    return res.status(500).json({
      error: 'Todas as tentativas falharam.',
      diagnostico: {
        t1: { url: url1, status: del1.status, body: body1.substring(0, 200) },
        t2: { url: url2, status: del2.status, body: body2.substring(0, 200) },
        t3: { url: url3, status: del3.status, body: body3.substring(0, 200) },
        t4: { url: url4, status: del4.status, body: body4.substring(0, 200) },
      }
    });

  } catch (err) {
    console.error('mywhoosh-delete:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
