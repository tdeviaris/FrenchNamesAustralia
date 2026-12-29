import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createFrenchNamesMcpServer } from '../../mcp/server.js';

const SITE = 'https://www.frenchplacenames.au';
const ROOT = new URL('../../', import.meta.url);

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

test('every website file the view and the answer name is in the repository', async () => {
  await withClient(async (client) => {
    const view = await readView(client);
    const answer = await client.callTool({ name: 'show_ship_3d', arguments: { language: 'fr' } });
    const files = [...`${view.text}\n${answer.content[0].text}`.matchAll(/https:\/\/www\.frenchplacenames\.au\/([^"'`\s?#]+)/g)]
      .map(([, file]) => file);
    assert.ok(files.some((file) => file.endsWith('.glb')));
    assert.ok(files.some((file) => file.endsWith('model-viewer.min.js')));
    assert.deepEqual(files.filter((file) => !existsSync(new URL(file, ROOT))), []);
  });
});

test('the view shows the same edition of the model as the website page', async () => {
  const page = readFileSync(new URL('legeographe.html', ROOT), 'utf8');
  const published = page.match(/img\/legeographe\.glb\?v=\d+/)[0];
  await withClient(async (client) => {
    assert.ok((await readView(client)).text.includes(published));
  });
});

test('a client without 3D still gets a description, links and a picture', async () => {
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
  });
});

test('the 3D answer stays under the size above which Claude no longer feeds the view', async () => {
  await withClient(async (client) => {
    const response = await client.callTool({ name: 'show_ship_3d', arguments: {} });
    assert.equal(response.isError, undefined);
    // Seuil documenté : environ 150 000 caractères.
    assert.ok(JSON.stringify(response).length < 120_000);
  });
});
