#!/usr/bin/env python3
"""Construit mcp/images_catalogue.json, le catalogue d'images du serveur MCP.

Il réunit les 40 planches de l'atlas de Lesueur et Petit et les images des
fiches de lieux dont la source est connue.

    python3 scripts/catalogue_images.py               catalogue seul, sans réseau
    python3 scripts/catalogue_images.py --credits     relève d'abord auteurs et licences sur Wikimedia Commons
    python3 scripts/catalogue_images.py --vignettes   refait d'abord les vignettes de l'atlas (dossier illustrations/)
"""
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
CREDITS = RACINE / 'data' / 'img_credits.json'
CATALOGUE = RACINE / 'mcp' / 'images_catalogue.json'
VIGNETTES = RACINE / 'img' / 'atlas' / 'vignettes'

PORTRAIT = 'portrait personnage people aborigène aborigènes aboriginal'
DIEMEN = 'tasmanie tasmania tasmanien tasmanian'
COTES = 'profils côtes coast coastal profiles paysage landscape'
ANIMAL = 'animal animaux faune fauna'
MARINS = f'{ANIMAL} méduse méduses jellyfish mer sea marine invertébrés invertebrates'
OISEAU = f'{ANIMAL} oiseau oiseaux bird émeu emu casoar cassowary île kangourou kangaroo island'

# Numéro de planche : vue chez Internet Archive (relevée dans le manifeste, elle
# ne se déduit pas du rang), image du dossier illustrations/, mots de recherche.
PLANCHES = {
    'II': ('0017', 23, 'carte map ville port jackson colonie colony'),
    'III': ('0021', None, f'{COTES} {DIEMEN}'),
    'IV': ('0025', None, f'{COTES} {DIEMEN}'),
    'V': ('0029', None, COTES),
    'VI': ('0033', None, COTES),
    'VII': ('0037', None, COTES),
    'VIII': ('0039', 5, f'{PORTRAIT} {DIEMEN}'),
    'IX': ('0043', 9, f'{PORTRAIT} {DIEMEN}'),
    'X': ('0045', 4, f'{PORTRAIT} {DIEMEN}'),
    'XI': ('0049', 8, f'{PORTRAIT} {DIEMEN}'),
    'XII': ('0053', 3, f'{PORTRAIT} {DIEMEN} femme woman enfant child'),
    'XIII': ('0057', 14, f'{DIEMEN} aborigène aboriginal objets objects lance spear panier basket collier necklace'),
    'XIV': ('0061', 16, f'{DIEMEN} aborigène aboriginal pirogue pirogues canoe bateau boat paysage landscape'),
    'XV': ('0065', 17, f'{DIEMEN} aborigène aboriginal huttes cabanes huts feu fire paysage landscape'),
    'XVI': ('0069', 18, f'{DIEMEN} aborigène aboriginal sépulture burial graves paysage landscape'),
    'XVII': ('0073', 2, PORTRAIT),
    'XVIII': ('0077', 6, PORTRAIT),
    'XIX': ('0081', 7, PORTRAIT),
    'XX': ('0085', 11, f'{PORTRAIT} guerrier warrior lance spear bouclier shield'),
    'XXI': ('0089', 10, f'{PORTRAIT} femme woman'),
    'XXII': ('0093', 15, 'aborigène aboriginal objets objects lance spear bouclier boucliers shields'),
    'XXIII': ('0097', 19, 'aborigène aboriginal pirogue pirogues canoe bateau boat pêche fishing paysage landscape'),
    'XXIV': ('0101', 20, 'aborigène aboriginal huttes baie des chiens-marins shark bay paysage landscape'),
    'XXV': ('0105', 12, 'portrait personnage people indonésie indonesia'),
    'XXVI': ('0109', 13, 'portrait personnage people femme indonésie indonesia'),
    'XXVII': ('0113', 25, f'{ANIMAL} kangourous kangaroos wallaby lièvre baie des chiens-marins shark bay'),
    'XXVIII': ('0117', 26, ANIMAL),
    'XXIX': ('0121', 32, MARINS),
    'XXX': ('0125', 33, MARINS),
    'XXXI': ('0129', 34, MARINS),
    'XXXII': ('0133', 24, f'{ANIMAL} éléphant de mer phoques seals'),
    'XXXIII': ('0137', 27, f'{ANIMAL} chat marsupial native cat quolls'),
    'XXXIV': ('0141', 28, ANIMAL),
    'XXXV': ('0145', 29, f'{ANIMAL} chauve-souris bats'),
    'XXXVI': ('0149', 30, OISEAU),
    'XXXVII': ('0157', 22, 'ville town port paysage landscape'),
    'XXXVIII': ('0161', 21, 'ville town port jackson paysage landscape'),
    'XXXIX': ('0163', 1, 'kupang navire navires bateaux ships indonésie indonesia paysage landscape'),
    'XL': ('0167', 35, 'thermomètre thermometer instrument science'),
    'XLI': ('0153', 31, f'{OISEAU} plume plumes feathers'),
}

# Les images des fiches qui sont des photographies ou des vues par satellite de
# lieux, de monuments, d'animaux ou d'objets ; les autres sont des œuvres.
PHOTOS = {
    f'{code}_Img.jpg'
    for code in (
        'Baudin020 Baudin027 Baudin062 Baudin207 Baudin216 Baudin225 Baudin311 Baudin342 Baudin357 Baudin365 Baudin383 '
        'Baudin385 Baudin390 Entre04 Entre49 Entre65 Flinders009 Flinders011 Flinders044 Flinders071 Flinders082 '
        'Flinders086 Flinders094 Flinders104 Flinders109 Flinders133 Flinders147 Flinders162 Flinders196 '
        'Flinders201 Flinders219 Flinders224 Flinders276'
    ).split()
}

# Comparées à leur source le 29/12/2026 : l'image du site en montre une autre,
# le crédit serait donc faux.
ECARTEES = {f'{code}_Img.jpg' for code in ('Baudin025', 'Baudin088', 'Baudin168', 'Baudin253', 'Baudin278')}


def lit(chemin):
    return json.loads((RACINE / chemin).read_text(encoding='utf-8'))


def fichier_commons(adresse):
    """(projet, nom du fichier) d'une adresse de Wikimedia, sinon None."""
    adresse = (adresse or '').split('?')[0]
    trouve = re.search(r'upload\.wikimedia\.org/wikipedia/(\w+)/(?:thumb/)?\w/\w\w/([^/]+)', adresse) \
        or re.search(r'(commons)\.wikimedia\.org/wiki/File:(.+)', adresse)
    return trouve and (trouve[1], urllib.parse.unquote(trouve[2]).replace('_', ' '))


def images_des_lieux():
    """Chaque image, avec sa source et tous les lieux qu'elle illustre."""
    presents = {f.name for f in (RACINE / 'img_telecharg').iterdir()}
    alias = lit('data/img_alias.json')
    sources = lit('data/img_sources.json')

    def reel(nom):
        for _ in range(5):
            if nom in presents or not nom:
                return nom
            nom = alias.get(nom, '')
        return ''

    images = {}
    for jeu in ('baudin', 'entrecasteaux', 'flinders'):
        for fiche in lit(f'data/{jeu}.json'):
            code = fiche['code']
            fichier = reel(f'{code}_Img.jpg')
            source = sources.get(f'{code}_Img') or fiche.get('imgUrl')
            if not fichier or not source or fichier in ECARTEES:
                continue
            # Un même portrait sert à plusieurs lieux, parfois sous plusieurs fichiers.
            image = images.setdefault(fichier_commons(source) or source, {
                'fichier': fichier, 'vignette': reel(f'{code}_Img_min.jpg') or fichier, 'adresse': source, 'codes': []})
            image['codes'].append(code)
    return list(images.values())


def propre(valeur):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', str(valeur)))).strip()


def releve_credits():
    noms = {}
    for image in images_des_lieux():
        if trouve := fichier_commons(image['adresse']):
            noms.setdefault(trouve[0], set()).add(trouve[1])
    credits = {}
    for projet, fichiers in sorted(noms.items()):
        hote = 'commons.wikimedia.org' if projet == 'commons' else f'{projet}.wikipedia.org'
        fichiers = sorted(fichiers)
        for debut in range(0, len(fichiers), 50):
            demande = urllib.parse.urlencode({
                'action': 'query', 'format': 'json', 'formatversion': 2, 'redirects': 1,
                'prop': 'imageinfo', 'iiprop': 'extmetadata|url', 'iiextmetadatalanguage': 'fr',
                'iiextmetadatafilter': 'Artist|Credit|LicenseShortName|LicenseUrl',
                'titles': '|'.join(f'File:{nom}' for nom in fichiers[debut:debut + 50]),
            })
            requete = urllib.request.Request(
                f'https://{hote}/w/api.php', data=demande.encode(), headers={'User-Agent': 'image-credits/1.0'})
            reponse = json.load(urllib.request.urlopen(requete, timeout=40))['query']
            origine = {r['to']: r['from'] for cle in ('normalized', 'redirects') for r in reponse.get(cle, [])}
            for page in reponse['pages']:
                nom = page['title']
                while nom in origine:
                    nom = origine[nom]
                info = page['imageinfo'][0]
                lu = {cle: propre(v['value']) for cle, v in info.get('extmetadata', {}).items()}
                auteur = lu.get('Artist', '')
                if re.match(r'(Auteur inconnu|Unknown)', auteur):
                    auteur = 'inconnu'
                elif not auteur and 'Wellcome' in nom:
                    auteur = 'Wellcome Collection'
                elif not auteur and 'britishmuseum.org' in lu.get('Credit', ''):
                    auteur = 'British Museum'
                credits[nom.split(':', 1)[1]] = {
                    'auteur': re.sub(r'\s*\( ?talk ?\)$', '', auteur),
                    'licence': {'PD': 'Public domain'}.get(lu['LicenseShortName'], lu['LicenseShortName']),
                    **({'licenceUrl': re.sub(r'^http:', 'https:', lu['LicenseUrl'])} if lu.get('LicenseUrl') else {}),
                    'source': info['descriptionurl'],
                }
            time.sleep(0.3)
    CREDITS.write_text(json.dumps(credits, ensure_ascii=False, indent=1, sort_keys=True) + '\n', encoding='utf-8')
    print(f'{len(credits)} crédits relevés')


def fait_vignettes():
    from PIL import Image

    VIGNETTES.mkdir(parents=True, exist_ok=True)
    for numero, (_, image, _) in PLANCHES.items():
        if image:
            with Image.open(RACINE / 'illustrations' / f'illus-{image}.jpg') as original:
                vignette = original.convert('RGB')
                vignette.thumbnail((420, 420), Image.LANCZOS)
                vignette.save(VIGNETTES / f'planche-{numero}.jpg', quality=68, optimize=True, progressive=True)


def titres_de_la_visionneuse():
    """Titres et lieux des planches, tels que Viewer.html les donne."""
    page = (RACINE / 'Viewer.html').read_text(encoding='utf-8')
    paire = r"\{ fr: '([^']*)', en: '([^']*)' \}"
    lieux = {nom: {'fr': fr, 'en': en} for nom, fr, en in re.findall(rf'const (\w+) = {paire};', page)}
    titres = {}
    for numero, fr, en, reste in re.findall(r"^\s*\[\d+, '([IVXL]+)', '([^']*)', '([^']*)'(.*)$", page, re.M):
        direct = re.search(paire, reste)
        nomme = next((lieu for nom, lieu in lieux.items() if re.search(rf'\b{nom}\b', reste)), None)
        titres[numero] = {
            'titre': {'fr': fr, 'en': en},
            'lieu': {'fr': direct[1], 'en': direct[2]} if direct else nomme,
            'angle': 90 if 'enTravers' in reste else 0,
        }
    return titres


def sujet(nom):
    """Ce que montre l'image, d'après son nom de fichier quand il est parlant."""
    lisible = re.sub(r'\.\w{3,4}$', '', nom).strip()
    if ' ' not in lisible and lisible.count('-') > 1:
        lisible = lisible.replace('-', ' ')
    if ' ' not in lisible and re.search(r'\d', lisible):
        return ''
    return re.sub(r'(?<=[a-z]) ?0\d$', '', lisible)


def construit():
    titres = titres_de_la_visionneuse()
    atlas = [
        {'numero': numero, 'vue': vue, **titres[numero], 'vignette': bool(image), 'mots': mots}
        for numero, (vue, image, mots) in PLANCHES.items()
    ]
    credits = json.loads(CREDITS.read_text(encoding='utf-8'))
    lieux, sans_credit = [], []
    for image in images_des_lieux():
        fichier = image['fichier']
        trouve = fichier_commons(image['adresse'])
        if trouve:
            credit = {'sujet': sujet(trouve[1]), **credits[trouve[1]]}
        elif 'gallica.bnf.fr' in image['adresse']:
            credit = {'sujet': '', 'auteur': 'gallica.bnf.fr / Bibliothèque nationale de France', 'licence': '', 'source': image['adresse']}
        else:
            sans_credit.append(fichier)
            continue
        lieux.append({
            'fichier': fichier, 'vignette': image['vignette'], 'photo': fichier in PHOTOS, 'codes': image['codes'], **credit,
        })
    ligne = lambda element: '  ' + json.dumps(element, ensure_ascii=False)
    CATALOGUE.write_text(
        '{\n "atlas": [\n' + ',\n'.join(map(ligne, atlas)) + '\n ],\n "lieux": [\n' + ',\n'.join(map(ligne, lieux)) + '\n ]\n}\n',
        encoding='utf-8')
    print(f'{len(atlas)} planches, {len(lieux)} images de lieux ({sum(i["photo"] for i in lieux)} photos)')
    print('Sans crédit vérifiable, donc absentes :', ', '.join(sans_credit))


if __name__ == '__main__':
    if '--credits' in sys.argv:
        releve_credits()
    if '--vignettes' in sys.argv:
        fait_vignettes()
    construit()
