'use strict';

const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { defineSecret, defineString } = require('firebase-functions/params');
if (!getApps().length) initializeApp();
const db = getFirestore();
const auth = getAuth();
const YOUTUBE_API_KEY = defineSecret('YOUTUBE_API_KEY');
const MP_ACCESS_TOKEN = defineSecret('MP_ACCESS_TOKEN');
const FIRST_ADMIN_UID = defineString('FIRST_ADMIN_UID', { default: '' });
const ref = (colecao, id) => db.collection(colecao).doc(id);
const timestamp = (ms = Date.now()) => Timestamp.fromMillis(ms);
module.exports = { db, auth, ref, timestamp, YOUTUBE_API_KEY, MP_ACCESS_TOKEN, FIRST_ADMIN_UID };
