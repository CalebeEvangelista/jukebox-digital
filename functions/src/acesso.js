'use strict';

const { ref } = require('./firebase');
const { falhar, configurar } = require('./regras');
function login(request) {
  if (!request.auth?.uid) falhar('unauthenticated', 'Entre na sua conta para continuar.');
  return request.auth.uid;
}
function validarUsuario(usuario) {
  if (!usuario?.perfilCompleto) falhar('failed-precondition', 'Complete seu perfil para continuar.');
  if (usuario.bloqueado) falhar('permission-denied', 'Seu acesso está bloqueado. Fale com o balcão.');
  return usuario;
}
async function cliente(request) {
  const uid = login(request);
  const s = await ref('usuarios', uid).get();
  return validarUsuario(s.data());
}
async function administrador(request) {
  const uid = login(request);
  if (!(await ref('admins', uid).get()).exists) falhar('permission-denied', 'Acesso exclusivo do balcão.');
  return uid;
}
async function clienteOuAdmin(request) {
  // Busca e leitura de link servem ao cliente (perfil completo) e ao balcão (ADM).
  const uid = login(request);
  if ((await ref('admins', uid).get()).exists) return uid;
  return cliente(request);
}
function texto(valor, nome, min = 1, max = 200) {
  if (typeof valor !== 'string' || valor.trim().length < min || valor.trim().length > max) falhar('invalid-argument', `${nome}: informe entre ${min} e ${max} caracteres.`);
  return valor.trim();
}
function documento(valor, nome = 'Identificador') {
  const s = texto(valor, nome, 1, 128);
  if (s.includes('/') || s === '.' || s === '..') falhar('invalid-argument', `${nome} inválido.`);
  return s;
}
function inteiro(valor, nome, min, max) {
  if (!Number.isSafeInteger(valor) || valor < min || valor > max) falhar('invalid-argument', `${nome}: informe um inteiro de ${min} a ${max}.`);
  return valor;
}
async function lerConfig() { return configurar((await ref('config', 'geral').get()).data()); }
module.exports = { login, cliente, clienteOuAdmin, administrador, validarUsuario, texto, documento, inteiro, lerConfig };
