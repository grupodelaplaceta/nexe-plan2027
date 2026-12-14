// Corrección de pruebas en el servidor: `node --test test/pruebas.test.js`
import assert from 'node:assert/strict';
import test from 'node:test';
import { corregir, intentoOwner, sanitizeIntento } from '../api/_pruebas.js';
import { writePlan } from '../api/_permissions.js';

const PERSONA = { id: 'u-persona', dip: '87654321X', role: 'aspirante' };

test('corrige opciones por índice y texto sin tildes ni mayúsculas', () => {
  const keys = { q1: '2', q2: 'Constitución', q3: 'x' };
  const questions = { q1: { opciones: ['a', 'b', 'c'] }, q2: {} };
  assert.deepEqual(corregir({ q1: '2', q2: '  constitucion ', q4: 'sin clave' }, keys, questions), { nota: 2, max: 2 });
  assert.deepEqual(corregir({ q1: '1', q2: 'otra' }, keys, questions), { nota: 0, max: 2 });
  assert.deepEqual(corregir({ toString: 'x' }, {}, {}), { nota: 0, max: 0 }, 'sin claves heredadas del prototipo');
});

test('la ruta de intentos identifica a la persona', () => {
  assert.equal(intentoOwner('aspirantes/87654321X/intentos'), '87654321X');
  assert.equal(intentoOwner('aspirantes/87654321X/inscripciones'), null);
  assert.equal(intentoOwner('aspirantes'), null);
});

test('el servidor fija la fecha del intento y descarta campos inventados', () => {
  const now = new Date('2027-03-01T10:00:00Z');
  const clean = sanitizeIntento({ convId: 'c1', amb: 'a1', estado: 'enviado', respuestas: { q1: 2 }, at: '2030-01-01', nota: 10 }, now);
  assert.deepEqual(clean, { convId: 'c1', amb: 'a1', estado: 'enviado', at: '2027-03-01T10:00:00.000Z', respuestas: { q1: '2' } });
  assert.equal(sanitizeIntento({ estado: 'aprobado' }), null);
  assert.equal(sanitizeIntento({ estado: 'invalidado', motivo: 'Pegado' }, now).motivo, 'Pegado');
});

test('un intento solo se crea: no se puede borrar una invalidación sobrescribiéndola', () => {
  const path = `aspirantes/${PERSONA.dip}/intentos`;
  const body = { estado: 'enviado', respuestas: {} };
  assert.equal(writePlan({ path, id: 'i1', method: 'PUT', user: PERSONA, body, current: null }).allow, true);
  assert.equal(writePlan({ path, id: 'i1', method: 'PUT', user: PERSONA, body, current: { estado: 'invalidado' } }).allow, false);
  assert.equal(writePlan({ path, id: 'i1', method: 'PATCH', user: PERSONA, body, current: { estado: 'invalidado' } }).allow, false);
  assert.equal(writePlan({ path: 'aspirantes/11111111H/intentos', id: 'i2', method: 'PUT', user: PERSONA, body }).allow, false);
});
