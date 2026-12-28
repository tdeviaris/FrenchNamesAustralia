#!/usr/bin/env python3
"""Pose la version anglaise (releve_corrige_en) des notes « Relevé corrigé ».

La fiche d'un point de route dit pourquoi sa position a été corrigée
(releve_corrige) ; le site anglais affiche releve_corrige_en. Les notes suivent
quelques formulations, traduites ici une fois pour toutes ; les notes uniques
sont traduites en entier. Une note sans traduction arrête le script : il faut
ajouter sa formulation ci-dessous. Les nombres sont comparés d'une langue à
l'autre.

    python3 scripts/traduit_releves_corriges.py            # simulation
    python3 scripts/traduit_releves_corriges.py --ecrire

À relancer après toute modification de releve_corrige.
"""
import json
import os
import re
import sys

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Chaque fichier garde ses séparateurs, pour que le diff ne porte que les notes.
FICHIERS = {
    'data/baudin_parcours.geojson': (', ', ': '),
    'data/dentrecasteaux_parcours.geojson': (',', ':'),
}

MOIS = {'avril': 'April', 'mai': 'May', 'février': 'February'}

# (motif français, anglais) : la note entière est un enchaînement de ces morceaux.
MORCEAUX = [
    (r"latitude des tables conservée ; ", r"latitude of the tables kept; "),
    (r"longitude réduite de ([\d,]+°), comme la carte de Freycinet recalée sur la côte moderne de la Tasmanie",
     r"longitude reduced by \1, in line with Freycinet’s chart as realigned to the modern coast of Tasmania"),
    (r"longitude réduite de ([\d,]+°), écart mesuré le 27 février entre les tables et les relèvements notés par Hamelin",
     r"longitude reduced by \1, the difference measured on 27 February between the tables and the bearings noted by Hamelin"),
    (r" ; point ramené de 1 à 2 km à l'est, au mouillage devant le cap Kéraudren",
     r"; point moved 1 to 2 km east, to the anchorage off Cape Keraudren"),
    (r"longitude ramenée au milieu du canal, devant le cap Le Grand",
     r"longitude brought back to the middle of the channel, off Cape Le Grand"),
    (r"longitude déduite du relèvement de la pointe sud de l'île Maria par Hamelin",
     r"longitude deduced from Hamelin’s bearing of the southern point of Maria Island"),
    (r"longitude déduite des relèvements notés par Hamelin à midi \(cap Frédéric-Hendrik, cap Pillar, île Maria\)",
     r"longitude deduced from the bearings noted by Hamelin at noon (Cape Frederick Hendrick, Cape Pillar, Maria Island)"),
    (r"mouillage placé d'après les relèvements notés par Hamelin : île aux Perdrix à l'ouest, à 1 mille",
     r"anchorage placed from the bearings noted by Hamelin: Partridge Island to the west, 1 mile off"),
    (r"mouillage placé d'après les relèvements notés par Hamelin \(île du Satellite, pointe de Riche, île Verte\)",
     r"anchorage placed from the bearings noted by Hamelin (Satellite Island, Pointe de Riche, Green Island)"),
    (r"mouillage placé d'après les relèvements notés par Hamelin : à 1 mille au nord-est de la pointe Gicquel",
     r"anchorage placed from the bearings noted by Hamelin: 1 mile north-east of Pointe Gicquel"),
    (r"position placée d'après les relèvements notés par Hamelin à midi \(caps de la Direction, de la Sortie et Trobriand\)",
     r"position placed from the bearings noted by Hamelin at noon (Cap de la Direction, Cap de la Sortie and Cap Trobriand)"),
    (r"\. Position publiée dans les tables : (\S+) S, (\S+) E de Paris, trop à l'est",
     r". Position published in the tables: \1 S, \2 E of Paris, too far east"),
    (r"longitude d’estime redressée de (\S+) vers l’ouest : l’écart relevé le (\d+) (avril|mai) par les distances lunaires"
     r"( de Saint-Cricq)? — (\S+) — a été réparti sur les jours d’estime depuis la précédente observation, le (\d+) (avril|mai)",
     lambda m: "dead-reckoning longitude corrected by %s to the west: the difference found on %s %s by %slunar distances"
               " — %s — was spread over the days of dead reckoning since the previous observation, on %s %s"
               % (m[1], m[2], MOIS[m[3]], 'Saint-Cricq’s ' if m[4] else '', m[5], m[6], MOIS[m[7]])),
    (r"longitude 33°50′ O du méridien de Paris, reprise telle quelle du 24 avril dans le journal anonyme : "
     r"valeur interpolée entre celles des 25 et 27 avril, dont les latitudes observées se suivent sans à-coup ; ",
     r"longitude 33°50′ W of the Paris meridian, repeated unchanged from 24 April in the anonymous journal: "
     r"value interpolated between those of 25 and 27 April, whose observed latitudes follow on smoothly; "),
    (r"longitude reportée depuis le dernier point du journal anonyme, le 21 mai, d’après les chemins quotidiens d’Hamelin : "
     r"son estime se faisait alors quelque 2° trop à l’est, erreur qu’il constate lui-même le 26 mai — 2°28′, soit 83 milles",
     r"longitude carried forward from the last position in the anonymous journal, on 21 May, using Hamelin’s daily runs: "
     r"his dead reckoning was then some 2° too far east, an error he notes himself on 26 May — 2°28′, or 83 miles"),
    (r"latitude 32°12′ S corrigée en 35°12′ S — les quatre relevés voisins vont de 35°03′ à 35°40′ et la remarque de la veille dit "
     r"« Entré dans le golfe Joséphine » ; la valeur portée placerait le navire à 350 km dans les terres\. "
     r"Le 5 a été lu 2 \(table 14, p\. 499\)",
     r"latitude 32°12′ S corrected to 35°12′ S — the four neighbouring readings range from 35°03′ to 35°40′ and the previous day’s "
     r"remark says “Entered Golfe Joséphine”; the value given would place the ship 350 km inland. "
     r"The 5 was read as 2 (table 14, p. 499)"),
    (r"position ramenée dans l’eau, de 35°52′ S à 35°53′ S — Baudin observe lui-même ce jour-là une latitude de 35°52'6″, "
     r"qui confirme la table ; c'est la longitude, tirée de la montre, qui manque l'eau\. Le récit place l'île des Kangourous "
     r"au Nord et la côte rangée « à deux milles et souvent moins » : le relevé est ramené de 1,1 km vers le Sud, dans l'eau la plus "
     r"proche du côté où se tenait le navire \(table 18, p\. 513\)",
     r"position moved back into the water, from 35°52′ S to 35°53′ S — Baudin himself observed a latitude of 35°52'6″ that day, "
     r"which confirms the table; it is the longitude, taken from the timekeeper, that falls on land. The narrative places Kangaroo Island "
     r"to the north and the coast followed “at two miles and often less”: the reading is moved 1.1 km south, to the nearest water "
     r"on the side where the ship was (table 18, p. 513)"),
    (r"longitude 21°27′48″ O de Paris corrigée en 21°57′48″ O — Breton note ce jour-là 22°6′6″ à la montre n° 38, et le Géographe "
     r"signale 22°6′ au Naturaliste \(journal de Hamelin\)\. La valeur imprimée s'écarte de Breton de 38′, contre 10′ la veille et "
     r"1′ le surlendemain\. Un 5 a sans doute été pris pour un 2 \(table 2, p\. 477\)",
     r"longitude 21°27′48″ W of Paris corrected to 21°57′48″ W — that day Breton notes 22°6′6″ by timekeeper no. 38, and the Géographe "
     r"signals 22°6′ to the Naturaliste (Hamelin’s journal). The printed value differs from Breton by 38′, against 10′ the day before and "
     r"1′ two days later. A 5 was probably mistaken for a 2 (table 2, p. 477)"),
    (r"longitude 20°2′2″ O de Paris corrigée en 22°2′2″ O — position estimée, faute de soleil à midi ; Breton estime de son côté "
     r"22°6′12″\. La valeur imprimée ferait courir aux corvettes 205 milles vers l'ouest le lendemain, malgré une nuit passée en "
     r"grande partie en calme\. Un 2 a sans doute été pris pour un 0 \(table 2, p\. 477\)",
     r"longitude 20°2′2″ W of Paris corrected to 22°2′2″ W — dead-reckoning position, there being no sun at noon; Breton’s own reckoning "
     r"gives 22°6′12″. The printed value would have the corvettes run 205 miles to the west by the next day, despite a night spent "
     r"largely becalmed. A 2 was probably mistaken for a 0 (table 2, p. 477)"),
    (r"latitude 0°19′ S corrigée en 0°19′ N — à midi la ligne n'est pas encore coupée : la remarque de la table place le passage à "
     r"6 h du soir, et Baudin observe 0°18′56″ de latitude nord\. La mention « Sud » est imprimée une ligne trop haut ; ",
     r"latitude 0°19′ S corrected to 0°19′ N — at noon the line had not yet been crossed: the table’s own remark puts the crossing at "
     r"6 in the evening, and Baudin observes a latitude of 0°18′56″ north. The word “Sud” (South) is printed one row too high; "),
    (r"longitude 23°40′29″ O de Paris corrigée en 24°40′29″ O — correction probable : les montres de Baudin donnent 24°48′\. "
     r"La valeur imprimée s'en écarte de 1°8′, contre moins de 15′ la veille et le lendemain\. La remarque, qui porte 23°37′ au passage "
     r"de la ligne, est laissée telle qu'imprimée \(table 2, p\. 477\)",
     r"longitude 23°40′29″ W of Paris corrected to 24°40′29″ W — probable correction: Baudin’s timekeepers give 24°48′. "
     r"The printed value differs from them by 1°8′, against less than 15′ the day before and the day after. The remark, which gives 23°37′ "
     r"for the crossing of the line, is left as printed (table 2, p. 477)"),
    (r"position ramenée à la sortie nord du canal d'Entrecasteaux, franchie « vers midi » \(Labillardière, t\. I, p\. 190\) "
     r"et tracée sur la carte de Beautemps-Beaupré\. La table de Rossel \(p\. 531\) ne donne qu'une estime, 43°10′ S et 145°25′ E de Paris, "
     r"soit 147°45′ E de Greenwich ; le raccord automatique des longitudes la reportait de 0,75° vers l'ouest, jusque dans la rivière Huon",
     r"position moved to the northern exit of the D’Entrecasteaux Channel, passed “around noon” (Labillardière, vol. I, p. 190) "
     r"and drawn on Beautemps-Beaupré’s chart. Rossel’s table (p. 531) gives only a dead-reckoning position, 43°10′ S and 145°25′ E of Paris, "
     r"or 147°45′ E of Greenwich; the automatic adjustment of longitudes shifted it 0.75° to the west, as far as the Huon River"),
    (r"position ramenée sur la route gravée par Beautemps-Beaupré, à 3,7 km au nord du relevé de Rossel "
     r"\(p\. 543 : latitude observée 43°20′31″ S ; longitude estimée, déjà ajustée de 0,45° vers l'ouest\)",
     r"position moved onto the track engraved by Beautemps-Beaupré, 3.7 km north of Rossel’s reading "
     r"(p. 543: observed latitude 43°20′31″ S; estimated longitude, already adjusted by 0.45° to the west)"),
    (r"longitude de la montre marine donnée par le récit de Rossel \(t\. I, p\. 47\) : 142°17′26″ E de Paris à midi, soit 144°37′40″ "
     r"E de Greenwich\. La table \(p\. 531\) ne porte que l'estime, 140°55′ E de Paris, soit 143°15′ E de Greenwich, trop à l'ouest",
     r"longitude by marine chronometer, given in Rossel’s narrative (vol. I, p. 47): 142°17′26″ E of Paris at noon, or 144°37′40″ E "
     r"of Greenwich. The table (p. 531) gives only the dead-reckoning longitude, 140°55′ E of Paris, or 143°15′ E of Greenwich, "
     r"which is too far west"),
    (r"longitude ramenée de 0,15° vers l'ouest, sur la route gravée des frégates\. La table de Rossel \(p\. 543\) donne 144°42′26″ E "
     r"de Paris, soit 147°2′40″ E de Greenwich ; mais à midi Labillardière relève Mewstone à l'O\. 16°30′ S\., Eddystone au "
     r"S\.-S\.-E\. et la côte à 3 km au N\.-N\.-O\., ce qui place les frégates près du cap Sud-Est\. La latitude observée est "
     r"conservée",
     r"longitude moved 0.15° to the west, onto the engraved track of the frigates. Rossel’s table (p. 543) gives 144°42′26″ E of "
     r"Paris, or 147°2′40″ E of Greenwich; but at noon Labillardière took bearings of Mewstone at W 16°30′ S, Eddystone to the SSE "
     r"and the coast 3 km to the NNW, which places the frigates near South East Cape. The observed latitude is kept"),
    (r"latitude ramenée sur la route gravée des frégates, au nord de l'île\. La table de Rossel \(p\. 545\) ne donne qu'une estime, "
     r"10°44′ S, qui tombe à terre ; or ce jour-là les frégates longent de près la côte septentrionale de Santa-Cruz, sans entrer "
     r"dans la baie Trévanion \(t\. I, p\. 375-380\)",
     r"latitude moved onto the engraved track of the frigates, north of the island. Rossel’s table (p. 545) gives only a "
     r"dead-reckoning latitude, 10°44′ S, which falls on land; on that day the frigates were sailing close along the northern coast "
     r"of Santa Cruz, without entering Trevanion Bay (vol. I, pp. 375-380)"),
    (r"latitude ramenée sur la route gravée des frégates\. La table de Rossel \(p\. 545\) ne donne qu'une latitude estimée, 11°9′ S "
     r"; le lendemain, la hauteur du soleil fit connaître que les courants avaient porté les frégates de 28′ vers le nord \(t\. I, "
     r"p\. 381\)\. La longitude de la table est conservée",
     r"latitude moved onto the engraved track of the frigates. Rossel’s table (p. 545) gives only a dead-reckoning latitude, 11°9′ "
     r"S; the next day, the sun’s altitude showed that currents had carried the frigates 28′ to the north (vol. I, p. 381). The "
     r"longitude in the table is kept"),
    (r"position ramenée sur la route gravée des frégates\. La table de Rossel \(p\. 545\) ne donne qu'une estime, 10°12′ S et "
     r"160°11′ E de Paris ; or, dans la matinée, les courants portaient les frégates avec violence vers l'est, et elles se "
     r"trouvaient à un peu plus d'une lieue à l'ouest de la pointe sud de l'île des Contrariétés \(t\. I, p\. 389\)",
     r"position moved onto the engraved track of the frigates. Rossel’s table (p. 545) gives only dead reckoning, 10°12′ S and "
     r"160°11′ E of Paris; yet that morning the currents were carrying the frigates strongly eastward, and they lay a little over a "
     r"league west of the southern point of the île des Contrariétés (vol. I, p. 389)"),
    (r"longitude diminuée d'un degré : la table de Rossel \(p\. 547\) imprime 148°57′24″ E de Paris par la montre et 148°37′20″ "
     r"corrigée, sans doute pour 147°57′24″ et 147°37′20″\. Telle quelle, elle placerait les frégates à l'est de la veille, alors "
     r"que l'estime les porte de 32′ vers l'ouest et que le récit les montre dépassant de nouvelles îles en gouvernant au Sud-Ouest "
     r"\(t\. I, p\. 425-426\)\. Corrigée, la position tombe sur la route gravée",
     r"longitude reduced by one degree: Rossel’s table (p. 547) prints 148°57′24″ E of Paris by chronometer and 148°37′20″ "
     r"corrected, probably for 147°57′24″ and 147°37′20″. As printed, it would place the frigates east of the previous day’s "
     r"position, whereas dead reckoning carries them 32′ westward and the account has them passing new islands while steering "
     r"south-west (vol. I, pp. 425-426). Once corrected, the position falls on the engraved track"),
]


def traduit(note):
    reste, sortie = note, ''
    while reste:
        for motif, anglais in MORCEAUX:
            m = re.match(motif, reste)
            if m:
                sortie += anglais(m) if callable(anglais) else m.expand(anglais)
                reste = reste[m.end():]
                break
        else:
            raise SystemExit('Formulation sans traduction : « %s »\n(note : %s)' % (reste, note))
    # Décimales à l'anglaise : 0,06° -> 0.06°
    sortie = re.sub(r'(\d),(\d)', r'\1.\2', sortie)
    fr = sorted(re.findall(r'\d+', note))
    en = sorted(re.findall(r'\d+', sortie))
    if fr != en:
        raise SystemExit('Nombres différents :\n  %s\n  %s' % (note, sortie))
    return sortie


def main():
    for nom, separateurs in FICHIERS.items():
        chemin = os.path.join(RACINE, nom)
        with open(chemin, encoding='utf-8') as f:
            geo = json.load(f)
        total = poses = 0
        for point in geo['features']:
            p = point['properties']
            if not p.get('releve_corrige'):
                continue
            total += 1
            anglais = traduit(p['releve_corrige'])
            if p.get('releve_corrige_en') != anglais:
                p['releve_corrige_en'] = anglais
                poses += 1
        print('%s : %d notes, %d traductions posées ou refaites' % (nom, total, poses))
        if '--ecrire' in sys.argv:
            with open(chemin, 'w', encoding='utf-8') as f:
                json.dump(geo, f, ensure_ascii=False, separators=separateurs)
    if '--ecrire' not in sys.argv:
        print('(simulation — relancer avec --ecrire)')


if __name__ == '__main__':
    main()
