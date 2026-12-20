#!/usr/bin/env python3
"""Verse le Voyage de Dentrecasteaux (rédigé par Rossel, 1808, tome 1) dans les
journaux de l'expédition, à côté de la Relation de Labillardière.

Entrée : data/journal_entrecasteaux.json, une entrée par journée :
  {date: {"pages": [début, fin], "auteur": …, "texte": …}}
  Transcription intégrale des p. 1 à 520 (décembre 2026), faite sur les photos
  de l'exemplaire d'Internet Archive et comparée à celui de Gallica
  (ark:/12148/bpt6k9782601t). Une journée commence à la phrase qui porte la date
  imprimée en marge ; le texte sans date suit la dernière journée datée. Les
  crochets « sic » et « Date incertaine » sont des remarques du site.
Produit : le champ "journal_entrecasteaux" de data/journaux/entrecasteaux_fr.json.
  Les autres champs, et le GeoJSON du parcours, ne sont pas touchés. Rejouable.
L'anglais passe par commun/scripts/traduit_journaux.py (travail entrecasteaux_en).
Usage : python3 scripts/integre_entrecasteaux.py [--ecrire]
"""
import json
import os
import sys

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHAMP = 'journal_entrecasteaux'


def main():
    source = os.path.join(RACINE, 'data', 'journal_entrecasteaux.json')
    cible = os.path.join(RACINE, 'data', 'journaux', 'entrecasteaux_fr.json')
    journal = json.load(open(source, encoding='utf-8'))
    textes = json.load(open(cible, encoding='utf-8'))
    for champs in textes.values():
        champs.pop(CHAMP, None)
    for date, v in journal.items():
        textes.setdefault(date, {})[CHAMP] = v['texte']
    textes = {d: textes[d] for d in sorted(textes) if textes[d]}
    print(f'{len(journal)} journées de récit, {len(textes)} journées au total')
    if '--ecrire' not in sys.argv:
        print('Essai à blanc : relancer avec --ecrire.')
        return
    with open(cible, 'w', encoding='utf-8') as f:
        json.dump(textes, f, ensure_ascii=False, separators=(',', ':'))
    print('✅ écrit')


if __name__ == '__main__':
    main()
