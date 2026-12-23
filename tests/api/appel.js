// Appelle une fonction de api/ comme le fait Vercel, sans reseau.
import { EventEmitter } from 'node:events';

export const SITE = 'https://www.frenchplacenames.au';

export async function appelle(handler, { corps = {}, origine = SITE, hote = 'www.frenchplacenames.au', ip = '192.0.2.1', methode = 'POST' } = {}) {
  const req = new EventEmitter();
  req.method = methode;
  req.headers = { host: hote, 'x-forwarded-for': ip, ...(origine ? { origin: origine } : {}) };
  req.body = corps;

  const res = { statusCode: 200, headersSent: false, entetes: {}, texte: '' };
  res.setHeader = (nom, valeur) => { res.entetes[nom.toLowerCase()] = valeur; };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (objet) => { res.headersSent = true; res.corps = objet; res.texte += JSON.stringify(objet); return res; };
  res.write = (bout) => { res.headersSent = true; res.texte += bout; return true; };
  res.end = (bout = '') => { res.headersSent = true; res.texte += bout; return res; };

  await handler(req, res);
  return res;
}
