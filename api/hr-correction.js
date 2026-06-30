export const config = { api: { bodyParser: true } };

async function redisCommand(url, token, command) {
  const res = await fetch(`${url}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command)
  });
  const data = await res.json();
  return data.result;
}

const keyHrCorrection = (activityId) => `hr_correction:${activityId}`;
const TTL_30_DIAS = 60 * 60 * 24 * 30;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const redisUrl   = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!redisUrl || !redisToken) return res.status(200).json({ redisAvailable: false, corrections: {} });

  // GET — devolver todas as correcções
  if (req.method === 'GET') {
    try {
      const keys = await redisCommand(redisUrl, redisToken, ['KEYS', 'hr_correction:*']);
      if (!keys || keys.length === 0) return res.status(200).json({ corrections: {} });
      const corrections = {};
      for (const key of keys) {
        const raw = await redisCommand(redisUrl, redisToken, ['GET', key]);
        if (raw) {
          const activityId = key.replace('hr_correction:', '');
          corrections[activityId] = typeof raw === 'string' ? JSON.parse(raw) : raw;
        }
      }
      return res.status(200).json({ corrections });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // POST — guardar correcção
  if (req.method === 'POST') {
    const { activityId, avgHr, maxHr } = req.body || {};
    if (!activityId) return res.status(400).json({ error: 'activityId obrigatório.' });
    const correction = {
      activityId,
      avgHr:   avgHr ? parseInt(avgHr) : null,
      maxHr:   maxHr ? parseInt(maxHr) : null,
      savedAt: new Date().toISOString()
    };
    try {
      await redisCommand(redisUrl, redisToken, ['SET', keyHrCorrection(activityId), JSON.stringify(correction), 'EX', TTL_30_DIAS]);
      return res.status(200).json({ ok: true, correction });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // DELETE — remover correcção
  if (req.method === 'DELETE') {
    const { activityId } = req.body || {};
    if (!activityId) return res.status(400).json({ error: 'activityId obrigatório.' });
    try {
      await redisCommand(redisUrl, redisToken, ['DEL', keyHrCorrection(activityId)]);
      return res.status(200).json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  return res.status(405).json({ error: 'Método não permitido' });
}
