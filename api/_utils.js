// Helper para ler body no Vercel (pode chegar como string, objeto ou stream)
async function parseBody(req) {
  // Se já é objecto parsed
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }

  // Se é string
  if (typeof req.body === 'string') {
    return JSON.parse(req.body);
  }

  // Ler como stream (caso o body não tenha sido parsed)
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => { data += chunk.toString(); });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch(e) {
        reject(new Error('Body JSON inválido: ' + e.message));
      }
    });
    req.on('error', reject);
  });
}

module.exports = { parseBody };
