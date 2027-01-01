# Visionneuse des maquettes de navires

Affiche une maquette `.glb` en mer, avec soleil, ombres, matières et reflets. Tout l'habillage est calculé par le navigateur :
aucune image n'est téléchargée et le fichier `.glb` n'est pas modifié.

- `navire-3d.js` : scène, caméra, commandes, calculs faits une fois à l'ouverture (ombres, ombres de contact, sillage).
- `matieres.js` : motifs du bois, de la toile, du cuivre, ciel et mer. C'est ici que se règlent les teintes.
- `navire-3d.min.js` : paquet servi au site (three.js 0.180.0 compris, licence MIT). Ne pas le modifier à la main.

Les matières sont reconnues à leur nom dans le `.glb` (`bois_borde`, `toile`, `pont`…), d'après la table `MATIERES`.

## Refaire le paquet

Dans un dossier de travail hors du site :

```bash
npm install three@0.180.0 esbuild@0.28.2
NODE_PATH=$PWD/node_modules npx esbuild <site>/lib/navire-3d/navire-3d.js --bundle --minify --format=esm --target=es2021 --legal-comments=eof --outfile=<site>/lib/navire-3d/navire-3d.min.js
```

Changer ensuite le `?v=` de `VISIONNEUSE` dans `legeographe.html` et `lenaturaliste.html`, et celui de `VIEWER_URL`
dans `mcp/navire3d.js` (vue 3D du serveur MCP), puis recopier le paquet dans
`lib/navire-3d/` du site Flinders (page `investigator.html`) et y changer le même numéro.

## Ajouter un navire

Les dimensions (mer, sillage, carène) sont lues dans le modèle, qui doit porter les noms de matières de la table `MATIERES`.
L'option `bordage` donne la courbure des planches d'une muraille noire ; la houle `HOULE` est celle de `mer.py`, graine 12.
