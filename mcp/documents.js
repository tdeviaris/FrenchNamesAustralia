// Recherche dans les pages du site et les documents que le site ne publie pas.
//
// Ces textes vivent dans la base de l'assistant (un Vector Store d'OpenAI), pas
// dans le dépôt, qui est public. L'outil en rend des passages, classés par
// proximité de sens : c'est une recherche, pas un relevé exhaustif.
import { readFileSync } from 'node:fs';

const DELAI_MS = 25_000;
const BILINGUE = 'fr+en';

export const DOCUMENTS = Object.freeze(
  JSON.parse(readFileSync(new URL('./documents_catalogue.json', import.meta.url), 'utf8')),
);
const PAR_NOM = new Map(DOCUMENTS.map((d) => [d.document, d]));

export const DOCUMENTS_SUMMARY = Object.freeze({
  pages: DOCUMENTS.filter((d) => d.collection === 'pages').length,
  documents: DOCUMENTS.filter((d) => d.collection === 'documents').length,
});

/** Retire l'en-tête de fichier et les chemins de dossiers personnels. */
export function nettoiePassage(texte) {
  return texte
    .replace(/^\s*---\n[\s\S]*?\n---\s*/, '')
    .replace(/ \(OneDrive\), dossier [^\n]*/g, '')
    .trim();
}

const ou = (key, valeurs) => ({
  type: 'or',
  filters: valeurs.map((value) => ({ type: 'eq', key, value })),
});

function filtre({ collection, document, documentLanguage }) {
  const filters = [
    collection
      ? { type: 'eq', key: 'collection', value: collection }
      : ou('collection', ['pages', 'documents']),
    ...(document ? [{ type: 'eq', key: 'document', value: document }] : []),
    ...(documentLanguage ? [ou('langue', [documentLanguage, BILINGUE])] : []),
  ];
  return filters.length === 1 ? filters[0] : { type: 'and', filters };
}

function liste({ collection, document, documentLanguage, limit, cursor }) {
  const debut = Math.max(0, Number.parseInt(cursor ?? '0', 10) || 0);
  const retenus = DOCUMENTS.filter(
    (d) =>
      (!collection || d.collection === collection) &&
      (!document || d.document === document) &&
      (!documentLanguage || [documentLanguage, BILINGUE].includes(d.langue)),
  );
  const items = retenus.slice(debut, debut + limit);
  const suite = debut + items.length;
  return {
    mode: 'list',
    total: retenus.length,
    returned: items.length,
    nextCursor: suite < retenus.length ? String(suite) : null,
    items,
  };
}

export async function searchDocuments(options = {}, { fetch: requete = fetch, env = process.env } = {}) {
  const { query = '', limit = 10, document } = options;
  if (document && !PAR_NOM.has(document)) {
    throw new Error(`Unknown document: ${document}. Call search_documents with an empty query to list them.`);
  }
  if (!query.trim()) return liste({ ...options, limit });

  if (!env.OPENAI_API_KEY || !env.VECTOR_STORE_ID) {
    throw new Error('The document search is not configured on this server.');
  }
  const reponse = await requete(
    `https://api.openai.com/v1/vector_stores/${env.VECTOR_STORE_ID}/search`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, max_num_results: limit, filters: filtre(options) }),
      signal: AbortSignal.timeout(DELAI_MS),
    },
  );
  if (!reponse.ok) {
    console.error('search_documents:', reponse.status, (await reponse.text()).slice(0, 500));
    throw new Error(`The document search failed (${reponse.status}). Try again in a moment.`);
  }
  const { data = [] } = await reponse.json();
  return {
    mode: 'search',
    query,
    documentsSearched: liste({ ...options, limit: 1 }).total,
    returned: data.length,
    exhaustive: false,
    note: 'Closest passages by meaning, not every mention. Passages may start or stop mid-sentence.',
    items: data.map(({ filename, score, content }) => {
      const nom = String(filename).replace(/\.md$/, '');
      return {
        ...(PAR_NOM.get(nom) ?? { document: nom }),
        score: Math.round(score * 1000) / 1000,
        texte: nettoiePassage(content.map((c) => c.text ?? '').join('\n')),
      };
    }),
  };
}
