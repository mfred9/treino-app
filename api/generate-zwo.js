const { parseBody } = require('./_utils');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const { workout, ftp } = await parseBody(req);
    return res.status(200).json({ zwoContent: generateZWO(workout, ftp) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

function generateZWO(workout, ftp) {
  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<workout_file>\n`;
  xml += `  <author>AI Cycling Coach</author>\n`;
  xml += `  <name>${workout.title}</name>\n`;
  xml += `  <description>${workout.description.replace(/<br>/g,'\n').replace(/<[^>]*>/g,'').replace(/&/g,'e')}</description>\n`;
  xml += `  <sportType>bike</sportType>\n`;
  xml += `  <tags><tag name="${workout.type}"/></tags>\n`;
  xml += `  <workout>\n`;

  if (workout.rawIntervals && Array.isArray(workout.rawIntervals)) {
    for (const i of workout.rawIntervals) {
      const p = (i.ftp / 100).toFixed(2);
      const s = Math.round(i.duracao * 60);
      if (i.tipo === 'warmup')
        xml += `    <Warmup Duration="${s}" PowerLow="0.45" PowerHigh="${p}"/>\n`;
      else if (i.tipo === 'cooldown')
        xml += `    <Cooldown Duration="${s}" PowerLow="${p}" PowerHigh="0.45"/>\n`;
      else
        xml += `    <SteadyState Duration="${s}" Power="${p}"/>\n`;
    }
  }

  xml += `  </workout>\n</workout_file>`;
  return xml;
}
