#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Corrige des chiffres manifestement fautifs dans les relevés des tables.

À la différence de scripts/corrige_mouillages.py, qui répare un calcul, ce
script touche à une valeur publiée. On ne le fait donc que sur une évidence :
un chiffre que ses voisins immédiats démentent, et que le récit du jour
contredit. Chaque correction porte l'ancienne valeur, la nouvelle, la table
d'où elle vient et la raison, pour qu'on puisse toujours revenir en arrière.

Latitude ou longitude, ou les deux. Une longitude se saisit telle que le livre
l'imprime, comptée de Paris (`ouest_de_paris(21, 27, 48)`) : la note la cite sous
cette forme, que le lecteur retrouve à la page indiquée. `data/baudin_tables_de_route.csv`
garde, lui, la valeur imprimée : c'est une transcription, on ne la corrige pas.

La note s'affiche dans la fiche du point, sous « Relevé corrigé ». Pour le site
anglais, relancer ensuite scripts/traduit_releves_corriges.py.

La fonte de ces tables se prête à ces confusions : c'est le même 5 pris pour un
2 ou pour un 3 qui a fait trébucher la reconnaissance optique du journal.

Usage : python3 scripts/corrige_releves.py [--ecrire]
"""
import io, json, os, sys

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GEOJSON = os.path.join(RACINE, 'data', 'baudin_parcours.geojson')

# Méridien de Paris : 2°20'14" à l'est de Greenwich, à la précision du parcours.
PARIS = 2.33722


def ouest_de_paris(degres, minutes, secondes):
    """Une longitude occidentale des tables, ramenée au méridien de Greenwich."""
    return round(PARIS - (degres + minutes / 60 + secondes / 3600), 5)


def annotation(c):
    """La note portée sur le point, telle que la fiche l'affichera."""
    if c.get('nature') == 'ramene':
        return ('position ramenée dans l’eau, de %s à %s — %s (table %s)'
                % (sexagesimal(c['lat_avant']), sexagesimal(c['lat_apres']),
                   c['motif'], c['table']))
    # Une phrase par coordonnée retouchée, chacune avec sa raison : elles n'ont
    # pas toujours la même force.
    phrases = []
    if c['lat_avant'] != c['lat_apres']:
        phrases.append('latitude %s corrigée en %s — %s'
                       % (sexagesimal(c['lat_avant']), sexagesimal(c['lat_apres']),
                          c['motif']))
    if c.get('lon_avant', c['lon']) != c['lon']:
        phrases.append('longitude %s de Paris corrigée en %s — %s'
                       % (longitude_paris(c['lon_avant']), longitude_paris(c['lon']),
                          c['motif_lon']))
    return '%s (table %s)' % (' ; '.join(phrases), c['table'])


# Deux natures de retouche, qui ne se disent pas de la meme facon :
#   'chiffre' un caractere de la table est faux, et ses voisins le prouvent ;
#   'ramene'  la valeur est juste a la precision de l'epoque pres, mais tombe
#             de quelques centaines de metres du mauvais cote du trait de cote.
CORRECTIONS = [
    {
        'date': '1802-04-13',
        'navire': 'le Géographe',
        'lon': 138.3094, 'lat_avant': -32.2000, 'lat_apres': -35.2000,
        'nature': 'chiffre',
        'table': '14, p. 499',
        'motif': "les quatre relevés voisins vont de 35°03\u2032 à 35°40\u2032 et "
                 "la remarque de la veille dit « Entré dans le golfe Joséphine » ; "
                 "la valeur portée placerait le navire à 350 km dans les terres. "
                 "Le 5 a été lu 2",
    },
    {
        'date': '1803-01-02',
        'navire': 'les corvettes',
        'nature': 'ramene',
        'lon': 137.9200, 'lon_avant': 137.9286,
        'lat_avant': -35.8747, 'lat_apres': -35.8819,
        'table': '18, p. 513',
        'motif': "Baudin observe lui-même ce jour-là une latitude de 35°52'6\u2033, "
                 "qui confirme la table ; c'est la longitude, tirée de la montre, "
                 "qui manque l'eau. Le récit place l'île des Kangourous au Nord "
                 "et la côte rangée « à deux milles et souvent moins » : le "
                 "relevé est ramené de 1,1 km vers le Sud, dans l'eau la plus "
                 "proche du côté où se tenait le navire",
    },
    # Traversée de la ligne, décembre 1800. Les chiffres qui suivent sont bien
    # ceux du livre (p. 477, relue sur le fac-similé), et son errata n'en dit
    # rien : la faute est antérieure à l'impression ou s'y est glissée.
    {
        'date': '1800-12-09',
        'navire': 'les corvettes',
        'nature': 'chiffre',
        'lat_avant': 2.4000, 'lat_apres': 2.4000,
        'lon_avant': ouest_de_paris(21, 27, 48),
        'lon': ouest_de_paris(21, 57, 48),
        'table': '2, p. 477',
        'motif_lon': "Breton note ce jour-là 22°6\u20326\u2033 à la montre n° 38, et le "
                     "Géographe signale 22°6\u2032 au Naturaliste (journal de Hamelin). "
                     "La valeur imprimée s'écarte de Breton de 38\u2032, contre 10\u2032 la veille et "
                     "1\u2032 le surlendemain. Un 5 a sans doute été pris pour un 2",
    },
    {
        'date': '1800-12-10',
        'navire': 'les corvettes',
        'nature': 'chiffre',
        'lat_avant': 1.3667, 'lat_apres': 1.3667,
        'lon_avant': ouest_de_paris(20, 2, 2),
        'lon': ouest_de_paris(22, 2, 2),
        'table': '2, p. 477',
        'motif_lon': "position estimée, faute de soleil à midi ; Breton estime de son "
                     "côté 22°6\u203212\u2033. La valeur imprimée ferait courir aux "
                     "corvettes 205 milles vers l'ouest le lendemain, malgré une nuit "
                     "passée en grande partie en calme. Un 2 a sans doute été pris "
                     "pour un 0",
    },
    {
        'date': '1800-12-12',
        'navire': 'les corvettes',
        'nature': 'chiffre',
        'lat_avant': -0.31667, 'lat_apres': 0.31667,
        'lon_avant': ouest_de_paris(23, 40, 29),
        'lon': ouest_de_paris(24, 40, 29),
        'table': '2, p. 477',
        'motif': "à midi la ligne n'est pas encore coupée : la remarque de la table "
                 "place le passage à 6 h du soir, et Baudin observe 0°18\u203256\u2033 de "
                 "latitude nord. La mention « Sud » est imprimée une ligne trop haut",
        'motif_lon': "correction probable : les montres de Baudin donnent 24°48\u2032. "
                     "La valeur imprimée s'en écarte de 1°8\u2032, contre moins de 15\u2032 la veille "
                     "et le lendemain. La remarque, qui porte 23°37\u2032 au passage de "
                     "la ligne, est laissée telle qu'imprimée",
    },
]


def sexagesimal(lat):
    """La latitude comme la porte une table : degrés, minutes, hémisphère."""
    hemisphere = 'S' if lat < 0 else 'N'
    minutes = round(abs(lat) * 60)
    return '%d°%02d\u2032 %s' % (minutes // 60, minutes % 60, hemisphere)


def longitude_paris(lon):
    """La longitude comme l'imprime une table : comptée de Paris, à la seconde."""
    depuis_paris = lon - PARIS
    secondes = round(abs(depuis_paris) * 3600)
    return '%d°%d\u2032%d\u2033 %s' % (secondes // 3600, secondes // 60 % 60, secondes % 60,
                                 'O' if depuis_paris < 0 else 'E')


def deplace_sommet(gj, navire, avant, apres):
    """Fait suivre la trajectoire du navire, qui repasse par chaque relevé.

    La carte retrace la route depuis les points, mais les LineString sont lues
    par commun/scripts/contournements.py et par qui ouvre le fichier ailleurs."""
    n = 0
    for f in gj['features']:
        if f['geometry']['type'] != 'LineString' or f['properties'].get('navire') != navire:
            continue
        coords = f['geometry']['coordinates']
        for i, sommet in enumerate(coords):
            if sommet == avant:
                coords[i] = list(apres)
                n += 1
    return n


def main():
    gj = json.load(io.open(GEOJSON, encoding='utf-8'))
    faits = []
    for f in gj['features']:
        if f['geometry']['type'] != 'Point':
            continue
        p = f['properties']
        for c in CORRECTIONS:
            if p.get('date') != c['date'] or p.get('navire') != c['navire']:
                continue
            lon, lat = f['geometry']['coordinates']
            attendu_lon = c.get('lon_avant', c['lon'])
            # La longitude est comparee au millieme de degre : les tables
            # ne la donnent pas plus finement.
            if abs(lat - c['lat_apres']) < 1e-6 and abs(lon - c['lon']) < 1e-3:
                # Déjà corrigé : on rafraîchit seulement la note, qui a pu
                # changer de formulation.
                p['releve_corrige'] = annotation(c)
                continue
            if abs(lat - c['lat_avant']) > 1e-3 or abs(lon - attendu_lon) > 1e-3:
                print('  ATTENTION %s : position %.4f, %.4f ; attendue %.4f, %.4f — laissé tel quel'
                      % (c['date'], lat, lon, c['lat_avant'], attendu_lon))
                continue
            nouveau = [c['lon'], c['lat_apres']]
            sommets = deplace_sommet(gj, c['navire'], [lon, lat], nouveau)
            f['geometry']['coordinates'] = nouveau
            p['releve_corrige'] = annotation(c)
            faits.append((c, sommets))

    print('relevés corrigés : %d' % len(faits))
    for c, sommets in faits:
        print('   %s  %-14s  lat %.4f -> %.4f  lon %.4f -> %.4f  (%d sommet(s) de trajectoire)'
              % (c['date'], c['navire'], c['lat_avant'], c['lat_apres'],
                 c.get('lon_avant', c['lon']), c['lon'], sommets))

    if '--ecrire' in sys.argv:
        json.dump(gj, io.open(GEOJSON, 'w', encoding='utf-8'), ensure_ascii=False)
        print('\n-> %s mis à jour' % os.path.relpath(GEOJSON, RACINE))
    else:
        print('\n(simulation — relancer avec --ecrire)')


if __name__ == '__main__':
    main()
