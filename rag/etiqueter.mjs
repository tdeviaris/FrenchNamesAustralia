#!/usr/bin/env node
// Prépare l'outil MCP « search_documents » : pages du site et documents du dehors.
//
// 1. Écrit mcp/documents_catalogue.json : titre, auteur, langue, source de
//    chaque document. Des références seulement, aucun texte : le dépôt est
//    public et une partie des transcriptions ne l'est pas.
// 2. Étiquette les fichiers du magasin (collection, fichier, langue), pour que
//    la recherche puisse s'y restreindre.
//
//   node rag/etiqueter.mjs                    le catalogue seul
//   node rag/etiqueter.mjs --magasin vs_xxx   le catalogue et les étiquettes
//
// indexer.mjs pose les étiquettes lui-même après chaque envoi.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CORPUS = path.join(RACINE, 'rag', 'corpus');
const CATALOGUE = path.join(RACINE, 'mcp', 'documents_catalogue.json');

const COLLECTIONS = {
  site: 'pages',
  journaux: 'documents',
  journaux_dates: 'documents',
  dossiers: 'documents',
};

/** L'en-tête YAML, réduit à ce qu'on en utilise : des lignes « clé: valeur ». */
function entete(chemin) {
  const texte = fs.readFileSync(chemin, 'utf-8');
  const bloc = texte.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
  return Object.fromEntries(
    [...bloc.matchAll(/^(\w+):\s*"?(.*?)"?\s*$/gm)].map((m) => [m[1], m[2]]),
  );
}

export function catalogue() {
  const documents = [];
  for (const [dossier, collection] of Object.entries(COLLECTIONS)) {
    for (const nom of fs.readdirSync(path.join(CORPUS, dossier)).sort()) {
      if (!nom.endsWith('.md')) continue;
      const e = entete(path.join(CORPUS, dossier, nom));
      documents.push({
        document: nom.replace(/\.md$/, ''),
        collection,
        titre: e.titre ?? nom,
        ...(e.auteur ? { auteur: e.auteur } : {}),
        // Les pages générales portent leurs deux langues ; les fiches, une seule.
        langue: nom.startsWith('page_') ? 'fr+en' : e.langue ?? 'fr',
        ...(e.type ? { type: e.type } : {}),
        ...(e.code ? { code: e.code } : {}),
        ...(e.cote ? { cote: e.cote } : {}),
        // Le chemin d'un dossier personnel n'a rien à faire dans une source.
        ...(e.source ? { source: e.source.replace(/ \(OneDrive\), dossier .*$/, '') } : {}),
      });
    }
  }
  return documents;
}

export function ecritCatalogue() {
  const documents = catalogue();
  fs.writeFileSync(CATALOGUE, `[\n${documents.map((d) => JSON.stringify(d)).join(',\n')}\n]\n`);
  return documents;
}

export async function etiquette(openai, magasinId, documents) {
  const parNom = new Map(documents.map((d) => [`${d.document}.md`, d]));
  const duMagasin = new Map();
  for await (const f of openai.vectorStores.files.list(magasinId, { limit: 100 })) {
    duMagasin.set(f.id, f.attributes ?? {});
  }
  const aFaire = [];
  const trouves = new Set();
  for await (const f of openai.files.list({ purpose: 'assistants' })) {
    const d = parNom.get(f.filename);
    if (!d || !duMagasin.has(f.id)) continue;
    trouves.add(f.filename);
    const deja = duMagasin.get(f.id);
    if (deja.document === d.document && deja.collection === d.collection && deja.langue === d.langue) continue;
    aFaire.push([f.id, { collection: d.collection, document: d.document, langue: d.langue }]);
  }
  const total = aFaire.length;
  const file = aFaire.values();
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (const [id, attributes] of file) {
      await openai.vectorStores.files.update(magasinId, id, { attributes });
    }
  }));
  return { poses: total, absents: [...parNom.keys()].filter((n) => !trouves.has(n)) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const documents = ecritCatalogue();
  console.log(`📇 ${documents.length} documents au catalogue`);
  const i = process.argv.indexOf('--magasin');
  if (i !== -1) {
    const { default: OpenAI } = await import('openai');
    const env = fs.readFileSync(path.join(RACINE, '.env'), 'utf-8');
    const apiKey = process.env.OPENAI_API_KEY
      ?? env.match(/^OPENAI_API_KEY\s*=\s*(.*)$/m)[1].trim().replace(/^["']|["']$/g, '');
    const bilan = await etiquette(new OpenAI({ apiKey, maxRetries: 6 }), process.argv[i + 1], documents);
    console.log(`🏷️  ${bilan.poses} étiquettes posées, ${bilan.absents.length} documents absents du magasin`);
    if (bilan.absents.length) console.log(bilan.absents.join('\n'));
  }
}
