const crypto = require('crypto');

exports.handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin':  '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };

  try {
    const body   = JSON.parse(event.body);
    const secret = process.env.UPLOAD_SECRET;

    if (!secret || body.secret !== secret)
      return { statusCode: 401, headers, body: JSON.stringify({ error: 'Não autorizado.' }) };

    const { workoutId, whooshId } = body;
    if (!workoutId || !whooshId)
      return { statusCode: 400, headers, body: JSON.stringify({ error: 'workoutId e whooshId são obrigatórios.' }) };

    const email    = process.env.MYWHOOSH_EMAIL;
    const password = process.env.MYWHOOSH_PASSWORD;

    // Login
    const loginRes = await fetch('https://services.mywhoosh.com/http-service/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        Username: email, Password: password,
        Platform: 'Android', Action: 1001,
        DeviceId: 'web-' + crypto.randomUUID(),
        CorrelationId: crypto.randomUUID()
      })
    });

    if (!loginRes.ok) throw new Error(`Login falhou: HTTP ${loginRes.status}`);
    const loginData = await loginRes.json();
    if (!loginData.Success) throw new Error(`Login falhou: ${loginData.Message}`);

    // Delete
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

    if (!delRes.ok) throw new Error(`Erro ao eliminar: HTTP ${delRes.status}`);
    const delData = await delRes.json();

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ success: true, message: delData.message || 'Treino eliminado.' })
    };

  } catch (err) {
    console.error('mywhoosh-delete error:', err.message);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: err.message })
    };
  }
};
