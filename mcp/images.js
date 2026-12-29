// Les images du site, montrées en galerie dans la conversation : les planches de
// l'atlas de Lesueur et Petit, et les images des fiches de lieux. Même principe
// que la maquette 3D (navire3d.js) : l'outil désigne une vue HTML ; un client
// qui ne l'affiche pas garde les liens et quelques vignettes.
//
// Le catalogue est construit par scripts/catalogue_images.py. Une image dont la
// source n'est pas vérifiée n'y figure pas.
import { readFileSync } from 'node:fs';

import { normalizeText, TOPONYM_BY_CODE } from './data-store.js';
import { SITE_URL, siteUrl } from './site.js';

// Les clients gardent la vue en mémoire d'après cette adresse : changer le
// numéro quand images.html change.
export const IMAGES_VIEW_URI = 'ui://frenchplacenames/images-v1.html';
export const IMAGES_VIEW_MIME_TYPE = 'text/html;profile=mcp-app';

// Les planches entières viennent de l'exemplaire que Viewer.html fait feuilleter.
const SCANS_ORIGIN = 'https://iiif.archive.org';
const SCANS = `${SCANS_ORIGIN}/image/iiif/3/voyagededcouve03pr%2Fvoyagededcouve03pr_jp2.zip%2Fvoyagededcouve03pr_jp2%2Fvoyagededcouve03pr_`;
const ATLAS_SOURCE = 'https://archive.org/details/voyagededcouve03pr';

const TEXTS = {
  fr: {
    plate: 'Planche',
    atlasCredit:
      'Atlas du Voyage de découvertes aux terres australes, par Lesueur et Petit. ' +
      'Exemplaire de la Boston Public Library, numérisé par Internet Archive. Domaine public.',
    unknown: 'Auteur inconnu',
    unstated: 'Auteur non indiqué',
    publicDomain: 'domaine public',
    source: 'Source : ',
  },
  en: {
    plate: 'Plate',
    atlasCredit:
      'Atlas of the Voyage de découvertes aux terres australes, by Lesueur and Petit. ' +
      'Boston Public Library copy, digitised by Internet Archive. Public domain.',
    unknown: 'Unknown author',
    unstated: 'Author not stated',
    publicDomain: 'public domain',
    source: 'Source: ',
  },
};

const CATALOGUE = JSON.parse(readFileSync(new URL('./images_catalogue.json', import.meta.url), 'utf8'));

const words = (text) => normalizeText(text).split(/[^a-z0-9]+/).filter(Boolean);

function scanUrl({ vue, angle }, size) {
  return `${SCANS}${vue}.jp2/full/!${size},${size}/${angle}/default.jpg`;
}

function plateItem(plate) {
  const { numero, titre, lieu } = plate;
  return {
    collection: 'atlas',
    plate: numero,
    words: words(`${numero} ${titre.fr} ${titre.en} ${lieu?.fr ?? ''} ${lieu?.en ?? ''} ${plate.mots} lesueur petit atlas baudin`),
    describe: (language) => ({
      id: `atlas-${numero}`,
      collection: 'atlas',
      title: titre[language],
      subtitle: [`${TEXTS[language].plate} ${numero}`, lieu?.[language]].filter(Boolean).join(' · '),
      credit: TEXTS[language].atlasCredit,
      sourceUrl: ATLAS_SOURCE,
      pageUrl: siteUrl(`Viewer.html?planche=${numero}`),
      imageUrl: scanUrl(plate, 1600),
      thumbnailUrl: plate.vignette ? siteUrl(`img/atlas/vignettes/planche-${numero}.jpg`) : scanUrl(plate, 480),
    }),
  };
}

function placeCredit({ auteur, licence, source }, language) {
  const texts = TEXTS[language];
  if (source.startsWith('https://gallica.bnf.fr/')) return `${texts.source}${auteur}`;
  const author = auteur === 'inconnu' ? texts.unknown : auteur || texts.unstated;
  return `${author}, ${licence === 'Public domain' ? texts.publicDomain : licence}`;
}

const placeName = (record, language) =>
  (language === 'en' && record.ausEName) || record.frenchName || record.ausEName;

function placeItem(image) {
  const records = image.codes.map((code) => TOPONYM_BY_CODE.get(normalizeText(code)));
  const collection = image.photo ? 'place_photos' : 'place_artworks';
  const title = (language) => {
    const names = [...new Set(records.map((record) => placeName(record, language)))];
    return names.slice(0, 2).join(', ') + (names.length > 2 ? ` (+${names.length - 2})` : '');
  };
  let story = null;
  return {
    collection,
    codes: image.codes,
    words: words(
      [
        image.sujet,
        image.auteur,
        ...records.flatMap((r) => [r.code, r.frenchName, r.variantName, r.ausEName, r.indigenousName]),
      ].join(' '),
    ),
    // Le récit des fiches ne sert que si les noms et les titres n'ont rien donné.
    get story() {
      story ??= words(records.flatMap((r) => [r.characteristic_fr, r.characteristic, r.history_fr, r.history]).join(' '));
      return story;
    },
    describe: (language) => ({
      id: image.codes[0],
      collection,
      title: title(language),
      subtitle: image.sujet,
      credit: placeCredit(image, language),
      licenceUrl: image.licenceUrl,
      sourceUrl: image.source,
      pageUrl: siteUrl(`map.html#${image.codes[0]}`),
      imageUrl: siteUrl(`img_telecharg/${image.fichier}`),
      thumbnailUrl: siteUrl(`img_telecharg/${image.vignette}`),
      places: records.map((record) => ({ code: record.code, name: placeName(record, language) })),
    }),
  };
}

const IMAGES = [...CATALOGUE.atlas.map(plateItem), ...CATALOGUE.lieux.map(placeItem)];
const IMAGE_BY_PLATE = new Map(IMAGES.filter((image) => image.plate).map((image) => [image.plate, image]));
const IMAGE_BY_CODE = new Map(IMAGES.flatMap((image) => (image.codes ?? []).map((code) => [code.toLowerCase(), image])));

// Mots d'une demande qui ne disent rien du sujet de l'image.
const EMPTY_WORDS = new Set(
  ('a an and by from in of on the to with show me image images picture pictures illustration illustrations drawing drawings ' +
    'drawn engraving engravings plate plates au aux avec ce ces d de des du en et l la le les ou par pour sur un une ' +
    'lieu lieux place places montre moi dessin dessins dessine dessinee dessinees dessines gravure gravures planche planches').split(' '),
);
const PHOTO = /^photo(s|graphies?|graphs?|graphes?)?$/;
const ROMAN = /^[ivxl]+$/;

function queryWords(query) {
  return words(query)
    .filter((word) => !EMPTY_WORDS.has(word) && !PHOTO.test(word))
    // Un pluriel trouve le singulier ; un chiffre romain se lit tel quel.
    .map((word) => (word.length > 3 && !ROMAN.test(word) ? word.replace(/[sx]$/, '') : word));
}

const holds = (list, word) =>
  word.length < 3 || ROMAN.test(word) ? list.includes(word) : list.some((candidate) => candidate.startsWith(word));

function matching(images, query) {
  const asked = queryWords(query);
  if (!asked.length) return { found: images };
  const count = (list) => asked.filter((word) => holds(list, word)).length;
  const direct = images.map((image) => ({ image, matched: count(image.words) }));
  const keep = (rows, matched) => rows.filter((row) => row.matched === matched).map((row) => row.image);

  const exact = keep(direct, asked.length);
  if (exact.length) return { found: exact };
  const told = keep(images.map((image) => ({ image, matched: count([...image.words, ...(image.story ?? [])]) })), asked.length);
  if (told.length) return { found: told };
  const best = Math.max(0, ...direct.map((row) => row.matched));
  return best ? { found: keep(direct, best), partialMatch: true } : { found: [] };
}

export function searchImages({ query, plates, codes, collection, language = 'fr', limit = 12, offset = 0 } = {}) {
  let images = IMAGES;
  let notFound;
  if (plates?.length || codes?.length) {
    const named = [
      ...(plates ?? []).map((plate) => [plate, IMAGE_BY_PLATE.get(plate.toUpperCase())]),
      ...(codes ?? []).map((code) => [code, IMAGE_BY_CODE.get(code.toLowerCase())]),
    ];
    images = [...new Set(named.map(([, image]) => image).filter(Boolean))];
    notFound = named.filter(([, image]) => !image).map(([name]) => name);
  }
  if (collection) images = images.filter((image) => image.collection === collection);
  // On dit volontiers « photo » pour toute image : le mot classe, sans écarter.
  if (words(query).some((word) => PHOTO.test(word))) {
    images = [...images].sort((a, b) => (b.collection === 'place_photos') - (a.collection === 'place_photos'));
  }
  const { found, partialMatch } = query ? matching(images, query) : { found: images };
  const page = found.slice(offset, offset + limit);
  return {
    language,
    total: found.length,
    returned: page.length,
    nextOffset: offset + limit < found.length ? offset + limit : undefined,
    partialMatch,
    notFound: notFound?.length ? notFound : undefined,
    items: page.map((image) => image.describe(language)),
  };
}

// Pour les clients sans galerie : les vignettes des premières images. Au-delà
// d'environ 150 000 caractères, Claude ne transmet plus la réponse à la vue.
const FALLBACK_PICTURES = 3;
const ANSWER_LENGTH = 110_000;

async function readPicture(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2500) });
    if (!response.ok) return null;
    return Buffer.from(await response.arrayBuffer()).toString('base64');
  } catch {
    return null;
  }
}

export async function fallbackPictures({ items }, textLength) {
  const urls = items.map((item) => item.thumbnailUrl).filter((url) => url.startsWith(SITE_URL)).slice(0, FALLBACK_PICTURES);
  const pictures = [];
  let length = textLength;
  for (const data of await Promise.all(urls.map(readPicture))) {
    if (!data || length + data.length > ANSWER_LENGTH) continue;
    length += data.length;
    pictures.push({ type: 'image', data, mimeType: 'image/jpeg' });
  }
  return pictures;
}

const VIEW_VALUES = {
  __CLIENT_URL__: siteUrl('lib/ext-apps/app-with-deps.js?v=1.7.5'),
  __PAGE_URL__: siteUrl('illustrations.html'),
};
const VIEW = readFileSync(new URL('./images.html', import.meta.url), 'utf8')
  .replace(/__[A-Z_]+__/g, (name) => VIEW_VALUES[name] ?? name);

export function imagesView() {
  return {
    uri: IMAGES_VIEW_URI,
    mimeType: IMAGES_VIEW_MIME_TYPE,
    text: VIEW,
    _meta: {
      ui: {
        // Le cadre bloque tout ce qui n'est pas déclaré ici.
        csp: { connectDomains: [SITE_URL], resourceDomains: [SITE_URL, SCANS_ORIGIN] },
        prefersBorder: true,
      },
    },
  };
}
