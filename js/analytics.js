// Google Analytics 4, pour les pages qui ne portent pas la balise en clair :
// fiches de details/, rapports et pages secondaires.
(function () {
  const MEASUREMENT_ID = 'G-LCWV2EVPVQ';

  // Les rapports et les textes des soutiens s'ouvrent dans une iframe
  // « sandbox », sans origine ni cookies : GA y compterait un nouveau visiteur
  // a chaque ouverture. On ne les mesure que consultes directement.
  if (window.origin === 'null') return;
  if (window.gtag) return;

  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', MEASUREMENT_ID);

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`;
  document.head.appendChild(script);
})();
