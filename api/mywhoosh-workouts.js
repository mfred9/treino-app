import crypto from 'crypto';
import https  from 'https';
import http   from 'http';
import zlib   from 'zlib';

export const config = { api: { bodyParser: true } };

function downloadBuffer(url) {
  return new Promise((resolve, reject) => {
    const request = (u) => {
      const mod = u.startsWith('https') ? https : http;
      mod.get(u, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302)
          return request(res.headers.location);
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end',  () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }).on('error', reject);
    };
    request(url);
  });
}

function parseZip(buffer) {
  const files = [];
  let offset  = 0;
  while (offset < buffer.length - 4) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) break;
    const compression    = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const fileNameLen    = buffer.readUInt16LE(offset + 26);
    const extraLen       = buffer.readUInt16LE(offset + 28);
    const fileName       = buffer.slice(offset + 30, offset + 30 + fileNameLen).toString('utf8');
    const dataOffset     = offset + 30 + fileNameLen + extraLen;
    let content = null;
    if (!fileName.endsWith('/') && compressedSize > 0) {
      const compressed = buffer.slice(dataOffset, dataOffset + compressedSize);
      try {
        content = compression === 8
          ? zlib.inflateRawSync(compressed).toString('utf8')
          : compressed.toString('utf8');
      } catch(e) {}
    }
    files.push({ fileName, content });
    offset = dataOffset + compressedSize;
  }
  return files;
}

function extractWorkoutName(content, fileName) {
  if (!content) return fileName.replace('.json','').replace('.xml','').replace('.zwo','');
  try { const j = JSON.parse(content); return j.Name || j.name || fileName; } catch(e) {}
  const m = content.match(/<name>(.*?)<\/name>/i) || content.match(/"Name"\s*:\s*"([^"]+)"/);
  return m ? m[1] : fileName.replace('.json','').replace('.zwo','');
}

function extractWorkoutId(content) {
  if (!content) return null;
  try { const j = JSON.parse(content); return j.Id || j.id || null; } catch(e) {}
  return null;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin',  '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')   return res.status(405).json({ error: 'Método não permitido' });

  try {
    const body   = req.body;
    const secret = process.env.UPLOAD_SECRET;
    if (!secret || body.secret !== secret) return res.status(401).json({ error: 'Não autorizado.' });

    const email    = process.env.MYWHOOSH_EMAIL;
    const password = process.env.MYWHOOSH_PASSWORD;

    const loginRes  = await fetch('https://services.mywhoosh.com/http-service/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Username: email, Password: password, Platform: 'Android', Action: 1001,
        DeviceId: 'web-' + crypto.randomUUID(), CorrelationId: crypto.randomUUID() })
    });
    if (!loginRes.ok) throw new Error(`Login falhou: ${loginRes.status}`);
    const loginData = await loginRes.json();
    if (!loginData.Success) throw new Error(`Login falhou: ${loginData.Message}`);

    const token    = loginData.AccessToken;
    const whooshId = loginData.WhooshId;

    console.log('Login OK — WhooshId:', whooshId);
    console.log('Token preview:', token ? token.substring(0,20) + '...' : 'null');

    const listUrl = `https://coaching.mywhoosh.com/api/v2/client/custom-workout-upload/${whooshId}?sportsModeType=0`;
    console.log('A buscar lista:', listUrl);

    const listRes = await fetch(listUrl, { headers: { 'Authorization': `Bearer ${token}` } });

    console.log('Resposta status:', listRes.status);
    const listText = await listRes.text();
    console.log('Resposta body:', listText.substring(0, 500));

    if (!listRes.ok) throw new Error(`Erro ao listar: HTTP ${listRes.status} — ${listText.substring(0,200)}`);

    let listData;
    try {
      listData = JSON.parse(listText);
    } catch(e) {
      throw new Error(`Resposta inválida: ${listText.substring(0,200)}`);
    }

    const zipUrl       = listData?.data?.workoutZipUrl;
    const workoutCount = listData?.data?.workoutCount || 0;

    if (!zipUrl || workoutCount === 0)
      return res.status(200).json({ workouts: [], whooshId });

    const zipBuffer = await downloadBuffer(zipUrl);
    const files     = parseZip(zipBuffer);

    const workouts = files
      .filter(f => !f.fileName.endsWith('/'))
      .map(f => ({ id: extractWorkoutId(f.content), name: extractWorkoutName(f.content, f.fileName), fileName: f.fileName }))
      .filter(w => w.name);

    return res.status(200).json({ workouts, whooshId });

  } catch (err) {
    console.error('mywhoosh-workouts:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
