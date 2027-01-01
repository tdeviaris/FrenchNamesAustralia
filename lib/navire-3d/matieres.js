/**
 * Matières, ciel et mer des maquettes de navires : tout est calculé par le navigateur, rien n'est téléchargé.
 * Les longueurs sont en mètres, dans le repère du modèle : X vers l'avant, Y vers le haut (0 = flottaison), Z vers tribord.
 */

/* Houle des maquettes (mer.py, graine 12, la même pour tous les navires) : [kx, kz, phase, amplitude].
   Les mêmes ondes prolongent la mer jusqu'à l'horizon, sans raccord visible avec la pièce « eau » du modèle. */
export const HOULE = [[-1.7819, .8247, 5.9486, .02491], [-1.32814, 1.23184, 1.1265, .02688], [-.73379, 1.50147, 1.4485, .02899], [-1.51876, .26542, .7231, .03125], [-1.315, .54219, 5.3918, .03368], [-1.19437, .5436, 3.4021, .03626], [-1.13037, -.43348, 1.6208, .03901], [-1.11518, .06186, 2.8502, .04191], [-.71135, .74547, 5.8278, .04494], [-.87106, .3807, 1.1805, .04806], [-.66358, .57342, 5.9478, .05122], [-.78827, .18244, 5.5308, .05432], [-.73412, .13514, 5.8854, .05722], [-.65427, .21487, 5.4761, .05971], [-.4613, .43685, 1.3785, .06151], [-.41577, .41314, 4.1572, .06224], [-.52919, .11116, 1.2651, .06145], [-.46407, .18307, 4.798, .05865], [-.40015, .22738, 5.9414, .05341], [-.37746, .19446, 3.7706, .04559], [-.3215, .2238, 2.0351, .03558], [-.24212, .2683, 4.9033, .02455], [-.25804, .21113, 4.5796, .01429], [-.29628, .08266, 4.4702, .00657], [-.2719, .08123, 3.5077, .00219], [-.25184, .07152, 1.7759, .00046]];

const n = (v) => (Number.isInteger(v) ? `${v}.` : `${v}`);
const ONDES = `const vec4 HOULE[${HOULE.length}]=vec4[${HOULE.length}](${HOULE.map((o) => `vec4(${o.map(n).join(',')})`).join(',')});`;

/** Bruit lissé, lu dans une petite texture aléatoire partagée. */
export const BRUIT = `uniform sampler2D uBruit;
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return textureLod(uBruit,(i+f+.5)/256.,0.).r;}
float fb(vec2 p){return vn(p)*.5+vn(p*2.03+17.)*.27+vn(p*4.1+5.)*.15+vn(p*8.3+9.)*.08;}
float hh(vec2 p){return textureLod(uBruit,(floor(mod(p,256.))+.5)/256.,0.).g;}`;

/** Ciel de beau temps voilé, brume claire à l'horizon, halo du soleil. */
export const CIEL = `uniform vec3 uSoleil;
vec3 cielNu(vec3 d){float h=max(d.y,0.),s=max(dot(d,uSoleil),0.);
 vec3 a=mix(vec3(.40,.585,.78),vec3(.055,.17,.43),1.-exp(-h*2.5));
 a=mix(a,vec3(.64,.725,.79),exp(-h*13.)*.88);
 return a+vec3(1.,.80,.56)*(.16*pow(s,6.)+.30*pow(s,40.));}
vec3 ciel(vec3 d){vec3 a=cielNu(d);if(d.y<.005)return a;vec2 p=d.xz/(d.y+.16);
 float c=fb(p*.95+vec2(3.1,8.4)),e=fb(p*3.1+c*2.4),q=c*.64+e*.36,o=fb((p+uSoleil.xz*.20)*.95+vec2(3.1,8.4));
 float k=smoothstep(.455,.62,q)*smoothstep(.012,.12,d.y);
 vec3 b=mix(vec3(.52,.585,.67),vec3(1.10,1.05,.98),clamp(.60+(c-o)*4.6+(.55-q)*1.6,0.,1.));
 b+=vec3(.5,.4,.26)*pow(max(dot(d,uSoleil),0.),10.)*(1.-k*.6);return mix(a,b,k*.80);}`;

/** Part de ciel visible en un point (ombres de contact), lue dans le volume calculé au chargement. */
export const OUVERTURE = `uniform highp sampler3D uVolume;uniform vec3 uVolMin,uVolTaille;
float ouverture(vec3 P,vec3 N,float recul){vec3 q=(P+N*recul-uVolMin)/uVolTaille,b=min(q,1.-q);float m=clamp(min(b.x,min(b.y,b.z))*14.,0.,1.);
 vec4 v=textureLod(uVolume,q,0.);vec3 a=v.xyz*2.-1.;
 float s=(.25*v.w+.5*dot(a,N)+.05)/(.25+.25*N.y+.05);return mix(1.,clamp(s,0.,1.),m);}`;

/** Ce que l'eau laisse voir : P est le point regardé, C l'œil. */
const SOUS_L_EAU = `const vec3 FOND=vec3(.006,.050,.068);
vec3 dansLEau(vec3 c,vec3 P,vec3 C){float l=distance(P,C);if(C.y>0.){if(P.y>=0.)return c;l*=-P.y/(C.y-P.y);return mix(FOND,c*exp(-l*vec3(.42,.10,.08)),exp(-l*.16));}
 if(P.y>0.)l*=C.y/(C.y-P.y);return mix(FOND*1.5,c*exp(-l*vec3(.016,.004,.003)),exp(-l*.006));}`;

/* Motif de chaque matière. Disponibles : P position, N normale, M coordonnées dans la pièce (M.x le long du fil), alea propre à la
   pièce, nr(f) qui efface un détail trop fin pour l'écran. À régler : col couleur, h relief (m), ro rugosité. */
const FIL = 'float fil=vn(vec2(M.x*2.6+alea*60.,M.y*46.+M.z*53.+alea*90.)),veine=vn(vec2(M.x*.9+alea*30.,M.y*15.+M.z*17.));';
const MOTIFS = {
  toile: `float pli=vn(vec2(M.x*1.05+alea*40.,M.y*.24))*.60+vn(vec2(M.x*.42+M.y*.33,M.y*.40-M.x*.20+alea*70.))*.55+fb(M.xy*1.7+alea*20.)*.16;h=pli*.085+vn(M.xy*9.)*.0016*nr(9.);
 float s=fb(vec2(M.x*.5+alea*31.,M.y*.17)),t=fb(M.xy*.34+alea*17.);col*=vec3(.84,.83,.80)*(.90+.10*alea+.26*(s-.35)+.16*(t-.4));col=mix(col,col*vec3(.80,.79,.76),smoothstep(.50,.76,t)*.55);
 float tr=sin(M.x*520.)*sin(M.y*520.);col*=1.+.05*tr*nr(170.);col*=.96+.08*vn(M.xy*vec2(70.,9.))*nr(40.);`,
  coutures: 'col=mix(vec3(.52,.42,.29),col,.50);',
  borde: `float ton=.013*P.x+.00095*P.x*P.x,v=(P.y-.935-ton)/(.297+.002*P.x),rg=floor(v),x=(P.x+hh(vec2(rg+20.,3.))*6.5)/6.5,bt=floor(x),a=hh(vec2(bt+30.,rg+40.)),b=hh(vec2(bt+9.,rg+71.));
 float fil=vn(vec2(P.x*2.2+a*50.,P.y*58.)),veine=fb(vec2(P.x*.42+a*90.,P.y*9.+b*40.));
 col*=vec3(.66,.64,.66)*mix(1.,.76+.42*a,nr(2.6));col=mix(col,col*vec3(.78,.70,.60),step(.80,b)*.6*nr(2.6));col*=.80+.20*mix(.5,fil,nr(40.))+.26*veine;
 float fx=min(fract(x),1.-fract(x))*6.5,fy=min(fract(v),1.-fract(v))*.297,j=smoothstep(.002,.011,fx);col*=mix(1.,.45+.55*j,nr(36.)*step(abs(N.x),.6));
 float coul=vn(vec2(P.x*3.1,P.y*.16+4.))*vn(vec2(P.x*11.,P.y*.3+30.));col=mix(col,col*vec3(.55,.50,.45),smoothstep(.36,.70,coul)*.50);
 col=mix(col,col*vec3(.56,.55,.52),smoothstep(.95,.05,P.y+.5*vn(vec2(P.x*1.3,2.)))*.6);h=fil*.0016*nr(50.)+smoothstep(0.,.03,fy)*.004*nr(24.);ro=.40+.22*veine+.10*fil;`,
  noir: `float a=fb(vec2(P.x*.5,P.y*5.)),g=vn(vec2(P.x*4.,P.y*44.+P.z*40.));col=col*(.9+.9*a)+vec3(.011,.010,.009)*(.4+a)+g*.004*nr(40.);
 float sel=smoothstep(.55,-.05,P.y+.7*(vn(vec2(P.x*1.6,7.))-.5))*step(-.9,P.y)*step(P.y,2.);col=mix(col,vec3(.085,.088,.080),sel*fb(vec2(P.x*3.,P.y*5.))*.75);
 ro=mix(.34+.34*a,.20,smoothstep(.45,.0,P.y));h=g*.0014*nr(44.);
 if(uBordage.z>0.&&P.y<5.){float q=(P.y-(uBordage.x*P.x+uBordage.y*P.x*P.x)*mix(.45,1.,smoothstep(-.3,2.4,P.y)))/.29,rg=floor(q),x=(P.x+hh(vec2(rg+20.,3.))*6.5)/6.5,b=hh(vec2(floor(x)+30.,rg+40.)),m=smoothstep(.35,.60,abs(N.z));
  float j=max(1.-smoothstep(.003,.013,min(fract(q),1.-fract(q))*.29),(1.-smoothstep(.002,.009,min(fract(x),1.-fract(x))*6.5))*nr(36.))*nr(26.)*m;
  col*=mix(1.,.72+.62*b,nr(2.6)*m);col+=vec3(.0042,.0040,.0036)*smoothstep(.10,.0,fract(q)*.29-.012)*nr(20.)*m;col*=1.-.72*j;h-=j*.0035;}`,
  pont: `float q=P.z/.27+.5,l=floor(q),x=(P.x+hh(vec2(l+50.,6.))*5.)/5.,t=floor(x),a=hh(vec2(t+12.,l+80.)),fil=vn(vec2(P.x*2.4+a*40.,P.z*74.)),us=fb(P.xz*.42+6.);
 col=mix(col,vec3(.50,.43,.33),.42);col*=mix(1.,.78+.36*a,nr(3.));col*=.84+.22*mix(.5,fil,nr(50.));col*=.80+.38*us;
 float fx=min(fract(x),1.-fract(x))*5.;col*=mix(1.,.4+.6*smoothstep(.002,.010,fx),nr(38.));h=fil*.0013*nr(60.);ro=.66+.24*a-.16*smoothstep(.55,.70,fb(P.xz*.7+40.));`,
  espar: `${FIL}col*=vec3(.68,.66,.68)*(.80+.20*mix(.5,fil,nr(36.))+.26*veine);col=mix(col,col*vec3(.62,.54,.47),smoothstep(.60,.86,vn(vec2(M.x*.35+alea*50.,alea*9.)))*.5);h=fil*.0014*nr(46.);ro=.42+.20*veine;`,
  bois: `${FIL}col*=.80*(.72+.46*alea)*(.80+.22*mix(.5,fil,nr(36.))+.28*veine);col*=.84+.30*fb(vec2(P.x+P.z,P.y)*1.4);h=fil*.0016*nr(46.);ro=.50+.24*veine;`,
  cloison: `${FIL}col=mix(col,vec3(.60,.52,.39),.3);col*=(.88+.2*alea)*(.90+.10*fil*nr(36.)+.12*veine);h=fil*.0008*nr(46.);ro=.62;`,
  cuivre: `vec2 q=vec2(P.x/1.16,(P.y-.03*P.x)/.38);q.x+=.5*mod(floor(q.y),2.);vec2 i=floor(q),f=fract(q);float a=hh(i+60.),p=fb(vec2(P.x*.7,P.y*1.5)),c=fb(P.xy*3.1+9.);
 col*=mix(1.,.86+.26*a,nr(2.));col=mix(col,vec3(.115,.245,.205),smoothstep(.40,.72,p*.7+c*.3+.16*smoothstep(-1.9,-.7,P.y))*.72);col*=mix(1.,.62+.38*smoothstep(0.,.03,f.x)*smoothstep(0.,.07,f.y),nr(8.));ro=.42+.3*p;h=(f.y*.0025+a*.001)*nr(8.);`,
  cordage: 'float g=vn(vec2(P.x+P.z,P.y)*34.);col=col*(.75+.6*g)+.0035;',
  etamine: 'float g=fb(vec2(P.x+P.z,P.y)*1.2);col*=.84+.26*g;h=fb(vec2((P.x+P.z)*1.6,P.y*.9)+alea*9.)*.03+sin((P.x+P.z)*900.)*sin(P.y*900.)*.0002*nr(300.);',
  verre: 'ro=.05;h=vn(vec2(P.x+P.z,P.y)*2.4)*.004;',
  metal: 'float g=fb(vec2(P.x+P.z,P.y)*5.);col=col*(.7+.8*g)+vec3(.012,.007,.004)*smoothstep(.5,.8,g);ro=.34+.34*g;h=g*.001*nr(20.);',
  mur: `float fil=vn(vec2(P.x*2.2,P.y*50.+P.z*30.)),veine=fb(vec2(P.x*.5,P.y*6.+P.z*4.)),use=fb(vec2(P.x*.8+P.z*.6,P.y*1.5)+30.);
 col=mix(col,vec3(.50,.345,.125),.34);col*=vec3(.84,.82,.84)*(.84+.14*mix(.5,fil,nr(40.))+.22*veine);
 float coul=vn(vec2(P.x*3.1+P.z*2.3,P.y*.16+4.))*vn(vec2(P.x*11.+P.z*7.,P.y*.3+30.));col=mix(col,col*vec3(.52,.47,.42),smoothstep(.36,.70,coul)*.55);
 col=mix(col,col*vec3(.74,.70,.64),smoothstep(.50,.72,use)*.55);h=fil*.0011*nr(50.);ro=.40+.22*veine+.10*fil;`,
  peinture: `${FIL}col*=(.90+.14*alea)*(.86+.14*fil*nr(36.)+.14*veine);ro=.44+.2*veine;h=fil*.0007*nr(46.);`,
  joint: 'col*=.9;',
};

/* Matière du modèle : [motif, pièces distinguées une à une, étoffe qui laisse passer la lumière]. */
export const MATIERES = {
  toile: ['toile', 1, 1], coutures_toile: ['coutures', 0, 1], bois_borde: ['borde', 0, 0], noir_coque: ['noir', 0, 0], pont: ['pont', 0, 0],
  matures: ['espar', 1, 0], bois_brun: ['bois', 1, 0], bois_clair: ['bois', 1, 0], affuts: ['bois', 1, 0], cloisons: ['cloison', 1, 0], rouge_sabords: ['peinture', 1, 0],
  doublage_cuivre: ['cuivre', 0, 0], cuivre_bruni: ['cuivre', 0, 0], cordage_dormant: ['cordage', 0, 0], cordage_courant: ['cordage', 0, 0], rides: ['cordage', 0, 0],
  etamine_blanche: ['etamine', 0, 1], etamine_bleue: ['etamine', 0, 1], etamine_rouge: ['etamine', 0, 1], etamine_verte: ['etamine', 0, 1], etamine_azur: ['etamine', 0, 1],
  jaune_bande: ['mur', 0, 0], jaune_filet: ['mur', 0, 0], blanc_casse: ['peinture', 1, 0], vergues_noircies: ['peinture', 1, 0], borde_canots: ['bois', 1, 0], toile_peinte: ['toile', 1, 0],
  tole: ['metal', 0, 0], tole_peinte: ['metal', 0, 0], laiton: ['metal', 0, 0], vitrage: ['verre', 0, 0], ferrures: ['metal', 0, 0], fonte: ['metal', 0, 0], brique: ['joint', 0, 0], calfatage: ['joint', 0, 0], coutures_pont: ['joint', 0, 0],
};

/** Ajoute motif, relief, ombres de contact et translucidité à une matière standard de three.js. */
export function habille(matiere, communs) {
  const [motif, pieces, etoffe] = MATIERES[matiere.name] || ['joint', 0, 0];
  matiere.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, communs);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vP,vNm;${pieces ? 'attribute vec4 piece;varying vec4 vPiece;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvP=(modelMatrix*vec4(position,1.)).xyz;vNm=mat3(modelMatrix)*normal;${pieces ? 'vPiece=piece;' : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vP,vNm;${pieces ? 'varying vec4 vPiece;' : ''}
${BRUIT}
${OUVERTURE}
${SOUS_L_EAU}
uniform vec3 uBordage;float fw_;float nr(float f){return 1.-smoothstep(.22,.75,fw_*f);}
vec3 bosse(vec3 p,vec3 N,float h){vec3 dx=dFdx(p),dy=dFdy(p),a=cross(dy,N),b=cross(N,dx);float d=dot(dx,a)*(gl_FrontFacing?1.:-1.);vec3 g=sign(d)*(dFdx(h)*a+dFdy(h)*b);return normalize(max(abs(d),1e-9)*N-g);}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 P=vP,N=normalize(vNm),col=diffuseColor.rgb;float h=0.,ro=-1.;${pieces ? 'vec3 M=vPiece.xyz;float alea=vPiece.w;' : 'vec3 M=vP;float alea=.5;'}
fw_=sqrt(length(dFdx(P))*length(dFdy(P)))+1e-5;
{${MOTIFS[motif]}}
float ao=ouverture(P,N,.42);diffuseColor.rgb=max(col,0.);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=ro<0.?roughness:ro;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif(h!=0.)normal=bosse(-vViewPosition,normal,h);')
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
${etoffe ? `{vec3 T=diffuseColor.rgb*diffuseColor.rgb*1.15;float k=max(dot(-geometryNormal,directionalLights[0].direction),0.);
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
if(k>0.&&receiveShadow)k*=getShadow(directionalShadowMap[0],directionalLightShadows[0].shadowMapSize,1.,-.0045,directionalLightShadows[0].shadowRadius*1.6,vDirectionalShadowCoord[0]);
#endif
reflectedLight.directDiffuse+=RECIPROCAL_PI*T*k*directionalLights[0].color*.80;
#ifdef USE_ENVMAP
reflectedLight.directDiffuse+=RECIPROCAL_PI*T*getIBLIrradiance(-geometryNormal)*.30*ouverture(P,-N,.42);
#endif
}` : ''}`)
      .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse=reflectedLight.indirectDiffuse*ao+diffuseColor.rgb*(1.-ao)*vec3(.060,.050,.038);
reflectedLight.indirectSpecular*=smoothstep(.05,.75,ao)*(roughnessFactor>.8?.35:1.);`)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\nif(P.y<0.||cameraPosition.y<0.)gl_FragColor.rgb=dansLEau(gl_FragColor.rgb,P,cameraPosition);');
  };
  matiere.customProgramCacheKey = () => `${motif}${pieces}${etoffe}`;
  return matiere;
}

/* ─────────────── Ciel (fond et lumière d'ambiance) ─────────────── */
export const CIEL_SOMMETS = 'varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
export const cielFond = (lumiere) => `${BRUIT}\n${CIEL}\nvarying vec3 vD;uniform float uSous;
void main(){vec3 d=normalize(vD),c=ciel(d);
${lumiere ? 'if(d.y<0.)c=mix(cielNu(vec3(d.x,0.,d.z)),vec3(.035,.085,.105),smoothstep(0.,.22,-d.y));c=min(c,vec3(1.8))*1.18;'
    : 'if(uSous>.5)c=vec3(.006,.05,.068)*mix(1.5,.55,smoothstep(0.,.9,-d.y));else if(d.y<0.)c=mix(cielNu(vec3(d.x,0.,d.z)),vec3(.006,.050,.068),smoothstep(0.,.05,-d.y));'}
gl_FragColor=vec4(c,1.);
${lumiere ? '' : '#include <tonemapping_fragment>\n#include <colorspace_fragment>'}}`;

/* ─────────────── Mer ─────────────── */
export const merSommets = (dehors) => `${ONDES}
varying vec3 vP;void main(){vec3 p=(modelMatrix*vec4(position,1.)).xyz;
${dehors ? 'float d=length(p.xz-vec2(-11.,0.)),f=1.-smoothstep(120.,420.,d);if(f>0.)for(int i=0;i<26;i++)p.y+=f*HOULE[i].w*sin(dot(HOULE[i].xy,p.xz)+HOULE[i].z);' : ''}
vP=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;

export const MER_PIXELS = `${ONDES}
${BRUIT}
${CIEL}
${OUVERTURE}
#include <packing>
uniform sampler2D uReflet,uSillage,uEcume,uOmbre;uniform mat4 uMatReflet,uMatOmbre;uniform vec4 uCadreS,uCadreE,uCoque;uniform vec3 uTeinteSoleil;uniform float uPixel,uTailleOmbre,uSous,uAvecReflet;
varying vec3 vP;
const vec3 FOND=vec3(.006,.050,.068);
float ombre(vec3 P){vec4 c=uMatOmbre*vec4(P,1.);if(c.x<0.||c.y<0.||c.x>1.||c.y>1.||c.z>1.)return 1.;float s=0.,g=hh(gl_FragCoord.xy)*6.283;
 for(int i=0;i<6;i++){float a=g+float(i)*2.4,r=sqrt((float(i)+.5)/6.)*5.;s+=step(c.z-.0009,unpackRGBAToDepth(texture2D(uOmbre,c.xy+vec2(cos(a),sin(a))*r/uTailleOmbre)));}return s/6.;}
vec2 rides(vec2 p,float e){vec2 q=vec2(dot(p,vec2(-.906,.423)),dot(p,vec2(.423,.906))*.55);float a=vn(q),b=vn(q+vec2(e,0.)),c=vn(q+vec2(0.,e));vec2 g=vec2(b-a,c-a)/e;return vec2(-.906*g.x+.233*g.y,.423*g.x+.498*g.y);}
void main(){
 vec3 P=vP,V=cameraPosition-P;float dist=length(V);V/=dist;vec2 x=P.xz;
 float pas=dist*uPixel,f=pas/sqrt(max(abs(V.y),.03)),haut=0.,perdu=0.;vec2 g=vec2(0.);
 for(int i=0;i<26;i++){vec4 o=HOULE[i];float k=length(o.xy),m=exp(-pow(k*f*.42,2.)),t=dot(o.xy,x)+o.z;g+=o.xy*(o.w*m*cos(t));haut+=o.w*m*sin(t);perdu+=.5*k*k*o.w*o.w*(1.-m*m);}
 // sillage du modèle : ce que la pièce « eau » ajoute à la houle
 vec2 us=(x-uCadreS.xy)/uCadreS.zw;vec2 bs=min(us,1.-us);float ms=clamp(min(bs.x,bs.y)*8.,0.,1.);
 if(ms>0.){vec2 e=vec2(.5)/uCadreS.zw;
  #define HS(u) (texture2D(uSillage,u).r/max(texture2D(uSillage,u).g,.02))
  g+=ms*vec2(HS(us+vec2(e.x,0.))-HS(us-vec2(e.x,0.)),HS(us+vec2(0.,e.y))-HS(us-vec2(0.,e.y)));}
 // vaguelettes
 float r1=exp(-f*f*3.),r2=exp(-f*f*16.),r3=exp(-f*f*90.),rafale=.55+.9*fb(x*.035+2.);
 g+=rafale*(rides(x*1.15+haut*.6,.25)*.085*r1+rides(x*2.9+31.,.25)*.040*r2+rides(x*7.3+57.,.25)*.016*r3);
 perdu+=rafale*rafale*(.0062*(1.-r1)+.0062*(1.-r2)+.0060*(1.-r3));
 vec3 N=normalize(vec3(-g.x,1.,-g.y));
 if(uSous>.5){ // vue d'en dessous : la surface laisse passer un disque de lumière
  float c=max(dot(-N,V),0.);vec3 cs=mix(FOND*1.5,vec3(.16,.40,.44)*(.7+haut*.9),smoothstep(.45,.95,c));gl_FragColor=vec4(mix(FOND*1.5,cs,exp(-dist*.010)),1.-.16*smoothstep(.45,.95,c)*exp(-dist*.012));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  return;}
 float NV=max(dot(N,V),.02),F=.02+.98*pow(1.-NV,5.)/(1.+18.*perdu),ao=ouverture(P,vec3(0.,1.,0.),.7),om=ombre(P);
 vec3 R=reflect(-V,N);R.y=abs(R.y)+perdu*2.6;R=normalize(R);
 vec3 refl=mix(ciel(R),cielNu(R)*.75+.2,smoothstep(.004,.03,perdu)*.5);
 if(uAvecReflet>.5&&dist<400.){vec4 c=uMatReflet*vec4(P+R*(9.+7.*NV),1.);vec2 u=c.xy/c.w;vec2 b=min(u,1.-u);if(c.w>0.&&min(b.x,b.y)>0.){vec4 s=(textureLod(uReflet,u,1.6+min(f*2.,2.2))+textureLod(uReflet,u+vec2(g.x,g.y)*.05,2.6))*.5;refl=mix(refl,s.rgb/max(s.a,.02),s.a*clamp(min(b.x,b.y)*20.,0.,1.));}}
 // couleur de l'eau : bleu-vert profond, plus clair à travers les crêtes
 float crete=smoothstep(-.25,.55,haut),contre=pow(max(dot(-V,normalize(vec3(uSoleil.x,-.12,uSoleil.z))),0.),3.);
 vec3 eau=FOND*(.75+.5*ao)+vec3(.010,.062,.066)*crete*(.35+.65*om)*(.6+1.5*contre)*(1.-.4*NV);
 // soleil sur les facettes
 vec3 H=normalize(V+uSoleil);float NH=max(dot(N,H),0.),al=.0011+perdu*1.9,t2=(1.-NH*NH)/max(NH*NH,1e-4),D=exp(-t2/al)/(3.1416*al*NH*NH*NH*NH+1e-5),Fh=.02+.98*pow(1.-max(dot(V,H),0.),5.);
 vec3 c=mix(eau,refl,F)+uTeinteSoleil*min(D*Fh*.25/max(NV,.12),14.)*max(uSoleil.y,0.)*om;
 // écume : celle du modèle, adoucie et déchiquetée, plus quelques moutons au large
 vec2 ue=(x-uCadreE.xy)/uCadreE.zw;float ec=0.,lait=0.,grain=fb(x*3.2)*.6+fb(x*11.)*.4;
 if(ue.x>0.&&ue.y>0.&&ue.x<1.&&ue.y<1.){float a=textureLod(uEcume,ue,max(1.5,log2(pas*22.26+.01))).r,b=textureLod(uEcume,ue,4.2).r;lait=textureLod(uEcume,ue,5.4).r;
  vec2 w=x+vec2(fb(x*.9+3.),fb(x*.9+21.))*1.5;float v1=abs(vn(w*1.7)-.5)*2.,v2=abs(vn(w*4.3+40.)-.5)*2.,fin=1.-smoothstep(.03,.12,pas),maille=mix(.55,1.-smoothstep(0.,.62,min(v1,v2*1.15+.06)),fin);
  ec=smoothstep(.16,.92,(a*.42+b*.78)*1.28-(1.-maille)*.56+(grain-.5)*.62*fin-.05);}
 ec=max(ec,smoothstep(.40,.66,haut+.60*(fb(x*.55+11.)-.5)+.55*(grain-.5)-.06)*.42*exp(-dist*.004)*(1.-smoothstep(0.,.02,perdu)*.6));
 c=mix(c,vec3(.055,.17,.17)*(.45+.55*om),clamp(lait*1.1,0.,.55)*(1.-F));
 c=mix(c,(vec3(.60,.66,.70)*(.45+.55*ao)*.62+uTeinteSoleil*.24*max(dot(N,uSoleil),0.)*om)*(.52+.80*grain),clamp(ec,0.,1.)*.94);
 // brume au loin
 vec3 loin=cielNu(vec3(-V.x,0.,-V.z));c=mix(c,loin,1.-exp(-pow(dist/2600.,1.3)));
 // près de la coque, l'eau laisse deviner la carène
 float pres=1.-smoothstep(.75,1.35,length((x-uCoque.xy)/uCoque.zw));
 gl_FragColor=vec4(c,1.-pres*(1.-F)*(1.-ec)*.40);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
