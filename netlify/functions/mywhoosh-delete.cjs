const crypto = require('crypto');

exports.handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin':  '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json'
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };

  try {
    const body   = JSON.parse(event.body || '{}');
    const secret = process.env.UPLOAD_SECRET;

    if (!secret || body.secret !== secret)
      return { statusCode: 401, headers, body: JSON.stringify({ error: 'Não autorizado.' }) };

    const { workoutId } = body;
    if (!workoutId)
      return { statusCode: 400, headers, body: JSON.stringify({ error: 'workoutId é obrigatório.' }) };

    const email    = process.env.MYWHOOSH_EMAIL;
    const password = process.env.MYWHOOSH_PASSWORD;

    const loginRes = await fetch('https://services.mywhoosh.com/http-service/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Username: email, Password: password, Platform: 'Android', Action: 1001,
        DeviceId: 'web-' + crypto.randomUUID(), CorrelationId: crypto.randomUUID() })
    });
    if (!loginRes.ok) throw new Error(`Login falhou: ${loginRes.status}`);
    const loginData = await loginRes.json();
    if (!loginData.Success) throw new Error(`Login falhou: ${loginData.Message}`);

    const token   = loginData.AccessToken;
    const whooshId = loginData.WhooshId;
    const reqHeaders = {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Origin': 'https://workout.mywhoosh.com',
      'Referer': 'https://workout.mywhoosh.com/'
    };

    const url1 = `https://coaching.mywhoosh.com/api/v2/workout-builder/my-workouts/${workoutId}`;
    const del1 = await fetch(url1, { method: 'DELETE', headers: reqHeaders });
    const body1 = await del1.text();
    console.log('T1:', del1.status, body1.substring(0, 200));
    if (del1.ok) return { statusCode: 200, headers, body: JSON.stringify({ success: true, message: 'Treino eliminado.' }) };

    const url2 = `https://coaching.mywhoosh.com/api/v2/client/custom-workout/${workoutId}`;
    const del2 = await fetch(url2, { method: 'DELETE', headers: reqHeaders });
    const body2 = await del2.text();
    console.log('T2:', del2.status, body2.substring(0, 200));
    if (del2.ok) return { statusCode: 200, headers, body: JSON.stringify({ success: true, message: 'Treino eliminado.' }) };

    const url3 = `https://coaching.mywhoosh.com/api/v2/workout-builder/my-workouts/${workoutId}?userId=${whooshId}`;
    const del3 = await fetch(url3, { method: 'DELETE', headers: reqHeaders });
    const body3 = await del3.text();
    console.log('T3:', del3.status, body3.substring(0, 200));
    if (del3.ok) return { statusCode: 200, headers, body: JSON.stringify({ success: true, message: 'Treino eliminado.' }) };

    const url4 = `https://coaching.mywhoosh.com/api/v2/workout-builder/delete-workout`;
    const del4 = await fetch(url4, { method: 'POST', headers: reqHeaders, body: JSON.stringify({ workoutId, userId: whooshId, sportsModeType: 0 }) });
    const body4 = await del4.text();
    console.log('T4:', del4.status, body4.substring(0, 200));
    if (del4.ok) return { statusCode: 200, headers, body: JSON.stringify({ success: true, message: 'Treino eliminado.' }) };

    return { statusCode: 500, headers, body: JSON.stringify({
      error: 'Todas as tentativas falharam.',
      diagnostico: {
        t1: { url: url1, status: del1.status, body: body1.substring(0, 200) },
        t2: { url: url2, status: del2.status, body: body2.substring(0, 200) },
        t3: { url: url3, status: del3.status, body: body3.substring(0, 200) },
        t4: { url: url4, status: del4.status, body: body4.substring(0, 200) }
      }
    }) };

  } catch (err) {
    console.error('mywhoosh-delete:', err.message);
    return { statusCode: 500, headers, body: JSON.stringify({ error: err.message }) };
  }
};
