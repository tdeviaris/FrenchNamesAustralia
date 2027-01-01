/**
 * Visionneuse des maquettes de navires : mer, ciel, soleil, matières et ombres de contact calculés à l'ouverture.
 * Source de navire-3d.min.js (voir LISEZMOI.md pour la fabriquer). S'appuie sur three.js.
 *
 *   creeVue(conteneur, { modele, octets, alt, tourne, orbite, cible, distanceMax, bordage, surAvance, surPerte }) → Promise<vue>
 *   bordage : pour une muraille peinte en noir, courbure [a, b] de ses bordages (hauteur = a·x + b·x²) ; sans elle, le noir reste uni.
 *   surPerte : l'appareil a repris la carte graphique (fréquent sur téléphone) ; la vue s'est retirée, il faut en créer une autre.
 */
import {
  ACESFilmicToneMapping, BackSide, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, HalfFloatType, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, Mesh, OrthographicCamera, PCFShadowMap, PMREMGenerator, PerspectiveCamera, Plane, PlaneGeometry, DataTexture, Raycaster,
  RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, Spherical, Vector2, Vector3, Vector4, WebGL3DRenderTarget, WebGLRenderTarget, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BRUIT, CIEL_SOMMETS, MATIERES, MER_PIXELS, cielFond, habille, merSommets, HOULE } from './matieres.js';

const DEG = Math.PI / 180;
const sansCommentaires = (glsl) => glsl.replace(/\/\/.*$/gm, '');
// Trop fins pour compter dans les reflets et les ombres de contact.
const FINS = /cordage|coutures|calfatage|rides|ferrures/;

/** Petite texture aléatoire, source de tous les bruits. */
function textureBruit() {
  const d = new Uint8Array(256 * 256 * 4);
  let i = 7;
  for (let k = 0; k < d.length; k += 1) { i = (Math.imul(i, 1664525) + 1013904223) >>> 0; d[k] = i >>> 24; }
  const t = new DataTexture(d, 256, 256);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * Distingue les pièces d'un même maillage (un mât, une caisse, une voile) et donne à chaque sommet ses coordonnées dans la pièce,
 * la première le long du fil du bois ; pour une voile : largeur, hauteur, épaisseur. La quatrième valeur est un tirage propre à la pièce.
 */
function separePieces(maillage, voile) {
  const g = maillage.geometry, pos = g.attributes.position, idx = g.index.array, nb = pos.count;
  const p = new Float32Array(nb * 3), v = new Vector3();
  for (let i = 0; i < nb; i += 1) v.fromBufferAttribute(pos, i).applyMatrix4(maillage.matrixWorld).toArray(p, i * 3);
  const pere = new Int32Array(nb).map((_, i) => i), vus = new Map();
  const racine = (i) => { while (pere[i] !== i) { pere[i] = pere[pere[i]]; i = pere[i]; } return i; };
  for (let i = 0; i < nb; i += 1) {                         // sommets confondus
    const cle = (Math.round((p[i * 3] + 100) * 400) * 131072 + Math.round((p[i * 3 + 1] + 100) * 400)) * 131072 + Math.round((p[i * 3 + 2] + 100) * 400);
    const j = vus.get(cle);
    if (j === undefined) vus.set(cle, i); else pere[racine(i)] = racine(j);
  }
  for (let k = 0; k < idx.length; k += 3) { const a = racine(idx[k]); pere[racine(idx[k + 1])] = a; pere[racine(idx[k + 2])] = racine(a); }
  const lots = new Map();
  for (let i = 0; i < nb; i += 1) { const r = racine(i); if (!lots.has(r)) lots.set(r, []); lots.get(r).push(i); }
  const sortie = new Float32Array(nb * 4), c = new Vector3(), a1 = new Vector3(), a2 = new Vector3(), a3 = new Vector3();
  let graine = 1;
  for (const lot of lots.values()) {
    c.set(0, 0, 0);
    for (const i of lot) { c.x += p[i * 3]; c.y += p[i * 3 + 1]; c.z += p[i * 3 + 2]; }
    c.divideScalar(lot.length);
    let xx = 1e-9, yy = 1e-9, zz = 1e-9, xy = 0, xz = 0, yz = 0;
    for (const i of lot) { const x = p[i * 3] - c.x, y = p[i * 3 + 1] - c.y, z = p[i * 3 + 2] - c.z; xx += x * x; yy += y * y; zz += z * z; xy += x * y; xz += x * z; yz += y * z; }
    const pousse = (axe, retire) => {                       // axe principal, par itérations
      for (let k = 0; k < 24; k += 1) {
        axe.set(xx * axe.x + xy * axe.y + xz * axe.z, xy * axe.x + yy * axe.y + yz * axe.z, xz * axe.x + yz * axe.y + zz * axe.z);
        if (retire) axe.addScaledVector(retire, -axe.dot(retire));
        axe.normalize();
      }
    };
    a1.set(.91, .31, .27); pousse(a1);
    a2.set(-.3, .8, .5).addScaledVector(a1, -a1.dot(a2)); pousse(a2, a1);
    a3.crossVectors(a1, a2).normalize();
    if (voile) { a2.set(0, 1, 0).addScaledVector(a3, -a3.y).normalize(); a1.crossVectors(a2, a3); }
    graine = (Math.imul(graine, 48271) % 2147483647 + 2147483647) % 2147483647;
    const alea = graine / 2147483647;
    for (const i of lot) {
      v.set(p[i * 3] - c.x, p[i * 3 + 1] - c.y, p[i * 3 + 2] - c.z);
      sortie[i * 4] = v.dot(a1); sortie[i * 4 + 1] = v.dot(a2); sortie[i * 4 + 2] = v.dot(a3); sortie[i * 4 + 3] = alea;
    }
  }
  g.setAttribute('piece', new BufferAttribute(sortie, 4));
}

/** Étendue d'une pièce dans le repère du navire. */
function etendue(maillage) {
  maillage.geometry.computeBoundingBox();
  return maillage.geometry.boundingBox.clone().applyMatrix4(maillage.matrixWorld);
}

/** Cadre vu de dessus, arrondi au demi-mètre : [x, z, largeur, hauteur]. */
function cadreDessus({ min, max }) {
  const bas = (v) => Math.floor((v - .5) * 2) / 2, haut = (v) => Math.ceil((v + .5) * 2) / 2;
  return new Vector4(bas(min.x), bas(min.z), haut(max.x) - bas(min.x), haut(max.z) - bas(min.z));
}

/** Anneaux de mer, du bord de la pièce « eau » jusqu'à l'horizon. */
function anneauxDeMer(centre, long, large) {
  const T = 288, rayons = [.90];
  while (rayons[rayons.length - 1] < 125) { const r = rayons[rayons.length - 1]; rayons.push(r + Math.max(.022, (r - .72) * .105)); }
  const pts = new Float32Array(rayons.length * T * 3), idx = [];
  rayons.forEach((r, i) => {
    const rond = Math.min(1, (r - .9) / 8);                 // l'ellipse de départ devient un cercle
    for (let k = 0; k < T; k += 1) {
      const a = k / T * 2 * Math.PI, o = (i * T + k) * 3;
      pts[o] = centre + Math.cos(a) * long * r; pts[o + 2] = Math.sin(a) * (large + (long - large) * rond) * r;
      if (i) { const k2 = (k + 1) % T, A = (i - 1) * T; idx.push(A + k, A + k2, A + T + k, A + k2, A + T + k2, A + T + k); }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pts, 3));
  g.setIndex(idx);
  return g;
}

/** Rend une pièce vue de dessus dans une texture : hauteur du sillage ou présence d'écume. */
function releveDessus(rendu, maillage, cadre, cible, pixels) {
  const m = new ShaderMaterial({
    side: DoubleSide, depthTest: false, uniforms: { uCadre: { value: cadre } },
    vertexShader: 'varying vec3 vP;uniform vec4 uCadre;void main(){vP=(modelMatrix*vec4(position,1.)).xyz;gl_Position=vec4((vP.xz-uCadre.xy)/uCadre.zw*2.-1.,0.,1.);}',
    fragmentShader: `varying vec3 vP;${pixels}`,
  });
  const scene = new Scene(), copie = new Mesh(maillage.geometry, m);
  copie.matrixAutoUpdate = false;
  copie.matrix.copy(maillage.matrixWorld);
  copie.frustumCulled = false;
  scene.add(copie);
  rendu.setRenderTarget(cible);
  rendu.setClearColor(0, 0);
  rendu.clear();
  rendu.render(scene, new OrthographicCamera());
  rendu.setRenderTarget(null);
  m.dispose();
}

/** Volume des ombres de contact : pour chaque point autour du navire, quelle part du ciel voit-il ? Calculé une fois, 32 directions. */
function calculeVolume(rendu, pieces, boite) {
  const NX = 128, NY = 96, NZ = 44, TUILE = 384, N = 32;
  const atlas = new WebGLRenderTarget(TUILE * 8, TUILE * 4, { type: HalfFloatType, generateMipmaps: false });
  const scene = new Scene(), profondeur = new ShaderMaterial({ side: DoubleSide, fragmentShader: 'void main(){gl_FragColor=vec4(gl_FragCoord.z,0.,0.,1.);}' });
  for (const p of pieces) { const c = new Mesh(p.geometry, profondeur); c.matrixAutoUpdate = false; c.matrix.copy(p.matrixWorld); c.frustumCulled = false; scene.add(c); }
  const centre = boite.min.clone().add(boite.max).multiplyScalar(.5), R = boite.min.distanceTo(boite.max) / 2;
  const cam = new OrthographicCamera(-R, R, R, -R, 1, 2 * R + 2), mats = [], dirs = [];
  rendu.setRenderTarget(atlas);
  rendu.setClearColor(0xffffff, 1);
  rendu.clear();
  const auto = rendu.autoClear;
  rendu.autoClear = false;
  for (let i = 0; i < N; i += 1) {
    const y = (i + .5) / N * .96 + .03, a = i * 2.39996, r = Math.sqrt(1 - y * y), d = new Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    cam.up.set(0, y > .9 ? 0 : 1, y > .9 ? 1 : 0);
    cam.position.copy(centre).addScaledVector(d, R + 1);
    cam.lookAt(centre);
    cam.updateMatrixWorld();
    atlas.viewport.set((i % 8) * TUILE, Math.floor(i / 8) * TUILE, TUILE, TUILE);
    rendu.setRenderTarget(atlas);
    rendu.render(scene, cam);
    mats.push(new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    dirs.push(d);
  }
  const volume = new WebGL3DRenderTarget(NX, NY, NZ, { depthBuffer: false });
  volume.texture.minFilter = volume.texture.magFilter = LinearFilter;
  const taille = boite.max.clone().sub(boite.min);
  const tranche = new ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { uAtlas: { value: atlas.texture }, uMats: { value: mats }, uDirs: { value: dirs }, uMin: { value: boite.min }, uTaille: { value: taille }, uZ: { value: 0 }, uJeu: { value: .20 / (2 * R + 1) } },
    vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `varying vec2 vU;uniform sampler2D uAtlas;uniform mat4 uMats[${N}];uniform vec3 uDirs[${N}],uMin,uTaille;uniform float uZ,uJeu;
void main(){vec3 P=uMin+uTaille*vec3(vU,uZ);vec4 s=vec4(0.);
for(int i=0;i<${N};i++){vec3 c=(uMats[i]*vec4(P,1.)).xyz*.5+.5;float v=0.;vec2 t=vec2(float(i%8),float(i/8));
for(int k=0;k<4;k++){vec2 u=clamp(c.xy+vec2(float(k%2)-.5,float(k/2)-.5)*.0042,.003,.997);v+=step(c.z-uJeu,textureLod(uAtlas,(t+u)/vec2(8.,4.),0.).r)*.25;}
s+=vec4(uDirs[i]*v,v);}
s/=${N}.;gl_FragColor=vec4(s.xyz*.5+.5,s.w);}`,
  });
  const ecran = new Scene();
  const quad = new Mesh(new PlaneGeometry(2, 2), tranche);
  quad.frustumCulled = false;
  ecran.add(quad);
  for (let z = 0; z < NZ; z += 1) {
    tranche.uniforms.uZ.value = (z + .5) / NZ;
    rendu.setRenderTarget(volume, z);
    rendu.render(ecran, cam);
  }
  rendu.setRenderTarget(null);
  rendu.autoClear = auto;
  atlas.dispose(); profondeur.dispose(); tranche.dispose(); quad.geometry.dispose();
  return { texture: volume.texture, min: boite.min, taille };
}

export async function creeVue(conteneur, options) {
  const { modele, octets = 0, alt = '', tourne = true, orbite = [142, 76, 104], cible = [3.5, 17, 0], distanceMax = 160, bordage, surAvance, surPerte } = options;
  const petit = Math.min(window.screen?.width || 9999, window.screen?.height || 9999) < 700;
  const rendu = new WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  let densite = Math.min(window.devicePixelRatio || 1, 2);
  rendu.setPixelRatio(densite);
  rendu.toneMapping = ACESFilmicToneMapping;
  rendu.toneMappingExposure = .96;
  rendu.shadowMap.enabled = true;
  rendu.shadowMap.type = PCFShadowMap;
  rendu.shadowMap.autoUpdate = false;
  rendu.info.autoReset = false;
  const toile = rendu.domElement;
  Object.assign(toile.style, { display: 'block', width: '100%', height: '100%', outlineOffset: '-4px' });
  toile.tabIndex = 0;
  toile.setAttribute('role', 'img');
  toile.setAttribute('aria-label', alt);

  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 1, .35, 9000);
  const versSoleil = new Vector3(.66, .47, -.50).normalize();
  const bruit = textureBruit();
  const vide = new DataTexture(new Uint8Array(4), 1, 1);
  vide.needsUpdate = true;
  const communs = {
    uBruit: { value: bruit }, uSoleil: { value: versSoleil }, uSous: { value: 0 }, uBordage: { value: bordage ? new Vector3(...bordage, 1) : new Vector3() },
    uVolume: { value: null }, uVolMin: { value: new Vector3() }, uVolTaille: { value: new Vector3(1, 1, 1) },
  };

  // Soleil de côté, à mi-hauteur : il modèle les voiles et les fait porter ombre les unes sur les autres.
  const soleil = new DirectionalLight(new Color(1, .86, .68), 3.9);
  soleil.castShadow = true;
  soleil.layers.enable(1);
  const tailleOmbre = Math.min(petit ? 2048 : 4096, rendu.capabilities.maxTextureSize);
  soleil.shadow.mapSize.set(tailleOmbre, tailleOmbre);
  soleil.shadow.bias = -.0005;
  soleil.shadow.normalBias = .03;
  soleil.shadow.radius = 1.6;
  Object.assign(soleil.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 1, far: 160 });
  soleil.target.position.set(4, 15, 0);
  soleil.position.copy(soleil.target.position).addScaledVector(versSoleil, 80);
  scene.add(soleil, soleil.target);

  // Ciel, et la même image floue comme lumière d'ambiance.
  const dome = (lumiere) => new ShaderMaterial({ side: BackSide, depthWrite: false, depthTest: !lumiere, toneMapped: !lumiere, uniforms: communs, vertexShader: CIEL_SOMMETS, fragmentShader: cielFond(lumiere) });
  const ciel = new Mesh(new SphereGeometry(8000, 32, 16), dome(false));
  ciel.frustumCulled = false;
  ciel.renderOrder = -1;
  scene.add(ciel);
  {
    const studio = new Scene(), pmrem = new PMREMGenerator(rendu);
    studio.add(new Mesh(new SphereGeometry(50, 32, 16), dome(true)));
    scene.environment = pmrem.fromScene(studio, 0, .1, 100).texture;
    scene.environmentIntensity = .92;
    pmrem.dispose();
  }

  const commandes = new OrbitControls(camera, toile);
  Object.assign(commandes, { enableDamping: true, dampingFactor: .08, minDistance: 3, maxDistance: distanceMax, minPolarAngle: .02, maxPolarAngle: 170 * DEG, autoRotateSpeed: 1.5, rotateSpeed: .8 });

  const gltf = await new Promise((ok, ko) => {
    new GLTFLoader().load(modele, ok, (e) => surAvance?.(octets ? Math.min(1, e.loaded / octets) : 0), ko);
  }).catch((erreur) => { rendu.dispose(); rendu.forceContextLoss(); throw erreur; });
  gltf.scene.updateMatrixWorld(true);
  const pieces = {};
  gltf.scene.traverse((o) => { if (o.isMesh) pieces[o.material.name] = o; });
  const navire = Object.entries(pieces).filter(([nom]) => nom !== 'eau' && nom !== 'ecume').map(([, o]) => o);
  const boite = { min: new Vector3(1e9, 1e9, 1e9), max: new Vector3(-1e9, -1e9, -1e9) };
  for (const o of navire) {
    const nom = o.material.name, [, detaille] = MATIERES[nom] || [];
    if (detaille) separePieces(o, nom === 'toile');
    habille(o.material, communs);
    o.castShadow = true;
    o.receiveShadow = true;
    o.matrixAutoUpdate = false;
    if (!FINS.test(nom)) o.layers.enable(1);
    const b = etendue(o);
    boite.min.min(b.min); boite.max.max(b.max);
  }
  boite.min.y = -1.2;
  boite.min.addScalar(-.9); boite.max.addScalar(.9);
  scene.add(gltf.scene);

  const volume = calculeVolume(rendu, navire.filter((o) => !/cordage|coutures|calfatage|rides|etamine/.test(o.material.name)), boite);
  communs.uVolume.value = volume.texture; communs.uVolMin.value = volume.min; communs.uVolTaille.value = volume.taille;

  // Mer : la pièce du modèle près du navire, des anneaux au large, la même eau sur les deux.
  const { eau, ecume } = pieces;
  const flottant = { type: HalfFloatType, depthBuffer: false };
  const bordsEau = etendue(eau), cadreS = cadreDessus(bordsEau), cadreE = cadreDessus(etendue(ecume)), carene = etendue(pieces.cuivre_bruni);
  const sillage = new WebGLRenderTarget(cadreS.z * 4, cadreS.w * 4, flottant);
  releveDessus(rendu, eau, cadreS, sillage, `const vec4 H[${HOULE.length}]=vec4[${HOULE.length}](${HOULE.map((o) => `vec4(${o.map((x) => x.toFixed(5))})`)});
void main(){float h=0.;for(int i=0;i<${HOULE.length};i++)h+=H[i].w*sin(dot(H[i].xy,vP.xz)+H[i].z);gl_FragColor=vec4(vP.y-h,1.,0.,1.);}`);
  const mousse = new WebGLRenderTarget(Math.round(cadreE.z * 22.26), Math.round(cadreE.w * 22.26), { depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  releveDessus(rendu, ecume, cadreE, mousse, 'void main(){gl_FragColor=vec4(1.);}');
  ecume.visible = false;
  const reflet = new WebGLRenderTarget(4, 4, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  const uniformesMer = {
    ...communs, uReflet: { value: reflet.texture }, uSillage: { value: sillage.texture }, uEcume: { value: mousse.texture }, uOmbre: { value: vide },
    uMatReflet: { value: new Matrix4() }, uMatOmbre: { value: soleil.shadow.matrix }, uCadreS: { value: cadreS }, uCadreE: { value: cadreE },
    uCoque: { value: new Vector4((carene.min.x + carene.max.x) / 2 + 1.08, 0, (carene.max.x - carene.min.x) * .651, carene.max.z * 1.775) },
    uTeinteSoleil: { value: soleil.color.clone().multiplyScalar(soleil.intensity) }, uPixel: { value: .001 }, uTailleOmbre: { value: tailleOmbre }, uAvecReflet: { value: 1 },
  };
  const matiereMer = (dehors) => new ShaderMaterial({
    side: DoubleSide, transparent: !dehors, uniforms: uniformesMer, vertexShader: merSommets(dehors), fragmentShader: sansCommentaires(MER_PIXELS),
  });
  eau.material = matiereMer(false);
  eau.castShadow = false;
  const large = new Mesh(anneauxDeMer((bordsEau.min.x + bordsEau.max.x) / 2, Math.round((bordsEau.max.x - bordsEau.min.x) / 2), Math.round(bordsEau.max.z)), matiereMer(true));
  large.frustumCulled = false;
  scene.add(large);

  // ── Image du navire renversée dans l'eau ──
  const miroir = new PerspectiveCamera(), plan = new Plane(), q = new Vector4(), c4 = new Vector4(), haut = new Vector3(), vise = new Vector3();
  miroir.layers.set(1);
  const demi = new Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1);
  function rendReflet() {
    const sous = camera.position.y < 0;
    uniformesMer.uAvecReflet.value = sous ? 0 : 1;
    if (sous) return;
    camera.updateMatrixWorld();
    vise.set(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position);
    haut.set(0, 1, 0).applyQuaternion(camera.quaternion);
    miroir.position.set(camera.position.x, -camera.position.y, camera.position.z);
    miroir.up.set(haut.x, -haut.y, haut.z);
    miroir.lookAt(vise.x, -vise.y, vise.z);
    miroir.near = camera.near; miroir.far = camera.far;
    miroir.updateMatrixWorld();
    miroir.projectionMatrix.copy(camera.projectionMatrix);
    uniformesMer.uMatReflet.value.copy(demi).multiply(miroir.projectionMatrix).multiply(miroir.matrixWorldInverse);
    // rien de ce qui est sous l'eau ne s'y reflète : le plan de coupe proche devient la surface
    plan.set(new Vector3(0, 1, 0), .15).applyMatrix4(miroir.matrixWorldInverse);
    c4.set(plan.normal.x, plan.normal.y, plan.normal.z, plan.constant);
    const e = miroir.projectionMatrix.elements;
    q.set((Math.sign(c4.x) + e[8]) / e[0], (Math.sign(c4.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    c4.multiplyScalar(2 / c4.dot(q));
    e[2] = c4.x; e[6] = c4.y; e[10] = c4.z + 1; e[14] = c4.w;
    miroir.projectionMatrixInverse.copy(miroir.projectionMatrix).invert();
    rendu.setRenderTarget(reflet);
    rendu.setClearColor(0, 0);
    rendu.clear();
    rendu.render(scene, miroir);
    rendu.setRenderTarget(null);
  }

  // ── Boucle : on ne redessine que si quelque chose bouge ──
  let aFaire = 3, trajet = null, derniereAction = performance.now(), precedente = 0, lentes = 0, mesurees = 0, actif = false;
  const depart = { cible: new Vector3(...cible), place: new Vector3().setFromSpherical(new Spherical(orbite[2], orbite[1] * DEG, orbite[0] * DEG)) };
  commandes.target.copy(depart.cible);
  camera.position.copy(depart.cible).add(depart.place);
  commandes.update();
  const redessine = () => { aFaire = Math.max(aFaire, 2); };
  const agit = () => { derniereAction = performance.now(); trajet = null; redessine(); };
  commandes.addEventListener('start', agit);
  commandes.addEventListener('end', () => { derniereAction = performance.now(); });
  commandes.addEventListener('change', redessine);

  function dessine() {
    const sous = camera.position.y < 0;
    communs.uSous.value = sous ? 1 : 0;
    ciel.position.copy(camera.position);
    uniformesMer.uPixel.value = 2 * Math.tan(camera.fov * DEG / 2) / Math.max(1, toile.height);
    rendu.info.reset();
    rendReflet();
    rendu.render(scene, camera);
  }
  function taille() {
    const l = conteneur.clientWidth, h = conteneur.clientHeight;
    const visible = l > 0 && h > 0;
    if (visible) {
      rendu.setPixelRatio(densite);
      rendu.setSize(l, h, false);
      camera.aspect = l / h;
      camera.fov = 2 * Math.atan(Math.max(Math.tan(16 * DEG), .24 / camera.aspect)) / DEG;   // en portrait, le navire entier reste visible
      camera.updateProjectionMatrix();
      const k = petit ? .5 : .6;
      reflet.setSize(Math.max(4, Math.round(l * densite * k)), Math.max(4, Math.round(h * densite * k)));
      redessine();
    }
    if (visible !== actif) { actif = visible; precedente = 0; derniereAction = performance.now(); rendu.setAnimationLoop(visible ? boucle : null); }
  }
  function boucle(t) {
    commandes.autoRotate = tourne && !trajet && t - derniereAction > 3000;
    if (trajet) {
      let k = Math.min((performance.now() - trajet.t) / 700, 1);
      k = k * k * (3 - 2 * k);
      const d = camera.position.clone().sub(commandes.target);
      commandes.target.lerpVectors(trajet.de, trajet.a, k);
      camera.position.copy(commandes.target).add(d);
      if (k === 1) trajet = null;
      redessine();
    }
    commandes.update(precedente ? Math.min((t - precedente) / 1000, .1) : .016);
    // un appareil qui peine reçoit une image un peu moins fine plutôt que saccadée
    if (precedente && aFaire > 0 && document.visibilityState === 'visible') {
      mesurees += 1;
      if (t - precedente > 42) lentes += 1;
      if (mesurees >= 40) {
        if (lentes > 24 && densite > .8) { densite = Math.max(.75, densite * .8); taille(); }
        mesurees = lentes = 0;
      }
    }
    precedente = t;
    if (aFaire > 0) { aFaire -= 1; dessine(); }
  }

  // ── Toucher un détail le place au centre ; toucher le vide ramène à la vue d'ensemble ──
  const rayon = new Raycaster(), souris = new Vector2();
  let appui = null;
  toile.addEventListener('pointerdown', (e) => { appui = e.isPrimary ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null; });
  toile.addEventListener('pointerup', (e) => {
    if (!appui || e.button !== 0 || Math.hypot(e.clientX - appui.x, e.clientY - appui.y) > 6 || e.timeStamp - appui.t > 500) return;
    const r = toile.getBoundingClientRect();
    souris.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2);
    rayon.setFromCamera(souris, camera);
    const touche = rayon.intersectObjects(navire, false)[0];
    derniereAction = performance.now();
    trajet = { de: commandes.target.clone(), a: touche ? touche.point : depart.cible.clone(), t: performance.now() };
  });
  const s = new Spherical(), ecart = new Vector3();
  toile.addEventListener('keydown', (e) => {
    const pas = { ArrowLeft: [-6, 0, 1], ArrowRight: [6, 0, 1], ArrowUp: [0, -5, 1], ArrowDown: [0, 5, 1], '+': [0, 0, .88], '=': [0, 0, .88], PageUp: [0, 0, .88], '-': [0, 0, 1.14], PageDown: [0, 0, 1.14] }[e.key];
    if (!pas || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    agit();
    s.setFromVector3(ecart.copy(camera.position).sub(commandes.target));
    s.theta += pas[0] * DEG;
    s.phi = Math.min(commandes.maxPolarAngle, Math.max(.05, s.phi + pas[1] * DEG));
    s.radius = Math.min(commandes.maxDistance, Math.max(commandes.minDistance, s.radius * pas[2]));
    camera.position.copy(commandes.target).add(ecart.setFromSpherical(s));
  });

  // Première image : ombres du soleil (une fois pour toutes), puis le tout.
  rendu.shadowMap.needsUpdate = true;
  camera.layers.enable(1);
  camera.aspect = (conteneur.clientWidth || 16) / (conteneur.clientHeight || 9);
  camera.updateProjectionMatrix();
  await rendu.compileAsync(scene, camera);
  eau.visible = large.visible = false;
  rendu.render(scene, camera);
  eau.visible = large.visible = true;
  uniformesMer.uOmbre.value = soleil.shadow.map.texture;
  conteneur.append(toile);
  const guetteur = new ResizeObserver(taille);
  guetteur.observe(conteneur);
  const detruit = () => { guetteur.disconnect(); rendu.setAnimationLoop(null); commandes.dispose(); toile.remove(); rendu.dispose(); };
  toile.addEventListener('webglcontextlost', () => { detruit(); surPerte?.(); });
  taille();
  dessine();
  return { toile, scene, camera, commandes, rendu, redessine, dessine, detruit };
}
