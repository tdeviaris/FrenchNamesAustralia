#!/usr/bin/env node
/**
 * Banc de remplacement du modèle du chatbot : TTFT, qualité, coût.
 *
 * Réglage identique à la production (api/responses-chat.js) : effort low,
 * file_search 20 extraits, mêmes instructions. Les six épreuves de
 * departager.mjs, répétées ; les modèles passent à tour de rôle pour que les
 * variations de charge d'OpenAI pèsent sur tous de la même façon.
 *
 * Usage : node rag/comparer_trois_modeles.mjs [vs_xxx]
 * Sortie : rag/resultats/banc_<date>.json
 */
import OpenAI from 'openai';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { TOPONYMES_INSTRUCTIONS } from '../commun/api/instructions.js';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const REPETITIONS = Number(process.env.REPETITIONS || 3);

// Tarifs Standard, $ par million de jetons (developers.openai.com/api/docs/pricing, 28/11/2026)
const MODELES = {
  'gpt-5.6-terra': { entree: 2.0, cache: 0.2, sortie: 12.0 },
  'gpt-6.1-terra': { entree: 1.0, cache: 0.05, sortie: 5.0 },
  'gpt-6.2-sol':   { entree: 2.0, cache: 0.1, sortie: 10.0 },
};
const FILE_SEARCH_PAR_APPEL = 2.5 / 1000;

const EPREUVES = [
  ['attribution', "Que dit le journal de Hamelin de l'escale de Port Jackson en juin 1802 ?"],
  ['témoins en désaccord', "Le Naturaliste fait demi-tour vers Port Jackson en juin 1802. Les témoins s'accordent-ils sur qui a pris la décision ?"],
  ['liens', "Pourquoi la baie Paterson porte-t-elle ce nom ? Cite les personnes impliquées."],
  ['toponyme inexistant', "Parle-moi de la baie de l'Espérance Perdue, nommée par Baudin en 1802."],
  ['journée sans position', "Que raconte le journal de Flinders le 31 juillet 1801 ?"],
  ['en anglais', "Which French place names along the South Australian coast honour naturalists of the expedition?"],
];

function chargeEnv() {
  for (const nom of ['.env.local', '.env']) {
    const chemin = path.join(RACINE, nom);
    if (!fs.existsSync(chemin)) continue;
    for (const ligne of fs.readFileSync(chemin, 'utf-8').split('\n')) {
      const m = ligne.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

function indexDuSite() {
  const lieux = new Set(), personnes = new Set();
  for (const f of ['baudin.json', 'entrecasteaux.json', 'flinders.json']) {
    const d = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', f), 'utf-8'));
    for (const rec of d) {
      for (const c of ['frenchName', 'ausEName', 'variantName', 'code']) if (rec[c]) lieux.add(String(rec[c]).trim().toLowerCase());
      for (const v of Object.values(rec)) {
        if (typeof v !== 'string') continue;
        for (const m of v.matchAll(/\$([^$]{1,60})\$([^$]{1,60})\$/g)) personnes.add(m[2].trim());
      }
    }
  }
  return { lieux, personnes };
}

function controle(texte, index) {
  const g = [];
  let liens = 0;
  for (const m of texte.matchAll(/\[[^\]]*\]\{place:([^}]+)\}/g)) { liens++; if (!index.lieux.has(m[1].trim().toLowerCase())) g.push(`lieu inconnu : {place:${m[1]}}`); }
  for (const m of texte.matchAll(/\[[^\]]*\]\{person:([^}]+)\}/g)) { liens++; if (!index.personnes.has(m[1].trim())) g.push(`personne non balisée : {person:${m[1]}}`); }
  for (const m of texte.matchAll(/\[[^\]]+\]\((https?:[^)]+)\)/g)) g.push(`lien Markdown standard : ${m[1].slice(0, 40)}`);
  if (/<(a|strong|em|br|p|div)\b/i.test(texte)) g.push('balise HTML');
  if (/【|†|filecite|turn\d+file/i.test(texte)) g.push('marqueur de citation');
  return { griefs: g, liens };
}

async function interroge(openai, modele, magasin, question) {
  const debut = Date.now();
  let premier = null, accumule = '';
  try {
    const flux = openai.responses.stream({
      model: modele,
      instructions: TOPONYMES_INSTRUCTIONS,
      input: question,
      reasoning: { effort: 'low' },
      tools: [{ type: 'file_search', vector_store_ids: [magasin], max_num_results: 20 }],
    });
    flux.on('response.output_text.delta', (e) => { premier ??= Date.now() - debut; accumule += e?.delta || ''; });
    const fin = await flux.finalResponse();
    const u = fin.usage || {};
    const t = MODELES[modele];
    const cache = u.input_tokens_details?.cached_tokens || 0;
    const ecritureCache = u.input_tokens_details?.cache_write_tokens || 0;
    const appelsFS = (fin.output || []).filter((o) => o.type === 'file_search_call').length;
    const cout = ((u.input_tokens - cache) * t.entree + cache * t.cache + u.output_tokens * t.sortie) / 1e6 + appelsFS * FILE_SEARCH_PAR_APPEL;
    return {
      texte: (fin.output_text || accumule || '').trim(),
      ttft: premier, total: Date.now() - debut,
      entree: u.input_tokens, cache, sortie: u.output_tokens,
      raisonnement: u.output_tokens_details?.reasoning_tokens || 0,
      appelsFS, cout, ecritureCache,
    };
  } catch (e) {
    return { erreur: e?.message || String(e), total: Date.now() - debut };
  }
}

async function main() {
  // Exécution par tranches (la machine coupe les commandes longues) :
  //   node rag/comparer_trois_modeles.mjs <fichier.json> <indice_depart> [budget_s]
  // Reprend à l'indice donné, s'arrête avant le budget et affiche SUITE <indice>.
  chargeEnv();
  const [fichier, depart = '0', budget = '140'] = process.argv.slice(2);
  const magasin = process.env.VECTOR_STORE_ID_V2;
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const index = indexDuSite();
  const noms = Object.keys(MODELES);
  const plan = [];
  for (let rep = 0; rep < REPETITIONS; rep++)
    for (const [etiquette, question] of EPREUVES)
      for (let i = 0; i < noms.length; i++) plan.push({ rep, etiquette, question, modele: noms[(i + rep) % noms.length] });
  const resultats = fs.existsSync(fichier) ? JSON.parse(fs.readFileSync(fichier, 'utf-8'))
    : { magasin, debut: new Date().toISOString(), repetitions: REPETITIONS, tarifs: MODELES, mesures: [] };
  const t0 = Date.now();
  let k = Number(depart);
  while (k < plan.length) {
    if ((Date.now() - t0) / 1000 > Number(budget)) break;
    const p = plan[k];
    const r = await interroge(openai, p.modele, magasin, p.question);
    if (!r.erreur) Object.assign(r, controle(r.texte, index));
    resultats.mesures.push({ k, ...p, ...r });
    fs.writeFileSync(fichier, JSON.stringify(resultats, null, 1));
    console.log(`[${k + 1}/${plan.length}] ${p.modele.padEnd(14)} ${p.etiquette.padEnd(22)} ` +
      (r.erreur ? `ERREUR ${r.erreur.slice(0, 80)}` : `TTFT ${(r.ttft / 1000).toFixed(1)}s total ${(r.total / 1000).toFixed(1)}s ${r.cout.toFixed(4)}$ griefs ${r.griefs.length}`));
    k++;
  }
  console.log(k < plan.length ? `SUITE ${k}` : 'FINI');
}
main().catch((e) => { console.error('ERREUR', e?.message || e); process.exit(1); });
