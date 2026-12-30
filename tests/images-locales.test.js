import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const racine = new URL('../', import.meta.url);
const lit = (chemin) => JSON.parse(readFileSync(new URL(chemin, racine), 'utf8'));
const alias = lit('data/img_alias.json');
const copie = (code, suffixe) => {
  const nom = `${code}_${suffixe}.jpg`;
  return new URL(`img_telecharg/${alias[nom] || nom}`, racine);
};
// L'adresse d'où vient chaque copie : si elle a changé, la fiche ignore la copie.
const origines = lit('data/img_sources.json');
const lieux = ['baudin', 'entrecasteaux'].flatMap((nom) => lit(`data/${nom}.json`));

// Ces illustrations attendent encore leur copie : leur site refuse les
// téléchargements automatiques. Retirer un code d'ici dès sa copie en place.
const EN_ATTENTE = new Set([
  'Baudin324', 'Baudin329', 'Baudin330', 'Baudin333', 'Baudin341', 'Baudin358', 'Entre01',
]);

test('chaque carte originale a sa copie locale', () => {
  const manquantes = lieux.filter((l) => l.mapUrl?.trim() && !existsSync(copie(l.code, 'Carte')));
  assert.deepEqual(manquantes.map((l) => l.code), []);
});

test('chaque illustration a sa copie locale, sauf celles qui attendent', () => {
  const manquantes = lieux
    .filter((l) => l.imgUrl?.trim() && !existsSync(copie(l.code, 'Img')))
    .map((l) => l.code)
    .filter((code) => !EN_ATTENTE.has(code));
  assert.deepEqual(manquantes, []);
});

test('aucune copie ne date d\'une adresse remplacée depuis', () => {
  const perimees = lieux
    .filter((l) => l.imgUrl?.trim() && (origines[`${l.code}_Img`] ?? l.imgUrl.trim()) !== l.imgUrl.trim())
    .map((l) => l.code);
  assert.deepEqual(perimees, []);
});

test('la liste des aperçus AVIF suit le dossier img_telecharg', () => {
  const presents = readdirSync(new URL('img_telecharg/', racine))
    .filter((nom) => /_Img.*\.avif$/.test(nom)).sort();
  assert.deepEqual([...lit('data/img_avif.json')].sort(), presents);
});
