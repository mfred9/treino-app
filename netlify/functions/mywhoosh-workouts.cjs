const crypto = require('crypto');
const https  = require('https');
const zlib   = require('zlib');

// Helper: descarregar URL para buffer
function downloadBuffer(url) {
  return new Promise((resolve, reject) => {
    const request = (u) => {
      const mod = u.startsWith('https') ? https : require('http');
      mod.get(u, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) {
          return request(res.headers.location);
        }
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end',  () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }).on('error', reject);
    };
    request(url);
  });
}

// Helper: parse ZIP simples (sem dependências externas)
function parseZip(buffer) {
  const files = [];
  let offset = 0;

  while (offset < buffer.length - 4) {
    // Local file header signature
    if (buffer.readUInt32LE(offset) !== 0x04034b50) break;

    const flags          = buffer.readUInt16LE(offset + 6);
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
      } catch(e) {
        content = null;
      }
    }

    files.push({ fileName, content });
    offset = dataOffset + compressedSize;
  }

  return files;
}

// Helper: extrair nome do treino do XML/JSON
function extractWorkoutName(content, fileName) {
  if (!content) return fileName.replace('.json','').replace('.xml','').replace('.zwo','');

  // Tentar JSON
  try {
    const json = JSON.parse(content);
    return json.Name || json.name || fileName;
  } catch(e) {}

  // Tentar XML/ZWO
  const match = content.match(/<name>(.*?)<\/name>/i)
    || content.match(/"Name"\s*:\s*"([^"]+)"/);
  if (match) return match[1];

  return fileName.replace('.json','').replace('.zwo','');
}

// Helper: extrair ID do treino do conteúdo
function extractWorkoutId(content, fileName) {
  if (!content) return null;

  try {
    const json = JSON.parse(content);
    return json.Id || json.id || null;
  } catch(e) {}

  return null;
}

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

    const email    = process.env.MYWHOOSH_EMAIL;
    const password = process.env.MYWHOOSH_PASSWORD;
    if (!email || !password)
      return { statusCode: 500, headers, body: JSON.stringify({ error: 'Credenciais MyWhoosh não configuradas.' }) };

    // 1. Login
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
    if (!loginData.Success) throw new Error(`Login falhou: ${loginData.Message || 'Credenciais inválidas'}`);

    const token    = loginData.AccessToken;
    const whooshId = loginData.WhooshId;

    console.log('Login OK — WhooshId:', whooshId);
    console.log('Token preview:', token ? token.substring(0,20) + '...' : 'null');

    // 2. Buscar URL do ZIP de treinos
    const listUrl = `https://coaching.mywhoosh.com/api/v2/client/custom-workout-upload/${whooshId}?sportsModeType=0`;
    console.log('A buscar lista de treinos:', listUrl);

    const listRes = await fetch(listUrl,
      { headers: { 'Authorization': `Bearer ${token}` } }
    );

    console.log('Resposta listagem — status:', listRes.status);

    // Ler resposta completa para debug
    const listText = await listRes.text();
    console.log('Resposta listagem — body:', listText.substring(0, 500));

    if (!listRes.ok) throw new Error(`Erro ao listar treinos: HTTP ${listRes.status} — ${listText.substring(0,200)}`);

    let listData;
    try {
      listData = JSON.parse(listText);
    } catch(e) {
      throw new Error(`Resposta inválida do MyWhoosh: ${listText.substring(0,200)}`);
    }

    const zipUrl      = listData?.data?.workoutZipUrl;
    const workoutCount = listData?.data?.workoutCount || 0;

    if (!zipUrl || workoutCount === 0) {
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ workouts: [], whooshId })
      };
    }

    // 3. Descarregar e parsear ZIP
    const zipBuffer = await downloadBuffer(zipUrl);
    const files     = parseZip(zipBuffer);

    const workouts = files
      .filter(f => !f.fileName.endsWith('/'))
      .map(f => {
        const id   = extractWorkoutId(f.content, f.fileName);
        const name = extractWorkoutName(f.content, f.fileName);
        return { id, name, fileName: f.fileName };
      })
      .filter(w => w.name);

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ workouts, whooshId })
    };

  } catch (err) {
    console.error('mywhoosh-workouts error:', err.message);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: err.message })
    };
  }
};
