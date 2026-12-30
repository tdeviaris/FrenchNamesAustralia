// Fiches des navires : un clic sur une illustration l'ouvre en grand.
// La fiche s'affiche d'ordinaire dans la fenêtre de la page Navires (iframe) : l'image s'ouvre dans la page du dessus,
// pour occuper tout l'écran et non le cadre de la fiche. La fermer ramène au même endroit de la fiche.
// data-grand, sur une image, donne l'original à charger quand l'aperçu de la fiche est réduit.
(() => {
    const TEXTES = {
        fr: { ouvrir: 'Agrandir l’image', plus: 'Agrandir encore', entiere: 'Image entière', fermer: 'Fermer' },
        en: { ouvrir: 'Enlarge the image', plus: 'Zoom in', entiere: 'Whole image', fermer: 'Close' }
    };

    const STYLE_FICHE = `
        .agrandir {
            display: block;
            position: relative;
            width: 100%;
            padding: 0;
            border: 0;
            border-radius: 12px;
            background: none;
            cursor: zoom-in;
        }
        .agrandir::after {
            content: '';
            position: absolute;
            right: 10px;
            bottom: 10px;
            width: 36px;
            height: 36px;
            border-radius: 50%;
            background: rgba(31, 31, 31, 0.75) center / 20px no-repeat url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%23fff' stroke-width='2' stroke-linecap='round'%3E%3Ccircle cx='8.5' cy='8.5' r='5.5'/%3E%3Cpath d='M12.8 12.8 17.5 17.5M8.5 6v5M6 8.5h5'/%3E%3C/svg%3E");
        }
        .agrandir:hover::after { background-color: #0056b3; }
        .agrandir:focus-visible { outline: 3px solid #4c9be8; outline-offset: 3px; }
    `;

    const STYLE_FENETRE = `
        html:has(.image-grande[open]) { overflow: hidden; }
        .image-grande {
            width: 100%;
            height: 100%;
            max-width: none;
            max-height: none;
            margin: 0;
            padding: 0;
            border: 0;
            overflow: hidden;
            background: #15181c;
        }
        .image-grande-cadre {
            display: flex;
            width: 100%;
            height: 100%;
            overflow: auto;
            overscroll-behavior: contain;
        }
        .image-grande-cadre img { flex: none; display: block; max-width: none; margin: auto; background: #fff; cursor: zoom-in; }
        .image-grande.agrandie .image-grande-cadre img { cursor: zoom-out; }
        .image-grande button {
            position: absolute;
            min-height: 44px;
            padding: 8px 20px;
            border: 1px solid rgba(255, 255, 255, 0.5);
            border-radius: 999px;
            background: #1f1f1f;
            color: #fff;
            font: 700 1rem/1.3 'Lato', sans-serif;
            cursor: pointer;
        }
        .image-grande button:hover { background: #0056b3; }
        .image-grande button:focus-visible { outline: 3px solid #4c9be8; outline-offset: 2px; }
        .image-grande-fermer { top: 14px; right: 24px; }
        .image-grande-zoom { bottom: 24px; left: 50%; transform: translateX(-50%); }
    `;

    const ajouteStyle = (doc, id, regles) => {
        if (doc.getElementById(id)) return;
        const style = doc.createElement('style');
        style.id = id;
        style.textContent = regles;
        doc.head.append(style);
    };

    const pageDuDessus = () => {
        try {
            return window.top.document.body ? window.top : window;
        } catch {
            return window;
        }
    };

    const ouvre = (image, declencheur, textes) => {
        const page = pageDuDessus();
        const doc = page.document;
        ajouteStyle(doc, 'style-image-grande', STYLE_FENETRE);

        const largeur = Number(image.getAttribute('width')) || image.naturalWidth;
        const hauteur = Number(image.getAttribute('height')) || image.naturalHeight;
        let agrandie = false;

        const cree = (balise, classe, texte = '') => {
            const element = doc.createElement(balise);
            element.className = classe;
            element.textContent = texte;
            return element;
        };
        const fenetre = cree('dialog', 'image-grande');
        fenetre.setAttribute('aria-label', image.alt);
        const cadre = cree('div', 'image-grande-cadre');
        const grande = cree('img', '');
        grande.alt = image.alt;
        grande.src = image.currentSrc || image.src;
        const zoom = cree('button', 'image-grande-zoom', textes.plus);
        const fermer = cree('button', 'image-grande-fermer', textes.fermer);
        zoom.type = fermer.type = 'button';
        fermer.autofocus = true;
        cadre.append(grande);
        fenetre.append(cadre, zoom, fermer);

        // Entière, l'image tient dans l'écran ; agrandie, elle passe à sa taille réelle, soit de 2 à 4 fois plus.
        const dimensionne = () => {
            const entiere = Math.min(fenetre.clientWidth / largeur, fenetre.clientHeight / hauteur, 2);
            const echelle = agrandie ? Math.min(Math.max(1, entiere * 2), entiere * 4) : entiere;
            grande.style.width = `${Math.floor(largeur * echelle)}px`;
            grande.style.height = `${Math.floor(hauteur * echelle)}px`;
        };
        // x et y : le point de l'image, de 0 à 1, à garder au centre.
        const bascule = (x = 0.5, y = 0.5) => {
            agrandie = !agrandie;
            fenetre.classList.toggle('agrandie', agrandie);
            zoom.textContent = agrandie ? textes.entiere : textes.plus;
            dimensionne();
            cadre.scrollTo(grande.offsetLeft + x * grande.offsetWidth - cadre.clientWidth / 2,
                grande.offsetTop + y * grande.offsetHeight - cadre.clientHeight / 2);
        };
        // Échap ne ferme que l'image : la page du dessus fermerait aussi la fiche.
        const clavier = (event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopImmediatePropagation();
            fenetre.close();
        };

        grande.addEventListener('click', (event) => {
            const bords = grande.getBoundingClientRect();
            bascule((event.clientX - bords.left) / bords.width, (event.clientY - bords.top) / bords.height);
        });
        cadre.addEventListener('click', (event) => { if (event.target === cadre) fenetre.close(); });
        zoom.addEventListener('click', () => bascule());
        fermer.addEventListener('click', () => fenetre.close());
        page.addEventListener('keydown', clavier, true);
        page.addEventListener('resize', dimensionne);
        fenetre.addEventListener('close', () => {
            page.removeEventListener('keydown', clavier, true);
            page.removeEventListener('resize', dimensionne);
            fenetre.remove();
            declencheur.focus({ preventScroll: true });
        });

        doc.body.append(fenetre);
        fenetre.showModal();
        dimensionne();

        if (image.dataset.grand) {
            const originale = new Image();
            originale.src = image.dataset.grand;
            originale.decode().then(() => { grande.src = originale.src; }, () => {});
        }
    };

    ajouteStyle(document, 'style-agrandir', STYLE_FICHE);
    document.querySelectorAll('.figure img').forEach((image) => {
        const langue = image.closest('[data-lang]')?.dataset.lang === 'en' ? 'en' : 'fr';
        const bouton = document.createElement('button');
        bouton.type = 'button';
        bouton.className = 'agrandir';
        bouton.setAttribute('aria-label', `${TEXTES[langue].ouvrir}${langue === 'fr' ? ' : ' : ': '}${image.alt}`);
        const cible = image.closest('picture') || image;
        cible.replaceWith(bouton);
        bouton.append(cible);
        bouton.addEventListener('click', () => ouvre(image, bouton, TEXTES[langue]));
    });
})();
