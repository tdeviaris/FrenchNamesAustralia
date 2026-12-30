import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { TOPONYM_BY_CODE } from '../../mcp/data-store.js';
import { createFrenchNamesMcpServer } from '../../mcp/server.js';

const SITE = 'https://www.frenchplacenames.au';
const SCANS = 'https://iiif.archive.org';
const ROOT = new URL('../../', import.meta.url);
const CATALOGUE = JSON.parse(readFileSync(new URL('mcp/images_catalogue.json', ROOT), 'utf8'));

// L'outil va chercher ses images de secours sur le site : ici, elles viennent
// du dépôt, et aucune requête ne sort.
const requested = [];
globalThis.fetch = async (url) => {
  requested.push(String(url));
  const file = new URL(decodeURIComponent(new URL(url).pathname).slice(1), ROOT);
  if (!String(url).startsWith(SITE) || !existsSync(file)) return new Response('', { status: 404 });
  return new Response(readFileSync(file), { headers: { 'content-type': 'image/jpeg' } });
};

async function withClient(callback) {
  const server = createFrenchNamesMcpServer();
  const client = new Client({ name: 'fna-test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    return await callback(client);
  } finally {
    await client.close();
    await server.close();
  }
}

const call = (args) => withClient((client) => client.callTool({ name: 'show_images', arguments: args }));
const search = async (args) => JSON.parse((await call(args)).content[0].text);
const ids = (answer) => answer.items.map((item) => item.id);

test('the image tool points hosts at a gallery they can render', async () => {
  await withClient(async (client) => {
    const { tools } = await client.listTools();
    const { _meta } = tools.find((tool) => tool.name === 'show_images');
    assert.match(_meta.ui.resourceUri, /^ui:\/\//);
    assert.equal(_meta['ui/resourceUri'], _meta.ui.resourceUri);

    const { contents: [view] } = await client.readResource({ uri: _meta.ui.resourceUri });
    assert.equal(view.mimeType, 'text/html;profile=mcp-app');
    assert.match(view.text, /^<!doctype html>/i);
    assert.doesNotMatch(view.text, /__[A-Z_]+__/, 'every placeholder must be filled in');
    assert.deepEqual(view._meta.ui.csp, { connectDomains: [SITE], resourceDomains: [SITE, SCANS] });
  });
});

test('the catalogue holds the forty plates, titled as in the atlas viewer', () => {
  const viewer = readFileSync(new URL('Viewer.html', ROOT), 'utf8');
  const titles = [...viewer.matchAll(/^\s*\[(\d+), '([IVXL]+)', '([^']*)', '([^']*)'(.*)$/gm)]
    .map(([, , plate, fr, en, rest]) => [plate, fr, en, rest.includes('enTravers') ? 90 : 0]);
  assert.equal(titles.length, 40);
  const byPlate = new Map(CATALOGUE.atlas.map((plate) => [plate.numero, plate]));
  assert.equal(byPlate.size, 40);
  for (const [plate, fr, en, angle] of titles) {
    const { titre, angle: turned } = byPlate.get(plate);
    assert.deepEqual([titre.fr, titre.en, turned], [fr, en, angle], `plate ${plate}`);
  }
});

test('plates are found by subject in either language', async () => {
  assert.deepEqual(ids(await search({ query: 'ornithorynque', language: 'fr' })), ['atlas-XXXIV']);
  assert.deepEqual(ids(await search({ query: 'platypus', language: 'en' })), ['atlas-XXXIV']);
  assert.deepEqual(ids(await search({ query: 'planche XXVIII', language: 'fr' })), ['atlas-XXVIII']);
  const sydney = ids(await search({ query: 'Sydney', collection: 'atlas', language: 'fr' }));
  assert.deepEqual(sydney, ['atlas-II', 'atlas-XXXVII', 'atlas-XXXVIII']);
  const animals = ids(await search({ query: 'animaux dessinés par Lesueur', language: 'fr', limit: 40 }));
  assert.ok(['XXVII', 'XXVIII', 'XXXIV', 'XXXVI'].every((plate) => animals.includes(`atlas-${plate}`)));
  assert.ok(!animals.includes('atlas-II'));
});

test('plates can be asked for by number, in the order given', async () => {
  const answer = await search({ plates: ['XXXVI', 'xvi', 'I'], language: 'en' });
  assert.deepEqual(ids(answer), ['atlas-XXXVI', 'atlas-XVI']);
  assert.deepEqual(answer.notFound, ['I']);
  const [emu] = answer.items;
  assert.match(emu.title, /emu/);
  assert.match(emu.subtitle, /^Plate XXXVI/);
  assert.match(emu.credit, /Lesueur and Petit/);
  assert.match(emu.credit, /Boston Public Library/);
  assert.equal(emu.pageUrl, `${SITE}/Viewer.html?planche=XXXVI`);
});

test('without criteria, the atlas comes first and pages follow one another', async () => {
  const first = await search({ limit: 30 });
  assert.equal(first.language, 'fr');
  assert.equal(first.items[0].id, 'atlas-II');
  assert.equal(first.nextOffset, 30);
  const second = await search({ limit: 30, offset: 30 });
  assert.equal(second.items[0].id, 'atlas-XXXII');
  assert.equal(second.total, first.total);
});

test('photographs of places are separate from portraits and engravings', async () => {
  const photos = await search({ collection: 'place_photos', language: 'fr', limit: 40 });
  assert.equal(photos.total, photos.items.length);
  assert.ok(photos.items.some((item) => item.places.some(({ code }) => code === 'Baudin020')));
  assert.ok(photos.items.every((item) => item.collection === 'place_photos'));
  const [richelieu] = (await search({ query: 'Richelieu', language: 'fr' })).items;
  assert.equal(richelieu.collection, 'place_artworks');
});

test('an image is found from the record of the place it illustrates', async () => {
  const { items: [rocks], notFound } = await search({ codes: ['Baudin020', 'Baudin253'], language: 'fr' });
  assert.equal(rocks.pageUrl, `${SITE}/map.html#Baudin020`);
  assert.match(rocks.credit, /Southern Coast Charters/);
  assert.match(rocks.credit, /CC BY-SA 4\.0/);
  assert.match(rocks.licenceUrl, /creativecommons\.org/);
  assert.match(rocks.sourceUrl, /commons\.wikimedia\.org/);
  // Le portrait publié n'est pas celui que la source décrit.
  assert.deepEqual(notFound, ['Baudin253']);
});

test('an image is titled by the places it illustrates, then by what it shows', async () => {
  const { items: [one, several] } = await search({ codes: ['Flinders044', 'Flinders060'], language: 'en' });
  assert.equal(one.title, 'Smoky Bay');
  assert.match(one.subtitle, /^Smoky Bay Jetty/);
  assert.equal(several.places.length, 4);
  assert.equal(several.title, `${several.places[0].name}, ${several.places[1].name} (+2)`);
});

test('words about images in general do not narrow the search', async () => {
  // On dit volontiers « photo » pour toute image : le mot met les photographies
  // en tête, sans écarter le reste.
  const photos = await search({ query: 'photos de lieux', language: 'fr', limit: 30 });
  assert.ok(photos.items.every((item) => item.collection === 'place_photos'));
  // Les 40 planches de l'atlas, et les émeus de Lesueur sur la fiche de la Ravine des Casoars.
  for (const query of ['dessins de Lesueur', 'photos de Lesueur']) {
    assert.equal((await search({ query, language: 'fr', limit: 1 })).total, 41, query);
  }
});

test('every image carries a source, a credit, and a real place', () => {
  assert.ok(CATALOGUE.lieux.length > 300);
  for (const image of CATALOGUE.lieux) {
    assert.match(image.source, /^https:\/\//, image.fichier);
    assert.ok(image.auteur || image.licence, image.fichier);
    assert.ok(image.codes.length > 0 && image.codes.every((code) => TOPONYM_BY_CODE.has(code.toLocaleLowerCase('fr'))), image.fichier);
    // Les licences Creative Commons exigent le nom de l'auteur et le lien.
    if (/^CC BY/.test(image.licence)) assert.ok(image.auteur && image.licenceUrl, image.fichier);
  }
});

test('every website file the catalogue names is in the repository', async () => {
  const files = [];
  for (let offset = 0; offset !== undefined;) {
    const page = await search({ limit: 40, offset });
    for (const { imageUrl, thumbnailUrl } of page.items) {
      for (const url of [imageUrl, thumbnailUrl]) {
        if (url.startsWith(SITE)) files.push(url.slice(SITE.length + 1));
        else assert.ok(url.startsWith(`${SCANS}/`), url);
      }
    }
    offset = page.nextOffset;
  }
  assert.ok(files.length > 600);
  assert.deepEqual(files.filter((file) => !existsSync(new URL(file, ROOT))), []);
});

test('a client without a gallery still gets links and a few pictures', async () => {
  const response = await call({ query: 'Sydney', collection: 'atlas', language: 'fr' });
  const pictures = response.content.filter((block) => block.type === 'image');
  assert.equal(pictures.length, 3);
  for (const picture of pictures) {
    assert.equal(picture.mimeType, 'image/jpeg');
    assert.deepEqual([...Buffer.from(picture.data, 'base64').subarray(0, 2)], [0xff, 0xd8]);
  }
  assert.ok(requested.every((url) => url.startsWith(SITE)));
});

test('missing fallback pictures do not break the answer', async () => {
  const working = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline'); };
  try {
    const response = await call({ plates: ['XXXIV'], language: 'fr' });
    assert.equal(response.isError, undefined);
    assert.equal(response.content.length, 1);
  } finally {
    globalThis.fetch = working;
  }
});

test('the largest answer stays under the size above which Claude no longer feeds the view', async () => {
  for (const args of [{ limit: 40 }, { collection: 'place_artworks', limit: 40 }, { collection: 'place_photos', limit: 40 }]) {
    assert.ok(JSON.stringify(await call(args)).length < 120_000, JSON.stringify(args));
  }
});

test('a search that finds nothing says so', async () => {
  const answer = await search({ query: 'hélicoptère', language: 'fr' });
  assert.equal(answer.total, 0);
  assert.deepEqual(answer.items, []);
});

test('when no image matches every word, the closest ones are flagged', async () => {
  const answer = await search({ query: 'wombat hélicoptère', language: 'fr' });
  assert.equal(answer.partialMatch, true);
  assert.deepEqual(ids(answer), ['atlas-XXVIII']);
});
