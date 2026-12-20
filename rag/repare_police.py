#!/usr/bin/env python3
"""Répare le texte « décalé » de certains journaux du Baudin Legacy Project.

Quatre PDF de l'université de Sydney (Henri de Freycinet, Bougainville, et les
deux journaux de Maurouard) composent une partie du texte -- titres, tables,
passages entiers -- dans une police sans table Unicode. Le texte qu'on en tire
est décalé de 29 positions : « /HV %DWLPHQV » pour « Les Batimens », l'espace
devenant le caractère de contrôle \\x03, le point \\x11, la virgule \\x0f, les
chiffres \\x13 à \\x1c. Les lettres accentuées ont leurs propres codes
(p = é, q = è, r = ê…), et l'apostrophe devient ¶.

On décode mot par mot :
  - un mot qui touche une espace décalée (\\x03) ou contient un contrôle est
    décalé, sauf s'il contient des minuscules ordinaires ;
  - un mot isolé n'est décodé que si le résultat est français et le mot
    d'origine ne l'est pas ;
  - un mot où la police change en route (FDSne = capne, avRQV = avons) est
    décodé segment par segment, sous contrôle du vocabulaire.
Le vocabulaire de contrôle est tiré des journaux sains du corpus. La table des
accents a été établie sur les quatre fichiers et vérifiée sur l'image des PDF,
qui donne aussi ± pour – et « pour … dans ces fichiers.

    python3 rag/repare_police.py            # répare les fichiers touchés
    python3 rag/repare_police.py --essai    # dit seulement ce qui serait réparé

convertir_sources.py l'appelle de lui-même après la conversion.
"""
import collections
import glob
import itertools
import os
import re
import sys

ICI = os.path.dirname(os.path.abspath(__file__))
JOURNAUX = os.path.join(ICI, 'corpus', 'journaux')

ACC = {'p': 'é', 'q': 'è', 'r': 'ê', 'k': 'â', 'o': 'ç', 's': 'ë', 'v': 'î',
       'j': 'à', '¶': '’', 'ó': '¼'}
GAR = r"[!-,/-\]¶]"            # caractères décalés (tiret et point à part)
CONTROLE = r"[\x04-\x08\x0b-\x1e]"
NUM = re.compile(r"^[\[\(]?[NSEOnseo\.\d°º'\"¼½,;:\-/\)\]]+$")


def touche(texte):
    return '\x03' in texte


def vocabulaire():
    vocab = collections.Counter()
    for f in glob.glob(os.path.join(JOURNAUX, '*.md')):
        texte = open(f, encoding='utf-8').read()
        if touche(texte):
            continue
        for w in re.findall(r"[A-Za-zÀ-ÿœ]+", texte):
            if w.islower() or (w[0].isupper() and w[1:].islower()):
                vocab[w.lower()] += 1
    return vocab


def dec(w):
    """Décode un mot décalé. Le point reste littéral (un K décalé est rare en
    français) ; le tiret n'est un J qu'en tête de mot (J’ai, Jackson), sinon
    c'est une vraie ponctuation (pousse-pied, vis-à-vis)."""
    out = []
    for c in w:
        if c in ACC:
            out.append(ACC[c])
        elif c == '-':
            out.append('J' if not out or not out[-1].isalpha() else '-')
        elif '\x03' <= c <= ']' and c not in '\n\t.':
            out.append(chr(ord(c) + 29))
        else:
            out.append(c)
    return ''.join(out)


def ordinaire(w):
    """Contient des minuscules qui ne sont pas des codes d'accents."""
    minuscules = set(re.findall(r"[a-z]", w))
    return bool(minuscules) and not minuscules <= set(ACC)


class Reparateur:
    def __init__(self, vocab):
        self.vocab = vocab

    def score(self, s):
        ws = re.findall(r"[A-Za-zÀ-ÿœ]+", s)
        if not ws:
            return 0.5 if NUM.match(s) else 0
        return sum(1 for w in ws if w.lower() in self.vocab or len(w) == 1) / len(ws)

    def isole(self, p):
        """Mot sans contact avec la police décalée : décodé sur forte présomption."""
        if ordinaire(p) or re.fullmatch(r"[\d\s.,;:/'\"°º\-\[\]()]+", p):
            return p
        d = dec(p)
        lettres = re.findall(r"[A-Za-zÀ-ÿœ]+", d)
        if sum(len(w) for w in lettres) >= 3 and self.score(d) == 1 and self.score(p) < 0.5:
            return d
        return p

    def ligne(self, l):
        if not re.search(r"[\x03-\x08\x0b-\x1e]", l):
            return ' '.join(self.isole(m) for m in l.split(' '))
        mots = re.split(r"(\x03 ?| )", l)
        out = []
        for i, m in enumerate(mots):
            if i % 2:
                out.append(' ')
                continue
            voisin = ((i > 0 and mots[i - 1].startswith('\x03')) or
                      (i + 1 < len(mots) and mots[i + 1].startswith('\x03')))
            controle = re.search(CONTROLE, m)
            if ordinaire(m) and not controle:
                out.append(m)
            elif voisin or controle:
                out.append(dec(m))
            else:
                out.append(self.isole(m))
        return ''.join(out).rstrip()

    def mixte(self, w):
        """Mot où la police change en cours de route."""
        if not (re.search(r"[A-Z]{2}", w) or re.search(r"[A-Z][a-z]|[a-z][A-Z]", w)):
            return w
        if self.score(w) == 1:
            return w
        choix = []
        for g in re.findall(GAR + r"+|[a-z]|[^!-,.-\]¶a-z]+", w):
            if re.fullmatch(GAR + "+", g):
                choix.append([g, dec(g)])
            elif g in ACC:
                choix.append([g, ACC[g]])
            else:
                choix.append([g])
        if sum(len(c) > 1 for c in choix) > 10:
            return w
        for combo in itertools.product(*choix):
            cand = ''.join(combo)
            mots = re.findall(r"[A-Za-zÀ-ÿœ]+", cand)
            if (cand != w and mots and all(m.lower() in self.vocab for m in mots)
                    and not re.search(r"[a-zà-ÿ][A-Z]", cand)):
                return cand
        return w

    def texte(self, t):
        res = '\n'.join(self.ligne(l) for l in t.split('\n'))
        # élisions dont seule la consonne est décalée : O¶est = l’est
        res = re.sub(r"(?<![A-Za-zÀ-ÿ])([!-,.-\]])¶", lambda m: dec(m.group(1)) + '’', res)
        res = res.replace('¶', '’')
        res = re.sub(r"\S+", lambda m: self.mixte(m.group(0)), res)
        return res.replace('±', '–').replace('«', '…')


def repare_corpus(essai=False):
    touches = [f for f in sorted(glob.glob(os.path.join(JOURNAUX, '*.md')))
               if touche(open(f, encoding='utf-8').read())]
    if not touches:
        print('🔤 Police décalée : aucun fichier touché.')
        return
    r = Reparateur(vocabulaire())
    print('🔤 Police décalée :')
    for f in touches:
        avant = open(f, encoding='utf-8').read()
        n = avant.count('\x03')
        if essai:
            print(f'   à réparer : {os.path.basename(f)} ({n} espaces décalées)')
            continue
        with open(f, 'w', encoding='utf-8') as sortie:
            sortie.write(r.texte(avant))
        print(f'   ✅ {os.path.basename(f)} ({n} espaces décalées)')


if __name__ == '__main__':
    repare_corpus('--essai' in sys.argv)
