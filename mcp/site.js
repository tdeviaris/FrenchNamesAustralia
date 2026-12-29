// Un client MCP lit les réponses hors du site : une adresse relative ne le mène
// nulle part. Tout ce qui désigne une page ou un fichier du site part donc d'ici.
// FNA_SITE_URL ne sert qu'aux essais, pour viser une copie locale du site.
export const SITE_URL = (process.env.FNA_SITE_URL || 'https://www.frenchplacenames.au').replace(/\/+$/, '');

export function siteUrl(path) {
  return `${SITE_URL}/${path}`;
}

// Les classeurs d'origine nomment les fiches en .rtf, parfois avec une virgule
// pour le point : mêmes réparations que resolveDetailsUrl dans carte.js.
export function detailsUrl(value) {
  const file = String(value ?? '').trim().replace(/[.,](?:rtf|html)$/i, '.html');
  return file ? siteUrl(`details/${file.replace(/^details\//, '')}`) : '';
}
