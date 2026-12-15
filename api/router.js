// Única función de Vercel: el plan Hobby admite como máximo 12.
// vercel.json reescribe /api/<ruta> a /api/router?__ruta=<ruta>.
import archivo from './_rutas/archivo.js';
import auditoria from './_rutas/auditoria.js';
import bancoNominas from './_rutas/banco-nominas.js';
import calendario from './_rutas/calendario.js';
import convenio from './_rutas/convenio.js';
import estado from './_rutas/estado.js';
import firmaConvenio from './_rutas/firma-convenio.js';
import nexeRecords from './_rutas/nexe-records.js';
import placetaidCallback from './_rutas/placetaid-callback.js';
import placetaidLogin from './_rutas/placetaid-login.js';
import placetaidLogout from './_rutas/placetaid-logout.js';
import placetaidRegister from './_rutas/placetaid-register.js';
import placetaidSession from './_rutas/placetaid-session.js';
import placetaone from './_rutas/placetaone.js';
import rspVerify from './_rutas/rsp-verify.js';
import verificar from './_rutas/verificar.js';

const RUTAS = {
  'archivo': archivo,
  'auditoria': auditoria,
  'banco-nominas': bancoNominas,
  'calendario': calendario,
  'convenio': convenio,
  'estado': estado,
  'firma-convenio': firmaConvenio,
  'nexe-records': nexeRecords,
  'placetaid-callback': placetaidCallback,
  'placetaid-login': placetaidLogin,
  'placetaid-logout': placetaidLogout,
  'placetaid-register': placetaidRegister,
  'placetaid-session': placetaidSession,
  'placetaone': placetaone,
  'rsp-verify': rspVerify,
  'verificar': verificar,
};

export default async function router(req, res) {
  const query = req.query || {};
  const ruta = Array.isArray(query.__ruta) ? query.__ruta[0] : query.__ruta;
  delete query.__ruta;
  const handler = Object.prototype.hasOwnProperty.call(RUTAS, ruta) ? RUTAS[ruta] : null;
  if (!handler) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(404).json({ error: 'not_found' });
  }
  return handler(req, res);
}

export { RUTAS };
