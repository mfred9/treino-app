// Vercel Function (CommonJS) — equivalente a netlify/functions/intervals-data.js

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    // Vercel: body já vem parsed se Content-Type é application/json
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const { athleteId } = body;
    const apiKey = process.env.INTERVALS_API_KEY;

    if (!apiKey) throw new Error('API Key do Intervals.icu não configurada');

    const authHeader = `Basic ${Buffer.from(`API_KEY:${apiKey}`).toString('base64')}`;

    // 1. Dados do atleta
    const athleteRes = await fetch(
      `https://intervals.icu/api/v1/athlete/${athleteId}`,
      { headers: { 'Authorization': authHeader } }
    );
    if (!athleteRes.ok) throw new Error(`Erro ao buscar atleta: ${athleteRes.status}`);
    const athlete = await athleteRes.json();

    // FTP: tentar vários campos
    let ftp = athlete.ftp || athlete.cycling_ftp || null;
    if (!ftp && athlete.sportSettings) {
      const rideSettings = athlete.sportSettings.find(s => s.type === 'Ride');
      if (rideSettings) ftp = rideSettings.ftp;
    }

    let ctl = athlete.ctl || athlete.fitness || 0;
    let atl = athlete.atl || athlete.fatigue || 0;

    // 2. Wellness para CTL/ATL mais fiável
    const today = new Date().toISOString().split('T')[0];
    const thirtyAgo = new Date();
    thirtyAgo.setDate(thirtyAgo.getDate() - 30);
    const oldest = thirtyAgo.toISOString().split('T')[0];

    try {
      const wellnessRes = await fetch(
        `https://intervals.icu/api/v1/athlete/${athleteId}/wellness?oldest=${oldest}&newest=${today}`,
        { headers: { 'Authorization': authHeader } }
      );
      if (wellnessRes.ok) {
        const wellness = await wellnessRes.json();
        const recent = [...wellness].reverse().find(w => w.ctl != null);
        if (recent) { ctl = recent.ctl || ctl; atl = recent.atl || atl; }
      }
    } catch(e) { console.log('Wellness não disponível'); }

    // 3. Actividades recentes
    const workoutsRes = await fetch(
      `https://intervals.icu/api/v1/athlete/${athleteId}/activities?oldest=${oldest}`,
      { headers: { 'Authorization': authHeader } }
    );
    if (!workoutsRes.ok) throw new Error(`Erro ao buscar treinos: ${workoutsRes.status}`);
    const workouts = await workoutsRes.json();

    const cyclingWorkouts = workouts.filter(w => w.type === 'Ride' || w.type === 'VirtualRide');

    // Estimar FTP dos treinos se necessário
    if (!ftp && cyclingWorkouts.length > 0) {
      const maxNP = Math.max(...cyclingWorkouts.map(w => w.icu_weighted_avg_watts || 0));
      if (maxNP > 0) ftp = Math.round(maxNP * 0.95);
    }

    return res.status(200).json({
      athlete: { name: athlete.name, ftp, ctl, atl, weight: athlete.weight },
      workouts: cyclingWorkouts
    });

  } catch (err) {
    console.error('intervals-data error:', err.message);
    return res.status(500).json({ error: err.message });
  }
};
