import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Le rendu vit dans une fonction refermee sur la page : on en prend le texte,
// l'echappement et les liens d'abord, la mise en forme ensuite.
const source = readFileSync('commun/assistant/assistant.js', 'utf8');
const extrait = (depuis, jusqua) => {
  const debut = source.indexOf(depuis);
  const fin = source.indexOf(jusqua, debut);
  assert.ok(debut > 0 && fin > debut, `repères introuvables dans assistant.js : ${depuis}`);
  return source.slice(debut, fin);
};
const contexte = vm.createContext({ URL, localStorage: { getItem: () => 'fr' } });
vm.runInContext(`${extrait('const escapeHtml = (str)', '// Le modele propose des fiches')}
${extrait('// Gras **texte**', '// Fonction pour ajouter un message')}
globalThis.rendu = markdownToHtml;`, contexte);

test('un « $` » dans un lien ne recopie pas le HTML qui précède', () => {
  const html = contexte.rendu('[a]{url:https://x.test/onmouseover=alert(1)//} [b]{place:$`}');
  assert.equal(html.match(/<a /g).length, 2);
  assert.match(html, /data-place="\$`"/);
});

test('les liens et la mise en forme ordinaires sont conservés', () => {
  const html = contexte.rendu('**Cap** [Leeuwin]{place:Flinders001} et https://example.org/a');
  assert.match(html, /<strong>Cap<\/strong>/);
  assert.match(html, /<a href="#" data-place="Flinders001" class="place-link">Leeuwin<\/a>/);
  assert.match(html, /<a href="https:\/\/example\.org\/a"/);
});
