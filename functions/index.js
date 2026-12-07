'use strict';

const { setGlobalOptions } = require('firebase-functions/v2');
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { logger } = require('firebase-functions');
const { YOUTUBE_API_KEY, MP_ACCESS_TOKEN } = require('./src/firebase');
const { RegraErro } = require('./src/regras');
const { login, cliente, clienteOuAdmin, administrador } = require('./src/acesso');
const clientes = require('./src/clientes');
const adm = require('./src/admin');
const pix = require('./src/pix');

setGlobalOptions({ region: 'southamerica-east1', maxInstances: 10 });
function callable(handler, acesso, secrets = []) {
  return onCall({ secrets, timeoutSeconds: 180 }, async (request) => {
    try {
      if (request.data != null && (typeof request.data !== 'object' || Array.isArray(request.data))) throw new HttpsError('invalid-argument', 'Dados da chamada inválidos.');
      await acesso(request);
      return await handler(request);
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      if (e instanceof RegraErro) throw new HttpsError(e.code, e.message);
      logger.error('Falha na operação', { operacao: handler.name, codigo: e.code || e.name });
      throw new HttpsError('internal', 'Não foi possível concluir agora. Tente novamente.');
    }
  });
}
exports.completarPerfil = callable(clientes.completarPerfil, login);
exports.buscar = callable(clientes.buscar, clienteOuAdmin, [YOUTUBE_API_KEY]);
exports.lerLink = callable(clientes.lerLink, clienteOuAdmin, [YOUTUBE_API_KEY]);
exports.pedir = callable(clientes.pedir, cliente, [YOUTUBE_API_KEY]);
exports.tirarMinha = callable(clientes.tirarMinha, cliente);
exports.criarRecarga = callable(pix.criarRecarga, cliente, [MP_ACCESS_TOKEN]);
exports.webhookPix = onRequest({ secrets: [MP_ACCESS_TOKEN] }, pix.webhookPix);
exports.admEntrar = callable(adm.admEntrar, login);
exports.playerEvento = callable(adm.playerEvento, administrador);
exports.admAcao = callable(adm.admAcao, administrador, [YOUTUBE_API_KEY]);
exports.admAdicionar = callable(adm.admAdicionar, administrador);
exports.admRemover = callable(adm.admRemover, administrador);
exports.atualizarPlaylistsAuto = onSchedule({ schedule: '0 5 * * *', timeZone: 'America/Fortaleza', retryCount: 3 }, adm.recalcularPlaylists);
