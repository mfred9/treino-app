export const config = { api: { bodyParser: true } };

const ALLOWED_FIELDS = new Set(['average_heartrate', 'max_heartrate']);

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  const { activityId, field, value } = req.body || {};
  const apiKey = process.env.INTERVALS_API_KEY;

  if (!apiKey) return res.status(500).json({ error: 'INTERVALS_API_KEY não configurada.' });
  if (!activityId) return res.status(400).json({ error: 'activityId é obrigatório.' });
  if (!ALLOWED_FIELDS.has(field)) return res.status(400).json({ error: `Campo "${field}" não é editável.` });
  if (value !== null && (typeof value !== 'number' || value < 0 || value > 250)) {
    return res.status(400).json({ error: 'Valor de frequência cardíaca inválido (0-250 bpm).' });
  }

  try {
    const auth = Buffer.from(`API_KEY:${apiKey}`).toString('base64');
    const putRes = await fetch(`https://intervals.icu/api/v1/activity/${activityId}`, {
      method: 'PUT',
      headers: {
        'Content-Type':  'application/json',
        'Authorization': `Basic ${auth}`
      },
      body: JSON.stringify({ [field]: value })
    });

    if (!putRes.ok) {
      const errText = await putRes.text();
      console.error(`[update-activity] Intervals.icu ${putRes.status}: ${errText.slice(0,200)}`);
      return res.status(putRes.status).json({ error: `Intervals.icu rejeitou a actualização (${putRes.status}).` });
    }

    console.log(`[update-activity] Actividade ${activityId}: ${field} = ${value}`);
    return res.status(200).json({ success: true, activityId, field, value });

  } catch (err) {
    console.error('[update-activity] Erro:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
