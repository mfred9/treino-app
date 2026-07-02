export const config = { api: { bodyParser: true } };

const API_BASE = 'https://api.probikegarage.com';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const token = process.env.PROBIKEGARAGE_TOKEN;
  if (!token) return res.status(500).json({ error: 'PROBIKEGARAGE_TOKEN não configurado.' });

  if (req.method === 'GET') {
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

  if (req.method === 'POST') {
    const { action } = req.query;
    const body = req.body || {};

    try {
      // ── Criar novo componente ────────────────────────────────────────────────
      if (action === 'create') {
        const { name, type, notes } = body;
        if (!name || !type) return res.status(400).json({ error: 'name e type obrigatórios.' });

        const payload = {
          name,
          type,
          notes: notes || null,
          retired_at: null,
          initial_usage: { rides: 0, distance: 0, moving_time: 0, elevation_gain: 0 }
        };

        const r = await fetch(`${API_BASE}/components`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(payload)
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        return res.status(200).json({ ok: true, component: data });
      }

      // ── Instalar componente numa bicicleta ──────────────────────────────────
      if (action === 'install') {
        const { componentId, bikeId } = body;
        if (!componentId || !bikeId) return res.status(400).json({ error: 'componentId e bikeId obrigatórios.' });

        const payload = {
          component_id: componentId,
          target_type:  'bike',
          target_id:    bikeId,
          added_at:     new Date().toISOString(),
          removed_at:   null,
          included_ride_tags: [],
          excluded_ride_tags: []
        };

        const r = await fetch(`${API_BASE}/installations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(payload)
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        return res.status(200).json({ ok: true, installation: data });
      }

      // ── Desinstalar componente (marca removed_at) ───────────────────────────
      if (action === 'uninstall') {
        const { installationId, componentId, bikeId, addedAt } = body;
        if (!installationId) return res.status(400).json({ error: 'installationId obrigatório.' });

        const payload = {
          component_id: componentId,
          target_type:  'bike',
          target_id:    bikeId,
          added_at:     addedAt,
          removed_at:   new Date().toISOString(),
          included_ride_tags: [],
          excluded_ride_tags: []
        };

        const r = await fetch(`${API_BASE}/installations/${installationId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(payload)
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        return res.status(200).json({ ok: true, installation: data });
      }

      return res.status(400).json({ error: 'Action inválida. Usa: create, install ou uninstall.' });
    } catch (err) {
      return res.status(500).json({ error: 'Erro ao contactar ProBikeGarage: ' + err.message });
    }
  }

  if (req.method === 'DELETE') {
    const { componentId } = req.query;
    if (!componentId) return res.status(400).json({ error: 'componentId obrigatório.' });
    try {
      const r = await fetch(`${API_BASE}/components/${componentId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!r.ok && r.status !== 204) throw new Error(`HTTP ${r.status}`);
      return res.status(200).json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: 'Erro ao eliminar: ' + err.message });
    }
  }

  if (req.method === 'PUT') {
    const { intervalId } = req.query;
    if (!intervalId) return res.status(400).json({ error: 'intervalId obrigatório.' });
    const { title, type, value, repeat, notes } = req.body || {};
    try {
      const r = await fetch(`${API_BASE}/service-intervals/${intervalId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ title, type: type || 'distance', value, repeat: repeat !== false, notes: notes || '' })
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      return res.status(200).json({ ok: true, interval: data });
    } catch (err) {
      return res.status(500).json({ error: 'Erro ao actualizar service interval: ' + err.message });
    }
  }

  return res.status(405).json({ error: 'Método não permitido' });
}
