// La maquette 3D du Géographe, montrée dans la conversation par les clients qui
// suivent la norme MCP Apps (Claude, ChatGPT…). L'outil désigne une vue HTML,
// que le client affiche dans un cadre isolé ; la vue charge le modèle depuis le
// site. Un client sans affichage garde le texte, les liens et l'image.
import { readFileSync } from 'node:fs';

import { SITE_URL, siteUrl } from './site.js';

// Les clients gardent la vue en mémoire d'après cette adresse : changer le
// numéro quand navire-3d.html change.
export const SHIP_VIEW_URI = 'ui://frenchplacenames/navire-3d-v1.html';
export const SHIP_VIEW_MIME_TYPE = 'text/html;profile=mcp-app';

// Même édition que legeographe.html : un test le vérifie.
const MODEL_URL = siteUrl('img/legeographe.glb?v=20261229');
const VIEWER_URL = siteUrl('lib/model-viewer/model-viewer.min.js?v=4.4.0');
const CLIENT_URL = siteUrl('lib/ext-apps/app-with-deps.js?v=1.7.5');
const PICTURE_URL = siteUrl('img/legeographe_3d_vignette.jpg');
const PAGE_URL = siteUrl('legeographe.html');

const PICTURE = readFileSync(new URL('../img/legeographe_3d_vignette.jpg', import.meta.url)).toString('base64');
const VIEW_TEMPLATE = readFileSync(new URL('./navire-3d.html', import.meta.url), 'utf8');

const TEXTS = {
  fr: {
    description:
      'Modèle 3D de la corvette Le Géographe sous voiles, bâtiment principal de l’expédition Baudin (1800–1804). ' +
      'Longueur 40,28 m, largeur 9,75 m. Armement de l’expédition : six canons de 6 livres dans la batterie, trois par bord, et un canon de campagne.',
    sources:
      'Reconstitution d’après la maquette des Ateliers de la Ville du Havre (Muséum d’histoire naturelle du Havre, PEOc7), ' +
      'les dimensions relevées par Baudin et le journal de Gicquel.',
  },
  en: {
    description:
      '3D model of the corvette Le Géographe under sail, principal vessel of the Baudin expedition (1800–1804). ' +
      'Length 40.28 m, beam 9.75 m. Armament during the expedition: six 6-pounder guns on the gun deck, three on each side, and one field gun.',
    sources:
      'Reconstruction based on the model made by the Ateliers de la Ville du Havre (Muséum d’histoire naturelle du Havre, PEOc7), ' +
      'the dimensions recorded by Baudin and Gicquel’s journal.',
  },
};

const VIEW_VALUES = {
  __MODEL_URL__: MODEL_URL,
  __VIEWER_URL__: VIEWER_URL,
  __CLIENT_URL__: CLIENT_URL,
  __PICTURE_URL__: PICTURE_URL,
  __PAGE_URL__: PAGE_URL,
  __SOURCES_FR__: TEXTS.fr.sources,
  __SOURCES_EN__: TEXTS.en.sources,
};

export function shipView() {
  return {
    uri: SHIP_VIEW_URI,
    mimeType: SHIP_VIEW_MIME_TYPE,
    text: VIEW_TEMPLATE.replace(/__[A-Z_]+__/g, (name) => VIEW_VALUES[name] ?? name),
    _meta: {
      ui: {
        // Le cadre bloque tout ce qui n'est pas déclaré ici.
        csp: { connectDomains: [SITE_URL], resourceDomains: [SITE_URL] },
        prefersBorder: true,
      },
    },
  };
}

export function shipAnswer(language) {
  return {
    ship: 'Le Géographe',
    language,
    ...TEXTS[language],
    pageUrl: PAGE_URL,
    modelUrl: MODEL_URL,
    pictureUrl: PICTURE_URL,
  };
}

export const SHIP_PICTURE = { type: 'image', data: PICTURE, mimeType: 'image/jpeg' };
