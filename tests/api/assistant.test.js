import assert from 'node:assert/strict';
import http from 'node:http';
import test, { after, before, beforeEach } from 'node:test';

import handler from '../../api/responses-chat.js';
import { appelle, SITE } from './appel.js';

// Un faux OpenAI, sur la machine : le vrai SDK lui parle, et rien ne sort.
let serveur;
let recues = [];
let panne = false;
const evenement = (type, champs) => `event: ${type}\ndata: ${JSON.stringify({ type, ...champs })}\n\n`;

before(async () => {
  serveur = http.createServer((req, res) => {
    let brut = '';
    req.on('data', (b) => { brut += b; });
    req.on('end', () => {
      recues.push(JSON.parse(brut));
      if (panne) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'detail interne vs_secret' } }));
        return;
      }
      const reponse = { id: 'resp_nouvelle123456', object: 'response', status: 'completed', output: [] };
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(evenement('response.created', { response: { ...reponse, status: 'in_progress' } }));
      res.end(evenement('response.completed', { response: reponse }));
    });
  });
  await new Promise((pret) => { serveur.listen(0, '127.0.0.1', pret); });
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${serveur.address().port}`;
  process.env.OPENAI_API_KEY = 'cle-de-test';
  process.env.VECTOR_STORE_ID = 'vs_test';
});
after(() => new Promise((fini) => { serveur.close(fini); serveur.closeAllConnections(); }));
beforeEach(() => { recues = []; panne = false; });

const question = { message: 'Qui a nommé le cap Leeuwin ?', language: 'fr' };

test('une question posée depuis le site arrive au modèle', async () => {
  const res = await appelle(handler, { corps: question, ip: '198.51.100.1' });
  assert.equal(recues.length, 1);
  assert.match(recues[0].input, /cap Leeuwin/);
  assert.match(res.texte, /resp_nouvelle123456/);
  assert.match(res.texte, /\[DONE\]/);
});

test('le site Flinders, un aperçu Vercel et le serveur local sont acceptés', async () => {
  const cas = [
    ['https://flindersplacenames.au', 'flindersplacenames.au'],
    ['https://apercu-abc.vercel.app', 'apercu-abc.vercel.app'],
    ['http://localhost:3000', 'localhost:3000'],
  ];
  for (const [origine, hote] of cas) {
    await appelle(handler, { corps: question, origine, hote, ip: '198.51.100.2' });
  }
  assert.equal(recues.length, cas.length);
});

test('une requête sans origine est refusée', async () => {
  const res = await appelle(handler, { corps: question, origine: null, ip: '198.51.100.3' });
  assert.equal(res.statusCode, 403);
  assert.equal(recues.length, 0);
});

test('une requête venue d’un autre site est refusée', async () => {
  const res = await appelle(handler, { corps: question, origine: 'https://example.org', ip: '198.51.100.4' });
  assert.equal(res.statusCode, 403);
  assert.equal(recues.length, 0);
});

test('une question trop longue est refusée', async () => {
  const res = await appelle(handler, { corps: { message: 'a'.repeat(2001) }, ip: '198.51.100.5' });
  assert.equal(res.statusCode, 400);
  assert.equal(recues.length, 0);
});

test('une question qui n’est pas du texte est refusée', async () => {
  const res = await appelle(handler, { corps: { message: ['a', 'b'] }, ip: '198.51.100.6' });
  assert.equal(res.statusCode, 400);
  assert.equal(recues.length, 0);
});

test('un identifiant de conversation fantaisiste n’est pas transmis', async () => {
  await appelle(handler, { corps: { ...question, responseId: '../../files' }, ip: '198.51.100.7' });
  assert.equal(recues[0].previous_response_id ?? null, null);
});

test('un identifiant de conversation valable est transmis', async () => {
  const responseId = 'resp_68a1b2c3d4e5f60718293a4b';
  await appelle(handler, { corps: { ...question, responseId }, ip: '198.51.100.8' });
  assert.equal(recues[0].previous_response_id, responseId);
});

test('la longueur de la réponse est plafonnée', async () => {
  await appelle(handler, { corps: question, ip: '198.51.100.9' });
  assert.equal(recues[0].max_output_tokens, 4000);
});

test('le détail d’une panne OpenAI ne sort pas du serveur', async (t) => {
  t.mock.method(console, 'error', () => {});
  panne = true;
  const res = await appelle(handler, { corps: question, ip: '198.51.100.10' });
  assert.doesNotMatch(res.texte, /vs_secret/);
});

test('un même visiteur est freiné après 30 questions, pas son voisin', async () => {
  const codes = [];
  for (let i = 0; i < 31; i += 1) {
    codes.push((await appelle(handler, { corps: question, ip: '203.0.113.1' })).statusCode);
  }
  assert.deepEqual(codes.slice(0, 30), Array(30).fill(200));
  assert.equal(codes[30], 429);
  assert.equal((await appelle(handler, { corps: question, ip: '203.0.113.2' })).statusCode, 200);
});

// En dernier : il epuise le plafond commun a tous les visiteurs.
test('des adresses toujours nouvelles butent sur le plafond commun', async () => {
  let code = 200;
  let envois = 0;
  while (code === 200 && envois < 400) {
    code = (await appelle(handler, { corps: question, origine: SITE, ip: `10.0.${envois >> 8}.${envois & 255}` })).statusCode;
    envois += 1;
  }
  assert.equal(code, 429);
  assert.ok(envois <= 200, `${envois} envois acceptés`);
});
