import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';

import { normalizeText, TOPONYMS } from './data-store.js';
import { DOCUMENTS_SUMMARY, searchDocuments } from './documents.js';
import { fallbackPictures, IMAGES_VIEW_MIME_TYPE, IMAGES_VIEW_URI, imagesView, searchImages } from './images.js';
import { SHIP_VIEW_MIME_TYPE, SHIP_VIEW_URI, shipAnswer, shipPicture, shipView } from './navire3d.js';
import {
  AnalyzeToponymsSchema,
  GetJournalDaySchema,
  GetToponymSchema,
  NearbyToponymsSchema,
  RemarkableDatesSchema,
  RouteSummarySchema,
  SearchDocumentsSchema,
  SearchJournalsSchema,
  SearchRoutePositionsSchema,
  SearchTimelineSchema,
  SearchToponymsSchema,
  ShowImagesSchema,
  ShowShip3dSchema,
} from './schemas.js';
import {
  analyzeToponyms,
  findNearbyToponyms,
  getDatasetSummary,
  getJournalDay,
  getRouteSummary,
  getToponym,
  searchJournals,
  searchRemarkableDates,
  searchRoutePositions,
  searchTimeline,
  searchToponyms,
} from './query.js';

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

// Un client LLM lit toute la réponse avant d'écrire : elle part une seule fois,
// en JSON compact, sans les champs vides. Doubler le texte d'un
// structuredContent faisait lire chaque réponse deux fois.
function compactValue(_key, value) {
  return value === null || value === '' ? undefined : value;
}

function result(data) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, compactValue) }],
  };
}

// Le serveur ne voit pas la question, seulement les arguments. Le modèle est
// prié de passer la langue de la question ; à défaut, on la devine sur le texte
// de la requête, et le français l'emporte faute d'indice.
const ENGLISH_WORDS = new Set([
  'the', 'of', 'and', 'where', 'what', 'when', 'who', 'which', 'how', 'why', 'was', 'were',
  'is', 'are', 'did', 'named', 'name', 'island', 'bay', 'cape', 'river', 'ship', 'with', 'from',
]);
const FRENCH_WORDS = new Set([
  'le', 'la', 'les', 'des', 'du', 'et', 'ou', 'quel', 'quelle', 'quand', 'qui', 'comment',
  'pourquoi', 'est', 'sont', 'ile', 'baie', 'cap', 'pointe', 'riviere', 'nomme', 'navire', 'dans', 'avec',
]);

export function inferLanguage(text) {
  const words = normalizeText(text).split(/[^a-z]+/).filter(Boolean);
  const english = words.filter((word) => ENGLISH_WORDS.has(word)).length;
  const french =
    words.filter((word) => FRENCH_WORDS.has(word)).length +
    (/[àâçéèêëîïôûùüÿœ]/i.test(String(text ?? '')) ? 1 : 0);
  return english > french ? 'en' : 'fr';
}

function withLanguage(input) {
  return input.language ? input : { ...input, language: inferLanguage(input.query) };
}

function notFound(message) {
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: message }) }],
  };
}

export function createFrenchNamesMcpServer() {
  const server = new McpServer(
    { name: 'french-names-australia', version: '0.1.0' },
    {
      capabilities: { tools: {}, resources: {} },
      instructions:
        `Read-only access to the Baudin, d'Entrecasteaux, and Flinders corpora: ${TOPONYMS.length} toponyms, ` +
        'the daily route positions of the three expeditions, twelve onboard journals, the Baudin timeline, ' +
        'the remarkable dates, the pages of the website, and journals, letters and books it does not publish ' +
        '(Gicquel, Ronsard, Leschenault, the Freycinet brothers, Flinders\'s letters...). Prefer get_toponym for complete bilingual narratives, ' +
        'find_nearby_toponyms for coordinates, analyze_toponyms for exhaustive statistics, ' +
        'search_route_positions for where a vessel was on a given day, and get_journal_day to read ' +
        'every source for one date at once. search_journals is exhaustive over its twelve journals; ' +
        'search_documents returns only the closest passages of the website pages and of the other documents, ' +
        'so use both to survey a theme, and never present its results as a complete count. Twenty-four toponyms carry no coordinates: they are flagged ' +
        'located: false and are excluded from geographic filters. Always pass language: "fr" or "en", ' +
        'matching the language of the user\'s question, so that narratives come back in that language only. ' +
        'Lists carry short excerpts; call get_toponym for the full text of a record. ' +
        'show_images displays the plates of the atlas by Lesueur and Petit, and the images of the toponym records, ' +
        'as a gallery in the conversation. show_ship_3d displays the 3D models of Le Géographe and Le Naturaliste there.',
    },
  );

  server.registerTool(
    'search_toponyms',
    {
      title: 'Search Australian French toponyms',
      description:
        'Search names, Indigenous names, French/English characteristics and history, French translations of Flinders quotations, Hakluyt attributions, and the Flinders classification fields. Filter by expedition, state, vessel, category, sector, date, and uncertainty. Detailed lists are paginated; use the returned cursor for the next page.',
      inputSchema: SearchToponymsSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (input) => result(searchToponyms(withLanguage(input))),
  );

  server.registerTool(
    'get_toponym',
    {
      title: 'Get one complete toponym record',
      description:
        'Return the complete, untruncated source record for a code such as Baudin001, Entre01, or Flinders055, including coordinates, full French/English characteristic and history fields, the French translation of the Flinders quotation, and the Hakluyt attribution when they exist.',
      inputSchema: GetToponymSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ code, language = 'fr' }) => {
      const record = getToponym(code, language);
      return record ? result(record) : notFound(`Unknown toponym code: ${code}`);
    },
  );

  server.registerTool(
    'find_nearby_toponyms',
    {
      title: 'Find toponyms near coordinates',
      description:
        'Find records within a radius of a latitude and longitude, ordered by Haversine distance. Returns coordinates, distance, and short narrative excerpts in the requested language.',
      inputSchema: NearbyToponymsSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (input) => result(findNearbyToponyms(withLanguage(input))),
  );

  server.registerTool(
    'analyze_toponyms',
    {
      title: 'Analyze the complete toponym corpus',
      description:
        'Run exhaustive counts, groupings, distinct counts, field coverage, and geographic summaries over every matching record. This tool is never limited by result pagination.',
      inputSchema: AnalyzeToponymsSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (input) => result(analyzeToponyms(input)),
  );

  server.registerTool(
    'search_timeline',
    {
      title: 'Search the Baudin expedition timeline',
      description:
        'Search the 134 bilingual chronological events of the Baudin expedition by text, date interval, vessel, and interpolation status. For the three expeditions at once, use list_remarkable_dates.',
      inputSchema: SearchTimelineSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (input) => result(searchTimeline(withLanguage(input))),
  );

  server.registerTool(
    'get_dataset_summary',
    {
      title: 'Get dataset metadata and coverage',
      description:
        'Return corpus size across all datasets (toponyms, route positions, journal entries, timeline, remarkable dates), coordinate and date bounds, vessels, journal sources, invariants, and completeness statistics.',
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async () => result(getDatasetSummary()),
  );

  server.registerTool(
    'search_route_positions',
    {
      title: 'Search daily route positions',
      description:
        'Search the 2914 dated positions of the Baudin, d\'Entrecasteaux, and Flinders routes. Filter by expedition, vessel, date interval, bounding box, radius, and route qualifiers such as mouillage, extrapole, or releve_carte. Returns coordinates, the route table and section, the remark, and the qualifiers that hold; set includeObservation for the onboard weather reading.',
      inputSchema: SearchRoutePositionsSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (input) => result(searchRoutePositions(input)),
  );

  server.registerTool(
    'get_route_summary',
    {
      title: 'Summarize the expedition routes',
      description:
        'Aggregate every matching route position by expedition, vessel, year, section, or route table: counts, date ranges, geographic bounds, qualifier counts, and weather coverage. Never limited by pagination.',
      inputSchema: RouteSummarySchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (input) => result(getRouteSummary(input)),
  );

  server.registerTool(
    'search_journals',
    {
      title: 'Search the onboard journals',
      description:
        'Exhaustive full-text search across twelve journals. Baudin expedition: Baudin volume 1, Baudin volumes 2 to 5 from the autograph manuscript edited by Marc Soviche, Breton, the anonymous Naturaliste journal, the Géographe journal, Hamelin (two notebooks, the second a reading still to be proofread), and Charles Baudin\'s recollections. D\'Entrecasteaux expedition: d\'Entrecasteaux/Rossel and Labillardière. Flinders expedition: A Voyage to Terra Australis and the Investigator navigation journal. All are available in French and English; originalLanguage tells which one is the original. The query is matched literally: search one word or short phrase at a time. It is looked up in both languages, so also try the English word: the French manuscripts spell the same word in several ways. Returns excerpts around the match by default; set full to true for complete day entries.',
      inputSchema: SearchJournalsSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (input) => result(searchJournals(withLanguage(input))),
  );

  server.registerTool(
    'search_documents',
    {
      title: 'Search the website pages and the other documents',
      description:
        `Search by meaning in the ${DOCUMENTS_SUMMARY.pages} pages and detail sheets of the website and in ${DOCUMENTS_SUMMARY.documents} documents it does not publish: journals of Gicquel, Ronsard, Leschenault, Louis and Henri Freycinet, Bougainville and others, Flinders\'s letters and books, research files, bibliographies. Returns the closest passages with their title, author and source; it is not exhaustive. Leave query empty to list the documents, and pass document to search inside a single one.`,
      inputSchema: SearchDocumentsSchema,
      annotations: { ...READ_ONLY_ANNOTATIONS, openWorldHint: true },
    },
    async (input) => {
      try {
        return result(await searchDocuments(input));
      } catch (error) {
        return notFound(
          error.name === 'TimeoutError' ? 'The document search timed out. Try again in a moment.' : error.message,
        );
      }
    },
  );

  server.registerTool(
    'get_journal_day',
    {
      title: 'Read one day across every source',
      description:
        'Return, for a single ISO date, the complete journal entries of every available source together with the route positions, the timeline events, and the remarkable dates recorded that day.',
      inputSchema: GetJournalDaySchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (input) => result(getJournalDay(withLanguage(input))),
  );

  server.registerTool(
    'list_remarkable_dates',
    {
      title: 'List the remarkable dates of the three expeditions',
      description:
        'Search the 75 bilingual milestone dates covering Baudin, d\'Entrecasteaux, and Flinders, by text, expedition, vessel, and date interval.',
      inputSchema: RemarkableDatesSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (input) => result(searchRemarkableDates(withLanguage(input))),
  );

  server.registerTool(
    'show_ship_3d',
    {
      title: 'Show Le Géographe or Le Naturaliste in 3D',
      description:
        'Display the interactive 3D model of one of the two ships that left Le Havre with the Baudin expedition, under sail: the corvette Le Géographe, commanded by Baudin, or the storeship Le Naturaliste, commanded by Hamelin. Use this when the user asks to see either ship, its hull, sails or rigging, or a 3D model; call it once per ship to show both. Clients that support MCP Apps show the model in the conversation, where the user can rotate it and zoom in; anywhere else, give the user pageUrl, where a button opens the same model. No other ship is available in 3D.',
      inputSchema: ShowShip3dSchema,
      annotations: READ_ONLY_ANNOTATIONS,
      _meta: { ui: { resourceUri: SHIP_VIEW_URI }, 'ui/resourceUri': SHIP_VIEW_URI },
    },
    async ({ ship = 'geographe', language = 'fr' }) => {
      const answer = result(shipAnswer(ship, language));
      return { content: [...answer.content, shipPicture(ship)] };
    },
  );

  server.registerResource(
    'ship-3d-view',
    SHIP_VIEW_URI,
    {
      title: 'Le Géographe and Le Naturaliste in 3D',
      description: 'Interactive view rendered by show_ship_3d in clients that support MCP Apps.',
      mimeType: SHIP_VIEW_MIME_TYPE,
    },
    async () => ({ contents: [shipView()] }),
  );

  server.registerTool(
    'show_images',
    {
      title: 'Show illustrations and photographs',
      description:
        'Find images and display them as a gallery in the conversation: the 40 plates of the atlas of the Baudin expedition by Lesueur and Petit (animals, portraits of Aboriginal people, views of Sydney and Timor, coastal profiles, objects), and the photographs, portraits and paintings attached to toponym records. Use this whenever the user asks to see an illustration, drawing, engraving, portrait or photograph. Clients that support MCP Apps show the gallery, where the user can enlarge each image; anywhere else, give the user the titles with pageUrl. Always keep the credit of an image you mention. partialMatch: true means that no image matched every word. notFound lists plates or codes without an image whose source is verified. These are not all the works by Lesueur: his drawings kept in Le Havre are not included.',
      inputSchema: ShowImagesSchema,
      annotations: READ_ONLY_ANNOTATIONS,
      _meta: { ui: { resourceUri: IMAGES_VIEW_URI }, 'ui/resourceUri': IMAGES_VIEW_URI },
    },
    async (input) => {
      const answer = searchImages(withLanguage(input));
      const { content } = result(answer);
      return { content: [...content, ...(await fallbackPictures(answer, content[0].text.length))] };
    },
  );

  server.registerResource(
    'images-view',
    IMAGES_VIEW_URI,
    {
      title: 'Illustrations and photographs',
      description: 'Gallery rendered by show_images in clients that support MCP Apps.',
      mimeType: IMAGES_VIEW_MIME_TYPE,
    },
    async () => ({ contents: [imagesView()] }),
  );

  server.registerResource(
    'dataset-summary',
    'fna://dataset/summary',
    {
      title: 'French Names Australia dataset summary',
      description: 'Dataset volumes, geographic coverage, source files, and integrity invariants.',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(getDatasetSummary(), null, 2),
        },
      ],
    }),
  );

  server.registerResource(
    'toponym-record',
    new ResourceTemplate('fna://toponyms/{code}/{language}', {
      list: undefined,
      complete: {
        code: (value) => {
          const prefix = String(value).toLocaleLowerCase('fr');
          return TOPONYMS.map((record) => record.code)
            .filter((code) => code.toLocaleLowerCase('fr').startsWith(prefix))
            .slice(0, 100);
        },
        language: (value) =>
          ['fr', 'en', 'both'].filter((language) =>
            language.startsWith(String(value).toLocaleLowerCase('fr')),
          ),
      },
    }),
    {
      title: 'Complete toponym record',
      description:
        'A complete source record addressed by code and language, for example fna://toponyms/Baudin001/both.',
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const code = String(variables.code);
      const language = String(variables.language);
      if (!['fr', 'en', 'both'].includes(language)) {
        throw new Error(`Unsupported language: ${language}`);
      }
      const record = getToponym(code, language);
      if (!record) throw new Error(`Unknown toponym code: ${code}`);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(record, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    'route-summary',
    new ResourceTemplate('fna://routes/{expedition}', {
      list: undefined,
      complete: {
        expedition: (value) =>
          ['Baudin', 'Entrecasteaux', 'Flinders'].filter((name) =>
            normalizeText(name).startsWith(normalizeText(value)),
          ),
      },
    }),
    {
      title: 'Route summary for one expedition',
      description:
        'Counts, date ranges, geographic bounds, and qualifier coverage per vessel, for example fna://routes/Flinders.',
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const expedition = String(variables.expedition);
      if (!['Baudin', 'Entrecasteaux', 'Flinders'].includes(expedition)) {
        throw new Error(`Unknown expedition: ${expedition}`);
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(getRouteSummary({ expedition }), null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    'journal-day',
    new ResourceTemplate('fna://journals/{date}', { list: undefined }),
    {
      title: 'One day across every source',
      description:
        'Journal entries, route positions, timeline events, and remarkable dates for one ISO date, for example fna://journals/1802-04-08.',
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const date = String(variables.date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new Error(`Invalid date: ${date}`);
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(getJournalDay({ date }), null, 2),
          },
        ],
      };
    },
  );

  return server;
}
