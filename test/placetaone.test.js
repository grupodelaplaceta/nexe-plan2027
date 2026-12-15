// Integración con PlacetaOne: `node --test test/placetaone.test.js`
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  placetaoneConfig, placetaoneMissing, conceptosUrl, conceptosVisibles, totalesPorPersona, tareaPeticion,
} from '../api/_placetaone.js';

const ENV = {
  PLACETAONE_URL: 'https://one.laplaceta.org', PLACETAONE_API_KEY: 'k', PLACETAONE_EMPRESA_ID: '9b2c1d3e-0001-4a6b-9e8c-000000000001',
  PLACETAONE_CIP: 'CIP-00000001', PLACETAONE_UNIDAD: '7c1e9b2a-0005-4a6b-9e8c-000000000005',
};
const RESPUESTA = {
  periodo: '2026-12',
  conceptos: [
    { persona: '23749931M', tipo: 'retribucion', codigo: null, concepto: 'Salario base', importe: 2100, periodo: '2026-12' },
    { persona: '23749931M', tipo: 'complemento', codigo: 'ACT_CAMPO', concepto: 'Complemento de actividad de campo', importe: 150, periodo: '2026-12' },
    { persona: '87654321X', tipo: 'retribucion', codigo: null, concepto: 'Salario base', importe: 1800.5, periodo: '2026-12' },
    { persona: '<script>', tipo: 'retribucion', concepto: 'inválida', importe: 1 },
  ],
};

test('configuración: HTTPS obligatorio y variables pendientes por función', () => {
  assert.deepEqual(placetaoneMissing({ ...ENV, PLACETAONE_DIP: '11111111H' }), { conceptos: [], tareas: [] });
  assert.deepEqual(placetaoneMissing({}), {
    conceptos: ['PLACETAONE_API_KEY', 'PLACETAONE_EMPRESA_ID'],
    tareas: ['PLACETAONE_API_KEY', 'PLACETAONE_CIP', 'PLACETAONE_DIP'],
  });
  assert.equal(placetaoneConfig({}).origin, 'https://one.laplaceta.org', 'por defecto, el servicio oficial');
  assert.equal(placetaoneConfig({ ...ENV, PLACETAONE_URL: 'http://one.example' }).origin, null);
  assert.deepEqual(placetaoneMissing({ ...ENV, PLACETAONE_EMPRESA_ID: 'x' }).conceptos, ['PLACETAONE_EMPRESA_ID'], 'la empresa es un UUID');
  assert.deepEqual(placetaoneMissing({ ...ENV, PLACETAONE_DIP: '11111111H', PLACETAONE_CIP: '00000003' }).tareas, ['PLACETAONE_CIP'], 'el CIP lleva el prefijo CIP-');
  assert.equal(placetaoneConfig({ ...ENV, PLACETAONE_CIP: ' cip-00000003 ' }).cip, 'CIP-00000003');
});

test('la URL de conceptos lleva la empresa (UUID) y el periodo', () => {
  const url = conceptosUrl(placetaoneConfig(ENV), '2026-12');
  assert.equal(url.href, 'https://one.laplaceta.org/api/v1/bk/empresas/9b2c1d3e-0001-4a6b-9e8c-000000000001/nomina/conceptos?periodo=2026-12');
});

test('cada persona ve solo sus líneas; administración, todas; las líneas inválidas se descartan', () => {
  const propias = conceptosVisibles(RESPUESTA, { dip: '23749931M', admin: false });
  assert.equal(propias.length, 2);
  assert.ok(propias.every(l => l.persona === '23749931M'));
  assert.equal(conceptosVisibles(RESPUESTA, { dip: '00000000T', admin: true }).length, 3);
  assert.deepEqual(totalesPorPersona(propias), [{ persona: '23749931M', retribuciones: 2100, complementos: 150, total: 2250 }]);
});

test('la petición de tarea sale de los datos del servidor y usa una referencia estable', () => {
  const config = placetaoneConfig(ENV);
  const task = { title: 'Locución de programa especial', status: 'approved', assignee: '87654321x', reward: 60, projectId: 'p1' };
  assert.deepEqual(tareaPeticion({ taskId: '000981', task, project: null, config }).body, {
    cip: 'CIP-00000001', dip: '87654321X', unidad: ENV.PLACETAONE_UNIDAD,
    concepto: 'Locución de programa especial', importe: 60, referencia_externa: 'NEXE-TAREA-000981',
  });
  const otraUnidad = '11111111-2222-3333-4444-555555555555';
  assert.equal(tareaPeticion({ taskId: 'x', task, project: { placetaoneUnidad: otraUnidad }, config }).body.unidad, otraUnidad);
});

test('una tarea sin aprobar, sin persona o sin importe no genera complemento', () => {
  const config = placetaoneConfig(ENV);
  const base = { title: 'T', status: 'approved', assignee: '87654321X', reward: 10 };
  assert.equal(tareaPeticion({ taskId: 'x', task: null, config }).error, 'task_not_found');
  assert.equal(tareaPeticion({ taskId: 'x', task: { ...base, status: 'review' }, config }).error, 'task_not_approved');
  assert.equal(tareaPeticion({ taskId: 'x', task: { ...base, assignee: null }, config }).error, 'task_without_assignee');
  assert.equal(tareaPeticion({ taskId: 'x', task: { ...base, reward: 0 }, config }).error, 'task_without_amount');
});

test('la unidad es opcional: sin configurar no se envía; mal configurada se rechaza', () => {
  const base = { title: 'T', status: 'approved', assignee: '87654321X', reward: 10 };
  const sinUnidad = tareaPeticion({ taskId: 'x', task: base, config: placetaoneConfig({ ...ENV, PLACETAONE_UNIDAD: '' }) });
  assert.equal(sinUnidad.error, undefined);
  assert.equal('unidad' in sinUnidad.body, false);
  assert.equal(tareaPeticion({ taskId: 'x', task: base, config: placetaoneConfig({ ...ENV, PLACETAONE_UNIDAD: 'no-es-uuid' }) }).error, 'unidad_invalid');
});

import { firmarVistoBueno, vistoBuenoValido } from '../api/_placetaone.js';
import { readPlan, writePlan } from '../api/_permissions.js';

const SIGN = 's'.repeat(40);
const JURIDICO = '11111111H';

test('sin PLACETAONE_DIP no se pueden registrar complementos', () => {
  assert.ok(placetaoneMissing({ ...ENV }).tareas.includes('PLACETAONE_DIP'));
  assert.deepEqual(placetaoneMissing({ ...ENV, PLACETAONE_DIP: JURIDICO }).tareas, []);
});

test('el visto bueno firmado solo vale para el responsable actual y sin alteraciones', () => {
  const ok = firmarVistoBueno({ dip: JURIDICO, aprobado: true, at: '2026-12-14T10:00:00.000Z' }, SIGN);
  assert.equal(vistoBuenoValido(ok, { juridicoDip: JURIDICO, secret: SIGN }), true);
  assert.equal(vistoBuenoValido(ok, { juridicoDip: '12345678Z', secret: SIGN }), false, 'cambió el responsable');
  assert.equal(vistoBuenoValido({ ...ok, at: '2026-12-15T10:00:00.000Z' }, { juridicoDip: JURIDICO, secret: SIGN }), false, 'fecha alterada');
  assert.equal(vistoBuenoValido(ok, { juridicoDip: JURIDICO, secret: 'o'.repeat(40) }), false, 'otro secreto');
  const retirado = firmarVistoBueno({ dip: JURIDICO, aprobado: false, at: '2026-12-16T10:00:00.000Z' }, SIGN);
  assert.equal(vistoBuenoValido(retirado, { juridicoDip: JURIDICO, secret: SIGN }), false);
  assert.equal(vistoBuenoValido({ ...retirado, aprobado: true }, { juridicoDip: JURIDICO, secret: SIGN }), false, 'no se puede «reactivar» editando la base de datos');
});

test('nadie, ni administración, lee o escribe el visto bueno por la API genérica', () => {
  const ADMIN = { id: 'a', dip: '12345678Z', roles: ['presidencia', 'administracion'] };
  assert.equal(readPlan('placetaone', 'juridico', ADMIN).allow, false);
  assert.equal(writePlan({ path: 'placetaone', id: 'juridico', method: 'PUT', user: ADMIN, body: { aprobado: true } }).allow, false);
});
