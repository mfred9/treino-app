const fetch = require('node-fetch');

exports.handler = async (event) => {
  // Headers CORS
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };

  // Responder a OPTIONS (preflight)
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' };
  }

  try {
    const { athleteId } = JSON.parse(event.body);
    const apiKey = process.env.INTERVALS_API_KEY;

    if (!apiKey) {
      throw new Error('API Key do Intervals.icu não configurada');
    }

    // 1. Buscar dados do atleta
    const athleteResponse = await fetch(
      `https://intervals.icu/api/v1/athlete/${athleteId}`,
      {
        headers: {
          'Authorization': `Basic ${Buffer.from(`API_KEY:${apiKey}`).toString('base64')}`
        }
      }
    );

    if (!athleteResponse.ok) {
      throw new Error('Erro ao buscar dados do atleta');
    }

    const athlete = await athleteResponse.json();

    // 2. Buscar últimos treinos (últimos 30 dias)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const oldest = thirtyDaysAgo.toISOString().split('T')[0];

    const workoutsResponse = await fetch(
      `https://intervals.icu/api/v1/athlete/${athleteId}/activities?oldest=${oldest}`,
      {
        headers: {
          'Authorization': `Basic ${Buffer.from(`API_KEY:${apiKey}`).toString('base64')}`
        }
      }
    );

    if (!workoutsResponse.ok) {
      throw new Error('Erro ao buscar treinos');
    }

    const workouts = await workoutsResponse.json();

    // Filtrar apenas ciclismo
    const cyclingWorkouts = workouts.filter(w => w.type === 'Ride');

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        athlete: {
          name: athlete.name,
          ftp: athlete.ftp,
          ctl: athlete.ctl,
          atl: athlete.atl,
          weight: athlete.weight
        },
        workouts: cyclingWorkouts
      })
    };

  } catch (error) {
    console.error('Erro:', error);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: error.message })
    };
  }
};
