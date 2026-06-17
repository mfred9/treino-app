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

    const responseText = await putRes.text();
    console.log(`[update-activity] PUT ${activityId} status=${putRes.status} body_enviado={"${field}":${value}} resposta=${responseText.slice(0,300)}`);

    if (!putRes.ok) {
      return res.status(putRes.status).json({ error: `Intervals.icu rejeitou a actualização (${putRes.status}): ${responseText.slice(0,150)}` });
    }

    // Verificar se o campo foi REALMENTE actualizado lendo a resposta devolvida
    // Tolerância de ±1 porque o Intervals.icu pode arredondar valores internos (ex: 154.6 -> 155)
    let confirmedValue = value;
    try {
      const parsed = JSON.parse(responseText);
      confirmedValue = parsed[field];
      const diff = (confirmedValue !== null && value !== null) ? Math.abs(confirmedValue - value) : null;
      if (diff !== null && diff > 1) {
        console.log(`[update-activity] AVISO: pedimos ${field}=${value} mas Intervals.icu devolveu ${field}=${confirmedValue} (diferença de ${diff}, fora da tolerância de arredondamento) — o campo pode ser recalculado automaticamente.`);
        return res.status(200).json({
          success: false,
          warning: true,
          activityId, field,
          requestedValue: value,
          actualValue: confirmedValue,
          message: `O Intervals.icu não guardou o valor manual — provavelmente recalcula "${field}" automaticamente a partir dos dados originais da actividade.`
        });
      }
    } catch(_) {
      // resposta não é JSON parseável — assumir sucesso baseado no status 200
    }

    return res.status(200).json({ success: true, activityId, field, value: confirmedValue });

  } catch (err) {
    console.error('[update-activity] Erro:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
