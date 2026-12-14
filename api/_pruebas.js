// Corrección de pruebas. Sin dependencias: testeable sola.
// Misma regla que la interfaz: opciones por índice exacto, texto libre sin
// mayúsculas, espacios ni tildes.
export const norm = s => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const INTENTOS = /^aspirantes\/([^/]+)\/intentos$/;

// DIP del expediente si la ruta es la de intentos de una persona; si no, null.
export function intentoOwner(path) {
  return INTENTOS.exec(String(path || ''))?.[1] ?? null;
}

//   respuestas: { [questionId]: valor }
//   keys:       { [questionId]: respuesta correcta }
//   questions:  { [questionId]: { opciones?: [] } }
export function corregir(respuestas, keys, questions) {
  let nota = 0;
  let max = 0;
  for (const [qid, value] of Object.entries(respuestas || {})) {
    if (!Object.prototype.hasOwnProperty.call(keys, qid)) continue;
    max += 1;
    const correct = keys[qid];
    const ok = questions[qid]?.opciones?.length
      ? String(value) === String(correct)
      : norm(value) === norm(correct);
    if (ok) nota += 1;
  }
  return { nota, max };
}

// Normaliza un intento antes de guardarlo: la fecha la pone el servidor
// (de ella depende la vigencia de seis meses) y solo se aceptan dos estados.
export function sanitizeIntento(data, now = new Date()) {
  if (!['enviado', 'invalidado'].includes(data?.estado)) return null;
  const out = {
    convId: String(data.convId ?? '').slice(0, 160),
    amb: String(data.amb ?? '').slice(0, 160),
    estado: data.estado,
    at: now.toISOString(),
  };
  if (data.estado === 'enviado') {
    const respuestas = {};
    for (const [k, v] of Object.entries(data.respuestas || {}).slice(0, 500)) {
      respuestas[String(k).slice(0, 160)] = v === null ? null : String(v).slice(0, 2000);
    }
    out.respuestas = respuestas;
  } else {
    out.motivo = String(data.motivo ?? '').slice(0, 200);
  }
  return out;
}
