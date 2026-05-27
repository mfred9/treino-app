// Vercel Function (CommonJS) — equivalente a netlify/functions/generate-zwo.js

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const { workout, ftp } = body;
    const zwoContent = generateZWO(workout, ftp);
    return res.status(200).json({ zwoContent });
  } catch (err) {
    console.error('generate-zwo error:', err.message);
    return res.status(500).json({ error: err.message });
  }
};

function generateZWO(workout, ftp) {
  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
  xml += `<workout_file>\n`;
  xml += `  <author>AI Cycling Coach</author>\n`;
  xml += `  <name>${workout.title}</name>\n`;
  xml += `  <description>${workout.description.replace(/<br>/g, '\n').replace(/<[^>]*>/g, '').replace(/&/g, 'e')}</description>\n`;
  xml += `  <sportType>bike</sportType>\n`;
  xml += `  <tags><tag name="${workout.type}"/></tags>\n`;
  xml += `  <workout>\n`;

  if (workout.rawIntervals && Array.isArray(workout.rawIntervals)) {
    for (const interval of workout.rawIntervals) {
      const power   = (interval.ftp / 100).toFixed(2);
      const seconds = Math.round(interval.duracao * 60);
      switch(interval.tipo) {
        case 'warmup':
          xml += `    <Warmup Duration="${seconds}" PowerLow="0.45" PowerHigh="${power}"/>\n`;
          break;
        case 'cooldown':
          xml += `    <Cooldown Duration="${seconds}" PowerLow="${power}" PowerHigh="0.45"/>\n`;
          break;
        default:
          xml += `    <SteadyState Duration="${seconds}" Power="${power}"/>\n`;
      }
    }
  }

  xml += `  </workout>\n</workout_file>`;
  return xml;
}
