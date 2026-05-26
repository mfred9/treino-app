exports.handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' };
  }

  try {
    const { workout, ftp } = JSON.parse(event.body);
    
    // Gerar XML do ficheiro .zwo
    const zwoContent = generateZWO(workout, ftp);

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ zwoContent })
    };

  } catch (error) {
    console.error('Erro:', error);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: error.message })
    };
  }
};

function generateZWO(workout, ftp) {
  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
  xml += `<workout_file>\n`;
  xml += `  <author>AI Cycling Coach</author>\n`;
  xml += `  <name>${workout.title}</name>\n`;
  xml += `  <description>${workout.description.replace(/<br>/g, '\n').replace(/<[^>]*>/g, '').replace(/&/g, 'e')}</description>\n`;
  xml += `  <sportType>bike</sportType>\n`;
  xml += `  <tags>\n`;
  xml += `    <tag name="${workout.type}"/>\n`;
  xml += `  </tags>\n`;
  xml += `  <workout>\n`;

  // Usar rawIntervals se existir (novo sistema)
  if (workout.rawIntervals && Array.isArray(workout.rawIntervals)) {
    
    for (const interval of workout.rawIntervals) {
      const power = (interval.ftp / 100).toFixed(2);
      const seconds = Math.round(interval.duracao * 60);

      switch(interval.tipo) {
        case 'warmup':
          xml += `    <Warmup Duration="${seconds}" PowerLow="0.45" PowerHigh="${power}"/>\n`;
          break;

        case 'cooldown':
          xml += `    <Cooldown Duration="${seconds}" PowerLow="${power}" PowerHigh="0.45"/>\n`;
          break;

        case 'work':
        case 'recovery':
        default:
          xml += `    <SteadyState Duration="${seconds}" Power="${power}"/>\n`;
          break;
      }
    }

  } else {
    // Fallback para estrutura antiga
    const structure = workout.structure;

    // Warmup
    if (structure.warmup && structure.warmup.duration > 0) {
      const power = structure.warmup.power || 0.65;
      xml += `    <Warmup Duration="${structure.warmup.duration}" PowerLow="0.45" PowerHigh="${power.toFixed(2)}"/>\n`;
    }

    // Intervals
    if (structure.intervals && structure.intervals.length > 0) {
      structure.intervals.forEach(interval => {
        const repeat = interval.repeat || 1;
        
        for (let i = 0; i < repeat; i++) {
          // Work
          xml += `    <SteadyState Duration="${interval.duration}" Power="${interval.power.toFixed(2)}"/>\n`;
          
          // Rest
          if (interval.rest > 0) {
            const restPower = interval.restPower || 0.6;
            xml += `    <SteadyState Duration="${interval.rest}" Power="${restPower.toFixed(2)}"/>\n`;
          }
        }
      });
    }

    // Main block
    if (structure.main && structure.main.duration > 0) {
      xml += `    <SteadyState Duration="${structure.main.duration}" Power="${structure.main.power.toFixed(2)}"/>\n`;
    }

    // Cooldown
    if (structure.cooldown && structure.cooldown.duration > 0) {
      const power = structure.cooldown.power || 0.45;
      xml += `    <Cooldown Duration="${structure.cooldown.duration}" PowerLow="${power.toFixed(2)}" PowerHigh="0.45"/>\n`;
    }
  }

  xml += `  </workout>\n`;
  xml += `</workout_file>`;

  return xml;
}
