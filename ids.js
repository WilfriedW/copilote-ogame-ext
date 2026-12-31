var OG_BUILD = {1:'metal', 2:'crystal', 3:'deut', 4:'solar', 12:'fusion', 14:'robot', 15:'nanite', 21:'shipyard', 22:'smetal', 23:'scrystal', 24:'sdeut', 31:'lab', 33:'terra', 34:'depot', 36:'dock', 44:'silo'};

/* Les installations d'une lune, à part d'OG_BUILD : une lune n'est pas une
   planète du moteur, et ses bâtiments propres n'ont rien à faire dans la
   grille d'une planète. Robots, chantier et hangars s'y construisent aussi,
   sous leurs identifiants habituels (ENH-184). */
var OG_LUNE = {41:'lunarBase', 42:'phalanx', 43:'jumpGate', 14:'robot', 21:'shipyard', 22:'smetal', 23:'scrystal', 24:'sdeut'};

var OG_TECH = {106:'espionage', 108:'computer', 109:'weapons', 110:'shielding', 111:'armour', 113:'energy', 114:'hyper', 115:'combustion', 117:'impulse', 118:'hyperdrive', 120:'laser', 121:'ion', 122:'plasma', 123:'irn', 124:'astro', 199:'graviton'};

/* Formes de vie : chaque race occupe deux séries, ses douze bâtiments puis ses
   dix-huit recherches. Le chiffre des milliers est la race — 111xx/112xx les
   Humains, 121xx/122xx les Rock'tal, 131xx/132xx les Mécas, 141xx/142xx les
   Kaelesh (validé le 26 novembre 2026). Les noms par défaut vivent dans
   rules.json ; ceux que le jeu affiche les remplacent dès qu'une page les
   montre. */

/**
 * Délai avant d'avoir réuni ce qui manque, au débit horaire donné.
 * @param {number} manque quantité manquante
 * @param {number} parHeure production horaire
 * @returns {number} secondes, 0 si rien ne manque, Infinity si la production
 *   n'y arrivera pas
 */
function etaSecs(manque, parHeure){
  if(!(manque > 0)) return 0;
  return parHeure > 0 ? manque / parHeure * 3600 : Infinity;
}
/**
 * Délai lisible : « 2h 14m », « 7m », ou l'aveu que ça n'arrivera pas.
 * @param {number} secs secondes
 * @returns {string}
 */
function hms(secs){
  if(!isFinite(secs)) return 'jamais à ce rythme';
  // Arrondi vers le haut : mieux vaut que le bouton soit cliquable avant
  // l'heure annoncée que l'inverse.
  const h = Math.floor(secs / 3600), m = Math.ceil((secs % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${Math.max(1, m)}m`;
}

/**
 * File de jeu d'une case de forme de vie, d'après son identifiant.
 * Chaque race occupe deux séries consécutives : bâtiments puis recherches,
 * donc la centaine impaire construit et la paire cherche (111xx/112xx pour
 * les Humains, 121xx/122xx pour les Rock'tal).
 * @param {number|string} id identifiant de la case
 * @returns {string} lfbuilding | lfresearch
 */
function lfQueue(id){ return Math.floor(+id / 100) % 2 ? 'lfbuilding' : 'lfresearch'; }

/**
 * Fond le relevé d'une page dans les cases de forme de vie connues d'une
 * planète (ISS-619). Une case lue complète ce qu'on savait d'elle. Une page de
 * forme de vie lue en entier fait foi pour sa file : une case de cette file
 * qu'elle ne montre plus a été réinitialisée, ou appartient à l'ancienne forme
 * de vie, et passe à 0. Ses prix vus restent : ils valent pour les autres
 * planètes. Une lecture partielle (panneau de détail seul) n'efface rien.
 * Elle est aussi marquée `horsCase` (ISS-758) : le jeu ne la laisse pas
 * monter tant qu'aucune case ne la tient. Une case lue hors de la grille
 * (`horsGrille`, panneau de détail seul) ne compte pas comme vue dans la grille.
 * @param {object} prev cases connues, par identifiant
 * @param {object} lu cases lues sur la page, par identifiant
 * @param {object|null} complet files lues en entier (`{ lfresearch: true }`)
 * @param {number} at heure du relevé
 * @returns {object} nouvelles cases
 */
function lfFondPage(prev, lu, complet, at){
  const out = { ...(prev || {}) };
  const dansGrille = id => !!(lu && lu[id] && !lu[id].horsGrille);
  for (const [id, v] of Object.entries(lu || {})) {
    const { horsGrille, ...w } = v;
    out[id] = { ...(out[id] || {}), ...w, at };
    // ISS-758 : revue dans une tuile, la case est de nouveau dans la grille
    if (!horsGrille) delete out[id].horsCase;
  }
  for (const file of Object.keys(complet || {})) {
    if (!complet[file]) continue;
    for (const id of Object.keys(out)) {
      if (lfQueue(id) !== file || dansGrille(id)) continue;
      /* ISS-758 : niveau 0 ne suffit pas, le plan proposait alors le niveau 1.
         Hors de la grille, le jeu ne la laisse pas monter : elle est marquée,
         et ses prix vus restent pour le jour où une case la reprend. */
      const v = { ...out[id], lvl: 0, horsCase: true, at };
      delete v.monte;
      out[id] = v;
    }
  }
  return out;
}

/**
 * Durée ISO-8601 affichée par le jeu (« PT30M34S »), en secondes.
 * @param {string|null} iso attribut datetime
 * @returns {number} secondes, 0 si rien n'est affiché
 */
function lfSecs(iso){
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(iso || ''));
  return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
}
/**
 * Rang de la ressource d'une ligne de coût, d'après ses classes.
 * @param {string} cls attribut class de la ligne
 * @returns {number} 0 métal, 1 cristal, 2 deutérium, -1 autre chose
 */
function lfRes(cls){
  const c = String(cls || '');
  return /\bmetal\b/.test(c) ? 0 : /\bcrystal\b/.test(c) ? 1 : /deuter/.test(c) ? 2 : -1;
}
/**
 * Les emplacements d'une planète, lus dans l'infobulle de sa vignette : sous le
 * nom et les coordonnées, le jeu y écrit « 12.800km (150/163) ». Rien d'autre
 * ne les publie — ni la page Ressources, ni les métadonnées de la page. Les
 * coordonnées ne peuvent pas s'y glisser : elles se séparent par des
 * deux-points.
 * Le bon sens des chiffres se juge ailleurs, dans le panneau, avec le reste de
 * ce que le jeu publie.
 * @param {string} tip texte de l'infobulle, balises retirées
 * @returns {{pris:number, max:number}|null} null si l'infobulle ne le dit pas
 */
function casesTuile(tip){
  const m = /\((\d+)\/(\d+)\)/.exec(String(tip || ''));
  return m ? { pris: +m[1], max: +m[2] } : null;
}
/**
 * L'identifiant de jeu d'une lune, lu dans l'adresse de son lien (`cp=`) dans
 * la liste des planètes. Une suite de chiffres ou rien : l'adresse vient du
 * DOM, et une clé bancale ne doit jamais servir d'identifiant.
 * @param {string} href adresse du lien de la lune
 * @returns {string|null}
 */
function luneLien(href){
  const m = /[?&]cp=(\d+)(?:&|#|$)/.exec(String(href || ''));
  return m ? m[1] : null;
}
/**
 * Le nom d'une lune, lu dans son infobulle : ce qui précède ses coordonnées
 * (« Lune [1:234:5] 8.660km (0/1) »).
 * @param {string} tip texte de l'infobulle, balises retirées
 * @returns {string}
 */
function luneNom(tip){
  const m = /^\s*(.*?)\s*\[\d+:\d+:\d+\]/.exec(String(tip || ''));
  return m ? m[1].slice(0, 80) : '';
}
/**
 * L'état d'une case de forme de vie, lu dans l'infobulle de sa tuile. Le jeu y
 * écrit le nom sur la première ligne et la raison du refus sur la suivante
 * (« Académie des sciences », puis « La population est trop faible. ») : seule
 * la raison est examinée, sinon un nom qui contiendrait le mot suffirait à
 * classer la case.
 * Trois refus, et le plan ne les traite pas pareil : « pas assez de ressources »
 * est une attente qu'il sait combler en épargnant, un prérequis manquant et une
 * population trop faible sont des murs. Les confondre coûtait une carte par
 * jour sur une case que le jeu refuse — le plan ne modélise ni la population ni
 * la nourriture, il ne saura jamais de lui-même quand le mur tombe.
 * ponytail: reconnu en français seulement, comme lfEffect ; une autre langue
 * rend « ok », donc le comportement d'avant.
 * @param {string} tip attribut data-tooltip-title de la tuile
 * @returns {string} ok | short | locked | pop | busy
 */
function lfState(tip){
  const raison = String(tip || '').split(/<br\s*\/?>|\n/i).slice(1).join(' ');
  /* ISS-309 : « L'usine de nanites est en chantier » n'est ni un mur ni un
     manque : la case redevient possible à la fin de la montée. */
  return /usine de nanites/i.test(raison) ? 'busy'
    : /population/i.test(raison) ? 'pop'
    : /pas assez/i.test(raison) ? 'short'
    : /pr[ée]requis/i.test(raison) ? 'locked' : 'ok';
}
/**
 * La phrase du jeu quand il refuse une case faute de population, telle quelle :
 * c'est le seul endroit où il dit quelle population manque, et le panneau la
 * cite plutôt que de la paraphraser (ISS-377).
 * @param {string} tip attribut data-tooltip-title de la tuile
 * @returns {string|null} la raison, sans balises, bornée ; null hors refus de population
 */
function lfRaisonPop(tip){
  const raison = String(tip || '').split(/<br\s*\/?>|\n/i).slice(1).join(' ')
    .replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return /population/i.test(raison) ? raison.slice(0, 160) : null;
}
/**
 * La population et la nourriture d'une planète, lues dans les infobulles de la
 * barre de ressources du jeu (#population_box, #food_box). Elles disent ce que
 * l'infobulle d'une case refusée tait : si la population bute sur le logement
 * ou sur la nourriture. Relevé sur le jeu (s284-fr) : « Disponible »,
 * « Formes de vie N2 », « N3 », « Logement », « Rassasiés », « Affamés »,
 * « Taux de croissance » ; et pour la nourriture « Disponible », « Capacité de
 * stockage », « Surproduction », « Consommation ». Les nombres s'écrivent à la
 * française : point des milliers, virgule décimale.
 * ponytail: les libellés ne sont reconnus qu'en français, comme lfState.
 * @param {string} popTip infobulle de la population
 * @param {string} foodTip infobulle de la nourriture
 * @returns {object|null} {pop, n2, n3, logement, rassasies, affames, croissance, nour, nourCap, surprod, conso}
 */
function vieDuJeu(popTip, foodTip){
  const nombre = s => {
    const t = String(s || '').replace(/<[^>]*>/g, '').replace(/[±\s]/g, '').replace(/\./g, '').replace(',', '.');
    const m = /^-?\d+(?:\.\d+)?/.exec(t);
    return m ? +m[0] : null;
  };
  const lignes = tip => {
    const o = {};
    String(tip || '').replace(/<th>([\s\S]*?)<\/th>\s*<td>([\s\S]*?)<\/td>/gi, (_, k, v) => { o[ogNorm(k.replace(/<[^>]*>/g, ''))] = nombre(v); return ''; });
    return o;
  };
  const p = lignes(popTip), f = lignes(foodTip);
  const champs = { pop: p.disponible, n2: p['formes de vie n2'], n3: p['formes de vie n3'], logement: p.logement,
    rassasies: p.rassasies, affames: p.affames, croissance: p['taux de croissance'],
    nour: f.disponible, nourCap: f['capacite de stockage'], surprod: f.surproduction, conso: f.consommation };
  if (!Number.isFinite(champs.pop) || !Number.isFinite(champs.logement)) return null;
  const out = {};
  for (const [k, v] of Object.entries(champs)) if (Number.isFinite(v)) out[k] = v;
  return out;
}
/**
 * La ressource dont une case de forme de vie augmente la production, lue dans
 * la phrase d'effet du panneau de détail du jeu. Rien d'autre ne le dit : la
 * liste n'affiche qu'une vignette, un nom et un niveau, et le classement se
 * faisait donc au prix seul — une case qui produit passait derrière n'importe
 * quelle case militaire moins chère.
 * ponytail: on ne retient que la ressource, pas le pourcentage, que le jeu
 * n'affiche pas tant que le niveau n'est pas atteint ; et la phrase n'est
 * reconnue qu'en français, comme tout le reste du panneau.
 * @param {string} text texte du panneau de détail
 * @returns {number|null} 0 métal, 1 cristal, 2 deutérium, null si rien de lisible
 */
function lfEffect(text) {
  const t = String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const m = t.match(/augmente la production (?:de |d')?(metal|cristal|deuterium)/);
  return m ? ['metal', 'cristal', 'deuterium'].indexOf(m[1]) : null;
}

var OG_SHIPS = {202:'sc', 203:'lc', 204:'lf', 205:'hf', 206:'cr', 207:'bs', 208:'col', 209:'rec', 210:'pr', 211:'bb', 213:'ds', 215:'bc', 218:'rp', 219:'pf'};

/* Défense, relevée sur le jeu : la page Défense balise ses cases comme le
   chantier, et l'ordre des identifiants suit celui des colonnes. Le total ne
   suffit pas : un tas d'un seul type est gratuit à percer — le croiseur a un
   tir rapide de 10 sur le lanceur de missiles, le destructeur de 10 sur le
   laser léger, et aucun des deux sur l'autre. Savoir lequel manque demande de
   les compter séparément. Les missiles (502, 503) vivent dans le silo, pas
   au sol : ils ne protègent pas d'un pillage et restent hors de ce total. */
var OG_DEF = {401:'rl', 402:'ll', 403:'hl', 404:'gc', 405:'ic', 406:'pt', 407:'sd', 408:'ld'};
/* ENH-621 : missiles d'interception et interplanétaires, lus à part. */
var OG_MISSILES = {502:'abm', 503:'ipm'};

var OG_MISSIONS = {1:'attaque', 2:'attaque groupée', 3:'transport', 4:'stationnement', 5:'stationnement allié', 6:'espionnage', 7:'colonisation', 8:'recyclage', 9:'destruction de lune', 15:'expédition', 18:'exploration'};

/* Ce qui mérite un son (ENH-242) : une fin de minuteur qui
   appelle un geste du joueur. Une flotte qui rentre de transport ou de
   stationnement n'attend rien ; une expédition rentrée attend d'être relancée.
   Un chantier fini ne demande rien si un autre le suit dans la même file. */
var OG_MISSIONS_A_RELANCER = [15];

/**
 * Dit si la fin de ce minuteur du jeu demande une action du joueur (son,
 * notification gardée) ou n'est qu'une information (silence).
 * @param {object} t minuteur relevé ({type, end, planetId, mission, label})
 * @param {object[]} timers tous les minuteurs connus, pour voir si la file a une suite
 * @returns {boolean} vrai pour une action à faire
 */
function finDemandeAction(t, timers) {
  if (!t) return false;
  if (t.type === 'fleet') {
    // Un minuteur relevé avant que la mission ne soit retenue n'a que son libellé.
    if (t.mission != null) return OG_MISSIONS_A_RELANCER.includes(+t.mission);
    return /exp[ée]dition/i.test(t.label || '');
  }
  const scope = u => u.type === 'research' ? 'g' : (u.planetId || 'g');
  return !(timers || []).some(u => u !== t && u.type === t.type && scope(u) === scope(t) && u.end > t.end + 5);
}

var OG_CLASS = {0:'none', 1:'collector', 2:'general', 3:'explorer'};

var OG_NAMES = {
  1:'Mine de métal', 2:'Mine de cristal', 3:'Synthétiseur de deutérium', 4:'Centrale électrique solaire', 12:'Centrale électrique de fusion',
  14:'Usine de robots', 15:'Usine de nanites', 21:'Chantier spatial', 22:'Hangar de métal', 23:'Hangar de cristal', 24:'Réservoir de deutérium',
  31:'Laboratoire de recherche', 33:'Terraformeur', 34:'Dépôt de ravitaillement', 36:'Dock spatial', 44:'Silo de missiles',
  41:'Base lunaire', 42:'Phalange de capteurs', 43:'Porte de saut spatial',
  106:'Technologie Espionnage', 108:'Technologie Ordinateur', 109:'Technologie Armes', 110:'Technologie Bouclier', 111:'Protection des vaisseaux',
  113:'Technologie Énergie', 114:'Technologie Hyperespace', 115:'Réacteur à combustion', 117:'Réacteur à impulsion', 118:'Propulsion hyperespace',
  120:'Technologie Laser', 121:'Technologie Ions', 122:'Technologie Plasma', 123:'Réseau de recherche intergalactique', 124:'Astrophysique', 199:'Technologie Graviton',
  212:'Satellite solaire', 217:'Foreuse'
};

/* Les noms de vaisseaux tels que le client français les écrit dans le détail
   d'une flotte, ramenés à leur clé. Le détail ne porte aucun identifiant :
   c'est le nom ou rien. Clés normalisées par `ogNorm` — sans accents, sans
   ponctuation — pour qu'une apostrophe typographique ou une majuscule ne
   fassent pas perdre un vaisseau. */
var OG_SHIP_NOMS = {
  'petit transporteur':'sc', 'grand transporteur':'lc', 'chasseur leger':'lf', 'chasseur lourd':'hf',
  'croiseur':'cr', 'vaisseau de bataille':'bs', 'vaisseau de colonisation':'col', 'recycleur':'rec',
  'sonde d espionnage':'pr', 'sonde despionnage':'pr', 'bombardier':'bb', 'destructeur':'ds',
  'etoile de la mort':'rip', 'traqueur':'bc', 'faucheur':'rp', 'eclaireur':'pf',
  'satellite solaire':'sat', 'foreuse':'crawl'
};
/* Les noms de défenses tels que le client français les écrit sous la file du
   chantier : la file n'y porte aucun identifiant, seulement l'image et son
   texte. Mêmes clés que `OG_DEF`, normalisées par `ogNorm`. */
var OG_DEF_NOMS = {
  'lanceur de missiles':'rl', 'artillerie laser legere':'ll', 'artillerie laser lourde':'hl', 'canon de gauss':'gc',
  'artillerie a ions':'ic', 'lanceur de plasma':'pt', 'petit bouclier':'sd', 'grand bouclier':'ld'
};
var OG_MISSILE_NOMS = { 'missile d interception':'abm', 'missiles d interception':'abm', 'missile interplanetaire':'ipm', 'missiles interplanetaires':'ipm' };
function ogNorm(s){ return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }

/**
 * Durée ISO-8601 du jeu, jours compris (« P2DT17H41M20S »), en secondes.
 * @param {string|null} iso attribut datetime
 * @returns {number|null} secondes, null si illisible
 */
function ogDuree(iso){
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(iso || '').trim());
  if (!m || iso === 'P' || iso === 'PT') return null;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}
/**
 * Un compte à rebours tel que le jeu l'écrit en clair (« 2j 17h 40m », « 1m 17s »).
 * Le texte est tenu à jour par le jeu, l'attribut datetime ne l'est pas.
 * @param {string} txt texte affiché
 * @returns {number|null} secondes, null si illisible
 */
function ogDureeTexte(txt){
  const t = String(txt || '').toLowerCase();
  let s = 0, vu = false;
  for (const m of t.matchAll(/(\d+)\s*(sem|j|d|h|m|s)\b/g)) {
    vu = true;
    s += +m[1] * ({ sem: 604800, j: 86400, d: 86400, h: 3600, m: 60, s: 1 })[m[2]];
  }
  return vu ? s : null;
}
/**
 * La file du chantier spatial, telle que l'encadré « Chantier spatial » l'écrit
 * sur la Vue d'ensemble, le Chantier et la Défense (pages enregistrées par
 * Wilfried, ISS-246) : la pièce en cours avec son identifiant et ce qu'il en
 * reste, puis les lots suivants, sans identifiant — le nom seul.
 *
 * Lu comme du texte, sans DOM. Un lot dont le nom n'est pas reconnu garde
 * `id: null` : le panneau sait alors que la file contient quelque chose qu'il
 * ne sait pas compter.
 * @param {string} html contenu de `#productionboxshipyardcomponent`
 * @returns {{lots:{id:number|null, nom:string, n:number}[], unite:number|null,
 *   uniteIso:number|null, file:number|null}|null} null si l'encadré ne construit rien.
 *   `unite`/`file` : restes affichés (texte), `uniteIso` : reste au chargement.
 */
function ogFileChantier(html){
  const h = String(html || '');
  const cons = /<table[^>]*class="[^"]*\bconstruction\b[^"]*"[^>]*>([\s\S]*?)<\/table>/i.exec(h);
  if (!cons) return null;
  const c = cons[1];
  const id = /openTech=(\d+)/.exec(c), n = /class="[^"]*\bshipSumCount\b[^"]*"[^>]*>\s*([\d.\s]+)</.exec(c);
  if (!id || !n) return null;
  const nom = /<th[^>]*>([\s\S]*?)<\/th>/i.exec(c);
  const tUnite = /<time[^>]*class="[^"]*\bshipyardCountdownUnit\b[^"]*"[^>]*datetime="([^"]*)"[^>]*>([^<]*)</i.exec(c);
  const tFile = /<time[^>]*class="[^"]*\bshipyardCountdown\b(?!Unit)[^"]*"[^>]*datetime="([^"]*)"[^>]*>([^<]*)</i.exec(c);
  const lots = [{ id: +id[1], nom: nom ? nom[1].replace(/<[^>]*>/g, '').trim() : '', n: +n[1].replace(/\D/g, '') }];
  const q = /<table[^>]*class="[^"]*\bqueue\b[^"]*"[^>]*>([\s\S]*?)<\/table>/i.exec(h);
  if (q) for (const td of q[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)) {
    const alt = /<img[^>]*\balt="([^"]*)"/i.exec(td[1]);
    const k = /(\d[\d.\s]*)\s*$/.exec(td[1].replace(/<[^>]*>/g, ' ').trim());
    if (!alt || !k) continue;
    const cle = ogNorm(alt[1]);
    const ship = Object.keys(OG_SHIPS).find(i => OG_SHIPS[i] === OG_SHIP_NOMS[cle]);
    const def = Object.keys(OG_DEF).find(i => OG_DEF[i] === OG_DEF_NOMS[cle])
      || Object.keys(OG_MISSILES).find(i => OG_MISSILES[i] === OG_MISSILE_NOMS[cle]);
    const sat = cle === 'satellite solaire' ? 212 : cle === 'foreuse' ? 217 : null;
    lots.push({ id: ship ? +ship : def ? +def : sat, nom: alt[1], n: +k[1].replace(/\D/g, '') });
  }
  return {
    lots,
    unite: tUnite ? ogDureeTexte(tUnite[2]) : null, uniteIso: tUnite ? ogDuree(tUnite[1]) : null,
    file: tFile ? ogDuree(tFile[1]) : null
  };
}
/**
 * Le détail d'une flotte, tel que le jeu l'écrit dans l'infobulle d'un
 * mouvement (encart des événements) ou dans le tableau `fleetinfo` de la page
 * Mouvements de flotte : une rangée par vaisseau sous « Vaisseaux », une par
 * ressource sous « Chargement ».
 *
 * Lu comme du texte, sans DOM : la chaîne vient de la page, on n'en construit
 * aucun élément, on n'en retient que des noms connus et des nombres.
 * Un nombre que le jeu masque (« ? » quand l'espionnage est trop faible) ne
 * devient pas zéro : la clé reste absente, et `connu` le dit.
 * @param {string} html le détail, entités déjà décodées ou non
 * @returns {{ships:Object<string,number>, cargo:number[]|null, connu:boolean}}
 */
function ogFleetDetail(html){
  const txt = String(html || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  const ships = {}, cargo = [0, 0, 0];
  let section = '', vuCargo = false, connu = true;
  const nombre = v => { const s = String(v).replace(/<[^>]*>/g, '').trim(); if (!/\d/.test(s) || /\?/.test(s)) return null; const n = +s.replace(/[^\d]/g, ''); return Number.isFinite(n) ? n : null; };
  for (const m of txt.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const row = m[1];
    const th = row.match(/<th[^>]*>([\s\S]*?)<\/th>/i);
    if (th) { const t = ogNorm(th[1].replace(/<[^>]*>/g, ' ')); section = /vaisseau|flotte/.test(t) ? 'ships' : /chargement|cargaison|ressource/.test(t) ? 'cargo' : ''; continue; }
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(c => c[1]);
    if (cells.length < 2) continue;
    const nom = ogNorm(cells[0].replace(/<[^>]*>/g, ' ')), n = nombre(cells[cells.length - 1]);
    if (section === 'cargo' || /^(metal|cristal|deuterium)$/.test(nom)) {
      const j = ['metal', 'cristal', 'deuterium'].indexOf(nom);
      if (j < 0) continue;
      vuCargo = true;
      if (n == null) connu = false; else cargo[j] = n;
    } else {
      const k = OG_SHIP_NOMS[nom];
      if (!k) continue;
      if (n == null) connu = false; else ships[k] = (ships[k] || 0) + n;
    }
  }
  return { ships, cargo: vuCargo ? cargo : null, connu };
}

/**
 * L'état d'exploration d'un système, tel que la Galaxie l'affiche (ENH-394).
 * Relevé sur s284-fr le 2026-12-07 : une position explorable porte un lien
 * « Envoyer un vaisseau d'exploration » ; une position déjà explorée porte une
 * icône grise dont l'infobulle dit « … à nouveau possible dans 1j 18h 36m 40s ».
 * Une position sans l'un ni l'autre ne s'explore pas. Partagé entre la page,
 * qui lit, et les tests, qui n'ont pas de vraie Galaxie.
 * @param {{pos:number, libre:boolean, attente:string|null}[]} lignes une par position
 * @param {number} now instant de la lecture, en ms
 * @returns {{libres:number[], retours:Object<string,number>}|null} retours : position → fin d'attente (ms) ;
 *   null aussi quand aucune rangée ne porte ni lien ni attente
 */
function decouverteDuJeu(lignes, now) {
  if (!Array.isArray(lignes) || !lignes.length) return null;
  const libres = [], retours = {};
  for (const l of lignes) {
    const pos = Math.floor(+(l && l.pos));
    if (!(pos >= 1 && pos <= 15)) continue;
    if (l.libre) { libres.push(pos); continue; }
    const t = String(l.attente || ''), m = t.match(/\d+\s*[jdhms]/gi);
    if (!m) continue;
    const s = m.reduce((a, x) => a + parseInt(x, 10) * ({ j: 86400, d: 86400, h: 3600, m: 60, s: 1 })[x.slice(-1).toLowerCase()], 0);
    retours[pos] = now + s * 1000;
  }
  /* Ni lien ni attente sur aucune rangée : la page ne montrait pas ses cases
     de découverte (relue entre deux chargements, ou dans un état que le jeu
     ne dessine pas). Ce relevé ne dit rien, il ne doit rien remplacer. */
  if (!libres.length && !Object.keys(retours).length) return null;
  return { libres, retours };
}

/**
 * ISS-672 : le boosteur d'énergie actif dans un bloc d'objets du jeu (page
 * Empire, barre d'objets de la Vue d'ensemble). Son effet est écrit dans
 * l'infobulle, encodée une ou deux fois selon l'endroit ; le reste à courir,
 * en secondes juste après elle, ou en clair dedans (« 2j 1h 46m 42s »). Sans
 * reste lisible, rien : une énergie sans date de fin passerait pour durable.
 * @param {string} html
 * @returns {{pct:number, reste:number, duree:number}|null} reste et durée en secondes
 */
function boosteurEnergie(html) {
  const s = String(html || '');
  const m = /(\d{1,3})(?:\s|&(?:amp;)?nbsp;)*%(?:\s|&(?:amp;)?nbsp;)*de production d[^\s"]{0,12}nergie/i.exec(s);
  if (!m || !(+m[1] > 0)) return null;
  const debut = s.lastIndexOf('title="', m.index), fin = s.indexOf('"', m.index);
  if (debut < 0 || fin < 0) return null;
  const suite = s.slice(fin, fin + 600), autre = suite.indexOf('title="');
  const sec = /data-total-duration="(\d{1,9})"[^>]*>\s*(\d{1,9})\s*</.exec(autre < 0 ? suite : suite.slice(0, autre));
  let reste = sec ? +sec[2] : 0;
  if (!reste) {
    const t = /Temps restant[^\d<&]*((?:\d+\s*[a-z]+\s*)+)/i.exec(s.slice(debut, fin));
    const U = { s: 604800, j: 86400, h: 3600, m: 60 };
    /* « s » vaut semaine en tête et seconde en queue. */
    const parts = t ? [...t[1].matchAll(/(\d+)\s*([a-z]+)/gi)] : [];
    parts.forEach((x, i) => {
      const u = x[2][0].toLowerCase();
      reste += +x[1] * (u === 's' && i === parts.length - 1 ? 1 : U[u] || 0);
    });
  }
  return reste > 0 ? { pct: Math.min(+m[1], 100), reste, duree: sec ? +sec[1] : 0 } : null;
}

/**
 * ENH-734 : les emplacements d'expédition que donnent des objets actifs de la
 * boutique, lus dans la barre d'objets de la Vue d'ensemble (« +1 slots
 * d`expédition supplémentaires », « Temps restant : 2j 5h 29m 48s »,
 * « Durée : 3j », relevé sur s284-fr le 2026-12-27). Le compteur de la page
 * Flotte les compte sans dire qu'ils s'éteignent.
 * @param {string} html
 * @returns {Array<{n:number, reste:number, duree:number}>|null} secondes ; null
 *   quand un tel objet est là sans fin lisible : on ne conclut rien
 */
function slotsExpoBoost(html) {
  const s = String(html || ''), out = [];
  const clair = t => {
    for (let i = 0; i < 3; i++) t = t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
      .replace(/&eacute;/g, 'é').replace(/&#(\d{1,6});/g, (_, c) => String.fromCharCode(+c)).replace(/&amp;/g, '&');
    return t.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  };
  /* « s » vaut semaine en tête et seconde en queue. */
  const duree = t => {
    const parts = [...String(t || '').matchAll(/(\d+)\s*([a-z]+)/gi)], U = { s: 604800, j: 86400, h: 3600, m: 60 };
    return parts.reduce((a, x, i) => { const u = x[2][0].toLowerCase(); return a + x[1] * (u === 's' && i === parts.length - 1 && parts.length > 1 ? 1 : U[u] || 0); }, 0);
  };
  const infobulles = [...s.matchAll(/title="([^"]*)"/g)];
  for (const [i, m] of infobulles.entries()) {
    const t = clair(m[1]), gain = /\+\s*(\d{1,2})\s*slots?\s+d.{0,2}exp[ée]dition/i.exec(t);
    if (!gain || !(+gain[1] > 0)) continue;
    const temps = lib => duree((new RegExp(lib + '\\s*:\\s*((?:\\d+\\s*[a-z]+\\s*)+)', 'i').exec(t) || [])[1]);
    const suite = s.slice(m.index + m[0].length, infobulles[i + 1] ? infobulles[i + 1].index : undefined);
    const sec = /data-total-duration="(\d{1,9})"[^>]*>\s*(\d{1,9})\s*</.exec(suite);
    const reste = temps('Temps restant') || (sec ? +sec[2] : 0);
    if (!reste) return null;
    out.push({ n: +gain[1], reste, duree: (sec ? +sec[1] : 0) || temps('Dur[ée]e') });
  }
  return out;
}

/**
 * La page Empire du jeu (`component=empire`, ENH-412) : le jeu passe à
 * `createImperiumHtml` un objet qui décrit toutes les planètes d'un coup —
 * stock, niveaux, vaisseaux, défense, formes de vie, recherches. Une page
 * ouverte par le joueur remplace alors la cinquantaine d'arrêts du relevé.
 *
 * Lu comme du texte, sans rien exécuter : on découpe l'objet à ses accolades
 * (en sautant les chaînes) et on le donne à JSON.parse. Seules les clés
 * numériques et les trois stocks sont gardés ; les morceaux de HTML qui
 * accompagnent chaque valeur restent dehors.
 * @param {string} texte le texte d'un script de la page
 * @returns {{planets:Array<{id:string, type:number, stock:{m:number,c:number,d:number},
 *   levels:Object<string,number>, energy:number|null}>}|null} null si le texte ne le porte pas
 */
function ogEmpire(texte) {
  const s = String(texte || '');
  /* L'appel, pas la définition de la fonction : son objet commence par la
     liste des planètes. */
  const k = s.search(/createImperiumHtml\([^{)]*\{"planets":/);
  if (k < 0) return null;
  const a = s.indexOf('{"planets":', k);
  let prof = 0, chaine = false, fin = -1;
  for (let i = a; i < s.length; i++) {
    const c = s[i];
    if (chaine) { if (c === '\\') i++; else if (c === '"') chaine = false; continue; }
    if (c === '"') chaine = true;
    else if (c === '{') prof++;
    else if (c === '}' && --prof === 0) { fin = i; break; }
  }
  if (fin < 0) return null;
  let d;
  try { d = JSON.parse(s.slice(a, fin + 1)); } catch (e) { return null; }
  if (!d || !Array.isArray(d.planets)) return null;
  const n = v => Number.isFinite(+v) ? +v : null;
  const planets = [];
  for (const p of d.planets) {
    if (!p || !/^\d+$/.test(String(p.id))) continue;
    const levels = {};
    for (const [cle, v] of Object.entries(p)) if (/^\d+$/.test(cle) && n(v) != null) levels[cle] = n(v);
    /* « consommée / produite » : le net est ce que la barre du jeu appelle
       énergie, celle que le relevé d'une page lit aussi. */
    const e = /([\d.]+)\D*\/\s*([\d.]+)/.exec(String(p.energyTooltip || '').replace(/<[^>]*>/g, ''));
    const nombre = x => +x.replace(/\./g, '');
    planets.push({ id: String(p.id), type: +p.type || 0,
      stock: { m: n(p.metal), c: n(p.crystal), d: n(p.deuterium) }, levels,
      energy: e ? nombre(e[2]) - nombre(e[1]) : null,
      boostE: typeof p.equipment_html === 'string' ? (boosteurEnergie(p.equipment_html) || { pct: 0, reste: 0, duree: 0 }) : null });
  }
  return { planets };
}

/**
 * ENH-430 : la technologie d'une ligne de file de la Vue d'ensemble. Cette
 * page ne porte ni `data-technology` ni lien `openTech` : seul le bouton
 * d'annulation la nomme, dans son `onclick` (« cancelbuilding(4, … »,
 * « cancelresearch(124, … »), vu sur la page enregistrée par Wilfried le
 * 2026-12-09. On ne fait que lire l'attribut ; rien n'est appelé.
 * @param {string} onclick
 * @returns {string|null}
 */
function ogTechAnnulee(onclick) {
  const m = /\bcancel[a-z]*\(\s*(\d+)\s*,/i.exec(String(onclick || ''));
  return m ? m[1] : null;
}

/**
 * Un nombre tel que la page Orion l'écrit (ENH-697) : « 31.678 », « ≈86.086 »,
 * « 1,5M ». Le point sépare les milliers, la virgule les décimales, et une
 * lettre abrège les grands nombres.
 * @param {string} t
 * @returns {number|null} null sans chiffre
 */
function orionNombre(t) {
  const m = /(\d[\d.]*)(?:,(\d+))?\s*(Mrd|G|M|K)?/i.exec(String(t || ''));
  if (!m) return null;
  const n = +(m[1].replace(/\./g, '') + (m[2] ? '.' + m[2] : ''));
  return Math.round(n * ({ k: 1e3, m: 1e6, g: 1e9, mrd: 1e9 }[(m[3] || '').toLowerCase()] || 1));
}

/**
 * Une durée de mission Orion en minutes : « 1h 52m », « 0h 45m », « 1j 2h ».
 * @param {string} t
 * @returns {number|null} null sans durée lisible
 */
function orionMinutes(t) {
  const n = u => +((new RegExp('(\\d+)\\s*' + u, 'i').exec(String(t || '')) || [])[1] || 0);
  return n('j') * 1440 + n('h') * 60 + n('m') || null;
}

/**
 * ISS-716 : l'heure d'un compte de vaisseaux lu dans une page. Le relevé
 * repart dès que la page bouge, un vol qui se pose compris ; daté de sa
 * relecture, le compte d'une page restée ouverte passait pour frais et
 * effaçait la flotte qui venait de rentrer. Il vaut donc de l'heure où la page
 * a été chargée, ou de l'instant où il y a changé sans rechargement (une vente
 * au Ferrailleur, une fenêtre ouverte après coup).
 * @param {{sol:string, at:number}|null} avant ce que rendait la lecture précédente de cette page
 * @param {string} sol le compte lu, en texte
 * @param {number|undefined} ouverte heure de chargement de la page (ms)
 * @param {number} now ms
 * @returns {{sol:string, at:number}}
 */
function ogDateSol(avant, sol, ouverte, now) {
  if (!avant) return { sol, at: Math.min(ouverte || now, now) };
  return avant.sol === sol ? avant : { sol, at: now };
}

/** Des ressources écrites en JSON par le jeu (`{"metal":17961650}`) → [m, c, d], ou null si ça ne se lit pas. */
function ogRessourcesJson(txt) {
  let o = null; try { o = JSON.parse(txt || 'null'); } catch (e) { o = null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const v = ['metal', 'crystal', 'deuterium'].map(k => +(o[k] || 0));
  return v.every(x => Number.isFinite(x) && x >= 0) ? v : null;
}

/**
 * ISS-738 : un message « Retour d'une flotte » (type 34, relevé sur s284-fr le
 * 2026-12-27). Le bloc caché porte la soute, l'infobulle du mot « flotte » la
 * composition rentrée ; le butin affiché, lui, est hors du corps du message. Une soute vide
 * n'a pas de bloc `cargo` : le corps le dit en toutes lettres.
 * @param {{cargo:string, de:string, corps:string, flotte:string}} m la soute en
 *   JSON, les coordonnées d'arrivée, le texte du corps, l'infobulle en HTML
 * @returns {{de:string, dest:string, cargo:number[], ships:object|null}|null}
 *   null si la flotte ne revient pas d'une expédition (position 16) ; `ships`
 *   null dès qu'un vaisseau ne se reconnaît pas : une flotte lue à moitié
 *   passerait pour des pertes
 */
function ogRetourExpo(m) {
  const dest = (/\[(\d+:\d+:16)\]/.exec(m.corps || '') || [])[1], cargo = ogRessourcesJson(m.cargo)
    || (!m.cargo && /ne livre pas de ressources/i.test(m.corps || '') ? [0, 0, 0] : null);
  if (!dest || !cargo || !/^\d+:\d+:\d+$/.test(m.de || '')) return null;
  let ships = {};
  for (const l of String(m.flotte || '').matchAll(/<li>([^<]*):\s*([\d.]+)\s*<\/li>/gi)) {
    const k = OG_SHIP_NOMS[ogNorm(l[1].replace(/&#96;/g, '`'))];
    if (!k || !Object.values(OG_SHIPS).includes(k)) { ships = null; break; }
    ships[k] = (ships[k] || 0) + +l[2].replace(/\./g, '');
  }
  return { de: m.de, dest, cargo, ships: ships && Object.keys(ships).length ? ships : null };
}

/**
 * ISS-738 : ce que dit le bloc caché d'un rapport d'expédition (type 41).
 * @param {function(string):(string|null)} attr lit un attribut `data-raw-*`
 * @returns {{res:string, cargo:number[]|null, ships:object, am:(number|undefined)}|null}
 *   null pour un résultat inconnu : le texte du rapport décide alors, comme
 *   avant. `am`, l'antimatière, n'est dite que là : la soute du retour ne la
 *   porte pas (ENH-748 ; format repris d'autres extensions, pas relevé en jeu)
 */
function ogRapportExpo(attr) {
  const res = { ressources: 'ressources', shipwrecks: 'vaisseaux', combatPirates: 'pirates', nothing: 'rien', darkmatter: 'antimatiere' }[attr('expeditionresult')];
  if (!res) return null;
  const ships = {};
  let o = null; try { o = JSON.parse(attr('technologiesgained') || 'null'); } catch (e) { o = null; }
  for (const [id, x] of Object.entries(o && typeof o === 'object' ? o : {})) if (OG_SHIPS[id] && x && +x.amount > 0) ships[OG_SHIPS[id]] = Math.round(+x.amount);
  const cargo = attr('resourcesgained') ? ogRessourcesJson(attr('resourcesgained')) : res === 'ressources' ? null : [0, 0, 0];
  if (res !== 'antimatiere') return { res, cargo, ships };
  let g = null; try { g = JSON.parse(attr('resourcesgained') || 'null'); } catch (e) { g = null; }
  const am = Math.round(+(g && g.darkMatter));
  return { res, cargo, ships, ...(am > 0 ? { am } : {}) };
}

/**
 * ISS-730 : l'heure dont date la liste des vols d'une page. Une page restée
 * ouverte republie sa liste chaque fois qu'un de ses vols se pose ; prise pour
 * neuve, elle effaçait les flottes parties depuis. La liste vaut donc du
 * chargement, ou de l'instant où une rangée nouvelle y est apparue sans
 * rechargement (un envoi, un rappel). Une rangée qui s'en va ne la rajeunit
 * pas : c'est ce que fait une vieille page en vieillissant.
 * @param {{rangs:string[], at:number}|null} avant ce que rendait la lecture précédente de cette page
 * @param {string[]} rangs une clé par rangée, arrivée ou non
 * @param {number|undefined} ouverte heure de chargement de la page (ms)
 * @param {number} now ms
 * @returns {{rangs:string[], at:number}}
 */
function ogDateVols(avant, rangs, ouverte, now) {
  if (!avant) return { rangs, at: Math.min(ouverte || now, now) };
  return { rangs, at: rangs.some(r => !avant.rangs.includes(r)) ? now : avant.at };
}
