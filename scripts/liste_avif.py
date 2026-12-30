#!/usr/bin/env python3
"""Dresse data/img_avif.json : les illustrations qui ont un aperçu AVIF.

La carte lit cette liste une fois, au lieu de demander au serveur, à chaque
fiche ouverte, si l'aperçu existe. À relancer quand un aperçu est ajouté ou
retiré ; telecharg_img.py le fait de lui-même.

Usage : python3 scripts/liste_avif.py [racine du site]
"""
import json
import sys
from pathlib import Path


def ecrit_liste(racine: Path) -> int:
    noms = sorted(f.name for f in (racine / "img_telecharg").glob("*_Img*.avif"))
    (racine / "data" / "img_avif.json").write_text(
        json.dumps(noms, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return len(noms)


if __name__ == "__main__":
    site = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent
    print(f"{ecrit_liste(site)} aperçus AVIF listés")
