/* Exécute content.js hors du navigateur, contre un DOM réduit.

   Le script de page vit dans un monde isolé : rien de ce qu'il calcule n'est
   observable depuis la console du jeu, et les relevés faits de l'extérieur
   induisent en erreur. On le charge donc ici avec juste assez de DOM pour
   rejouer ce que le jeu affiche — structure relevée sur la vraie page.

   Le faux DOM ne comprend pas les sélecteurs CSS en général : il répond aux
   sélecteurs exacts qu'emploie content.js, listés dans `routes`. Un sélecteur
   inconnu lève, pour qu'un changement de code ne passe pas en silence. */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

/** Élément minimal : attributs, classes, enfants, dataset. */
function el(tag, attrs = {}) {
  const e = {
    tagName: tag.toUpperCase(),
    dataset: { ...(attrs.dataset || {}) },
    className: attrs.className || '',
    id: attrs.id || '',
    textContent: attrs.textContent || '',
    children: [],
    /* Le script peint par variables CSS — les entrées du menu, la couleur
       d'une planète : on garde ce qu'il écrit, pour pouvoir le vérifier. */
    style: { props: {}, setProperty(k, v) { this.props[k] = v; }, removeProperty(k) { delete this.props[k]; },
      // comme le navigateur : une propriété posée se relit, une absente vaut ''
      get order() { return this.props.order != null ? String(this.props.order) : ''; } },
    title: '',
    content: attrs.content,
    classList: {
      add(c) { if (!e.className.split(' ').includes(c)) e.className = (e.className + ' ' + c).trim(); },
      remove(c) { e.className = e.className.split(' ').filter(x => x && x !== c).join(' '); },
      contains(c) { return e.className.split(' ').includes(c); },
      toggle(c, on) { on ? e.classList.add(c) : e.classList.remove(c); }
    },
    appendChild(c) { e.children.push(c); c.parent = c.parentNode = e; return c; },
    insertBefore(n, ref) {
      const i = e.children.indexOf(ref);
      e.children.splice(i < 0 ? e.children.length : i, 0, n);
      n.parent = n.parentNode = e;
      return n;
    },
    remove() { if (e.parent) e.parent.children = e.parent.children.filter(x => x !== e); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    /* Le seul `closest` qu'emploie content.js : la tuile sous le clic. */
    closest(sel) {
      if (sel === 'li.technology[data-technology]') {
        for (let n = e; n; n = n.parent) {
          if (n.className.split(' ').includes('technology') && n.dataset.technology != null) return n;
        }
        return null;
      }
      if (sel === '.cp-case[data-technology]') {
        for (let n = e; n; n = n.parent) {
          if (n.className.split(' ').includes('cp-case') && n.dataset.technology != null) return n;
        }
        return null;
      }
      if (sel === '#technologies') {
        for (let n = e; n; n = n.parent) if (n.id === 'technologies') return n;
        return null;
      }
      throw new Error('closest non prévu par le faux DOM : ' + sel);
    },
    getAttribute() { return null; },
    setAttribute() {},
    /* La peau pose des boutons : un élément de page en écoute les clics. */
    addEventListener(type, fn) { (e.ecoutes[type] = e.ecoutes[type] || []).push(fn); },
    ecoutes: {},
    focus() { e.focus_ = true; },
    select() { e.selectionne = true; }
  };
  return e;
}

/**
 * Monte la page et y exécute ids.js puis content.js.
 * @param {object} opts
 * @param {object} opts.skin charge utile publiée par le panneau
 * @param {string} opts.planetId identifiant de planète déclaré par le jeu
 * @param {string} opts.planetType `planet` ou `moon`, comme la balise du jeu ; absent, la page n'en porte pas
 * @param {object[]} opts.costs lignes de coût du panneau de détail
 * @param {number[]} opts.stock stocks affichés [métal, cristal, deutérium]
 * @param {object} opts.niveaux par tuile : un niveau (14), ou { nombre: 7 } pour une case qui se compte ; absente, la case n'a ni l'un ni l'autre
 * @param {string} opts.stockageCasse 'get' : le stockage lève en lecture ; 'lastError' : l'écriture finit sur une erreur
 * @param {object[]} opts.askAvant ce que `prioAsk` contient déjà au chargement
 * @param {boolean} opts.getDiffere le `get('prioAsk')` ne répond qu'à `livre()` : le vrai est asynchrone
 * @param {object} opts.heures `{ epoch, horloge, arrivees, messages }` : ce qui date la page, en heure serveur
 * @param {object} opts.noms par tuile : le nom que le jeu écrit dans son étiquette
 * @param {string} opts.prodHref href du lien du jeu vers « Paramétrage de la production », absent par défaut
 * @param {boolean} opts.menuLf le menu du jeu offre les pages de forme de vie (univers qui en a)
 * @param {string} opts.heuresMode le mode des heures choisi au panneau ('server' ou 'local'), absent par défaut
 * @param {object[]} opts.msgsJeu messages de la messagerie : `{ id, titre, date, texte }`, la date en heure serveur
 * @param {object} opts.chargeFlotte les champs de ressources de la page Flotte : `{ visibles, valeurs }` ; absent, la page n'en a pas
 * @param {object} opts.dureeExpo le menu « Temps d'expédition » de la page Flotte : `{ visible, valeur, options }` ; absent, la page n'en a pas
 * @param {object} opts.champNombre le champ « Nombre » du panneau de détail (Défense, Chantier spatial) : `{ valeur, visible }` ; absent, la page n'en a pas
 * @param {string} opts.fileChantier contenu de l'encadré « Chantier spatial » (`#productionboxshipyardcomponent`) ; absent, la page ne le porte pas
 * @param {object} opts.ferrailleur la page Ferrailleur : `{ ships: {id: n}, defs: {id: n}, defense, offre: '35%', caps: [m, c, d] }` ; caps absent, la barre n'a pas d'infobulle
 * @param {object[]} opts.planetes tuiles de la liste des planètes : `{ id, nom, coords, tip, lune: { href, tip } }`
 * @param {object[]} opts.combats rapports de combat de la messagerie (ENH-378) : `{ fleets, result, coords, ou }`,
 *   les objets que le jeu sérialise dans `data-raw-fleets` et `data-raw-result` ; `ou` vaut 'liste' ou 'detail'
 * @param {object} opts.joueur le joueur connecté, tel que le disent les balises du jeu : `{ id, nom }`
 * @param {object} opts.galaxie la Galaxie affichée (ENH-394) : `{ g, s, pos: { 1: 'libre', 5: '17h 37m 43s' } }`,
 *   une position absente n'a ni lien ni icône
 * @param {string} opts.encart texte du bandeau des missions ; pose aussi l'encart Événements (ISS-730),
 * @param {object[]} opts.evenements lignes de l'encart Événements (ENH-400) : `{ id, mission, arrival, camp, origin, dest, destType, originType }`,
 *   `destType`/`originType` la classe de l'icône du jeu (`planet`, `moon`)
 * @param {object[]} choixTechno la fenêtre de choix d'une technologie de forme de vie : `{ id, titre, texte, bouton }`,
 *   `bouton` vaut 'gratuit' (Sélectionner), 'payant' (artéfacts), 'eteint' (artéfacts refusés) ou absent ; relevée sur s284-fr le 2026-12-12
 * @param {object} bonusFdv la page « Tous les bonus forme de vie » (ENH-611) : `{ vx: { '202': ['-', …6 textes] }, expo: '0,61%' }`,
 *   les six cases de la ligne de chaque vaisseau telles que le jeu les écrit ; relevée sur s284-fr le 2026-12-17
 * @param {object[]} espionnages blocs cachés des rapports d'espionnage de la messagerie (ENH-629), attributs `data-raw-*`
 *   tels que relevés sur s284-fr le 2026-12-19 (test/rapports/espionnage.json)
 * @param {boolean} solFlotte les cases de vaisseaux se lisent par `[data-technology]`, comme sur la vraie page Flotte (ENH-644)
 * @param {number} energie l'énergie de la barre du jeu (`#resources_energy`, `data-raw`) ; absente, la barre n'en a pas
 * @param {string} buffBar le HTML de la barre d'objets actifs (`#buffBar`, ISS-672) ; absente par défaut
 * @param {object} orion le scanner d'anomalies (ENH-697) : un nœud par repère de la page, et ses `fiches`
 * @returns {object} { html, eta, dataset }
 */
function runPage({ skin, planetId = '33657643', planetType = null, costs = [], stock = [0, 0, 0], details = true,
  search = '?page=ingame&component=research', tiles = [], vieuxStyle = null, intruse = false,
  casesIntruses = false, planetList = true, menuMuet = false, champsFlotte = false,
  enChantier = null, heures = null, niveaux = {}, noms = {}, stockageCasse = null, getDiffere = false, askAvant,
  prodHref = null, menuLf = false, heuresMode, msgsJeu = [], chargeFlotte = null, dureeExpo = null, champNombre = null, planetes = [], briefing = null, fileChantier = null,
  ferrailleur = null, combats = [], joueur = null, infobulles = {}, barreVie = null, galaxie = null, evenements = [], encart = null, scripts = [], avertissementFlotte = false, statutFlotte = null, solFlotte = false,
  choixTechno = null, bonusFdv = null, espionnages = [], energie = null, buffBar = null, comptes = [], orion = null }) {
  const html = el('html');
  const head = el('head');
  const body = el('body');

  const metaEl = el('meta', { content: planetId });
  const metaType = planetType ? el('meta', { content: planetType }) : null;
  /* Ce qui date une page : la balise que le jeu remplit à sa naissance, son
     horloge — toutes deux en heure du serveur — et les lignes d'arrivée de
     flotte, relevées sur la page Mouvements : un `tr` qui porte l'instant,
     une cellule qui l'écrit. */
  const metaHeure = heures ? el('meta', { content: String(heures.epoch) }) : null;
  const horloge = heures ? el('div', { className: 'OGameClock', textContent: heures.horloge }) : null;
  const arrivees = ((heures && heures.arrivees) || []).map(a => {
    const cellule = el('td', { className: 'arrivalTime', textContent: a.txt });
    const ligne = el('tr', { className: 'eventFleet' });
    ligne.appendChild(cellule);
    ligne.getAttribute = n => (n === 'data-arrival-time' ? String(a.epoch) : null);
    ligne.querySelectorAll = sel => (sel === '*' ? [cellule] : []);
    return cellule;
  });
  /* Les messages : un bloc par message, son titre, sa date, son corps —
     les trois classes que content.js cherche, sous le même attribut. */
  const msgs = msgsJeu.map(m => {
    const titre = el('span', { className: 'msgTitle', textContent: m.titre });
    const date = el('span', { className: 'msgDate', textContent: m.date });
    const corps = el('span', { className: 'msgContent', textContent: m.texte });
    const b = el('div', { className: 'msg', textContent: [m.titre, m.date, m.texte].join(' ') });
    [titre, date, corps].forEach(c => b.appendChild(c));
    // le bloc caché du message et l'infobulle du mot « flotte » (ISS-738)
    const brut = m.brut ? el('div', { className: 'rawMessageData' }) : null, bulle = m.bulle ? el('span', {}) : null;
    if (brut) brut.getAttribute = n => (n in m.brut ? m.brut[n] : null);
    if (bulle) bulle.getAttribute = n => (n === 'data-tooltip-title' ? m.bulle : null);
    corps.querySelector = sel => (sel === '[data-tooltip-title]' ? bulle : null);
    b.getAttribute = n => (n === 'data-msg-id' ? String(m.id) : null);
    b.querySelector = sel => (sel === '.msgTitle, .msg_title' ? titre : sel === '.msgContent, .msg_content' ? corps : sel === '.rawMessageData' ? brut : null);
    b.querySelectorAll = sel => (sel === '*' ? [titre, date, corps] : []);
    return b;
  });
  const det = details ? el('div', { id: 'technologydetails' }) : null;
  const costsBox = det ? el('div', { className: 'costs' }) : null;
  if (det) det.appendChild(costsBox);

  const costEls = costs.map(c => el('li', { className: c.cls, dataset: { value: String(c.value) } }));
  const res = {
    resources_metal: el('div', { id: 'resources_metal', dataset: { raw: String(stock[0]) } }),
    resources_crystal: el('div', { id: 'resources_crystal', dataset: { raw: String(stock[1]) } }),
    resources_deuterium: el('div', { id: 'resources_deuterium', dataset: { raw: String(stock[2]) } })
  };
  // ISS-672 : la barre d'objets actifs de la Vue d'ensemble, son HTML
  if (buffBar != null) res.buffBar = Object.assign(el('div', { id: 'buffBar' }), { innerHTML: buffBar });
  // ISS-650 : l'énergie de la barre du jeu, absente si le test ne la donne pas
  if (energie != null) res.resources_energy = el('div', { id: 'resources_energy', dataset: { raw: String(energie) } });

  // Les tuiles du jeu, rangées dans leur liste : c'est devant cette liste que
  // la barre de tournée se pose.
  /* La colonne du jeu et son contenu principal : `#middle > .maincontent`, le
     même squelette sur toutes les pages — seul l'identifiant change
     (`#suppliescomponent`, `#researchcomponent`…). */
  const milieu = el('div', { id: 'middle' });
  const principal = el('div', { id: 'pagecomponent', className: 'maincontent' });
  milieu.appendChild(principal);
  /* Le cadre du jeu et ses trois colonnes — le menu, le contenu, les planètes.
     La mise en page large le déduit de ses deux bords, sans jamais le nommer :
     le faux DOM lui donne donc la forme, pas l'identifiant. */
  const cadre = el('div', { id: 'pageContent' });
  /* Le cadre porte un quatrième enfant, relevé sur la vraie page : la barre de
     ressources du jeu, qui n'est pas une colonne et n'en est pas une. */
  const rangHaut = el('div', { id: 'top' });
  // la ligne des missions et des mouvements de flotte, que la peau emprunte
  const barreNotif = el('div', { id: 'notificationbarcomponent' });
  rangHaut.appendChild(barreNotif);
  /* La barre de ressources du jeu, dans son porteur : c'est ce porteur que
     la bande du haut emmène, pas la liste elle-même. */
  const porteRes = el('div', { id: 'resourcesbarcomponent' });
  const listeRes = el('div', { id: 'resources' });
  porteRes.appendChild(listeRes);
  rangHaut.appendChild(porteRes);
  const colMenu = el('div', { id: 'links' });
  const menuTable = el('ul', { id: 'menuTable' });
  colMenu.appendChild(menuTable);
  /* Les entrées du menu, telles que le jeu les écrit : chacune nomme sa page
     dans son adresse, et porte son libellé dans un `.textlabel`. La dernière
     est une page qu'aucune famille du rail ne connaît. */
  const MENU = [['overview', "Vue d'ensemble"], ['supplies', 'Ressources'],
    ['facilities', 'Installations'], ['research', 'Recherche'],
    ['fleetdispatch', 'Flotte'], ['galaxy', 'Galaxie'], ['zorglub', 'Nouveauté']]
    .concat(menuLf ? [['lfbuildings', 'Formes de vie'], ['lfresearch', 'Recherche de forme de vie']] : []);
  const liensMenu = MENU.map(([comp, nom]) => {
    const a = el('a');
    // un menu dont aucune entrée ne porte de nom : le jeu n'en fait pas, mais
    // il suffirait qu'il renomme sa balise de libellé
    const lab = el('span', { className: 'textlabel', textContent: menuMuet ? '' : nom });
    a.appendChild(lab);
    a.getAttribute = s => s === 'href' ? '/game/index.php?page=ingame&component=' + comp : null;
    a.querySelector = s => s === '.textlabel' ? lab : null;
    a.closest = () => a;
    menuTable.appendChild(a);
    return a;
  });
  menuTable.querySelectorAll = s => s === 'a[href]' ? liensMenu : [];
  const colPlanetes = el('div', { id: 'rechts' });
  const listePlanetes = planetList ? el('div', { id: 'planetList' }) : null;
  if (listePlanetes) colPlanetes.appendChild(listePlanetes);
  // la liste mesurée quand ses tuiles le sont (ENH-561) : son coin à l'origine
  if (listePlanetes && (planetes || []).some(p => p.rect)) {
    listePlanetes.getBoundingClientRect = () => ({ left: 10, top: 20, right: 210, bottom: 1020, width: 200, height: 1000 });
  }
  cadre.appendChild(rangHaut);
  cadre.appendChild(colMenu);
  cadre.appendChild(milieu);
  cadre.appendChild(colPlanetes);
  body.appendChild(cadre);

  /* L'horloge et les messages vivent dans la page, pas seulement au bout d'un
     sélecteur : le balayage des dates part du corps et doit les y trouver —
     l'une pour la laisser tranquille, les autres pour les traduire. */
  if (horloge) body.appendChild(horloge);
  const messages = ((heures && heures.messages) || []).map(txt => {
    const d = el('span', { className: 'msg_date', textContent: txt });
    body.appendChild(d);
    return d;
  });

  /* Le dedans d'une page à cases, relevé sur le jeu : le titre, l'illustration
     avec son panneau de détail, puis les cases. La bande se pose entre les deux
     derniers. */
  const page = el('div', { id: 'supplies' });
  const entete = el('header');
  const illustration = el('div', { id: 'technologydetails_wrapper' });
  const cases = el('div', { id: 'technologies' });

  /* Une liste de tuiles, ou plusieurs : la page Recherche range ses cases en
     quatre encadrés, chacun avec sa propre liste. */
  const groupes = tiles.length && Array.isArray(tiles[0]) ? tiles : (tiles.length ? [tiles] : []);
  const tuiles = [];
  /* Page Flotte : chaque case porte le champ qui dit combien partent. C'est
     à ça qu'on la reconnaît, pas à son nom. */
  const champs = [];
  for (const g of groupes) {
    const ul = el('ul');
    for (const id of g) {
      const li = el('li', { className: 'technology', dataset: { technology: String(id) } });
      // l'infobulle de la tuile : le nom, puis la raison d'un refus (ISS-377)
      if (infobulles[id]) li.dataset.tooltipTitle = infobulles[id];
      if (champsFlotte) champs.push(li.appendChild(el('input')));
      /* Une case en chantier : le jeu la marque et y met la fin et le niveau
         visé. C'est tout ce que la carte lit pour afficher son minuteur. */
      if (enChantier && String(enChantier.tech) === String(id)) {
        li.dataset.status = 'active';
        const fin = el('time', { dataset: { end: String(enChantier.fin) } });
        const vise = el('span', { className: 'targetlevel', textContent: String(enChantier.vise) });
        li.appendChild(fin);
        li.appendChild(vise);
        li.querySelector = sel => sel === '[data-end]' ? fin
          : sel === '.targetlevel' ? vise : null;
      }
      /* Le niveau ou le nombre d'une case, là où le jeu l'écrit : une balise
         `.level` ou `.amount` qui porte la valeur. Sans entrée, la case n'a ni l'un ni l'autre. */
      if (niveaux[id] != null) {
        const compte = typeof niveaux[id] === 'object';
        const n = el('span', { className: compte ? 'amount' : 'level',
          dataset: { value: String(compte ? niveaux[id].nombre : niveaux[id]) } });
        const avant = li.querySelector;
        li.querySelector = sel => sel === (compte ? '.amount[data-value]' : '.level[data-value]') ? n : avant(sel);
      }
      // le jeu étiquette ses cases, et c'est de là que vient leur nom
      // la pastille que le script pose sur la tuile
      const sansPastille = li.querySelector;
      li.querySelector = sel => sel === '.copilote-tag'
        ? li.children.find(c => String(c.className).split(' ').includes('copilote-tag')) || null
        : sansPastille(sel);
      li.getAttribute = s => s === 'aria-label' ? (noms[id] || 'Case ' + id) + ' (niveau 3)' : null;
      ul.appendChild(li);
      tuiles.push(li);
    }
    cases.appendChild(ul);
  }
  if (tuiles.length) {
    page.appendChild(entete);
    page.appendChild(illustration);
    page.appendChild(cases);
    principal.appendChild(page);
  }

  /* Une feuille de style laissée par une version précédente du script : c'est
     ce que trouve la réinjection qui suit une mise à jour de l'extension. */
  if (vieuxStyle != null) {
    const vieux = el('style', { id: 'copilote-style' });
    vieux.textContent = vieuxStyle;
    head.appendChild(vieux);
  }

  /* Un élément de la page qui porte la même classe que la nôtre : sur une page
     d'alliance, le contenu vient d'autres joueurs. */
  if (intruse) principal.appendChild(el('div', { className: 'copilote-bande' }));

  /* Un bloc de cases écrit par un autre joueur, hors du squelette du jeu :
     c'est ce que peut contenir une page d'alliance. */
  const fausses = el('div', { id: 'technologies' });
  // dans le contenu du jeu, et avant lui : c'est le pire cas
  if (casesIntruses) principal.children.unshift(fausses);

  const byId = { ...res, middle: milieu, menuTable, planetList: listePlanetes,
    resources: listeRes,
    // le panneau de détail du jeu : la peau l'emprunte et doit le rendre
    technologydetails_wrapper: illustration, notificationbarcomponent: barreNotif,
    technologies: casesIntruses ? fausses : (tuiles.length ? cases : null) };
  if (det) byId.technologydetails = det;
  /* Les trois champs de ressources de la page Flotte, relevés sur la vraie
     page : ils sont dans le document dès le chargement, masqués tant que le
     joueur n'a pas atteint leur étape. `offsetParent` vaut null tant qu'un
     élément est masqué, comme dans un navigateur. Chaque champ garde les
     événements reçus : c'est par eux que le jeu apprend qu'il a changé. */
  const champsCharge = {};
  if (chargeFlotte) {
    ['metal', 'crystal', 'deuterium'].forEach((id, j) => {
      const c = el('input', { id });
      c.value = String((chargeFlotte.valeurs || [])[j] ?? '');
      c.offsetParent = chargeFlotte.visibles ? milieu : null;
      c.recus = [];
      c.dispatchEvent = ev => { c.recus.push(ev.type); return true; };
      champsCharge[id] = c;
      byId[id] = c;
    });
  }

  /* Le menu de durée d'expédition, à l'étape du briefing comme les champs de
     ressources : présent dès le chargement, masqué avant. Ses options sont
     des heures. Il garde les événements reçus, c'est par `change` que le jeu
     relit la durée (ISS-164). */
  let menuExpo = null;
  if (dureeExpo) {
    menuExpo = el('select', { id: 'expeditiontime' });
    menuExpo.value = String(dureeExpo.valeur ?? '1');
    menuExpo.options = (dureeExpo.options || [1, 2, 3, 4]).map(h => ({ value: String(h) }));
    menuExpo.offsetParent = dureeExpo.visible ? milieu : null;
    menuExpo.recus = [];
    menuExpo.dispatchEvent = ev => { menuExpo.recus.push(ev.type + (ev.bubbles ? '' : ' sans remontée')); return true; };
    byId.expeditiontime = menuExpo;
  }

  /* Le briefing de la page Flotte et sa barre de vitesse (ENH-240), relevés
     sur la vraie page : la durée et la consommation en texte, une case par
     vitesse dont la choisie porte `selected`, le bouton de mission choisi,
     et le menu du temps d'expédition ou de stationnement. L'encart du
     copilote se pose dans le cadre de la barre. */
  let cadreVitesse = null;
  if (briefing) {
    byId.duration = el('span', { id: 'duration', textContent: briefing.duree });
    byId.consumption = el('span', { id: 'consumption', textContent: briefing.conso || '' });
    cadreVitesse = el('div', { className: 'percentageBarWrapper' });
    const barre = el('div', { id: 'speedPercentage', className: 'percentageBar' });
    cadreVitesse.appendChild(barre);
    const steps = (briefing.pcts || [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]).map(p =>
      el('div', { className: 'step step2' + (p === briefing.pct ? ' selected' : ''), textContent: String(p) }));
    /* Une case de la barre se choisit d'un clic, que le jeu écoute pour
       déplacer `selected` et refaire son briefing. `sourd` : un jeu qui
       n'écoute plus ce clic (ISS-505 suite, la page doit le voir). */
    steps.forEach(x => { x.clics = 0; x.click = () => { x.clics++; if (briefing.sourd) return;
      steps.forEach(y => y.classList.remove('selected')); x.classList.add('selected'); }; });
    cadreVitesse.steps = steps;
    barre.querySelectorAll = sel => { if (sel !== '.step') throw new Error('sélecteur non prévu par la barre : ' + sel); return steps; };
    byId.speedPercentage = barre;
    byId['missionButton' + briefing.mission] = el('a', { id: 'missionButton' + briefing.mission, className: 'selected' });
    if (briefing.expo != null) { const m = el('select', { id: 'expeditiontime' }); m.value = String(briefing.expo); byId.expeditiontime = m; }
    if (briefing.tenue != null) { const m = el('select', { id: 'holdingtime' }); m.value = String(briefing.tenue); byId.holdingtime = m; }
  }

  /* Le champ « Nombre » du panneau de détail d'une arme ou d'un vaisseau. Le
     jeu le pose avec le panneau ; il garde les événements reçus, c'est par
     eux que le jeu apprend qu'il a changé (ENH-228). */
  let nombre = null, blocNombre = null;
  if (champNombre) {
    nombre = el('input', { id: 'build_amount' });
    nombre.value = String(champNombre.valeur ?? '');
    nombre.offsetParent = champNombre.visible === false ? null : milieu;
    nombre.recus = [];
    nombre.dispatchEvent = ev => { nombre.recus.push(ev.type + (ev.bubbles ? '' : ' sans remontée')); return true; };
    byId.build_amount = nombre;
    if (det) {
      blocNombre = el('div', { className: 'build_amount' });
      blocNombre.offsetTop = 51; blocNombre.offsetHeight = 46;
      blocNombre.appendChild(nombre);
      det.appendChild(blocNombre);
    }
    /* Relevé sur le vrai jeu (2026-11-30) : le champ porte
       `onfocus="clearInput(this)"`, et le jeu lui donne le focus en ouvrant
       le panneau. Quand la fenêtre revient au premier plan, le navigateur
       rend le focus au champ, et le jeu le vide : Construire lisait alors
       `'' || 1`, une seule pièce. */
    nombre.blur = () => { nombre.floute = (nombre.floute || 0) + 1; if (document.activeElement === nombre) document.activeElement = body; };
  }

  /* La page Ferrailleur, relevée sur le jeu le 2026-12-03 : `#div_scrap`, ses
     deux onglets (l'ouvert porte `selected`), une liste de cases par onglet,
     chaque case avec son identifiant et sa quantité, l'offre en pourcent, et
     l'infobulle de la barre de ressources qui dit la capacité. */
  let scrap = null;
  if (ferrailleur) {
    scrap = el('div', { id: 'div_scrap' });
    const offre = el('div', { className: 'js_scrap_offer_amount scrap_offer_amount', textContent: ferrailleur.offre || '35%' });
    const ongletDef = ferrailleur.defense ? el('div', { className: 'scrap_defense selected' }) : null;
    scrap.querySelector = sel => {
      if (sel === '.scrap_defense.selected') return ongletDef;
      if (sel === '.js_scrap_offer_amount') return offre;
      throw new Error('sélecteur non prévu par la page Ferrailleur : ' + sel);
    };
    const liste = (id, o) => {
      const ul = el('ul', { id });
      const items = Object.entries(o || {}).map(([t, n]) => el('div', { className: 'item', dataset: { technologyId: t, quantity: String(n) } }));
      ul.querySelectorAll = sel => { if (sel !== '.item[data-technology-id]') throw new Error('sélecteur non prévu par la liste : ' + sel); return items; };
      return ul;
    };
    byId.div_scrap = scrap;
    /* Sous chaque case, le champ que lit le jeu (`#ship_<id>`, défenses
       comprises) : le jeu prend son attribut `data-quantity`, pas la valeur
       affichée, et désactive le champ d'un type à 0 (page du 2026-12-16). */
    for (const [t, n] of Object.entries(Object.assign({}, ferrailleur.ships, ferrailleur.defs))) {
      const c = el('input', { id: 'ship_' + t });
      const attrs = { 'data-quantity': '0' };
      Object.assign(c, { value: '', disabled: !(n > 0), recus: [],
        getAttribute: k => (k in attrs ? attrs[k] : null), setAttribute: (k, v) => { attrs[k] = String(v); },
        dispatchEvent: ev => { c.recus.push(ev.type + (ev.bubbles ? '' : ' sans remontée')); return true; } });
      byId['ship_' + t] = c;
    }
    byId.js_anythingSliderShips = liste('js_anythingSliderShips', ferrailleur.ships);
    byId.js_anythingSliderDefense = liste('js_anythingSliderDefense', ferrailleur.defs);
    if (ferrailleur.caps) ['metal', 'crystal', 'deuterium'].forEach((r, j) => {
      const b = el('div', { id: r + '_box' });
      const tip = `Res|<table class="resourceTooltip"><tr><th>Disponible</th><td><span class="">${stock[j]}</span></td></tr><tr><th>Capacité de stockage</th><td><span class="">${ferrailleur.caps[j].toLocaleString('de-DE')}</span></td></tr><tr><th>Production</th><td><span class="undermark">+1.234</span></td></tr></table>`;
      b.getAttribute = n => (n === 'data-tooltip-title' ? tip : null);
      byId[r + '_box'] = b;
    });
  }

  /* La population et la nourriture de la barre de ressources (ISS-377) : la
     structure relevée sur le jeu, infobulle comprise. */
  if (barreVie) for (const [id, tip] of [['population_box', barreVie.pop], ['food_box', barreVie.food]]) {
    const b = el('div', { id });
    b.getAttribute = n => (n === 'data-tooltip-title' ? tip : null);
    byId[id] = b;
  }

  // Sélecteurs exacts employés par content.js, et ce que la vraie page y répond.
  /* La bande se pose au-dessus des tuiles quand la page en a, sinon en bas de
     la colonne : on la cherche aux deux endroits. */
  const estBande = c => c.className.split(' ').includes('copilote-bande');
  // la nôtre se reconnaît à son compteur de poses
  const estNotre = c => estBande(c) && c.dataset.pose;
  const laBande = () => page.children.find(estNotre) || principal.children.find(estNotre) || null;
  const toutes = () => page.children.filter(estBande).length + principal.children.filter(estBande).length;

  /* ENH-378 : un rapport de combat porte, sous son titre, un bloc caché
     `.rawMessageData` dont les attributs sont du JSON (relevé sur s284-fr le
     2026-12-06). Le bloc est l'enfant direct du message, dans la liste
     (`.msg`) comme dans « Plus de détails » (`.detail_msg`), à côté de
     l'en-tête du message. */
  const combatsEls = combats.map(c => {
    const hote = el('div', { className: c.ou === 'detail' ? 'detail_msg' : 'msg' });
    const tete = el('div', { className: c.ou === 'detail' ? 'detail_msg_head' : 'msgHead' });
    const raw = el('div', { className: 'rawMessageData' });
    const attrs = { 'data-raw-messagetype': '25', 'data-raw-coords': c.coords || '',
      'data-raw-fleets': c.fleets === undefined ? null : typeof c.fleets === 'string' ? c.fleets : JSON.stringify(c.fleets),
      'data-raw-result': c.result === undefined ? null : typeof c.result === 'string' ? c.result : JSON.stringify(c.result) };
    raw.getAttribute = n => (n in attrs ? attrs[n] : null);
    // l'ordre relevé : dans la liste le bloc caché précède l'en-tête, dans le détail il le suit
    if (c.ou === 'detail') { hote.appendChild(tete); hote.appendChild(raw); } else { hote.appendChild(raw); hote.appendChild(tete); }
    hote.appendChild(el('div', { className: c.ou === 'detail' ? 'messageDetails' : 'msgContent' }));
    return raw;
  });
  /* ENH-629 : seuls les rapports d'espionnage portent `data-raw-hiddendef` ;
     le faux DOM ne rend que ceux-là, comme le sélecteur du jeu. */
  const espionsEls = espionnages.filter(a => 'data-raw-hiddendef' in a).map(a => {
    const raw = el('div', { className: 'rawMessageData' });
    raw.getAttribute = n => (n in a ? a[n] : null);
    return raw;
  });
  const metaJoueur = joueur ? { id: el('meta', { content: String(joueur.id) }), nom: el('meta', { content: joueur.nom }) } : {};

  /* La Galaxie, relevée sur s284-fr le 2026-12-07 : ses deux champs, puis une
     rangée par position (`#galaxyRowN`) qui porte un lien d'exploration, ou une
     icône grise dont l'infobulle dit l'attente. */
  const rangees = {};
  if (galaxie) for (let q = 1; q <= 15; q++) {
    const v = (galaxie.pos || {})[q], r = el('div', { id: 'galaxyRow' + q, className: 'galaxyRow ctContentRow' });
    const lien = v === 'libre' ? el('a', { className: 'planetDiscover position' + q }) : null;
    const icone = v && v !== 'libre' ? el('div', { className: 'planetDiscoverIcons planetDiscoverUnavailable' }) : null;
    if (icone) icone.getAttribute = n => (n === 'data-tooltip-title' ? 'La recherche de formes de vie est à nouveau possible dans ' + v : null);
    r.querySelector = q2 => (q2 === 'a.planetDiscover' ? lien : q2 === '.planetDiscoverUnavailable' ? icone : null);
    rangees['#galaxyRow' + q] = r;
  }
  const repere = k => () => (orion && orion[k]) || null;
  const routes = {
    '#menuTable .menuImage.iascanner': repere('menu'), '#lithiumAmount, .orionLithiumAmount': repere('lithium'),
    '.orionLithiumStorageCapacity': repere('reservoir'), '#orionTabs .orionTabIndicator[data-tab="missions"]': repere('sansFlotte'),
    '#orionMission .missionLimit': repere('limite'), '#anomalyDiscoveryUsage': repere('places'), '#scanCostValue': repere('coutScan'),
    '#scannerResultHolder': repere('liste'), '#scannerResultHolder .scannerResultCard': () => (orion && orion.fiches) || [],
    // les scripts de la page, lus comme du texte (page Empire, ENH-412)
    'script': () => scripts.map(t => el('script', { textContent: t })),
    // l'avertissement de la page Flotte quand la planète n'a aucun vaisseau (ISS-581)
    '#fleet1 #warning': () => (avertissementFlotte ? el('div', { id: 'warning' }) : null),
    '#galaxy_input': () => (galaxie ? { value: String(galaxie.g) } : null),
    '#system_input': () => (galaxie ? { value: String(galaxie.s) } : null),
    '#middle .maincontent': () => principal,
    '.rawMessageData[data-raw-messagetype="25"]': () => combatsEls,
    '.rawMessageData[data-raw-hiddendef]': () => espionsEls,
    'meta[name="ogame-player-id"]': () => metaJoueur.id || null,
    'meta[name="ogame-player-name"]': () => metaJoueur.nom || null,
    'meta[name="ogame-planet-id"]': () => metaEl,
    'meta[name="ogame-planet-type"]': () => metaType,
    '.costs': () => costsBox,
    // le bloc du champ Nombre, placé par le jeu à 51 px du haut du panneau, 46 px de haut (relevé le 2026-11-30)
    '.build_amount': () => blocNombre,
    '.copilote-eta': () => (det ? det.children.find(c => c.className === 'copilote-eta') || null : null),
    '.costs li.resource[data-value]': () => costEls,
    'li.technology.copilote-next': () => tuiles.filter(t => t.classList.contains('copilote-next')),
    'h3': () => null,
    '.information .level[data-value]': () => null,
    '.build_duration time[datetime]': () => null,
    'li.technology[data-technology]': () => tuiles,
    // les cases qui portent un champ : celles de la page Flotte
    'li.technology[data-technology] > input': () => champs,
    // comme un vrai navigateur : la première du document, intruse comprise
    '.copilote-bande': () => page.children.find(estBande) || principal.children.find(estBande) || null,
    '[data-msg-id]': () => msgs,
    '[data-end]': () => comptes,
    // `solFlotte` : les cases de la page Flotte se lisent comme sur la vraie page (ENH-644)
    '[data-technology]': () => (solFlotte ? tuiles : []),
    '[data-mission-type][data-arrival-time]': () => lignesEvenements,
    'meta[name="ogame-timestamp"]': () => metaHeure,
    '.OGameClock': () => horloge,
    '[data-arrival-time]': () => arrivees.map(c => c.parent),
    '#slots, .fleetStatus': () => (statutFlotte != null ? el('div', { id: 'slots', textContent: statutFlotte }) : null),
    '#eventContent': () => (encart ? el('table', { id: 'eventContent' }) : null),
    '#eventboxFilled': () => (encart ? el('div', { id: 'eventboxFilled', textContent: encart }) : null),
    '#attack_alert': () => null,
    '#planetList .smallplanet': () => tuilesPlanetes,
    // l'encadré du chantier spatial : son contenu se lit comme du texte
    '#productionboxshipyardcomponent': () => (fileChantier != null ? Object.assign(el('div'), { innerHTML: fileChantier }) : null),
    // le lien du jeu vers le paramétrage de la production, quand la page en porte un
    'a[href*="esourcesettings" i]': () => (prodHref ? Object.assign(el('a'), { href: prodHref }) : null)
  };
  /* Une tuile de la liste des planètes, telle que le jeu l'écrit : son lien et
     son infobulle, son nom, ses coordonnées, et le lien de sa lune quand elle
     en a une (`a.moonlink`, son infobulle dans `data-tooltip-title`). */
  const tuilesPlanetes = planetes.map(pl => {
    const sp = el('div', { id: 'planet-' + pl.id, className: 'smallplanet' });
    const lien = el('a', { className: 'planetlink', dataset: { tooltipTitle: pl.tip || '', ...(pl.ipi ? { ipiHint: pl.ipi } : {}) } });
    const nom = el('span', { className: 'planet-name', textContent: pl.nom || '' });
    const koords = el('span', { className: 'planet-koords', textContent: '[' + (pl.coords || '') + ']' });
    const lune = pl.lune ? el('a', { className: 'moonlink', dataset: { tooltipTitle: pl.lune.tip || '' } }) : null;
    if (lune) lune.getAttribute = n => (n === 'href' ? pl.lune.href : null);
    sp.querySelector = q => ({ '.planetlink': lien, '.planet-name': nom, '.planet-koords': koords, 'a.moonlink': lune })[q] || null;
    sp.nom = nom;
    // une tuile mesurée (ENH-561) : sa boîte à l'écran, comme getBoundingClientRect
    if (pl.rect) sp.getBoundingClientRect = () => Object.assign({}, pl.rect);
    return sp;
  });
  /* Une ligne de l'encart Événements, relevée sur la vraie page (s284-fr,
     2026-11-30) : le compte à rebours porte le camp, chaque bout son nom
     précédé d'une icône `figure.planetIcon planet|moon`. */
  const lignesEvenements = [], poseVols = vols => lignesEvenements.splice(0, Infinity, ...vols.map(e => {
    const ligne = el('tr', { id: e.id, className: 'eventFleet',
      dataset: { missionType: String(e.mission), arrivalTime: String(e.arrival), returnFlight: e.ret ? 'true' : 'false' } });
    const cd = el('span', { className: (e.camp || 'friendly') + ' textBeefy', textContent: '1h' });
    const fig = t => (t ? el('figure', { className: 'planetIcon ' + t + ' tooltip' }) : null);
    const cases = {
      '.countDown': el('td', { className: 'countDown' }), '.countDown span': cd,
      '.coordsOrigin, .originCoords, .origin': el('td', { textContent: '[' + e.origin + ']' }),
      '.destCoords, .destinationCoords, .destination': el('td', { textContent: '[' + e.dest + ']' }),
      '.originFleet, .originPlanet': el('td', { textContent: 'Origine' }),
      '.destFleet, .destinationPlanet': el('td', { textContent: 'Cible' }),
      '.destFleet figure.planetIcon, .destinationPlanet figure.planetIcon': fig(e.destType),
      '.originFleet figure.planetIcon, .originPlanet figure.planetIcon': fig(e.originType)
    };
    ligne.querySelector = sel => (sel in cases ? cases[sel] : null);
    return ligne;
  }));
  poseVols(evenements);
  /* La fenêtre de choix d'une technologie de forme de vie : une case par
     technologie, son titre « Race : Nom », sa description, son bouton. */
  const casesTechno = (choixTechno || []).map(o => {
    const it = el('div', { className: 'lifeform-item lifeform-technology-bg' });
    const h3 = el('h3', { textContent: ' ' + o.titre });
    const p = el('p', { textContent: o.texte });
    const ic = el('div', { className: 'lifeform-research-item-icon lifeformsprite sprite_small lifeformTech' + o.id });
    const wrap = it.appendChild(el('div', { className: 'lifeform-item-wrapper' }));
    // comme le jeu : la description, les lignes de niveau, puis le bouton
    wrap.appendChild(p); wrap.appendChild(el('p', { textContent: 'Niveau de technologie : 0' }));
    const g = o.bouton === 'gratuit' ? el('a', { className: 'select-button-100 selectTechnology' }) : null;
    const a = o.bouton === 'payant' || o.bouton === 'eteint' ? el('a', { className: 'select-button-artifacts selectTechnology selectArtifacts',
      dataset: { enabled: o.bouton === 'payant' ? 'true' : 'false', technologyId: String(o.id), artifactsCost: '400' } }) : null;
    const sous = { 'h3': h3, '.lifeform-item-wrapper p': p, '.lifeform-item-wrapper': wrap, '.select-button-100': g,
      '.selectArtifacts': a, '.lifeform-research-item-icon': ic };
    it.querySelector = sel => { if (!(sel in sous)) throw new Error('sélecteur non prévu par la fenêtre de choix : ' + sel); return sous[sel]; };
    it.wrap = wrap;
    return it;
  });
  routes['.lfresearchlayer .lifeform-item'] = () => casesTechno;
  routes['.copilote-lfchoix'] = () => casesTechno.flatMap(c => c.wrap.children.filter(x => x.className.split(' ').includes('copilote-lfchoix')));
  /* ENH-611 : une ligne de titre par vaisseau, nommée par son identifiant,
     ses six cases en enfants ; le total d'expédition dans son propre titre. */
  const lignesBonus = Object.entries((bonusFdv && bonusFdv.vx) || {}).map(([id, cases]) => {
    const h = el('inner-bonus-item-heading'), items = cases.map(t => el('bonus-item', { textContent: t }));
    h.getAttribute = n => (n === 'data-toggable' ? id : null);
    h.querySelectorAll = q => { if (q === 'bonus-item') return items; throw new Error('sélecteur non prévu par le faux DOM : ' + q); };
    return h;
  });
  routes['#lfbonusescomponent inner-bonus-item-heading[h30]'] = () => lignesBonus;
  routes['#lfbonusescomponent inner-bonus-item-heading[data-toggable="ResultBooster"] .subCategoryBonus'] =
    () => (bonusFdv && bonusFdv.expo != null ? el('div', { className: 'subCategoryBonus', textContent: bonusFdv.expo }) : null);
  const pick = (sel, all) => {
    if (!(sel in routes)) {
      const une = sel.match(/^li\.technology\[data-technology="(\d+)"\]$/);
      if (une) {
        const v = tuiles.filter(t => t.dataset.technology === une[1]);
        return all ? v : v[0] || null;
      }
      if (/^#galaxyRow\d+$/.test(sel)) return all ? [rangees[sel]].filter(Boolean) : rangees[sel] || null;
      // les autres balises meta du jeu : absentes de ce faux DOM
      if (/^meta\[name="ogame-/.test(sel)) return all ? [] : null;
      // le nom d'une case sur sa tuile : ces pages-là n'en portent pas
      if (/^\[data-technology="\d+"\]\[data-tooltip-title\]$/.test(sel)) return all ? [] : null;
      throw new Error('sélecteur non prévu par le faux DOM : ' + sel);
    }
    const v = routes[sel]();
    return all ? (Array.isArray(v) ? v : v ? [v] : []) : (Array.isArray(v) ? v[0] || null : v);
  };

  for (const e of [det, costsBox].filter(Boolean)) {
    e.querySelector = sel => pick(sel, false);
    e.querySelectorAll = sel => pick(sel, true);
  }

  /** Ce que la page a envoyé au service : les instantanés, dans l'ordre. */
  const envois = [], battements = [];
  /* Les écoutes posées sur le document, par type : le script en pose une sur
     les clics, et une sur l'arrivée d'un script plus neuf. */
  const ecoutes = {};
  const document = {
    activeElement: champNombre && champNombre.focus ? nombre : body,
    documentElement: html,
    head, body,
    title: '',
    getElementById: id => byId[id] || null,
    createElement: tag => el(tag),
    querySelector: sel => pick(sel, false),
    querySelectorAll: sel => pick(sel, true),
    addEventListener(type, fn) { (ecoutes[type] = ecoutes[type] || []).push(fn); },
    dispatchEvent(ev) { (ecoutes[ev.type] || []).forEach(fn => fn(ev)); return true; }
  };
  byId['copilote-style'] = null;
  const realGet = document.getElementById;
  document.getElementById = id => {
    if (id === 'copilote-style') return head.children.find(c => c.id === 'copilote-style') || null;
    if (id === 'copilote-lisere') return body.children.find(c => c.id === 'copilote-lisere') || null;
    return realGet(id);
  };

  const ecrit = {};
  if (askAvant !== undefined) ecrit.prioAsk = askAvant;
  let dernier = null;
  /* Le panneau republie son envoi : on garde les écouteurs pour rejouer la
     scène. Tous : le script en pose un pour le stockage local et un pour le
     mode des heures, et n'en garder qu'un faisait taire l'autre. */
  const ecouteurs = [];
  let republie = null;
  const enAttente = [];
  const chrome = {
    storage: {
      /* Ce que le script écrit est gardé : un test le relit comme le ferait le
         panneau. `prioAsk` est la seule clé que le script lise et écrive ; le
         reste de ce qu'il lit est le relevé du panneau. */
      local: {
        get(k, cb) {
          if (stockageCasse === 'get' && k === 'prioAsk') throw new Error('Extension context invalidated.');
          // la valeur se lit à l'appel : une réponse tardive porte l'état d'alors, pas celui d'après
          // ENH-311 : `livAsk`, la seconde clé que la page Flotte lit et écrit
          const v = k === 'prioAsk' ? (ecrit.prioAsk !== undefined ? { prioAsk: ecrit.prioAsk } : {})
            : k === 'livAsk' ? (ecrit.livAsk !== undefined ? { livAsk: ecrit.livAsk } : {}) : { skin };
          const rep = () => cb(v);
          if (getDiffere && k === 'prioAsk') enAttente.push(rep); else rep();
        },
        set(o, cb) {
          Object.assign(ecrit, JSON.parse(JSON.stringify(o)));
          // `onChanged` sonne aussi dans le contexte qui écrit
          if ('prioAsk' in o && republie && stockageCasse !== 'lastError') republie({ prioAsk: { newValue: ecrit.prioAsk } }, 'local');
          if (stockageCasse === 'lastError') chrome.runtime.lastError = { message: 'Extension context invalidated.' };
          try { if (cb) cb(); } finally { delete chrome.runtime.lastError; }
        }
      },
      sync: { get(k, cb) { cb(heuresMode ? { timeMode: heuresMode } : {}); } },
      onChanged: { addListener(fn) { ecouteurs.push(fn); republie = (ch, area) => ecouteurs.forEach(f => f(ch, area)); } }
    },
    runtime: { sendMessage(m) { envois.push(m); return { catch() {} }; } }
  };

  const src = ['ids.js', 'content.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  // Le script repeint quand la page bouge : on garde la main sur l'observateur
  // pour rejouer une secousse, et on exécute les minuteries tout de suite.
  let secousse = null;
  const args = {
    document, chrome,
    window: {},
    location: { search, pathname: '/game/index.php', href: 'https://s1-fr.ogame.gameforge.com/game/index.php' + search },
    MutationObserver: class { constructor(cb) { secousse = cb; } observe() {} },
    Event: class { constructor(type, o) { this.type = type; this.bubbles = !!(o && o.bubbles); } },
    setTimeout: fn => { fn(); return 0; },
    setInterval: fn => { battements.push(fn); return 0; },
    // le jeu peint ses entrées payantes en jaune ; ici rien n'est peint
    getComputedStyle: () => ({ color: '' }),
    URLSearchParams: global.URLSearchParams,
    URL: global.URL
  };
  const names = Object.keys(args);
  new Function(...names, src)(...names.map(n => args[n]));

  const read = () => {
    const eta = det ? det.children.find(c => c.className === 'copilote-eta') : null;
    const lien = eta ? eta.children.find(c => c.tagName === 'A') : null;
    const bande = laBande();
    const zone = n => {
      const z = bande && bande.children.find(c => c.dataset.zone === n);
      return z ? z.children : [];
    };
    const rail = colMenu.children.find(c => String(c.className).includes('cp-rail'));
    const panneau = principal.children.find(c => String(c.className).includes('copilote-peau-panneau'));
    const grilles = panneau ? panneau.children.filter(c => c.className === 'cp-grille') : [];
    const tetePeau = panneau && panneau.children.find(c => c.className === 'cp-tete');
    const lis = body.children.find(c => c.id === 'copilote-lisere');
    return {
      /** Le liseré de la planète ouverte (ENH-213) : sa teinte, et s'il dit une lune. */
      lisere: lis ? { pc: lis.style.props['--pc'] || '', lune: lis.classList.contains('copilote-lisere-lune') } : null,
      /** Les heures d'arrivée, telles qu'elles se lisent après passage. */
      heures: arrivees.map(c => ({ txt: c.textContent, titre: c.title, cls: c.className })),
      /** Les dates des messages, et l'horloge, telles qu'elles se lisent après passage. */
      dates: messages.map(c => ({ txt: c.textContent, titre: c.title, cls: c.className })),
      horloge: horloge ? horloge.textContent : null,
      /** Ce que notre dessin de la page a posé. */
      peau: { posee: !!panneau, racine: html.className,
        /* L'habillage choisi dans le panneau et la page du jeu ouverte :
           c'est d'eux que toutes nos couleurs découlent. */
        habillage: html.dataset.cpSkin || '', pageVue: html.dataset.cpPage || '',
        cases: grilles.reduce((t, g) => t + g.children.length, 0),
        grilles: grilles.length,
        groupes: panneau ? panneau.children.filter(c => c.className === 'cp-groupe').map(c => c.textContent) : [],
        titre: (tetePeau && tetePeau.children.find(c => c.tagName === 'H2') || {}).textContent || '',
        noms: grilles.flatMap(g => g.children.map(carte => {
          const b = carte.children[0] || { children: [] };
          const txt = b.children.find(x => x.className === 'cp-txt') || { children: [] };
          return (txt.children.find(x => x.className === 'cp-nom') || {}).textContent || '';
        })),
        planetes: listePlanetes ? listePlanetes.className : null,
        colonne: (() => {
          const col = cadre.children.find(c => String(c.className).includes('cp-colonne'));
          if (!col) return 0;
          return col.children.reduce((t, carte) =>
            t + carte.children.filter(x => String(x.className).includes('cp-act')).length, 0);
        })(),
        cartes: (cadre.children.find(c => String(c.className).includes('cp-colonne')) || { children: [] }).children
          .map(c => (c.children[0] || {}).textContent || ''),
        rail: rail ? rail.children.map(c => String(c.className).split(' ')[0] + ':' + (c.textContent || c.id)
          + (c.dataset && c.dataset.touche ? '[' + c.dataset.touche + ']' : '')) : [],
        planetesEnHaut: (() => {
          if (!listePlanetes) return false;
          const b = rangHaut.children.find(c => String(c.className).includes('cp-barre'));
          return rangHaut.children.indexOf(listePlanetes) >= 0
            || !!(b && b.children.indexOf(listePlanetes) >= 0);
        })(),
        planetesRendues: !!listePlanetes && listePlanetes.parentNode === colPlanetes,
        detailDansPanneau: !!(panneau && panneau.children.some(c => c.children.indexOf(illustration) >= 0)),
        detailRendu: illustration.parentNode === page,
        chantiers: grilles.flatMap(g => g.children
          .filter(c => c.dataset.actif)
          .map(c => (c.children.find(x => x.className === 'cp-encours') || {}).textContent || '')),
        flotte: (tuiles[0] && tuiles[0].parentNode ? String(tuiles[0].parentNode.className) : ''),
        notifRendue: barreNotif.parentNode === rangHaut,
        bouton: !!rangHaut.children.find(c => String(c.className).includes('cp-barre'))
          && rangHaut.children.find(c => String(c.className).includes('cp-barre'))
            .children.some(c => String(c.className).includes('cp-bouton')),
        barre: (() => {
          const b = rangHaut.children.find(c => String(c.className).includes('cp-barre'));
          return b ? b.children.map(c => c.id || String(c.className).split(' ')[0]) : [];
        })(),
        actes: (() => {
          const col = cadre.children.find(c => String(c.className).includes('cp-colonne'));
          if (!col) return [];
          return col.children.flatMap(carte => carte.children
            .filter(x => String(x.className).includes('cp-act'))
            // ce qu'une ligne dit, puis où et quand — ce dernier en morceaux
            .map(a => a.children.map(c =>
              c.textContent || c.children.map(x => x.textContent).join('')).join(' | ')));
        })(),
        teintes: (() => {
          const col = cadre.children.find(c => String(c.className).includes('cp-colonne'));
          if (!col) return [];
          return col.children.flatMap(carte => carte.children
            .filter(x => String(x.className).includes('cp-act'))
            .flatMap(a => a.children.flatMap(c => c.children
              .filter(x => x.className === 'cp-ou')
              .map(x => x.style.props['--pc'] || ''))));
        })() },
      /** Ce que la mise en page large a marqué, cadre et colonnes. */
      large: {
        racine: html.className,
        cadre: cadre.className,
        haut: rangHaut.className,
        menu: colMenu.className,
        jeu: milieu.className,
        planetes: colPlanetes.className
      },
      poses: bande ? +bande.dataset.pose : 0,
      bandeEnTete: principal.children[0] === laBande(),
      bandeSousIllustration: page.children.indexOf(laBande()) === page.children.indexOf(cases) - 1
        && page.children.indexOf(illustration) === page.children.indexOf(laBande()) - 1,
      bandes: toutes(),
      bande: bande ? { ici: zone('ici').map(x => ({ txt: x.textContent, href: x.href || null,
        why: x.title || '', grisee: x.className.split(' ').includes('copilote-gris') })) } : null,
      /* `tour` ne rend que les pastilles — les tests qui les comptent
         comptent des planètes. `tourAutres` dit ce qui n'en est pas une. */
      tour: zone('tour').filter(x => x.className.split(' ').includes('copilote-pin')).map(x => ({
        txt: x.textContent,
        href: x.href || null,
        courante: x.className.split(' ').includes('copilote-ici'),
        grisee: x.className.split(' ').includes('copilote-gris'),
        enFile: x.className.split(' ').includes('cp-file'),
        titre: x.title || ''
      })),
      tourTitre: (bande && (bande.children.find(c => c.dataset.zone === 'tour') || {}).dataset || {}).titre || '',
      tourAutres: zone('tour').filter(x => !x.className.split(' ').includes('copilote-pin')).map(x => x.textContent),
      zones: bande ? bande.children.map(c => c.dataset.zone) : [],
      /* L'encart se lit morceau par morceau, une ligne chacun ; le bouton se
         lit à part (`etaLink…`). */
      eta: eta ? eta.children.filter(c => c.tagName !== 'A').map(c => c.textContent).join('\n') : null,
      etaLinkTitle: lien ? lien.title : null,
      /** Le détail au chiffre près, que la phrase courte garde pour le survol. */
      /** Le survol de la ligne du lot de défense (ENH-275). */
      etaTitres: eta ? ((eta.children.find(c => c.className === 'cp-eta-modele') || {}).title || '') : null,
      etaDetail: eta ? ((eta.children.find(c => c.className === 'cp-eta-liv') || {}).title || '') : null,
      etaLink: lien ? lien.href : null,
      etaLinkText: lien ? lien.textContent : null,
      etaParent: eta && eta.parentNode ? eta.parentNode.id || eta.parentNode.className : null
    };
  };
  return {
    ...read(),
    read,
    /** Les instantanés envoyés par la page. */
    envois: () => envois,
    /** L'encart Événements change sans rechargement (ISS-730). */
    poseVols,
    /** La page bouge, puis le battement passe (ISS-716) ; `avant` change la page d'abord. */
    battement: avant => { if (avant) avant(tuiles); secousse && secousse(); battements.forEach(fn => fn()); },
    /** La liste des planètes du jeu telle que la page l'a laissée (ENH-353) : l'ordre posé et le carré. */
    planetesJeu: () => tuilesPlanetes.map(sp => {
      const c = sp.nom.children.find(x => x.className.split(' ').includes('cp-carre'));
      return { id: sp.id.replace('planet-', ''), ordre: sp.style.props.order != null ? sp.style.props.order : null,
        carre: c ? c.dataset.res : null };
    }),
    listeClasse: () => (listePlanetes ? listePlanetes.className : ''),
    /** L'encart des livraisons en cours (ENH-371) : ses lignes, et combien d'encarts sont posés ; null sans encart. */
    livraisons: () => {
      const l = principal.children.filter(c => c.className === 'copilote-livraisons');
      return l.length ? { lignes: l[0].children.map(c => c.textContent), n: l.length } : null;
    },
    /** Les bandeaux des rapports de combat (ENH-378), un par rapport : null si rien n'est posé ;
        `avant` dit si le bandeau suit immédiatement l'en-tête du message. */
    combats: () => combatsEls.map(raw => {
      const h = raw.parentNode, b = h.children.filter(c => String(c.className).split(' ').includes('copilote-combat'));
      if (!b.length) return null;
      return { cls: b[0].className, titre: b[0].children[0].textContent, lignes: b[0].children.slice(1).map(c => c.textContent),
        n: b.length, avant: h.children.indexOf(b[0]) === h.children.findIndex(c => /^(msgHead|detail_msg_head)$/.test(c.className)) + 1 };
    }),
    /** Le camion de la liste des planètes (ENH-371) : { gid: infobulle }. */
    camions: () => Object.fromEntries(tuilesPlanetes.map(sp => [sp.id.replace('planet-', ''), sp.children.find(c => c.className === 'cp-liv')])
      .filter(([, c]) => c).map(([g, c]) => [g, c.title])),
    /** Les traits des livraisons dans la liste des planètes (ENH-561) : envoyeur, receveur,
        infobulle du camion, sens, et la géométrie posée (vide sans tuiles mesurées). */
    traitsLiv: () => (listePlanetes ? listePlanetes.children : []).filter(c => String(c.className).split(' ').includes('cp-liv-trait'))
      .map(c => {
        const cam = c.children.find(x => x.className === 'cp-liv-camion');
        return { de: c.dataset.de, a: c.dataset.a, sens: c.dataset.sens || '', titre: cam ? cam.title : null,
          pointe: !!c.children.find(x => x.className === 'cp-liv-pointe'), geo: Object.assign({}, c.style.props) };
      }),
    /** Le camion de la tuile qui reçoit est-il effacé au profit d'un trait (ENH-561) ? */
    camionsRelies: () => tuilesPlanetes.map(sp => sp.children.find(c => c.className === 'cp-liv'))
      .filter(c => c && c.dataset.trait).map(c => c.parentNode.id.replace('planet-', '')),
    /** Les étiquettes « → destination » des planètes qui envoient (ENH-568) : { gid: [{ a, txt, titre, rc }] }. */
    etiquettesLiv: () => Object.fromEntries(tuilesPlanetes.map(sp => {
      const w = sp.children.find(c => c.className === 'cp-liv-envs');
      return [sp.id.replace('planet-', ''), w ? w.children.map(c => ({ a: c.dataset.a, txt: c.textContent, titre: c.title,
        rc: c.style.props['--cp-rc'] })) : null];
    }).filter(([, l]) => l)),
    /** La pastille et la couleur des planètes qui reçoivent (ENH-568) : { gid: { txt, rc } }. */
    pastillesLiv: () => Object.fromEntries(tuilesPlanetes.map(sp => [sp, sp.children.find(c => c.className === 'cp-liv')])
      .filter(([, c]) => c && c.dataset.trait).map(([sp, c]) => [sp.id.replace('planet-', ''),
        { txt: c.dataset.txt, rc: sp.style.props['--cp-rc'] }])),
    /** Passe la souris sur l'étiquette `de → a` (ou la pastille de `a` sans `de`) ; rend les traits montrés, puis la quitte. */
    survolLiv: (de, a) => {
      const cible = de ? (tuilesPlanetes.find(sp => sp.id === 'planet-' + de).children.find(c => c.className === 'cp-liv-envs') || { children: [] })
        .children.find(c => c.dataset.a === a)
        : tuilesPlanetes.find(sp => sp.id === 'planet-' + a).children.find(c => c.className === 'cp-liv');
      const montres = () => (listePlanetes ? listePlanetes.children : []).filter(c => String(c.className).split(' ').includes('cp-vu'))
        .map(c => c.dataset.de + '>' + c.dataset.a);
      const avant = montres();
      (cible.ecoutes.mouseenter || []).forEach(f => f());
      const pendant = montres();
      (cible.ecoutes.mouseleave || []).forEach(f => f());
      return { avant, pendant, apres: montres() };
    },
    /** Le nom de chaque planète tel que le jeu le relit. */
    nomsPlanetes: () => tuilesPlanetes.map(sp => sp.nom.textContent),
    /** Les tuiles de la liste des planètes surlignées comme planète ouverte (ENH-365). */
    ici: () => tuilesPlanetes.filter(sp => sp.className.split(' ').includes('cp-ici')).map(sp => sp.id.replace('planet-', '')),
    /** Les classes de cadre de chaque tuile de la liste des planètes (ENH-359). */
    cadres: () => Object.fromEntries(tuilesPlanetes.map(sp => [sp.id.replace('planet-', ''),
      sp.className.split(' ').filter(c => c.startsWith('cp-grp')).join(' ')])),
    /** La classe du dernier enfant du panneau de détail : ce qui s'y pose en bas. */
    /** L'encart : son cadre, s'il se pose sous la saisie, sa hauteur, et ce qui le suit dans le cadre (ENH-275). */
    encart: () => {
      const e = det && det.querySelector('.copilote-eta');
      if (!e) return null;
      const fr = e.parentNode.children, i = fr.indexOf(e);
      return { parent: e.parentNode.id || e.parentNode.className, pied: e.dataset.pied, top: e.style.top,
        suivant: fr[i + 1] ? fr[i + 1].className : null };
    },
    /** Les boutons de l'encart, tous : une livraison partagée en pose un par planète (ENH-275). */
    liens: () => {
      const e = det && det.children.find(c => c.className === 'copilote-eta');
      return e ? e.children.filter(c => c.tagName === 'A').map(a => ({ href: a.href, txt: a.textContent, titre: a.title })) : [];
    },
    /** Ce que fait le jeu en ouvrant une autre tuile : il refait son panneau. */
    efface: () => { const e = det && det.children.find(c => c.className === 'copilote-eta'); if (e) e.remove(); },
    /** Les lignes du Copilote dans la fenêtre de choix d'une technologie : une par case, `null` sans ligne. */
    choixTechno: () => casesTechno.map(c => { const e = c.wrap.children.find(x => x.className.split(' ').includes('copilote-lfchoix'));
      return e ? { txt: e.textContent, top: e.className.split(' ').includes('cp-lfc-top'), n: c.wrap.children.filter(x => x.className.split(' ').includes('copilote-lfchoix')).length,
        rang: c.wrap.children.indexOf(e) } : null; }),
    /** Le panneau republie un envoi : les chiffres bougent, la page suit. */
    majSkin: neuf => republie && republie({ skin: { newValue: neuf } }, 'local'),
    /** Le panneau écrit ou vide `prioAsk` : sans argument, il retire la clé. */
    majAsk: neuf => {
      if (neuf === undefined) delete ecrit.prioAsk; else ecrit.prioAsk = neuf;
      republie && republie({ prioAsk: neuf === undefined ? { oldValue: [] } : { newValue: neuf } }, 'local');
    },
    /** L'interrupteur du panneau bascule le mode des heures. */
    majMode: m => republie && republie({ timeMode: { newValue: m } }, 'sync'),
    /** Le stockage répond enfin aux `get('prioAsk')` restés en l'air. */
    livre: () => { while (enAttente.length) enAttente.shift()(); },
    /** Ce que la tuile du jeu porte : sa pastille, son infobulle, sa teinte. */
    tuile: id => {
      const li = tuiles.find(t => t.dataset.technology === String(id));
      const tag = li && li.querySelector('.copilote-tag');
      return { pastille: tag ? tag.textContent : null, infobulle: tag ? tag.title : '',
        classe: tag ? tag.className : '', noeud: tag, marquee: !!li && li.classList.contains('copilote-next') };
    },
    /** La pastille de la carte de la peau, ou null. */
    carte: id => {
      const panneau = principal.children.find(c => String(c.className).includes('copilote-peau-panneau'));
      const carte = (panneau ? panneau.children.filter(c => c.className === 'cp-grille').flatMap(g => g.children) : [])
        .find(c => c.dataset.technology === String(id));
      const t = carte && carte.children.find(c => String(c.className).split(' ').includes('cp-cible'));
      return { pastille: t ? t.textContent : null, infobulle: t ? t.title : '', classe: t ? t.className : '' };
    },
    /** Une secousse de la page, comme en produit le jeu. */
    secousse: () => secousse && secousse(),
    /** Les champs de ressources de la page Flotte : valeur et événements reçus. */
    charge: () => Object.fromEntries(Object.entries(champsCharge).map(([k, c]) => [k, { valeur: c.value, recus: c.recus.slice() }])),
    /** Le joueur passe à l'étape des ressources : le jeu démasque les champs, et la page bouge. */
    etapeRessources: () => { Object.values(champsCharge).forEach(c => { c.offsetParent = milieu; }); if (menuExpo) menuExpo.offsetParent = milieu; secousse && secousse(); },
    /** Le menu de durée d'expédition : valeur affichée et événements reçus. */
    expo: () => ({ valeur: menuExpo.value, recus: menuExpo.recus.slice() }),
    /** L'encart de la page Ferrailleur : sa tête, la place libre, ses lignes (cellules en texte, classe et titre), le pied, et combien sont posés. */
    ferraille: () => {
      const e = scrap && scrap.children.find(c => c.className === 'copilote-ferraille');
      if (!e) return null;
      const txt = cls => (e.children.find(c => c.className === cls) || {}).textContent || '';
      const tab = e.children.find(c => c.tagName === 'TABLE');
      return { tete: txt('cp-fer-tete'), place: txt('cp-fer-place'), pied: txt('cp-fer-pied'), vide: txt('cp-fer-vide'),
        lignes: tab ? tab.children.slice(1).map(tr => tr.children.map(td => ({ txt: td.textContent, cls: td.className, titre: td.title }))) : [],
        n: scrap.children.filter(c => c.className === 'copilote-ferraille').length };
    },
    /** Les champs du Ferrailleur que le Copilote a touchés : valeur, `data-quantity` et événements reçus. */
    champsFerraille: () => Object.fromEntries(Object.keys(byId).filter(k => /^ship_\d+$/.test(k))
      .map(k => [k.slice(5), byId[k]]).filter(([, c]) => c.value !== '' || c.recus.length)
      .map(([t, c]) => [t, { valeur: c.value, quantite: c.getAttribute('data-quantity'), recus: c.recus.slice() }])),
    /** Le bouton « Remplir » de l'encart : son texte, ou null ; `clique` le presse. */
    boutonFerraille: () => {
      const e = scrap && scrap.children.find(c => c.className === 'copilote-ferraille');
      const b = e && e.children.find(c => c.className === 'cp-fer-remplir');
      return b ? { txt: b.textContent, clique: () => (b.ecoutes.click || []).forEach(fn => fn({ target: b, preventDefault() {}, stopPropagation() {} })) } : null;
    },
    /** Le joueur passe d'un onglet du Ferrailleur à l'autre. */
    ongletFerraille: defense => { ferrailleur.defense = defense; const sel = defense ? el('div', { className: 'scrap_defense selected' }) : null;
      const avant = scrap.querySelector; scrap.querySelector = q => q === '.scrap_defense.selected' ? sel : avant(q); secousse && secousse(); },
    /** L'encart « la page ne montre pas ce que la carte demandait » (ENH-644) : son texte, et combien sont posés. */
    geste: () => { const l = principal.children.filter(c => c.className === 'copilote-geste'); return { txt: l.length ? l[0].textContent : null, n: l.length, premier: principal.children[0] === l[0] }; },
    /** La ligne du vol sous la case choisie (ENH-240) : ses morceaux, et combien d'encarts sont posés. */
    vols: () => {
      const e = cadreVitesse && cadreVitesse.children.find(c => c.className === 'copilote-vols');
      if (!e) return null;
      return { morceaux: e.children[0].children.map(c => c.textContent), n: cadreVitesse.children.filter(c => c.className === 'copilote-vols').length };
    },
    /** Le joueur change la vitesse, la durée ou le temps d'expédition : le jeu refait son briefing. */
    briefing: o => {
      if (o.duree) byId.duration.textContent = o.duree;
      if (o.conso) byId.consumption.textContent = o.conso;
      if (o.expo != null) byId.expeditiontime.value = String(o.expo);
      if (o.pct) byId.speedPercentage.querySelectorAll('.step').forEach(x => { x.className = 'step step2' + (+x.textContent === o.pct ? ' selected' : ''); });
      secousse && secousse();
    },
    /** La barre de vitesse : la case choisie, et les clics reçus par case. */
    vitesse: () => ({ choisie: +((cadreVitesse.steps.find(x => x.classList.contains('selected')) || {}).textContent || 0),
      clics: cadreVitesse.steps.reduce((a, x) => a + x.clics, 0) }),
    /** Le champ Nombre du panneau de détail : valeur et événements reçus. */
    nombre: () => ({ valeur: nombre.value, recus: nombre.recus.slice() }),
    /** ISS-650 : l'encart posé sous le champ Nombre quand des foreuses sont retirées, ou null. */
    noteForeuses: () => { const n = nombre && nombre.parentNode && nombre.parentNode.children.find(c => c.className === 'copilote-foreuses'); return n ? n.textContent : null; },
    /** La fenêtre revient au premier plan : le champ qui avait le focus le
        reprend, et le jeu le vide (`clearInput`). */
    revientSurLaPage: () => { if (document.activeElement === nombre) nombre.value = ''; },
    /** Le joueur tape lui-même un nombre. */
    tapeNombre: v => { nombre.value = String(v); },
    /** Le joueur choisit lui-même une durée. */
    choisitDuree: h => { menuExpo.value = String(h); },
    /** Le joueur tape dans un champ de ressource. */
    tape: (id, v) => { champsCharge[id].value = String(v); },
    /** Le jeu charge le panneau de détail d'une case, après la page. */
    detailArrive: (id, montants) => {
      if (!det) throw new Error('cette page de test n\'a pas de panneau de détail');
      det.dataset.technologyId = String(id);
      costEls.length = 0;
      (montants || []).forEach(([cls, v]) => costEls.push(el('li', { className: cls, dataset: { value: String(v) } })));
      secousse && secousse();
    },
    /** Un script plus neuf arrive : recharger l'extension sans recharger la
        page laisse l'ancien en vie, et les deux dessinaient côte à côte. */
    scriptNeuf: () => document.dispatchEvent({ type: 'copilote:arrivee' }),
    /** Le joueur ouvre une tuile : le jeu ne recharge rien, il déplie son panneau. */
    clic: id => {
      const li = tuiles.find(t => t.dataset.technology === String(id));
      if (!li) throw new Error('aucune tuile ' + id + ' dans cette page');
      (ecoutes.click || []).forEach(fn => fn({ target: li }));
    },
    /** Un clic droit sur une tuile, puis ce que fait le joueur dans le champ :
        `saisie` remplace le contenu (absente, il laisse le champ prérempli),
        puis Entrée — ou `{ echap }`, ou `{ perdFocus }`. `{ laisse: true }` ne fait rien
        du champ, pour le regarder ouvert. `{ dessus: true }` clique sur un descendant, `{ fabrique }` et
        `{ synthese }` rendent le clic droit, ou la touche, non fiables. `{ carte: true }` vise la carte de la peau plutôt que la tuile du jeu. Retourne ce que le
        script a fait de l'événement et de la tuile. */
    clicDroit: (id, saisie, { echap = false, perdFocus = false, carte = false, laisse = false, dessus = false, fabrique = false, synthese = false } = {}) => {
      /* La carte de notre peau, ou la tuile du jeu : le geste est le même, le
         joueur vise celle qu'il a sous les yeux. */
      const panneau = principal.children.find(c => String(c.className).includes('copilote-peau-panneau'));
      const li = carte
        ? (panneau ? panneau.children.filter(c => c.className === 'cp-grille').flatMap(g => g.children) : [])
          .find(c => c.dataset.technology === String(id))
        : tuiles.find(t => t.dataset.technology === String(id));
      if (!li) throw new Error('aucune ' + (carte ? 'carte ' : 'tuile ') + id + ' dans cette page');
      /* `dessus` : le clic tombe sur un descendant de la tuile (l'icône, le
         nom), comme avec une vraie souris. `fabrique` : l'événement vient d'un
         script de la page, non d'un geste du joueur. */
      const cible = dessus ? li.appendChild(el('span')) : li;
      const ev = { target: cible, isTrusted: !fabrique, empeche: false, preventDefault() { this.empeche = true; } };
      (ecoutes.contextmenu || []).forEach(fn => fn(ev));
      dernier = { ev, li };
      const champ = li.children.find(c => c.className === 'cp-prio-champ');
      if (!champ) return;
      if (laisse) return;
      if (saisie !== undefined) champ.value = saisie;
      const touche = key => {
        const k = { key, isTrusted: !synthese, empeche: false, preventDefault() { this.empeche = true; }, stopPropagation() {} };
        dernier.touche = k;
        (champ.ecoutes.keydown || []).forEach(fn => fn(k));
      };
      if (echap) touche('Escape');
      else if (perdFocus) (champ.ecoutes.blur || []).forEach(fn => fn({}));
      else touche('Enter');
    },
    /** Un clic droit sur une carte dont l'attribut `data-technology` a été écrit
        par quelqu'un d'autre : du texte qui voudrait casser un sélecteur. */
    clicDroitCarteForgee: valeur => {
      const panneau = principal.children.find(c => String(c.className).includes('copilote-peau-panneau'));
      const carte = el('div', { className: 'cp-case', dataset: { technology: valeur } });
      (panneau || principal).appendChild(carte);
      const ev = { target: carte, isTrusted: true, empeche: false, preventDefault() { this.empeche = true; } };
      (ecoutes.contextmenu || []).forEach(fn => fn(ev));
      dernier = { ev, li: carte };
    },
    /** Un clic droit sur autre chose qu'une tuile : un élément de la page, sans tuile au-dessus. */
    clicDroitAilleurs: () => {
      const ev = { target: el('div'), isTrusted: true, empeche: false, preventDefault() { this.empeche = true; } };
      (ecoutes.contextmenu || []).forEach(fn => fn(ev));
      dernier = { ev, li: null };
    },
    /** Le clic droit le plus récent : a-t-il pris le menu du navigateur ? */
    get menuEmpeche() { return !!(dernier && dernier.ev.empeche); },
    /** La touche jouée dans le champ a-t-elle perdu son action par défaut ? */
    get toucheEmpechee() { return !!(dernier && dernier.touche && dernier.touche.empeche); },
    /** Ce que la tuile du dernier clic droit dit pour refuser, ou null. */
    get refus() {
      const r = dernier && dernier.li && dernier.li.children.find(c => c.className === 'cp-prio-refus');
      return r ? r.textContent : null;
    },
    /** Le champ resté sur la tuile du dernier clic droit, ou null. */
    get champ() { return (dernier && dernier.li && dernier.li.children.find(c => c.className === 'cp-prio-champ')) || null; },
    /** Ce que le script a écrit dans le stockage local, par clé. */
    ecrit: () => ecrit,
    dataset: html.dataset,
    styleInjected: !!document.getElementById('copilote-style'),
    styleTxt: (document.getElementById('copilote-style') || {}).textContent || '',
    styles: head.children.filter(c => c.id === 'copilote-style').length
  };
}

module.exports = { runPage };
