#!/usr/bin/env node
/**
 * Verse rag/corpus/ dans un Vector Store OpenAI, celui que file_search
 * interroge depuis api/responses-chat.js.
 *
 * Le corpus est produit par les deux scripts Python d'à côté :
 *   python3 rag/extraire_site.py        (le site : pages, fiches, données, journaux)
 *   python3 rag/convertir_sources.py    (les journaux et documents du dehors)
 *   scripts/synchro_flinders.sh         (rag/corpus/dossiers/ : les dossiers
 *                                        thématiques écrits à la main, venus de
 *                                        ../FlindersPlaceNames/data/dossiers/)
 *
 * L'indexation crée un magasin NEUF et ne touche pas à l'ancien : tant que
 * VECTOR_STORE_ID n'a pas bougé sur Vercel, le chatbot en production continue
 * de répondre sur l'ancienne base. Le nouvel identifiant est écrit dans .env
 * sous VECTOR_STORE_ID_V2, et un journal de bord est laissé dans
 * rag/derniere_indexation.json — c'est lui qui permet de reprendre une
 * indexation interrompue avec --reprendre <vs_...>.
 *
 * Usage :
 *   node rag/indexer.mjs                 # nouveau magasin, corpus entier
 *   node rag/indexer.mjs --reprendre vs_xxx   # complète un magasin existant
 *   node rag/indexer.mjs --essai         # compte les fichiers, n'envoie rien
 *
 * Pour refaire un seul dossier dans un magasin déjà en service, sans toucher
 * au reste ni interrompre le site :
 *
 *   node rag/indexer.mjs --remplacer vs_xxx --dossier journaux_site --morceaux 400
 *
 * Après l'ajout ou la retouche d'un dossier thématique :
 *
 *   scripts/synchro_flinders.sh && node rag/indexer.mjs --remplacer vs_xxx --dossier dossiers
 *
 * Les fichiers de même nom sont retirés du magasin avant que les nouveaux ne
 * soient envoyés, sans quoi les deux versions y cohabiteraient et la même
 * journée reviendrait deux fois dans les réponses.
 */

import OpenAI from 'openai';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { ecritCatalogue, etiquette } from './etiqueter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.dirname(__dirname);
const CORPUS = path.join(__dirname, 'corpus');
const JOURNAL = path.join(__dirname, 'derniere_indexation.json');

// OpenAI accepte jusqu'à 500 fichiers par lot ; on reste bien en deçà pour
// qu'un échec ne coûte que quelques dizaines de fichiers à refaire.
const TAILLE_LOT = 80;

function listeDuCorpus(seulement = null) {
  const fichiers = [];
  for (const sous of fs.readdirSync(CORPUS).sort()) {
    if (seulement && sous !== seulement) continue;
    const dossier = path.join(CORPUS, sous);
    if (!fs.statSync(dossier).isDirectory()) continue;
    for (const nom of fs.readdirSync(dossier).sort()) {
      if (nom.endsWith('.md')) fichiers.push(path.join(dossier, nom));
    }
  }
  return fichiers;
}

/**
 * Retire d'un magasin les fichiers portant l'un des noms donnés.
 *
 * Le magasin ne connaît que des identifiants ; c'est le catalogue de fichiers
 * du compte qui porte les noms. On le parcourt une fois plutôt que d'interroger
 * le magasin fichier par fichier — mille huit cents allers-retours pour la
 * même information.
 */
async function retireParNom(openai, magasinId, noms) {
  const voulus = new Set(noms);
  // Les anciens magasins, gardés pour un retour arrière, ont des fichiers de
  // même nom : on ne retire que ceux de ce magasin-ci. (Le 2026-10-04, faute
  // de ce filtre, un remplacement du dossier journaux a supprimé du compte les
  // journaux des magasins du 20 au 25 septembre.)
  const duMagasin = new Set();
  for await (const vf of openai.vectorStores.files.list(magasinId, { limit: 100 })) {
    duMagasin.add(vf.id);
  }
  const idsParNom = new Map();
  for await (const f of openai.files.list({ purpose: 'assistants' })) {
    if (voulus.has(f.filename) && duMagasin.has(f.id)) idsParNom.set(f.id, f.filename);
  }
  let retires = 0;
  for (const [id, nom] of idsParNom) {
    try {
      await openai.vectorStores.files.del(magasinId, id);
      await openai.files.del(id);
      retires++;
    } catch (erreur) {
      // Un fichier du catalogue peut ne pas appartenir a ce magasin : sans
      // interet ici, on passe.
      if (!/No such|not found/i.test(String(erreur?.message))) {
        console.log(`   ⚠️  ${nom} : ${erreur?.message || erreur}`);
      }
    }
  }
  return retires;
}

function chargeEnv() {
  // Vercel n'est pas là quand on lance le script à la main : on lit .env
  // nous-mêmes plutôt que d'ajouter une dépendance.
  for (const nom of ['.env.local', '.env']) {
    const chemin = path.join(RACINE, nom);
    if (!fs.existsSync(chemin)) continue;
    for (const ligne of fs.readFileSync(chemin, 'utf-8').split('\n')) {
      const m = ligne.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

function inscritDansEnv(cle, valeur) {
  const chemin = path.join(RACINE, '.env');
  let contenu = fs.existsSync(chemin) ? fs.readFileSync(chemin, 'utf-8') : '';
  if (new RegExp(`^${cle}=`, 'm').test(contenu)) {
    contenu = contenu.replace(new RegExp(`^${cle}=.*$`, 'm'), `${cle}=${valeur}`);
  } else {
    contenu += `${contenu.endsWith('\n') ? '' : '\n'}${cle}=${valeur}\n`;
  }
  fs.writeFileSync(chemin, contenu);
}

// uploadAndPoll (SDK 4.104) ne transmet que les fichiers et laisse tomber
// chunking_strategy : --morceaux restait sans effet. On envoie donc en deux temps.
async function envoieLot(openai, magasinId, lot, decoupe = {}) {
  const ids = [];
  const file = lot.values();
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (const chemin of file) {
      const f = await openai.files.create({ file: fs.createReadStream(chemin), purpose: 'assistants' });
      ids.push(f.id);
    }
  }));
  return openai.vectorStores.fileBatches.createAndPoll(magasinId, { file_ids: ids, ...decoupe });
}

// Sans ses étiquettes, un fichier renvoyé échappe à l'outil MCP search_documents.
async function poseEtiquettes(openai, magasinId) {
  const { poses, absents } = await etiquette(openai, magasinId, ecritCatalogue());
  console.log(`   🏷️  ${poses} étiquettes posées${absents.length ? `, ${absents.length} documents absents du magasin` : ''}`);
}

function optionApres(nom) {
  const i = process.argv.indexOf(nom);
  return i === -1 ? null : process.argv[i + 1];
}

async function main() {
  chargeEnv();

  const dossier = optionApres('--dossier');
  const morceaux = Number(optionApres('--morceaux') || 0);
  const magasinARemplacer = optionApres('--remplacer');

  const fichiers = listeDuCorpus(dossier);
  const poids = fichiers.reduce((t, f) => t + fs.statSync(f).size, 0);
  const parDossier = {};
  for (const f of fichiers) {
    const sous = path.basename(path.dirname(f));
    parDossier[sous] = (parDossier[sous] || 0) + 1;
  }

  console.log('📚 Corpus à indexer');
  for (const [sous, n] of Object.entries(parDossier).sort()) {
    console.log(`   ${sous.padEnd(18)} ${String(n).padStart(5)} fichiers`);
  }
  console.log(`   ${'TOTAL'.padEnd(18)} ${String(fichiers.length).padStart(5)} fichiers, ${(poids / 1e6).toFixed(1)} Mo\n`);

  if (process.argv.includes('--essai')) {
    console.log('🧪 --essai : rien n’a été envoyé.');
    return;
  }
  if (!fichiers.length) {
    console.error('❌ Corpus vide. Lance d’abord extraire_site.py et convertir_sources.py.');
    process.exit(1);
  }
  if (!process.env.OPENAI_API_KEY) {
    console.error('❌ OPENAI_API_KEY absente (ni dans l’environnement, ni dans .env).');
    process.exit(1);
  }

  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

  // Remplacement d'un dossier dans un magasin deja en service.
  if (magasinARemplacer) {
    const noms = fichiers.map((f) => path.basename(f));
    console.log(`♻️  Remplacement dans ${magasinARemplacer}`);
    console.log(`   ${noms.length} fichiers${dossier ? ` du dossier ${dossier}` : ''}` +
                `${morceaux ? `, morceaux de ${morceaux} jetons` : ''}`);
    process.stdout.write('   retrait des versions en place… ');
    const retires = await retireParNom(openai, magasinARemplacer, noms);
    console.log(`${retires} retire(s)`);

    const decoupe = morceaux
      ? { chunking_strategy: { type: 'static',
          static: { max_chunk_size_tokens: morceaux,
                    chunk_overlap_tokens: Math.floor(morceaux / 2) } } }
      : {};
    let faits = 0;
    for (let i = 0; i < fichiers.length; i += TAILLE_LOT) {
      const lot = fichiers.slice(i, i + TAILLE_LOT);
      const numero = Math.floor(i / TAILLE_LOT) + 1;
      const total = Math.ceil(fichiers.length / TAILLE_LOT);
      process.stdout.write(`   lot ${numero}/${total} (${lot.length})… `);
      const resultat = await envoieLot(openai, magasinARemplacer, lot, decoupe);
      faits += lot.length;
      const rates = resultat.file_counts?.failed || 0;
      console.log(`✅ ${faits}/${fichiers.length}${rates ? `  (${rates} en échec)` : ''}`);
    }
    await poseEtiquettes(openai, magasinARemplacer);
    const etat = await openai.vectorStores.retrieve(magasinARemplacer);
    console.log(`\n✅ Remplacement termine — ${JSON.stringify(etat.file_counts)}`);
    return;
  }

  const iReprise = process.argv.indexOf('--reprendre');
  let magasinId;
  if (iReprise !== -1) {
    magasinId = process.argv[iReprise + 1];
    console.log(`♻️  Reprise sur le magasin ${magasinId}`);
  } else {
    const nom = `Toponymes — corpus complet (${new Date().toISOString().slice(0, 10)})`;
    const magasin = await openai.vectorStores.create({ name: nom });
    magasinId = magasin.id;
    console.log(`🧠 Magasin créé : ${magasinId}\n   « ${nom} »`);
  }

  // Ce qui est déjà en place, pour ne pas le renvoyer lors d'une reprise.
  // Le magasin ne garde que des identifiants OpenAI, qui ne disent rien du
  // chemin local : c'est notre propre journal de bord qui fait le lien.
  const journal = { magasin: magasinId, debut: new Date().toISOString(), envoyes: [], echecs: [] };
  let déjàLà = new Set();
  if (iReprise !== -1) {
    if (fs.existsSync(JOURNAL)) {
      const ancien = JSON.parse(fs.readFileSync(JOURNAL, 'utf-8'));
      if (ancien.magasin === magasinId) {
        déjàLà = new Set(ancien.envoyes);
        journal.envoyes = [...ancien.envoyes];
      } else {
        console.log(`   ⚠️  le journal de bord vise ${ancien.magasin}, pas ${magasinId} :`);
        console.log('      tout le corpus sera renvoyé, et les doublons se cumuleront.');
      }
    }
    const distants = await openai.vectorStores.retrieve(magasinId);
    console.log(`   ${déjàLà.size} fichiers connus du journal de bord, ` +
                `${distants.file_counts?.total ?? '?'} présents dans le magasin`);
  }

  const àEnvoyer = fichiers.filter((f) => !déjàLà.has(path.relative(CORPUS, f)));
  if (àEnvoyer.length !== fichiers.length) {
    console.log(`   ${fichiers.length - àEnvoyer.length} fichiers passés, ${àEnvoyer.length} à envoyer`);
  }

  let faits = 0;

  for (let i = 0; i < àEnvoyer.length; i += TAILLE_LOT) {
    const lot = àEnvoyer.slice(i, i + TAILLE_LOT);
    const numero = Math.floor(i / TAILLE_LOT) + 1;
    const total = Math.ceil(àEnvoyer.length / TAILLE_LOT);
    process.stdout.write(`   lot ${numero}/${total} (${lot.length} fichiers)… `);

    try {
      const résultat = await envoieLot(openai, magasinId, lot);
      faits += lot.length;
      journal.envoyes.push(...lot.map((f) => path.relative(CORPUS, f)));
      const ratés = résultat.file_counts?.failed || 0;
      console.log(`✅ ${faits}/${àEnvoyer.length}${ratés ? `  (${ratés} en échec)` : ''}`);
    } catch (erreur) {
      console.log(`❌ ${erreur?.message || erreur}`);
      journal.echecs.push({ lot: numero, fichiers: lot.map((f) => path.relative(CORPUS, f)), erreur: String(erreur?.message || erreur) });
    }
    fs.writeFileSync(JOURNAL, JSON.stringify(journal, null, 2));
  }

  journal.fin = new Date().toISOString();
  fs.writeFileSync(JOURNAL, JSON.stringify(journal, null, 2));

  await poseEtiquettes(openai, magasinId);
  const final = await openai.vectorStores.retrieve(magasinId);
  console.log('\n════════════════════════════════════════════════════════');
  console.log(`✅ Indexation terminée — ${JSON.stringify(final.file_counts)}`);
  console.log('════════════════════════════════════════════════════════');

  inscritDansEnv('VECTOR_STORE_ID_V2', magasinId);
  console.log(`\n💾 .env : VECTOR_STORE_ID_V2=${magasinId}`);
  console.log('   L’ancien VECTOR_STORE_ID est intact ; le site répond encore dessus.');
  console.log('\n👉 Pour basculer : mettre VECTOR_STORE_ID à cette valeur dans les');
  console.log('   variables d’environnement Vercel, puis redéployer.');
  if (journal.echecs.length) {
    console.log(`\n⚠️  ${journal.echecs.length} lot(s) en échec — voir rag/derniere_indexation.json`);
    console.log(`   Reprendre avec : node rag/indexer.mjs --reprendre ${magasinId}`);
  }
}

main().catch((erreur) => {
  console.error('\n❌ Erreur :', erreur?.message || erreur);
  process.exit(1);
});
