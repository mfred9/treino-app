export const config = { api: { bodyParser: true } };

const API_BASE = 'https://api.probikegarage.com';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido' });

  const token = process.env.PROBIKEGARAGE_TOKEN;
  if (!token) return res.status(500).json({ error: 'PROBIKEGARAGE_TOKEN não configurado.' });

  const { action } = req.query;

  try {
    if (action === 'bikes') {
      const r = await fetch(`${API_BASE}/bikes`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      return res.status(200).json({ bikes: data });
    }

    if (action === 'components') {
      const r = await fetch(`${API_BASE}/components`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      return res.status(200).json({ components: data });
    }

    return res.status(400).json({ error: 'Action inválida. Usa: bikes ou components.' });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao contactar ProBikeGarage: ' + err.message });
  }
}
