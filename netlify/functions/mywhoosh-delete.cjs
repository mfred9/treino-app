const crypto = require('crypto');

exports.handler = async (event) => {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json' };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };

  try {
    const body = JSON.parse(event.body || '{}');
    if (!process.env.UPLOAD_SECRET || body.secret !== process.env.UPLOAD_SECRET)
      return { statusCode: 401, headers, body: JSON.stringify({ error: 'Não autorizado.' }) };

    const { workoutId } = body;
    if (!workoutId) return { statusCode: 400, headers, body: JSON.stringify({ error: 'workoutId obrigatório.' }) };

    const loginRes = await fetch('https://services.mywhoosh.com/http-service/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Username: process.env.MYWHOOSH_EMAIL, Password: process.env.MYWHOOSH_PASSWORD,
        Platform: 'Android', Action: 1001, DeviceId: 'web-' + crypto.randomUUID(), CorrelationId: crypto.randomUUID() })
    });
    if (!loginRes.ok) throw new Error(`Login falhou: ${loginRes.status}`);
    const loginData = await loginRes.json();
    if (!loginData.Success) throw new Error(`Login falhou: ${loginData.Message}`);

    const token = loginData.AccessToken;
    const url = `https://coaching.mywhoosh.com/api/v2/client/custom-workout-upload/0/${workoutId}`;
    console.log('DELETE:', url);

    const delRes = await fetch(url, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', 'Origin': 'https://workout.mywhoosh.com', 'Referer': 'https://workout.mywhoosh.com/' }
    });

    const delText = await delRes.text();
    console.log('Delete status:', delRes.status, delText.substring(0, 200));

    if (!delRes.ok) throw new Error(`Erro ao eliminar: HTTP ${delRes.status} — ${delText.substring(0, 200)}`);

    return { statusCode: 200, headers, body: JSON.stringify({ success: true, message: 'Treino eliminado.' }) };

  } catch (err) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: err.message }) };
  }
};
