// Les maquettes 3D du Géographe et du Naturaliste, montrées dans la conversation
// par les clients qui suivent la norme MCP Apps (Claude, ChatGPT…). L'outil
// désigne une vue HTML, que le client affiche dans un cadre isolé ; la vue charge
// le modèle depuis le site. Un client sans affichage garde le texte, les liens et
// l'image.
import { readFileSync } from 'node:fs';

import { SITE_URL, siteUrl } from './site.js';

// Les clients gardent la vue en mémoire d'après cette adresse : changer le
// numéro quand navire-3d.html change.
export const SHIP_VIEW_URI = 'ui://frenchplacenames/navire-3d-v3.html';
export const SHIP_VIEW_MIME_TYPE = 'text/html;profile=mcp-app';

const VIEWER_URL = siteUrl('lib/navire-3d/navire-3d.min.js?v=20270101');
const CLIENT_URL = siteUrl('lib/ext-apps/app-with-deps.js?v=1.7.5');
const VIEW_TEMPLATE = readFileSync(new URL('./navire-3d.html', import.meta.url), 'utf8');

// Mêmes modèles et mêmes réglages que les pages des navires : un test le vérifie.
// `octets` : taille du modèle, pour le pourcentage chargé ; `bordage` : voir lib/navire-3d.
const SHIPS = {
  geographe: {
    name: 'Le Géographe',
    page: 'legeographe.html',
    model: 'img/legeographe.glb?v=20261229',
    bytes: 7183804,
    picture: 'img/legeographe_3d_vignette.jpg',
    alt: {
      fr: 'Modèle 3D de la corvette Le Géographe sous voiles',
      en: '3D model of the corvette Le Géographe under sail',
    },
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
  },
  naturaliste: {
    name: 'Le Naturaliste',
    page: 'lenaturaliste.html',
    model: 'img/lenaturaliste.glb?v=20261230',
    bytes: 6310996,
    planking: [-0.034, 0.0019],
    picture: 'img/lenaturaliste_3d_vignette.jpg',
    alt: {
      fr: 'Modèle 3D de la gabare Le Naturaliste sous voiles',
      en: '3D model of the storeship Le Naturaliste under sail',
    },
    fr: {
      description:
        'Modèle 3D de la gabare Le Naturaliste sous voiles, second navire de l’expédition Baudin (1800–1804), commandé par Emmanuel Hamelin. ' +
        'Longueur 41,25 m, largeur 8,77 m. Le modèle porte six canons, trois par bord, comme sur les images d’époque.',
      sources:
        'Reconstitution d’après la maquette de Jacky Athimon (2025, à l’initiative de Serge Plat), ' +
        'les dimensions données dans le journal de Baudin et le journal d’Hamelin. Pavillons du 24 avril 1802, devant Port Jackson (Sydney). ' +
        'La forme des fonds, la hauteur des vergues, la coupe des voiles et les aménagements intérieurs sont restitués.',
    },
    en: {
      description:
        '3D model of the gabare (naval storeship) Le Naturaliste under sail, second vessel of the Baudin expedition (1800–1804), commanded by Emmanuel Hamelin. ' +
        'Length 41.25 m, beam 8.77 m. The model carries six guns, three on each side, as in the period images.',
      sources:
        'Reconstruction based on the model made by Jacky Athimon (2025, on the initiative of Serge Plat), ' +
        'the dimensions given in Baudin’s journal and Hamelin’s journal. Flags of 24 April 1802, off Port Jackson (Sydney). ' +
        'The shape of the bottom, the height of the yards, the cut of the sails and the interior arrangements are conjectural.',
    },
  },
};

// Adresses en toutes lettres : Vercel n'embarque dans la fonction que les fichiers
// qu'il repère ainsi. Un chemin calculé marcherait ici, mais pas en ligne.
const PICTURES = {
  geographe: readFileSync(new URL('../img/legeographe_3d_vignette.jpg', import.meta.url)).toString('base64'),
  naturaliste: readFileSync(new URL('../img/lenaturaliste_3d_vignette.jpg', import.meta.url)).toString('base64'),
};

// Ce que la vue doit savoir de chaque navire. Le client lui dit ensuite lequel montrer.
const VIEW_SHIPS = Object.fromEntries(
  Object.entries(SHIPS).map(([ship, { name, page, model, bytes, planking, picture, alt, fr, en }]) => [
    ship,
    {
      nom: name,
      page: siteUrl(page),
      modele: siteUrl(model),
      octets: bytes,
      bordage: planking,
      image: siteUrl(picture),
      alt,
      sources: { fr: fr.sources, en: en.sources },
    },
  ]),
);

const VIEW_VALUES = {
  __SHIPS__: JSON.stringify(VIEW_SHIPS).replace(/</g, '\\u003c'),
  __VIEWER_URL__: VIEWER_URL,
  __CLIENT_URL__: CLIENT_URL,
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

export function shipAnswer(ship, language) {
  const { name, page, model, picture } = SHIPS[ship];
  return {
    ship: name,
    language,
    ...SHIPS[ship][language],
    pageUrl: siteUrl(page),
    modelUrl: siteUrl(model),
    pictureUrl: siteUrl(picture),
  };
}

export function shipPicture(ship) {
  return { type: 'image', data: PICTURES[ship], mimeType: 'image/jpeg' };
}
