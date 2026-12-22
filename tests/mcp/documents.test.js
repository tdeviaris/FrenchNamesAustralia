import assert from 'node:assert/strict';
import test from 'node:test';

import { DOCUMENTS, nettoiePassage, searchDocuments } from '../../mcp/documents.js';
import { SearchDocumentsSchema } from '../../mcp/schemas.js';

const env = { OPENAI_API_KEY: 'cle-de-test', VECTOR_STORE_ID: 'vs_test' };

test('an empty query lists the documents, page by page, without the network', async () => {
  const interdit = () => assert.fail('no request expected');
  const debut = await searchDocuments({ collection: 'documents', limit: 50 }, { fetch: interdit, env });
  const suite = await searchDocuments(
    { collection: 'documents', limit: 50, cursor: debut.nextCursor },
    { fetch: interdit, env },
  );
  const noms = [...debut.items, ...suite.items].map((item) => item.document);
  assert.equal(noms.length, debut.total);
  assert.equal(new Set(noms).size, debut.total);
  assert.ok(noms.includes('gicquel_1800-11'));
  assert.equal(suite.nextCursor, null);
});

test('a search is restricted to the published collections and names its sources', async () => {
  let envoi;
  const faux = async (url, options) => {
    envoi = { url, corps: JSON.parse(options.body) };
    return Response.json({
      data: [{ filename: 'gicquel_1800-11.md', score: 0.81234, content: [{ type: 'text', text: 'un Requin' }] }],
    });
  };
  const r = await searchDocuments({ query: 'requin', limit: 5 }, { fetch: faux, env });
  assert.match(envoi.url, /vs_test\/search$/);
  assert.equal(envoi.corps.max_num_results, 5);
  assert.deepEqual(envoi.corps.filters.filters.map((f) => f.value), ['pages', 'documents']);
  assert.equal(r.items[0].auteur, 'Pierre-Guillaume Gicquel');
  assert.equal(r.items[0].texte, 'un Requin');
  assert.equal(r.exhaustive, false);
});

test('failures are reported without leaking the key', async () => {
  await assert.rejects(searchDocuments({ query: 'x' }, { env: {} }), /not configured/);
  await assert.rejects(searchDocuments({ query: 'x', document: 'inconnu' }, { env }), /Unknown document/);
  const panne = async () => new Response('cle-de-test', { status: 500 });
  await assert.rejects(searchDocuments({ query: 'x' }, { fetch: panne, env }), (e) => !/cle-de-test/.test(e.message));
});

test('no personal folder path reaches the catalogue or the passages', () => {
  assert.ok(DOCUMENTS.every((d) => !/OneDrive|researchwork/.test(JSON.stringify(d))));
  const passage = '---\ntitre: "A"\n---\n\n# A\n**Source :** collection privée Dany Bréelle (OneDrive), dossier X/Y, z.doc\nTexte';
  assert.equal(nettoiePassage(passage), '# A\n**Source :** collection privée Dany Bréelle\nTexte');
  assert.equal(SearchDocumentsSchema.safeParse({ limit: 51 }).success, false);
});
