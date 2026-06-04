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
    const whooshId = loginData.WhooshId;
    const baseHeaders = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', 'Origin': 'https://workout.mywhoosh.com', 'Referer': 'https://workout.mywhoosh.com/', 'x-whoosh-user-id': whooshId };

    const tentativas = [
      { method: 'DELETE', url: `https://coaching.mywhoosh.com/api/v2/client/custom-workout-upload/${workoutId}` },
      { method: 'DELETE', url: `https://coaching.mywhoosh.com/api/v2/client/custom-workouts/${workoutId}` },
      { method: 'DELETE', url: `https://coaching.mywhoosh.com/api/v2/client/custom-workout-uploads/${workoutId}` },
      { method: 'DELETE', url: `https://coaching.mywhoosh.com/api/v2/workout-builder/workout/${workoutId}` },
      { method: 'POST',   url: `https://coaching.mywhoosh.com/api/v2/client/custom-workout-upload/delete`, body: JSON.stringify({ id: workoutId, workoutId, userId: whooshId, sportsModeType: 0 }) },
      { method: 'PUT',    url: `https://coaching.mywhoosh.com/api/v2/client/custom-workout-upload/${workoutId}`, body: JSON.stringify({ deleted: true, id: workoutId }) },
    ];

    const resultados = [];
    for (const t of tentativas) {
      const opts = { method: t.method, headers: baseHeaders };
      if (t.body) opts.body = t.body;
      const r = await fetch(t.url, opts);
      const text = await r.text();
      console.log(`${t.method} ${t.url} → ${r.status}: ${text.substring(0, 150)}`);
      resultados.push({ method: t.method, url: t.url, status: r.status, body: text.substring(0, 150) });
      if (r.ok) return { statusCode: 200, headers, body: JSON.stringify({ success: true, endpoint: t.url }) };
    }

    return { statusCode: 500, headers, body: JSON.stringify({ error: 'Endpoint não encontrado.', resultados, whooshId }) };

  } catch (err) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: err.message }) };
  }
};
