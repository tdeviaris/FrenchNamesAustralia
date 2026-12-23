import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { beforeEach } from 'node:test';
import vm from 'node:vm';

import handler from '../../api/contact.js';
import { appelle } from './appel.js';

process.env.RESEND_API_KEY = 'cle-de-test';
process.env.CONTACT_FROM_EMAIL = 'site@example.org';
process.env.CONTACT_TO_EMAIL = 'equipe@example.org';
process.env.GOOGLE_SHEET_WEBHOOK = 'https://classeur.invalid/exec';

// Les deux services joints par le formulaire : on note ce qu'ils recevraient.
let courriels = [];
let lignes = [];
let panne = false;
globalThis.fetch = async (url, options) => {
  const corps = JSON.parse(options.body);
  (String(url).includes('resend') ? courriels : lignes).push(corps);
  return panne
    ? { ok: false, status: 500, text: async () => 'detail interne' }
    : { ok: true, status: 200, text: async () => '{}' };
};

let numero = 0;
const envoie = (champs = {}, options = {}) => {
  numero += 1;
  return appelle(handler, {
    ip: `198.51.100.${numero}`,
    corps: { type: 'contact', name: 'Anne', email: 'anne@example.org', subject: 'Bonjour', message: 'Un mot.', human: true, ...champs },
    ...options,
  });
};

beforeEach((t) => {
  courriels = [];
  lignes = [];
  panne = false;
  t.mock?.method(console, 'log', () => {});
});

test('un message ordinaire part par courriel et au classeur', async () => {
  const res = await envoie({ name: "Jean d'Arc", subject: 'Cap & baie', message: 'Ligne 1\nLigne 2' });
  assert.equal(res.statusCode, 200);
  assert.equal(courriels[0].subject, '[French Place Names] Cap & baie');
  assert.equal(courriels[0].reply_to, 'anne@example.org');
  assert.deepEqual(
    { name: lignes[0].name, subject: lignes[0].subject, message: lignes[0].message, type: lignes[0].type },
    { name: "Jean d'Arc", subject: 'Cap & baie', message: 'Ligne 1\nLigne 2', type: 'Prise de contact' },
  );
});

test('aucun champ ne peut glisser de HTML dans le courriel', async () => {
  const piege = '<a href="https://pirate.example">ici</a>';
  await envoie({ name: piege, subject: piege, message: piege });
  assert.equal(courriels.length, 1);
  assert.doesNotMatch(courriels[0].html, /<a href="https:\/\/pirate/);
  assert.match(courriels[0].html, /&lt;a href=&quot;https:\/\/pirate/);
});

test('une adresse contenant du balisage est refusée', async () => {
  const res = await envoie({ email: '"><img/src=x>@example.org' });
  assert.equal(res.statusCode, 400);
  assert.equal(courriels.length, 0);
});

test('un type de demande inconnu est refusé', async () => {
  const res = await envoie({ type: '<b>urgent</b>' });
  assert.equal(res.statusCode, 400);
  assert.equal(courriels.length, 0);
});

test('l’objet du courriel tient sur une seule ligne', async () => {
  await envoie({ subject: 'Bonjour\r\nBcc: tous@example.org' });
  assert.equal(courriels[0].subject, '[French Place Names] Bonjour Bcc: tous@example.org');
});

test('une formule arrive au classeur comme du texte', async () => {
  for (const formule of ['=IMPORTDATA("https://pirate.example")', '+1+1', '-1+1', '@SUM(1)', ' =1+1']) {
    lignes = [];
    await envoie({ name: formule, subject: formule, message: formule });
    assert.equal(lignes[0].name, `'${formule.trim()}`);
    assert.equal(lignes[0].subject, `'${formule.trim()}`);
    assert.equal(lignes[0].message, `'${formule.trim()}`);
  }
});

test('un champ qui n’est pas du texte est refusé proprement', async () => {
  for (const champ of ['name', 'email', 'subject', 'message']) {
    const res = await envoie({ [champ]: { a: 1 } });
    assert.equal(res.statusCode, 400, champ);
  }
  assert.equal(courriels.length, 0);
});

test('un champ démesuré est refusé', async () => {
  const cas = { name: 201, subject: 201, message: 5001 };
  for (const [champ, longueur] of Object.entries(cas)) {
    const res = await envoie({ [champ]: 'a'.repeat(longueur) });
    assert.equal(res.statusCode, 400, champ);
  }
  assert.equal((await envoie({ email: `${'a'.repeat(250)}@example.org` })).statusCode, 400);
  assert.equal(courriels.length, 0);
});

test('le détail d’une panne ne sort pas du serveur', async (t) => {
  t.mock.method(console, 'error', () => {});
  panne = true;
  const res = await envoie();
  assert.equal(res.statusCode, 500);
  assert.doesNotMatch(res.texte, /detail interne/);
});

test('un autre site ne peut pas se servir du formulaire', async () => {
  assert.equal((await envoie({}, { origine: 'https://example.org' })).statusCode, 403);
  assert.equal((await envoie({}, { origine: null })).statusCode, 403);
  assert.equal(courriels.length, 0);
});

test('un même visiteur est freiné après cinq messages', async () => {
  const codes = [];
  for (let i = 0; i < 6; i += 1) codes.push((await envoie({}, { ip: '203.0.113.9' })).statusCode);
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 429]);
});

test('le script du classeur neutralise lui aussi les formules', () => {
  const ajoutees = [];
  const feuille = { appendRow: (ligne) => ajoutees.push([...ligne]) };
  const contexte = vm.createContext({
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => feuille }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (texte) => ({ setMimeType: () => texte }) },
  });
  vm.runInContext(readFileSync('commun/scripts/Toponyms_update.gs', 'utf8'), contexte);
  contexte.doPost({ postData: { contents: JSON.stringify({
    timestamp: '2026-12-23T10:00:00.000Z', type: 'Prise de contact', name: '=1+1', email: 'anne@example.org',
    subject: "'=déjà neutralisé", message: 'Un mot.',
  }) } });
  assert.deepEqual(ajoutees, [[
    '2026-12-23T10:00:00.000Z', 'Prise de contact', "'=1+1", 'anne@example.org', "'=déjà neutralisé", 'Un mot.',
  ]]);
});
