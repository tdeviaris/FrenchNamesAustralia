import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createFrenchNamesMcpServer } from '../../mcp/server.js';

const SITE = 'https://www.frenchplacenames.au';
const ROOT = new URL('../../', import.meta.url);

const SHIPS = [
  { ship: 'geographe', name: 'Le Géographe', file: 'legeographe' },
  { ship: 'naturaliste', name: 'Le Naturaliste', file: 'lenaturaliste' },
];

async function withClient(callback) {
  const server = createFrenchNamesMcpServer();
  const client = new Client({ name: 'fna-test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    await callback(client);
  } finally {
    await client.close();
    await server.close();
  }
}

async function readView(client) {
  const { tools } = await client.listTools();
  const uri = tools.find((tool) => tool.name === 'show_ship_3d')._meta.ui.resourceUri;
  const { contents } = await client.readResource({ uri });
  return contents[0];
}

test('the 3D tool points hosts at a view they can render', async () => {
  await withClient(async (client) => {
    const { tools } = await client.listTools();
    const { _meta } = tools.find((tool) => tool.name === 'show_ship_3d');
    assert.match(_meta.ui.resourceUri, /^ui:\/\//);
    // Clé d'avant la norme, encore lue par des clients plus anciens.
    assert.equal(_meta['ui/resourceUri'], _meta.ui.resourceUri);

    const view = await readView(client);
    assert.equal(view.uri, _meta.ui.resourceUri);
    assert.equal(view.mimeType, 'text/html;profile=mcp-app');
    assert.match(view.text, /^<!doctype html>/i);
  });
});

test('the view may load from the website, and from nowhere else', async () => {
  await withClient(async (client) => {
    const view = await readView(client);
    assert.deepEqual(view._meta.ui.csp, { connectDomains: [SITE], resourceDomains: [SITE] });
    const hosts = [...view.text.matchAll(/https?:\/\/[^/"'`\s)]+/g)].map(([host]) => host);
    assert.ok(hosts.length > 0);
    assert.deepEqual([...new Set(hosts)], [SITE]);
    assert.doesNotMatch(view.text, /__[A-Z_]+__/, 'every placeholder must be filled in');
  });
});

test('the 3D tool offers Le Géographe and Le Naturaliste, and no other ship', async () => {
  await withClient(async (client) => {
    const { tools } = await client.listTools();
    const { inputSchema } = tools.find((tool) => tool.name === 'show_ship_3d');
    assert.deepEqual(inputSchema.properties.ship?.enum, SHIPS.map(({ ship }) => ship));
    assert.equal(inputSchema.required?.includes('ship') ?? false, false);

    const other = await client.callTool({ name: 'show_ship_3d', arguments: { ship: 'casuarina' } });
    assert.equal(other.isError, true);
  });
});

test('every website file the view and the answers name is in the repository', async () => {
  await withClient(async (client) => {
    const view = await readView(client);
    const answers = await Promise.all(
      SHIPS.map(({ ship }) => client.callTool({ name: 'show_ship_3d', arguments: { ship, language: 'fr' } })),
    );
    const texts = [view.text, ...answers.map((answer) => answer.content[0].text)];
    const files = [...texts.join('\n').matchAll(/https:\/\/www\.frenchplacenames\.au\/([^"'`\s?#]+)/g)]
      .map(([, file]) => file);
    for (const { file: ship } of SHIPS) assert.ok(files.includes(`img/${ship}.glb`), ship);
    assert.ok(files.some((file) => file.endsWith('navire-3d.min.js')));
    assert.deepEqual(files.filter((file) => !existsSync(new URL(file, ROOT))), []);
  });
});

test('the view shows the same edition of each model as its website page', async () => {
  await withClient(async (client) => {
    const view = await readView(client);
    for (const { file } of SHIPS) {
      const page = readFileSync(new URL(`${file}.html`, ROOT), 'utf8');
      const published = page.match(new RegExp(`img/${file}\\.glb\\?v=\\d+`))[0];
      assert.ok(view.text.includes(published), published);
    }
  });
});

test('the view uses the viewer and the settings of the website pages', async () => {
  await withClient(async (client) => {
    const view = await readView(client);
    const ships = JSON.parse(view.text.match(/const NAVIRES = (\{.*\});/)[1]);
    for (const { ship, file } of SHIPS) {
      const page = readFileSync(new URL(`${file}.html`, ROOT), 'utf8');
      const [viewer] = page.match(/lib\/navire-3d\/navire-3d\.min\.js\?v=[\w-]+/);
      assert.ok(view.text.includes(`${SITE}/${viewer}'`), viewer);

      const { size } = statSync(new URL(`img/${file}.glb`, ROOT));
      assert.equal(ships[ship].octets, size);
      assert.equal(Number(page.match(/const OCTETS = (\d+);/)[1]), size);

      const planking = page.match(/bordage: (\[[^\]]+\])/);
      assert.deepEqual(ships[ship].bordage, planking ? JSON.parse(planking[1]) : undefined);
    }
  });
});

test('a client without 3D gets the description, links and picture of the ship asked for', async () => {
  await withClient(async (client) => {
    const response = await client.callTool({ name: 'show_ship_3d', arguments: { ship: 'naturaliste', language: 'fr' } });
    assert.equal(response.isError, undefined);

    const data = JSON.parse(response.content[0].text);
    assert.equal(data.ship, 'Le Naturaliste');
    assert.equal(data.pageUrl, `${SITE}/lenaturaliste.html`);
    assert.match(data.modelUrl, /lenaturaliste\.glb/);
    assert.match(data.description, /gabare/);
    assert.match(data.sources, /Jacky Athimon/);
    assert.match(data.sources, /journal d’Hamelin/);

    const picture = response.content.find((block) => block.type === 'image');
    assert.deepEqual(Buffer.from(picture.data, 'base64'), readFileSync(new URL('img/lenaturaliste_3d_vignette.jpg', ROOT)));
  });
});

test('without a ship name, the answer is about Le Géographe', async () => {
  await withClient(async (client) => {
    const response = await client.callTool({ name: 'show_ship_3d', arguments: { language: 'fr' } });
    assert.equal(response.isError, undefined);
    assert.equal(response.structuredContent, undefined);

    const data = JSON.parse(response.content[0].text);
    assert.equal(data.ship, 'Le Géographe');
    assert.equal(data.language, 'fr');
    assert.equal(data.pageUrl, `${SITE}/legeographe.html`);
    assert.match(data.modelUrl, /legeographe\.glb/);
    assert.match(data.description, /corvette/);
    assert.match(data.sources, /Muséum d’histoire naturelle du Havre/);

    const picture = response.content.find((block) => block.type === 'image');
    assert.equal(picture.mimeType, 'image/jpeg');
    assert.deepEqual([...Buffer.from(picture.data, 'base64').subarray(0, 2)], [0xff, 0xd8]);
  });
});

test('the 3D answer follows the language asked, French by default', async () => {
  await withClient(async (client) => {
    const read = async (args) =>
      JSON.parse((await client.callTool({ name: 'show_ship_3d', arguments: args })).content[0].text);
    const english = await read({ language: 'en' });
    assert.equal(english.language, 'en');
    assert.match(english.sources, /Gicquel’s journal/);
    assert.equal((await read({})).language, 'fr');
    assert.match((await read({ ship: 'naturaliste', language: 'en' })).sources, /Hamelin’s journal/);
  });
});

test('the 3D answer stays under the size above which Claude no longer feeds the view', async () => {
  await withClient(async (client) => {
    for (const { ship } of SHIPS) {
      const response = await client.callTool({ name: 'show_ship_3d', arguments: { ship } });
      assert.equal(response.isError, undefined);
      // Seuil documenté : environ 150 000 caractères.
      assert.ok(JSON.stringify(response).length < 120_000, ship);
    }
  });
});
