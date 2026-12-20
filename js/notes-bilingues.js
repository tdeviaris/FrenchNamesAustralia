// js/notes-bilingues.js -- note de fiche dans la langue du site.
// Le champ `remarque` des parcours n'existe qu'en un exemplaire. Une note en
// deux langues s'ecrit « texte francais [English] texte anglais » : on ne garde
// ici que la moitie qui correspond a la langue affichee.
(() => {
    const SEPARATEUR = ' [English] ';
    const CLASSE = 'parcours-popup-remark';

    const choisit = (bloc) => {
        const i = bloc.textContent.indexOf(SEPARATEUR);
        if (i < 0) return;
        const anglais = (localStorage.getItem('language') || 'en') === 'en';
        bloc.textContent = anglais
            ? bloc.textContent.slice(i + SEPARATEUR.length)
            : bloc.textContent.slice(0, i);
    };

    new MutationObserver((changements) => {
        for (const { addedNodes } of changements) {
            for (const noeud of addedNodes) {
                if (noeud.nodeType !== Node.ELEMENT_NODE) continue;
                if (noeud.classList.contains(CLASSE)) choisit(noeud);
                noeud.querySelectorAll(`.${CLASSE}`).forEach(choisit);
            }
        }
    }).observe(document.documentElement, { childList: true, subtree: true });
})();
