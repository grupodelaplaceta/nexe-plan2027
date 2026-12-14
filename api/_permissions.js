// Reglas de lectura y escritura de los documentos de Nexe.
// Funciones puras: reciben la persona, la ruta y los datos ya leídos, y
// devuelven una decisión. No tocan la base de datos, así que se testean solas.
import {
  ADMIN_ONLY, OWN_SCOPED, SHARED_READ, TASK_STATUSES, TASK_WORKER_FIELDS,
  ROLES_CONCEDIBLES, isAdminRole, isPresidentRole, rolesOf,
} from './_roles.js';
import { isPlainObject } from './_security.js';

// Colecciones que solo se leen y escriben por su endpoint dedicado:
// calendario (/api/calendario) y placetaone (visto bueno jurídico, /api/placetaone).
const SERVER_ONLY_ROOTS = new Set(['calendario', 'placetaone']);

// Qué puede hacer cada rol en la interfaz. El servidor lo calcula y lo envía en la sesión;
// la interfaz solo muestra pestañas y botones según esta respuesta. La autorización real
// la aplican siempre los endpoints.
export function capacidadesFor(rolesInput) {
  const roles = rolesOf({ roles: [].concat(rolesInput ?? []) });
  const admin = isAdminRole(roles);
  const presidencia = isPresidentRole(roles);
  const secretaria = roles.includes('secretaria');
  const direccion = roles.includes('direccion');
  const vicepresidencia = roles.includes('vicepresidencia');
  return {
    convocatorias: { ver: true, gestionar: admin },
    expediente: { propio: true },
    convenio: { leer: true, firmar: true, publicar: admin },
    calendario: { leer: true, solicitarDescanso: true, gestionarActividades: admin, revisarDescansos: admin },
    organizacion: { equipo: admin, baremos: admin, incidenciasGestionar: admin },
    tareas: { tomar: true, verTodas: admin, gestionar: admin },
    incidencias: { declarar: true, gestionar: admin },
    nominas: { ver: true, gestionar: admin, emitir: presidencia },
    seleccion: { gestionar: admin },
    // Roles de plaza: reservados para las funciones que se construirán después.
    actas: { redactar: secretaria || admin },
    departamento: { gestionar: direccion || admin },
    representacion: { coordinar: vicepresidencia || presidencia },
    presidencia: { panel: presidencia, auditoria: presidencia, archivo: presidencia },
  };
}

export function splitPath(path) {
  return String(path || '').split('/').filter(Boolean);
}

// Lectura. Devuelve { allow, filter } donde filter indica cómo acotar la
// consulta para una persona no administradora:
//   'none'        → sin filtro adicional
//   'document-id' → solo documentos cuyo id es su DIP (colecciones propias)
//   'incident-by' → solo incidencias declaradas por ella
//   'path'        → ruta que empieza por su DIP (p. ej. notas/<dip>/r)
export function readPlan(path, id, user) {
  const seg = splitPath(path);
  const root = seg[0];
  // Calendario y descansos: solo a través de /api/calendario (reglas y filtros allí).
  if (SERVER_ONLY_ROOTS.has(root)) return { allow: false };
  if (isAdminRole(rolesOf(user))) return { allow: true, filter: 'none' };
  if (!root || seg.length % 2 === 0) return { allow: false };

  // Convenio general: el texto y su estado los ve cualquier persona activa.
  // Firmantes y firmas (con DIP) solo administración; la API del convenio
  // los devuelve enmascarados.
  if (root === 'convenios') {
    if (seg.length === 1) return { allow: true, filter: 'none' };
    return { allow: false };
  }

  if (SHARED_READ.has(root) && seg.length === 1) return { allow: true, filter: 'none' };
  if (SHARED_READ.has(root) && seg.length > 1) return { allow: false };

  if (root === 'incidents' && seg.length === 1) return { allow: true, filter: 'incident-by' };

  if (OWN_SCOPED.has(root)) {
    if (seg.length === 1) {
      if (id && id !== user.dip) return { allow: false };
      return { allow: true, filter: 'document-id' };
    }
    if (seg[1] !== user.dip) return { allow: false };
    return { allow: true, filter: 'path' };
  }
  return { allow: false };
}

// Escritura (PUT = crear o reemplazar, PATCH = fusionar).
// `current`: documento actual (payload) o null si no existe.
// `assignedProjects`: proyectos de la persona (de su documento assignments).
// `taskProjectId`: proyecto de la tarea a la que se refiere la escritura.
export function writePlan({ path, id, method, user, body, current, assignedProjects = [], taskProjectId = null }) {
  const deny = { allow: false };
  if (!isPlainObject(body)) return deny;

  const seg = splitPath(path);
  const root = seg[0];
  const dip = user.dip;

  // El convenio solo cambia por su endpoint dedicado (publicación y firmas
  // verificadas). Ni siquiera administración lo escribe por la API genérica.
  if (root === 'convenios' || SERVER_ONLY_ROOTS.has(root)) return deny;

  // Una convocatoria solo puede conceder roles concedibles: nunca presidencia.
  if (root === 'convocatorias' && body.rolConcedido !== undefined
      && !ROLES_CONCEDIBLES.includes(body.rolConcedido)) return deny;

  // Administración da control total de la aplicación: solo presidencia puede
  // crear o cambiar convocatorias que la conceden.
  if (root === 'convocatorias' && seg.length === 1
      && (body.rolConcedido === 'administracion' || current?.rolConcedido === 'administracion')
      && !isPresidentRole(rolesOf(user))) return deny;

  if (isAdminRole(rolesOf(user))) return { allow: true };

  if (ADMIN_ONLY.has(root)) return deny;

  // Perfil propio, persona miembro y su convenio.
  if (seg.length === 1 && (root === 'aspirantes' || root === 'members' || root === 'acceptances')) {
    return id === dip ? { allow: true } : deny;
  }

  // Inscripciones dentro de su propio expediente.
  if (seg.length === 3 && root === 'aspirantes' && seg[1] === dip && seg[2] === 'inscripciones') {
    return { allow: true };
  }

  // Intentos de pruebas: solo se crean. Así nadie borra una invalidación
  // (que resta puntos) ni cambia un intento ya enviado.
  if (seg.length === 3 && root === 'aspirantes' && seg[1] === dip && seg[2] === 'intentos') {
    return method === 'PUT' && !current ? { allow: true } : deny;
  }

  // Comentarios de tareas: solo crear o editar los propios.
  if (seg.length === 1 && root === 'task_comments') {
    if (body.authorId !== dip) return deny;
    if (current && current.authorId !== dip) return deny;
    return { allow: true };
  }

  // Incidencias: solo declarar las propias; no se editan desde la cuenta.
  if (seg.length === 1 && root === 'incidents') {
    if (method !== 'PUT' && method !== 'POST') return deny;
    if (body.by !== dip) return deny;
    if (current) return deny;
    return { allow: true };
  }

  // Tareas: coger, devolver o avanzar tareas de sus propios proyectos.
  if (seg.length === 1 && root === 'tasks') {
    if (method !== 'PATCH' || !current) return deny;
    if (!assignedProjects.includes(taskProjectId)) return deny;
    const keys = Object.keys(body);
    if (!keys.length || keys.some(k => !TASK_WORKER_FIELDS.includes(k))) return deny;
    if ('status' in body && !TASK_STATUSES.includes(body.status)) return deny;
    if ('assignee' in body) {
      const next = body.assignee;
      const owner = current.assignee ?? null;
      const takingFree = owner === null && next === dip;
      const releasingOwn = owner === dip && next === null;
      const keepingOwn = owner === dip && next === dip;
      if (!(takingFree || releasingOwn || keepingOwn)) return deny;
    } else if (current.assignee !== dip) {
      return deny;
    }
    return { allow: true };
  }

  return deny;
}

export function visibleRow(row, plan, user) {
  if (plan.filter === 'none') return true;
  if (plan.filter === 'document-id') return row.document_id === user.dip;
  if (plan.filter === 'incident-by') return row.payload?.by === user.dip;
  if (plan.filter === 'path') return row.collection_path?.split('/')[1] === user.dip;
  return false;
}
