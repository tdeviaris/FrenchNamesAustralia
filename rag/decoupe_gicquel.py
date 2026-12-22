#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Découpe le journal de Pierre-Guillaume Gicquel par mois et par journée.

La transcription de Sydney (5JJ55) donnait un seul fichier de 356 000 signes.
Une fois débité en morceaux par OpenAI, aucun ne disait plus de qui il était ni
de quel jour : interrogé sur Gicquel, l'assistant répondait qu'il ne trouvait
rien. Chaque journée porte ici un titre qui nomme l'auteur, le navire et la
date, comme les journaux du site.

- Le journal nautique (19 octobre 1800 - 17 mars 1801) : un fichier par mois,
  un titre par journée. La journée de mer va de midi à midi, et ses heures se
  comptent de 1 à 24 depuis midi : on garde donc les deux dates.
- Le reste (armement au Havre, notes de traversée, île de France, retour,
  lettres) n'est pas chronologique : un fichier par partie, un titre par
  paragraphe daté.

Les dates sont calculées depuis le calendrier républicain. Quand la date entre
crochets de la transcription en diffère, une note le dit ; le texte n'est
jamais retouché.

Appelé par convertir_sources.py ; lit et remplace corpus/journaux/sydney_gicquel.md.
"""
import datetime
import glob
import os
import re
import unicodedata

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENTREE = os.path.join(RACINE, 'rag', 'corpus', 'journaux', 'sydney_gicquel.md')
SORTIE = os.path.join(RACINE, 'rag', 'corpus', 'journaux_dates')

JOURNAL = 'Journal de Pierre-Guillaume Gicquel (le Géographe)'
SOURCE = ('Baudin Legacy Project, https://baudin.sydney.edu.au/journals/ '
          '(gicquel.pdf)')
MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août',
        'septembre', 'octobre', 'novembre', 'décembre']
REPUBLICAIN = ['vendemiaire', 'brumaire', 'frimaire', 'nivose', 'pluviose', 'ventose',
               'germinal', 'floreal', 'prairial', 'messidor', 'thermidor', 'fructidor']
EPOQUES = {8: datetime.date(1799, 9, 23), 9: datetime.date(1800, 9, 23),
           10: datetime.date(1801, 9, 23)}  # le 1er vendémiaire de chaque an
AN_9 = EPOQUES[9]
LONGUEUR = 1800                            # au-delà, on répète le titre

JOURNEE = re.compile(
    r'^(?:Depart )?Du (\d+)(?:\.?er)?\.? ?(?:([A-Za-zé]+)(?: an 9e)? )?au (\d+)[.e r]* ?'
    r'(?:([A-Za-zé]+) ?([A-Za-z]+)?)[^\[\n]*\[([^\]]*180[01])\]', re.M)
ARRIVEE = re.compile(r'^Du 26 Ventose an 9e \[17 mars 1801\]', re.M)

# Les parties qui suivent le journal nautique : repère, nom de fichier, titre.
PARTIES = [
    (r'^\[281\]$', 'teneriffe_observations', 'observations à Ténériffe, novembre 1800'),
    (r'^\[287\]$', 'armement_havre', "journal d'armement et de rade au Havre, juin à octobre 1800"),
    (r'^Le 27 \[vendémiaire, 19 octobre 1800\]', 'notes_traversee',
     'notes et observations de la traversée, octobre 1800 à mars 1801'),
    (r'^Le 26 \[ventose, 17 mars 1801\]', 'ile_de_france',
     "séjour à l'île de France (Maurice), mars à octobre 1801"),
    (r'^\[\* ?\] Cenest que le 3 frimaire', 'retour_en_france',
     'retour en France, novembre 1801 à février 1802'),
    (r'^\* Paris Le 6 Prairial an 8', 'lettres', 'lettres reçues et envoyées, 1800-1801'),
]
DATE_PARAGRAPHE = re.compile(
    r'^(?:\[?\* ?\]? ?)?(?:(?:Du|Le|Depuis Le|Paris [Ll]e|Ile de france Le) )'
    r'[^\[\n]{0,60}\n?[^\[\n]{0,60}\[([^\]]{4,60}?180[012])\]', re.M)


def sans_accent(t):
    return unicodedata.normalize('NFKD', t).encode('ascii', 'ignore').decode().lower()


def jour(d, avec_annee=True):
    n = '1er' if d.day == 1 else str(d.day)
    return f'{n} {MOIS[d.month - 1]}' + (f' {d.year}' if avec_annee else '')


def date_calculee(passage, crochets):
    """La date grégorienne d'un paragraphe, tirée de son quantième républicain.

    Les transcripteurs ont oublié les cinq jours complémentaires en remontant
    dans l'an VIII : toutes leurs dates d'avant le 23 septembre 1800 tombent
    cinq jours trop tard (12 prairial an VIII = 1er juin, et non 6 juin).
    """
    t = sans_accent(passage)
    t = t.replace('le sept ', 'le 7 ')     # « Le Sept vendemiaire an 9 »
    t = re.sub(r'1\.?er consul', 'consul', t)  # « Le 1.er Consul Est arrivé… »
    n = re.search(r'\d+', t[:t.index('[', 4)])
    mois = next((x for x in REPUBLICAIN if x in t), None)
    complementaire = 'complementaire' in t
    if n and not mois and not complementaire:
        # « Le 13. [5 septembre 1800] » : le mois est sous-entendu, le décalage
        # de cinq jours reste.
        lu = re.search(r'(\d+)(?:er)? (juin|juillet|aout|septembre) 1800', sans_accent(crochets))
        if lu:
            d = datetime.date(1800, [sans_accent(m) for m in MOIS].index(lu.group(2)) + 1,
                              int(lu.group(1)))
            if d < AN_9:
                return d - datetime.timedelta(days=5)
    if not n or not (mois or complementaire):
        return None
    if complementaire:
        rang, an = 360, 8 if '1800' in crochets else 9
    else:
        rang = 30 * REPUBLICAIN.index(mois)
        if '1800' in crochets:
            an = 9 if REPUBLICAIN.index(mois) < 4 else 8
        elif '1802' in crochets or REPUBLICAIN.index(mois) < 1:
            an = 10
        else:
            an = 10 if mois == 'frimaire' else 9
    return EPOQUES[an] + datetime.timedelta(days=rang + int(n.group(0)) - 1)


def tranches(texte):
    """Coupe un long passage à des fins de paragraphe, sans rien perdre."""
    sortie, courant = [], ''
    for bloc in re.split(r'(?<=\n\n)', texte):
        if courant.strip() and len(courant) + len(bloc) > LONGUEUR:
            sortie.append(courant)
            courant = ''
        courant += bloc
    if courant:
        sortie.append(courant)
    return sortie


def section(titre, intro, texte):
    lignes = []
    for i, t in enumerate(tranches(texte)):
        suite = ' (suite)' if i else ''
        lignes.append(f'## {titre}{suite}\n\n{intro}\n\n{t.strip()}\n')
    return '\n'.join(lignes)


def ecrit(nom, titre, corps, mois=None):
    entete = ['---', f'titre: "{JOURNAL} — {titre}"', 'auteur: "Pierre-Guillaume Gicquel"',
              'langue: fr', f'source: "{SOURCE}"', 'cote: "ANF Marine 5JJ55"',
              'expedition: "Baudin"', 'navire: "le Géographe"']
    if mois:
        entete.append(f'mois: "{mois}"')
    entete += ['---', '', f'# {JOURNAL} — {titre}', '', '']
    with open(os.path.join(SORTIE, f'gicquel_{nom}.md'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(entete) + corps)


def decoupe():
    if not os.path.exists(ENTREE):
        return
    with open(ENTREE, encoding='utf-8') as f:
        brut = f.read()
    corps = brut[brut.index('[page 1]'):]

    # 1. Les bornes : début de chaque journée, arrivée, puis chaque partie.
    journees = []
    for m in JOURNEE.finditer(corps):
        if ARRIVEE.search(corps) and m.start() > ARRIVEE.search(corps).start():
            break
        mots = [sans_accent(x) for x in (m.group(2), m.group(4), m.group(5)) if x]
        mois = next((x for x in mots if x in REPUBLICAIN), None)
        if mois is None:
            raise SystemExit(f'Gicquel : mois introuvable dans « {m.group(0)} »')
        depart = int(m.group(1))
        rang = REPUBLICAIN.index(mois)
        # « Du 30 au 1er Brumaire » : le mois lu est celui de l'arrivée.
        if depart == 30 and not (m.group(2) and sans_accent(m.group(2)) in REPUBLICAIN):
            rang -= 1
        d = AN_9 + datetime.timedelta(days=30 * rang + depart - 1)
        journees.append((m.start(), d, m.group(6)))
    for (_, a, _), (_, b, _) in zip(journees, journees[1:]):
        if b <= a:
            raise SystemExit(f'Gicquel : journées en désordre, {a} puis {b}')

    arrivee = ARRIVEE.search(corps).start()
    bornes = []
    for motif, nom, titre in PARTIES:
        trouve = [x.start() for x in re.finditer(motif, corps, re.M) if x.start() > arrivee]
        if len(trouve) != 1:
            raise SystemExit(f'Gicquel : repère {motif} trouvé {len(trouve)} fois')
        bornes.append((trouve[0], nom, titre))

    os.makedirs(SORTIE, exist_ok=True)
    for ancien in glob.glob(os.path.join(SORTIE, 'gicquel_*.md')):
        os.remove(ancien)
    morceaux = []                          # pour le contrôle final

    # 2. Ce qui précède le premier jour de mer.
    debut = corps[:journees[0][0]]
    morceaux.append(debut)
    titre = 'présentation, correspondance et avertissement'
    ecrit('presentation', titre, section(titre.capitalize(), f'{JOURNAL}, {titre}.', debut))

    # 3. Le journal nautique, mois par mois.
    fins = [j[0] for j in journees[1:]] + [arrivee]
    par_mois, notes = {}, []
    for (pos, d, crochets), fin in zip(journees, fins):
        texte = corps[pos:fin]
        morceaux.append(texte)
        e = d + datetime.timedelta(days=1)
        intro = (f'{JOURNAL}, journée de mer du {jour(d)} à midi au {jour(e)} à midi '
                 f'({d} / {e}). Les heures se comptent de 1 à 24 depuis midi.')
        lus = [int(x) for x in re.findall(r'\d+', crochets) if int(x) < 32]
        if (lus and (lus[0], lus[-1]) != (d.day, e.day)) or \
                any(x in sans_accent(crochets) for x in REPUBLICAIN):
            intro += (f' [La transcription imprime « {crochets} » ; la date républicaine '
                      f'donne {jour(d)}-{jour(e)}.]')
            notes.append((str(d), crochets))
        par_mois.setdefault(str(d)[:7], []).append(
            section(f'Du {jour(d, False)} au {jour(e)} — {d}', intro, texte))
    texte = corps[arrivee:bornes[0][0]]
    morceaux.append(texte)
    par_mois['1801-03'].append(section(
        "17 mars 1801, arrivée à l'île de France — 1801-03-17", f'{JOURNAL}, 17 mars 1801.', texte))
    for mois, sections in par_mois.items():
        a, m = mois.split('-')
        ecrit(mois, f'{MOIS[int(m) - 1]} {a}', '\n'.join(sections), mois)

    # 4. Les autres parties, un titre par paragraphe daté.
    for i, (pos, nom, titre) in enumerate(bornes):
        texte = corps[pos:bornes[i + 1][0] if i + 1 < len(bornes) else len(corps)]
        morceaux.append(texte)
        coupes = [(0, None, None)] + [(m.start(), m.group(1), m.group(0))
                                      for m in DATE_PARAGRAPHE.finditer(texte) if m.start()]
        if texte and DATE_PARAGRAPHE.match(texte):
            m = DATE_PARAGRAPHE.match(texte)
            coupes[0] = (0, m.group(1), m.group(0))
        sections = []
        for j, (p, date, passage) in enumerate(coupes):
            t = texte[p:coupes[j + 1][0] if j + 1 < len(coupes) else len(texte)]
            if not t.strip():
                continue
            alerte = ''
            if date:
                lu = re.sub(r'\s+', ' ', date)
                d = date_calculee(passage, date)
                date = f'{jour(d)} ({d})' if d else lu
                if d and jour(d, False) not in lu and not re.search(rf'\b{d.day}\b', lu):
                    alerte = (f' [La transcription imprime « {lu} » ; la date '
                              f'républicaine donne {jour(d)}.]')
                    notes.append((str(d), lu))
            sections.append(section(
                f'{titre[0].upper()}{titre[1:]}' + (f' — note datée : {date}' if date else ''),
                f'{JOURNAL}, {titre}' + (f' ; passage commençant à la date : {date}.' if date else '.') + alerte,
                t))
        ecrit(nom, titre, '\n'.join(sections))

    if ''.join(morceaux) != corps:
        raise SystemExit('Gicquel : le découpage a perdu du texte, rien n’est remplacé')
    os.remove(ENTREE)
    print(f'  ✂️  Gicquel : {len(journees)} journées de mer, '
          f'{len(par_mois) + len(bornes) + 1} fichiers dans corpus/journaux_dates/ ; '
          f'{len(notes)} dates de la transcription signalées')
    for n in notes:
        print('      ', *n)


if __name__ == '__main__':
    decoupe()
