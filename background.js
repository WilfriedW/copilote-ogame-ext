importScripts('ids.js');

const OGAME = /^https:\/\/[^/]*\.ogame\.gameforge\.com\//;

/**
 * Enables the side panel and the toolbar icon only on OGame tabs.
 * @param {number} tabId tab to configure
 * @param {string|undefined} url tab URL, readable only on OGame hosts
 */
function scopeToTab(tabId, url) {
  const on = OGAME.test(url || '');
  chrome.sidePanel.setOptions(on ? { tabId, path: 'sidepanel.html', enabled: true } : { tabId, enabled: false }).catch(() => {});
  (on ? chrome.action.enable(tabId) : chrome.action.disable(tabId)).catch(() => {});
}

/** Applies the OGame-only scope to every open tab. */
function scopeAll() {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  chrome.action.disable().catch(() => {});
  chrome.tabs.query({}, tabs => tabs.forEach(t => scopeToTab(t.id, t.url)));
}

/**
 * Réinjecte le script de page dans les onglets OGame qui ne l'ont plus.
 * Recharger ou mettre à jour l'extension coupe le script des onglets en
 * cours sans le remplacer : la page continue de tourner sans repères, sans
 * rien signaler, jusqu'à ce que le joueur pense à la rafraîchir. On sonde
 * d'abord le marqueur que pose le script, pour ne jamais en empiler deux.
 */
function reinject() {
  chrome.tabs.query({ url: 'https://*.ogame.gameforge.com/game/index.php*' }, tabs => {
    if (chrome.runtime.lastError) return;
    for (const t of tabs || []) {
      chrome.scripting
        .executeScript({ target: { tabId: t.id }, func: () => !!window.__copilote })
        .then(res => {
          if (res && res[0] && res[0].result) return null;
          return chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['ids.js', 'content.js'] });
        })
        .catch(() => {});
      /* Le masquage a son propre marqueur : il vit dans un autre script, posé
         à document_start, et l'onglet peut avoir perdu l'un sans l'autre. */
      chrome.scripting
        .executeScript({ target: { tabId: t.id }, func: () => !!self.__cpMasque })
        .then(res => {
          if (res && res[0] && res[0].result) return null;
          return chrome.scripting.insertCSS({ target: { tabId: t.id }, files: ['masque.css'] })
            .then(() => chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['masque-conf.js', 'masque.js'] }));
        })
        .catch(() => {});
    }
  });
}

chrome.runtime.onInstalled.addListener(() => { scopeAll(); reinject(); });
// Au démarrage du service worker aussi : un simple rechargement de
// l'extension ne déclenche pas forcément onInstalled.
reinject();
chrome.runtime.onStartup.addListener(scopeAll);
chrome.tabs.onUpdated.addListener((tabId, info, tab) => { if (info.url || info.status === 'loading' || info.status === 'complete') scopeToTab(tabId, tab.url); });
chrome.tabs.onActivated.addListener(({ tabId }) => chrome.tabs.get(tabId, t => { if (!chrome.runtime.lastError) scopeToTab(tabId, t && t.url); }));

const timerKey = t => `${t.techId || t.type}|${t.planetId || 'g'}|${t.end}`;

/**
 * La file du jeu où tourne un minuteur.
 * @param {object} t minuteur relevé
 * @returns {string} fleet | research | shipyard | building | lfbuilding | lfresearch
 */
function fileDe(t) {
  const id = +t.techId || 0;
  if (t.type === 'fleet') return 'fleet';
  if (OG_TECH[t.techId] || /^research$/.test(t.type)) return 'research';
  /* La file d'une case de forme de vie se demande à `lfQueue`, et ne se
     recalcule pas ici : cette ligne en portait une seconde version, qui ne
     donnait la même réponse que sur la série des Humains. Pour une autre
     race (11401, 11601, 11801, 12001…) elle classait une recherche comme un
     bâtiment, la fusion d'en dessous l'écrasait contre un minuteur de
     bâtiment finissant à moins de 5 s près, et l'alarme du survivant était
     effacée : le joueur perdait une notification, sans trace. */
  if (id >= 11000) return lfQueue(id);
  if (/^lf/.test(t.type)) return /research/.test(t.type) ? 'lfresearch' : 'lfbuilding';
  if (/shipyard|defen/.test(t.type) || (id >= 200 && id < 600)) return 'shipyard';
  return 'building';
}

/** À qui est la file : la recherche est commune à l'empire, les autres vont par planète ou lune. */
const porteeFile = t => fileDe(t) === 'research' ? 'g' : (t.planetId || 'g');

/**
 * Accorde les minuteurs gardés à la file que la page montre (ISS-709).
 *
 * Un objet du jeu avance la fin d'un chantier de 30 minutes ou plus. Garder
 * l'ancienne fin à côté de la neuve affichait la même recherche plusieurs
 * fois, tenait la file pour occupée jusqu'à la plus tardive, et taisait la
 * vraie fin, crue suivie d'une autre. La page montre toute la file : ce
 * qu'elle ne montre plus n'y est plus.
 *
 * Un onglet resté ouvert sur l'ancienne fin continue d'envoyer ses lectures :
 * la page chargée le plus tard fait foi, file par file. Les flottes n'ont pas
 * de file, elles restent à `fusionneMouvements`.
 * @param {object} game l'état du jeu ; `filesLues` y retient l'âge de la page qui fait foi
 * @param {object[]} gardes minuteurs connus
 * @param {object[]} lus minuteurs de la page
 * @param {number} ouverte heure de chargement de la page (ms)
 * @param {number} now
 * @returns {{gardes:object[], lus:object[]}} ce qui reste de chaque côté
 */
function accordeFiles(game, gardes, lus, ouverte, now) {
  const cle = t => fileDe(t) + '|' + porteeFile(t), vues = { ...game.filesLues };
  const files = new Set(lus.filter(t => fileDe(t) !== 'fleet').map(cle));
  const perimees = new Set([...files].filter(f => (vues[f] || 0) > ouverte));
  for (const f of files) if (!perimees.has(f)) vues[f] = ouverte;
  game.filesLues = vues;
  const neufs = lus.filter(t => !perimees.has(cle(t))), cles = new Set(neufs.map(timerKey));
  /* Une fin déjà passée reste : elle attend d'être vue, et la file a pu repartir depuis. */
  const reste = gardes.filter(t => {
    const f = cle(t);
    if (!files.has(f) || perimees.has(f) || t.end * 1000 <= now || cles.has(timerKey(t))) return true;
    chrome.alarms.clear('tm|' + timerKey(t));
    return false;
  });
  return { gardes: reste, lus: neufs };
}

/**
 * Keeps one timer per queue and end time, preferring the one that names its technology.
 * @param {object[]} list stored timers
 * @returns {object[]} deduplicated timers
 */
function dedupe(list) {
  for (const t of list) t.type = fileDe(t);
  const kept = [];
  for (const t of list) {
    const i = kept.findIndex(u => u.type === t.type && porteeFile(u) === porteeFile(t) && Math.abs(u.end - t.end) <= 5);
    if (i < 0) kept.push(t);
    else if (!kept[i].techId && t.techId) kept[i] = t;
  }
  for (const t of list) if (!kept.includes(t)) chrome.alarms.clear('tm|' + timerKey(t));
  return kept;
}

/** Ce qui distingue deux mouvements : deux convois peuvent arriver à la même seconde. */
const cleMouvement = m => [m.mission, m.arrival, !!m.ret, m.origin || '', m.dest || '', m.camp || 'own'].join('|');

/**
 * Les mouvements de flotte après une lecture de page.
 *
 * Trois sources ne disent pas la même chose. L'encart des événements montre
 * tout ce qui vole, miens et hostiles : ce qu'il ne montre plus est arrivé ou
 * rappelé, il remplace donc tout. La page Mouvements ne montre que mes
 * flottes : elle remplace les miennes et garde les autres. Toute autre page
 * n'ajoute que ce qu'elle voit — une flotte n'y disparaît qu'à son arrivée.
 * Le témoin d'attaque du jeu, lui, se lit partout : éteint, aucune flotte
 * hostile ne vole vers moi, et une attaque rappelée cesse d'alerter.
 *
 * Une flotte arrivée n'est pas oubliée tout de suite : sa cargaison est sur la
 * planète, mais le stock lu avant son arrivée ne la porte pas. Elle passe dans
 * `arrived` douze heures, pour que le panneau la crédite tant qu'aucune page
 * n'a relu ce stock. Ses vaisseaux aussi sont au sol sans qu'aucun relevé ne
 * les porte encore : elle y passe même sans cargaison lue (ISS-203).
 */
function fusionneMouvements(game, s, now) {
  const vivant = m => m && m.arrival * 1000 > now;
  const avant = game.moves || [];
  const arrives = (game.arrived || []).filter(m => now - m.arrival * 1000 < 12 * 3600e3);
  for (const m of avant) if (!vivant(m) && (m.cargo || m.ships) && !m.hostile && !arrives.some(x => cleMouvement(x) === cleMouvement(m))) arrives.push(m);
  game.arrived = arrives.slice(-100);
  const lus = (s.moves || []).filter(vivant);
  let base;
  if (s.eventList) base = [];
  else if (s.movePage) base = avant.filter(m => vivant(m) && m.camp && m.camp !== 'own');
  else base = avant.filter(vivant);
  const par = new Map(base.map(m => [cleMouvement(m), m]));
  // la lecture neuve l'emporte : elle peut porter le détail que l'ancienne n'avait pas
  /* L'heure de lecture voyage avec le vol : une expédition ne se juge que sur
     un retour lu APRÈS son événement, et un vol gardé d'une lecture plus
     ancienne ne doit pas passer pour neuf. `volsAt` dit de quand date la
     page : un onglet ouvert avant l'événement montre encore la soute vide
     quand il republie sa liste après (ISS-732). */
  for (const m of lus) par.set(cleMouvement(m), { ...m, lu: s.at || now, volsAt: s.volsAt || s.at || now });
  let out = [...par.values()];
  if (s.alerteJeu === false) out = out.filter(m => !m.hostile);
  return out.slice(0, 300);
}

/**
 * ISS-716 : range un compte de vaisseaux, sauf quand une page chargée plus
 * tard en a déjà donné un : l'onglet le plus ancien republie, il ne sait rien
 * de ce qui est parti ou rentré depuis.
 * @param {object} cible la planète ou la lune gardée, modifiée sur place
 * @param {object} ships vaisseaux par clé
 * @param {object} s l'instantané de content.js
 * @param {string} page la page lue
 * @returns {boolean} faux si la lecture est périmée
 */
function fondSol(cible, ships, s, page) {
  const at = s.solAt || s.at;
  if (at < (cible.shipsAt || 0)) return false;
  cible.ships = ships;
  cible.shipsAt = at;
  cible.shipsPage = page;
  return true;
}

/**
 * La lune dans le relevé (ENH-184), sans rien attendre : le lien de lune de
 * chaque tuile de la liste, et ce qu'une page de lune affiche.
 * @param {object} game l'état gardé, modifié sur place
 * @param {object} s l'instantané de content.js, déjà complété par merge
 */
function fondLune(game, s) {
  /* La liste du jeu dit, à chaque page, si la planète a une lune : une lune
     détruite disparaît donc d'ici au relevé suivant. Ses niveaux, eux,
     restent rangés sous son identifiant dans `game.moons`. */
  for (const p of s.planets) {
    const cur = game.planets[p.id];
    if (!cur) continue;
    if (p.lune && /^\d+$/.test(String(p.lune.id || ''))) cur.lune = { id: p.lune.id, name: p.lune.name || '', cases: p.lune.cases || null };
    else delete cur.lune;
  }
  /* Une page de lune : ses installations, son stock, sa flotte, rangés à part
     des planètes. Le panneau les rattache à la planète dont la liste du jeu
     porte ce lien de lune. */
  if (s.planetType !== 'moon' || !/^\d+$/.test(String(s.planetId || ''))) return;
  game.moons = game.moons || {};
  const lu = game.moons[s.planetId] = game.moons[s.planetId] || { b: {} };
  if (s.planetName) lu.name = s.planetName;
  let vus = 0;
  for (const [id, lvl] of Object.entries(s.levels)) if (OG_LUNE[id]) { lu.b[OG_LUNE[id]] = lvl; vus++; }
  if (vus) lu.bAt = s.at;
  if (s.stock.m != null) lu.stock = { ...s.stock, at: s.at };
  if (s.ships && Object.keys(s.ships).length) {
    const ships = {};
    for (const [id, n] of Object.entries(s.ships)) if (OG_SHIPS[id]) ships[OG_SHIPS[id]] = n;
    fondSol(lu, ships, s, s.page || '');
  } else if (s.flotteVide) fondSol(lu, {}, s, s.page || '');
  if (s.defs) lu.defs = s.defs;
}

/**
 * Une lune de la vue Empire des lunes (ENH-432) : ses installations, son stock
 * et sa flotte, rangés comme si sa page venait d'être ouverte. Les recherches
 * qu'elle répète se lisent sur la vue des planètes.
 * @param {object} game l'état gardé, modifié sur place
 * @param {object} p entrée de type 3 lue par ogEmpire
 * @param {number} at heure de la lecture
 * @param {number} [solAt] heure dont datent ses vaisseaux (ISS-716)
 */
function fondLuneEmpire(game, p, at, solAt) {
  game.moons = game.moons || {};
  const lu = game.moons[p.id] = game.moons[p.id] || { b: {} };
  lu.b = lu.b || {};
  const lv = p.levels || {};
  let vus = 0;
  for (const [id, n] of Object.entries(lv)) if (OG_LUNE[id]) { lu.b[OG_LUNE[id]] = n; vus++; }
  if (vus) lu.bAt = at;
  const st = p.stock || {};
  if (st.m != null && st.c != null && st.d != null) lu.stock = { m: st.m, c: st.c, d: st.d, at };
  const ships = {};
  for (const [id, n] of Object.entries(lv)) if (OG_SHIPS[id]) ships[OG_SHIPS[id]] = n;
  if (Object.keys(ships).length) fondSol(lu, ships, { at, solAt }, 'empire');
}

/**
 * ISS-672 : le boosteur d'énergie lu, gardé avec ses dates plutôt qu'avec son
 * reste à courir : il doit s'éteindre seul, sans nouvelle lecture.
 * @param {object} cur la planète gardée, modifiée sur place
 * @param {{pct:number, reste:number, duree:number}|null} b ce que rend `boosteurEnergie`
 * @param {number} [at] l'instant de la lecture
 */
function fondBoosteur(cur, b, at) {
  if (!b) return;
  const lu = at || Date.now(), avant = cur.boostE;
  let fin = b.pct > 0 ? lu + b.reste * 1000 : 0;
  /* Une page Empire restée ouverte redit le reste de son chargement : la fin
     reculerait à chaque relecture. Un vrai prolongement ajoute une durée entière. */
  if (fin && avant && avant.pct === b.pct && avant.fin > lu && fin > avant.fin && fin - avant.fin < b.duree * 1000) fin = avant.fin;
  cur.boostE = { pct: b.pct, fin, debut: fin && b.duree ? Math.min(lu, fin - b.duree * 1000) : 0, at: lu };
}

/**
 * La page Empire du jeu (ENH-412) : toutes les planètes lues d'un coup, comme
 * si chacune venait d'être relevée page par page. Le stock surtout : daté du
 * chargement de la page, il fait taire « Actualiser » sur toute la liste.
 * Les lunes (type 3) viennent de la vue Empire des lunes (ENH-432).
 * @param {object} game l'état gardé, modifié sur place
 * @param {object} s l'instantané de content.js
 */
function fondEmpire(game, s) {
  const e = s.empire;
  if (!e || !Array.isArray(e.planets)) return;
  let tech = null;
  for (const p of e.planets) {
    if (p.type === 3 && /^\d+$/.test(p.id)) { fondLuneEmpire(game, p, s.at, s.solAt); continue; }
    if (p.type !== 1 || !/^\d+$/.test(p.id)) continue;
    const cur = game.planets[p.id] = game.planets[p.id] || { b: {} };
    cur.b = cur.b || {};
    const lv = p.levels || {};
    for (const [id, n] of Object.entries(lv)) if (OG_BUILD[id]) cur.b[OG_BUILD[id]] = n;
    if (lv[212] != null) cur.sats = lv[212];
    if (lv[45] != null) cur.scan = lv[45]; // ENH-697 : le Scanner d'anomalies
    if (lv[217] != null) cur.crawlers = lv[217];
    const ships = {};
    for (const [id, n] of Object.entries(lv)) if (OG_SHIPS[id]) ships[OG_SHIPS[id]] = n;
    if (Object.keys(ships).length) fondSol(cur, ships, s, 'empire');
    const defs = {};
    let def = 0, vu = false;
    for (const [id, n] of Object.entries(lv)) if (OG_DEF[id]) { defs[OG_DEF[id]] = n; def += n; vu = true; }
    if (vu) { cur.def = def; cur.defs = defs; cur.defsAt = s.at; }
    /* ENH-621 : la page Empire porte aussi les deux missiles du silo. */
    if (lv[502] != null || lv[503] != null) { cur.missiles = { abm: +lv[502] || 0, ipm: +lv[503] || 0 }; cur.missilesAt = s.at; }
    /* Les formes de vie : le niveau seul. Une case jamais vue sur cette
       planète n'est créée que si elle y a un niveau — la page liste les
       cases des quatre espèces, à zéro pour les trois autres. */
    const lf = { ...(cur.lf || {}) };
    for (const [id, n] of Object.entries(lv)) if (+id >= 11000 && (lf[id] || n > 0)) lf[id] = { ...(lf[id] || {}), lvl: n };
    cur.lf = lf;
    const st = p.stock || {};
    if (st.m != null && st.c != null && st.d != null) cur.stock = { m: st.m, c: st.c, d: st.d, at: s.at };
    fondBoosteur(cur, p.boostE, s.at);
    if (p.energy != null) { cur.energy = p.energy; cur.energyLevels = JSON.stringify(cur.b); cur.energyAt = s.at || Date.now(); }
    if (!tech) { tech = {}; for (const [id, n] of Object.entries(lv)) if (OG_TECH[id]) tech[OG_TECH[id]] = n; }
  }
  if (tech && Object.keys(tech).length) game.tech = { ...(game.tech || {}), ...tech };
}

/**
 * ENH-430 : la page a-t-elle rendu ce que le relevé vient y chercher ? Pour
 * presque toutes, l'avoir lue suffit. La page Empire, elle, peut se charger
 * sans rien donner (pas d'accès, jeu qui change) : l'arrêt ne compte alors
 * pas, et le relevé reprend l'ancien parcours plutôt que de croire tout relu.
 * @param {object} s relevé de content.js
 * @returns {boolean}
 */
function pageLue(s) {
  if (!s.planetId || !s.page) return false;
  const type = { empire: 1, empirelunes: 3 }[s.page];
  if (!type) return true;
  return !!(s.empire && Array.isArray(s.empire.planets) && s.empire.planets.some(p => p.type === type));
}

/**
 * Le nom sous lequel la page se note lue (ENH-432). La vue Empire des lunes a
 * la même adresse que celle des planètes, à `planetType` près : notée sous le
 * même nom, l'une ferait passer l'autre pour relue.
 * @param {object} s relevé de content.js
 * @returns {string}
 */
function pageDe(s) {
  const e = s.empire;
  const lunes = s.page === 'empire' && e && Array.isArray(e.planets) && e.planets.length
    && e.planets.every(p => p.type === 3);
  return lunes ? 'empirelunes' : s.page;
}

/**
 * Le paramétrage de production lu, daté.
 * @param {object} game état du worker
 * @param {object} s relevé de content.js
 */
function prodLu(game, s) {
  if (!s.prodPanel || !s.planetId) return;
  game.prod = { ...(game.prod || {}), [s.planetId]: { text: s.prodPanel, at: s.at } };
}

/**
 * Merges a page snapshot into the stored game state and schedules alarms.
 * @param {object} s snapshot from content.js
 */
/**
 * ENH-629 : les rapports d'espionnage lus dans la messagerie, rangés par cible
 * (« g:s:p|P » ou « |L » pour une lune). Seul le plus récent de chaque cible
 * compte ; au-delà de 300 cibles, les plus anciens partent.
 * @param {object} game l'état du jeu tenu par le worker
 * @param {Array|null} l les rapports de la page
 */
function fondEspions(game, l) {
  if (!Array.isArray(l) || !l.length) return;
  const e = { ...(game.espions || {}) };
  for (const r of l) {
    if (!r || !/^\d+:\d+:\d+$/.test(r.coords) || !(r.at > 0)) continue;
    const cle = r.coords + (r.lune ? '|L' : '|P');
    if (!e[cle] || e[cle].at < r.at) e[cle] = r;
  }
  const k = Object.keys(e);
  if (k.length > 300) k.sort((x, y) => e[x].at - e[y].at).slice(0, k.length - 300).forEach(x => delete e[x]);
  game.espions = e;
}

/**
 * ENH-394 : l'exploration du système affiché dans la Galaxie, rangée par
 * système. Seule la dernière lecture de chacun compte ; les plus anciens
 * partent au-delà de 300 systèmes, assez pour le voisinage de tout l'empire.
 * @param {object} game l'état du jeu tenu par le worker
 * @param {{sys:string, libres:number[], retours:object}|null} d le relevé de la page
 * @param {number} at heure du relevé (ms)
 */
function fondDecouverte(game, d, at) {
  if (!d || !/^\d+:\d+$/.test(d.sys) || !Array.isArray(d.libres)) return;
  game.decouvertes = { ...(game.decouvertes || {}), [d.sys]: { at, libres: d.libres, retours: d.retours || {} } };
  const k = Object.keys(game.decouvertes);
  if (k.length > 300) k.sort((x, y) => game.decouvertes[x].at - game.decouvertes[y].at).slice(0, k.length - 300).forEach(x => delete game.decouvertes[x]);
}

/**
 * ENH-697 : le relevé Orion. Chaque onglet n'en montre qu'une part : ce qu'il
 * ne montre pas garde sa dernière valeur. `at` date la dernière page du
 * scanner, `gainAt` la dernière page du jeu, qui dit toutes si une récompense
 * attend.
 * @param {object} game l'état du jeu tenu par le worker
 * @param {object|null} o le relevé de la page
 * @param {string} gid la planète ouverte
 * @param {number} at heure du relevé (ms)
 */
function fondOrion(game, o, gid, at) {
  if (!o || typeof o !== 'object') return;
  const av = game.orion || {}, { gain, ...reste } = o;
  game.orion = { ...av, ...reste, gain: !!gain, gainAt: at,
    ...(Object.keys(reste).length ? { at } : {}), ...(reste.anomalies ? { gid: String(gid || '') } : {}) };
}

async function merge(s) {
  /* Les champs que la suite déréférence sans garde, comblés une fois ici plutôt
     que sept fois plus bas. `merge` est appelée sans `await` ni `catch` : un
     lèvement y partait en rejet non traité, dans un service worker — donc pas
     de notification, pas de badge, aucune console que le joueur ouvrira, et
     `game` cessait d'avancer en silence. `applyGame`, à l'autre bout de la même
     charge, est défensif partout : les deux moitiés avaient des politiques
     d'erreur opposées. */
  s = { ...s, meta: s.meta || {}, planets: s.planets || [], levels: s.levels || {},
    stock: s.stock || {}, timers: s.timers || [], moves: s.moves || [] };
  s = { ...s, page: pageDe(s) };
  const { game = {} } = await chrome.storage.local.get('game');
  game.meta = { ...(game.meta || {}), ...Object.fromEntries(Object.entries(s.meta).filter(([, v]) => v != null)) };
  game.planets = game.planets || {};
  game.tech = game.tech || {};
  if (s.planets.length) game.order = s.planets.map(p => p.id);
  // la planète mère, que la liste du jeu désigne (ENH-353)
  const mere = s.planets.find(p => p.mere);
  if (mere) game.mere = mere.id;
  for (const p of s.planets) {
    const cur = game.planets[p.id] = game.planets[p.id] || { b: {} };
    cur.name = p.name || cur.name;
    cur.coords = p.coords || cur.coords;
    if (p.tmax != null) cur.tmax = p.tmax;
  }
  fondLune(game, s);
  fondEmpire(game, s);

  // La planète et la page que le joueur regarde : le relevé y lit son avancement,
  // et y revient à la fin.
  if (s.planetId) game.cur = s.planetId;
  game.page = s.page || null;
  /* Quand chaque page a été lue, planète par planète (ENH-428). `cur` et
     `page` ne disent que la dernière lecture, de n'importe quel onglet :
     l'onglet du joueur, qui parle aussi toutes les cinq secondes, faisait
     échouer un arrêt du relevé pourtant lu. */
  if (pageLue(s)) {
    const lus = { ...(game.lus || {}), [s.planetId + '|' + s.page]: s.at || Date.now() };
    const cles = Object.keys(lus);
    if (cles.length > 400) cles.sort((a, b) => lus[a] - lus[b]).slice(0, cles.length - 400).forEach(k => delete lus[k]);
    game.lus = lus;
  }

  if (s.planetType === 'planet') {
    const cur = game.planets[s.planetId] = game.planets[s.planetId] || { b: {} };
    cur.name = s.planetName || cur.name;
    cur.coords = s.coords || cur.coords;
    for (const [id, lvl] of Object.entries(s.levels)) {
      if (OG_BUILD[id]) cur.b[OG_BUILD[id]] = lvl;
      else if (id === '212') cur.sats = lvl;
      else if (id === '45') cur.scan = lvl;
    }
    /* Les formes de vie s'apprennent au fil des visites : on complète ce
       qu'une autre page avait appris. Seule une page de forme de vie lue en
       entier efface, dans sa file, les cases qu'elle ne montre plus (ISS-619). */
    if ((s.lf && Object.keys(s.lf).length) || s.lfComplet) {
      cur.lf = lfFondPage(cur.lf, s.lf, s.lfComplet, s.at);
    }
    if (s.lfComplet) cur.lfComplet = { ...(cur.lfComplet || {}), ...s.lfComplet };
    if (s.vie) cur.vie = { ...s.vie, at: s.at };
    if (s.lfSeen) cur.lfSeen = { ...(cur.lfSeen || {}), ...s.lfSeen };
    if (s.stock.m != null) cur.stock = { ...s.stock, at: s.at };
    fondBoosteur(cur, s.boostE, s.at);
    if (s.energy != null) { cur.energy = s.energy; cur.energyLevels = JSON.stringify(cur.b); cur.energyAt = s.at || Date.now(); }
    if (s.ships && Object.keys(s.ships).length) {
      const ships = {};
      for (const [id, n] of Object.entries(s.ships)) if (OG_SHIPS[id]) ships[OG_SHIPS[id]] = n;
      if (fondSol(cur, ships, s, s.page || '')) {
        if (s.ships[212] != null) cur.sats = s.ships[212];
        if (s.ships[217] != null) cur.crawlers = s.ships[217];
      }
    } else if (s.flotteVide) {
      /* ISS-581 : la page Flotte dit « aucun vaisseau » ; c'est la lecture la
         plus fraîche, elle remplace le compte d'avant. */
      fondSol(cur, {}, s, s.page || '');
    }
    // L'heure de lecture, pas seulement le compte : après un lot sorti du
    // chantier, c'est elle qui dit si la défense affichée est encore la vraie.
    if (s.def != null) { cur.def = s.def; cur.defsAt = s.at; }
    if (s.defs) cur.defs = s.defs;
    if (s.missiles) { cur.missiles = { abm: +s.missiles.abm || 0, ipm: +s.missiles.ipm || 0 }; cur.missilesAt = s.at; }
    /* L'encadré du chantier, sur les pages qui le portent (ISS-246). Une page
       sans encadré ne dit rien de la file : on garde la lecture d'avant. */
    if (s.fileChantier) cur.fileChantier = { ...s.fileChantier, at: s.at };
  }
  for (const [id, lvl] of Object.entries(s.levels)) if (OG_TECH[id]) game.tech[OG_TECH[id]] = lvl;

  const now = Date.now();
  /* ISS-730 : une page plus ancienne que celle dont vient la liste des vols
     n'en sait plus rien, pas même qu'aucune attaque n'arrive. Elle vidait la
     liste à chaque retour, et le panneau proposait des expéditions quand le
     jeu était plein. */
  const listeLue = s.eventList || s.movePage, volsAt = s.volsAt || s.at || now;
  if (listeLue && volsAt < (game.volsAt || 0)) s = { ...s, moves: [], eventList: false, movePage: false, alerteJeu: null };
  else if (listeLue) game.volsAt = volsAt;
  game.moves = fusionneMouvements(game, s, now);
  /* L'heure de la dernière lecture de TOUS les vols : un retour d'expédition
     qu'elle ne montre plus ne reviendra pas. */
  if (s.eventList || s.movePage) game.listeVue = s.at || now;
  const slotsAt = s.slotsAt || s.at;
  if (s.slots && !(slotsAt < ((game.slots && game.slots.at) || 0))) game.slots = { ...s.slots, at: slotsAt };
  /* ENH-734 : la barre d'objets la plus récente fait foi, vide comprise. */
  if (s.slotsBoost && !(s.slotsBoost.at < ((game.slotsBoost && game.slotsBoost.at) || 0))) game.slotsBoost = s.slotsBoost;
  if (s.artefacts != null) game.artefacts = s.artefacts;
  fondDecouverte(game, s.decouverte, s.at || now);
  fondEspions(game, s.espions);
  fondOrion(game, s.orion, s.planetId, s.at || now);
  // ENH-611 : les bonus de forme de vie des vaisseaux, lus sur leur page ; la dernière lecture fait foi.
  if (s.bonusFdv && s.bonusFdv.vx) game.bonusFdv = { vx: s.bonusFdv.vx, expo: +s.bonusFdv.expo || 0, at: s.at || now };
  // Les rapports d'expédition lus dans la messagerie : la dernière page ouverte suffit, le panneau les garde.
  if (Array.isArray(s.expoMsgs)) game.expoMsgs = s.expoMsgs.slice(0, 50);
  if (Array.isArray(s.expoRetours)) game.expoRetours = s.expoRetours.slice(0, 50);
  prodLu(game, s);
  // L'adresse du paramétrage de la production, telle que le jeu l'écrit : le relevé la réutilise.
  if (s.prodUrl) game.prodUrl = s.prodUrl;
  // Cet univers a-t-il des formes de vie : su dès la première page lue, sur n'importe quel poste.
  if (s.lfMenu != null) game.lfMenu = s.lfMenu;
  /* Les minuteurs sans case ni nom de file qu'une version d'avant a gardés :
     sans ce tri, une épave resterait un chantier jusqu'à sa fin. */
  const sansFile = t => !t.techId && t.type === 'building' && t.label === 'Construction';
  for (const t of game.timers || []) if (sansFile(t)) chrome.alarms.clear('tm|' + timerKey(t));
  const accord = accordeFiles(game, (game.timers || []).filter(t => t.end * 1000 > now - 10 * 60 * 1000 && !sansFile(t)), s.timers, s.ouverte || s.at || now, now);
  const timers = accord.gardes;
  for (const t of accord.lus) {
    const k = timerKey(t);
    if (timers.some(x => timerKey(x) === k)) continue;
    const same = timers.findIndex(x => (x.techId || x.type) === (t.techId || t.type) && x.planetId === t.planetId && Math.abs(x.end - t.end) < 600);
    if (same >= 0) { chrome.alarms.clear('tm|' + timerKey(timers[same])); timers.splice(same, 1); }
    timers.push(t);
    chrome.alarms.create('tm|' + k, { when: t.end * 1000 });
  }
  game.timers = dedupe(timers);
  /* Le décalage du serveur sur UTC, relu à chaque page : il suit donc les
     changements d'heure du serveur. Une page dont l'horloge ne se lit pas
     garde le dernier connu, marqué non vérifié — le panneau le dit. */
  if (Number.isFinite(s.srvOff)) game.srvTz = { off: s.srvOff, at: now, ok: true };
  else if (game.srvTz) game.srvTz = { ...game.srvTz, ok: false };
  game.at = now;
  for (const m of s.moves || []) if (m.mission === 18 && m.dest) { game.explored = game.explored || {}; game.explored[m.dest] = now; }
  await chrome.storage.local.set({ game });
  await sonneAttaques(game.moves, now);
  const { api } = await chrome.storage.local.get('api');
  if (!api || !api.at || api.host !== game.meta.host) apiRefresh(false);
}

/**
 * Ouvre une page du jeu dans l'onglet OGame déjà ouvert, sinon dans un nouvel
 * onglet. On ne navigue que vers OGame : l'URL vient du panneau, on la vérifie
 * quand même avant de l'envoyer à un onglet.
 *
 * Un clic du joueur sur une carte veut l'onglet devant lui : on l'active et on
 * ramène sa fenêtre. Le relevé, non — il enchaîne des dizaines de pages, et
 * reprendre la main à chaque fois arrachait le joueur à l'application où il
 * travaillait, bureau compris. Il navigue donc l'onglet là où il est, sans
 * l'activer ni toucher à la fenêtre : le script de page tourne et relève aussi
 * bien dans un onglet d'arrière-plan.
 * @param {string} url page du jeu
 * @param {boolean} discret ne pas prendre la main sur l'onglet ni la fenêtre
 */
/**
 * L'adresse, si c'en est bien une du jeu — telle que le navigateur la comprend.
 *
 * `OGAME` ne suffit pas à autoriser une navigation : son `[^/]*` accepte des
 * chaînes que le navigateur lit tout autrement. `https://mechant.fr\\.ogame.
 * gameforge.com/` et `https://mechant.fr#.ogame.gameforge.com/` la satisfont
 * toutes les deux, et mènent chez mechant.fr — la barre oblique inversée est
 * une barre oblique pour l'analyseur d'URL, et le dièse ouvre le fragment.
 * Rien dans le copilote ne fabrique aujourd'hui une telle adresse, mais celles
 * qui arrivent ici sont bâties sur `S.host`, lu dans une balise de la page :
 * c'est à l'entrée qu'on vérifie, pas à la source.
 *
 * On rend donc ce que l'analyseur a compris, jamais la chaîne reçue : le
 * chemin suivi est celui qui a été vérifié.
 * @param {string} url adresse à vérifier
 * @returns {string|null} l'adresse normalisée, ou null si elle n'est pas du jeu
 */
function pageDuJeu(url) {
  let u;
  try { u = new URL(String(url)); } catch (e) { return null; }
  if (u.protocol !== 'https:') return null;
  const h = u.hostname;
  if (h !== 'ogame.gameforge.com' && !h.endsWith('.ogame.gameforge.com')) return null;
  return u.href;
}

function goToGame(url, discret) {
  const sur = pageDuJeu(url);
  if (!sur) return;
  chrome.tabs.query({}, tabs => {
    const t = tabs.find(x => OGAME.test(x.url || ''));
    if (!t) return void chrome.tabs.create({ url: sur, active: !discret });
    chrome.tabs.update(t.id, discret ? { url: sur } : { url: sur, active: true });
    if (!discret) chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
  });
}

/* L'onglet de travail du relevé. Il navigue des dizaines de pages : le faire
   dans l'onglet du joueur transformait sa page de jeu en clignotement et le
   déplaçait de planète en planète. Il a donc le sien, ouvert en arrière-plan à
   côté du sien et refermé à la fin — pendant ce temps le joueur continue de
   jouer sur le sien, qui ne bouge pas.
   L'identifiant vit dans le stockage de session et non dans une variable : le
   service worker peut s'arrêter entre deux arrêts du relevé, et on rouvrirait
   alors un onglet par page. */
const SCAN_TAB = 'scanTab';
const OGAME_MATCH = 'https://*.ogame.gameforge.com/game/index.php*';
/**
 * Mène l'onglet du relevé à cette page, en l'ouvrant la première fois.
 * @param {string} url page du jeu
 */
async function scanGo(url) {
  const sur = pageDuJeu(url);
  if (!sur) return;
  const { [SCAN_TAB]: id } = await chrome.storage.session.get(SCAN_TAB);
  // Le joueur a pu le fermer à la main : on le rouvre plutôt que d'échouer.
  if (id != null) { try { await chrome.tabs.update(id, { url: sur }); return; } catch (e) {} }
  const [jeu] = await chrome.tabs.query({ url: OGAME_MATCH });
  const t = await chrome.tabs.create(Object.assign({ url: sur, active: false },
    jeu ? { windowId: jeu.windowId, index: jeu.index + 1 } : {}));
  await chrome.storage.session.set({ [SCAN_TAB]: t.id });
}
/** Ferme l'onglet du relevé, s'il en reste un. */
async function scanFin() {
  const { [SCAN_TAB]: id } = await chrome.storage.session.get(SCAN_TAB);
  if (id == null) return;
  await chrome.storage.session.remove(SCAN_TAB);
  try { await chrome.tabs.remove(id); } catch (e) {}
}

chrome.runtime.onMessage.addListener(msg => {
  // Le seul endroit où l'échec de `merge` peut encore se dire : sans ce
  // `catch`, ce qu'elle lève part en rejet non traité, donc invisible.
  if (msg && msg.type === 'snapshot' && msg.data) merge(msg.data)
    .catch(e => console.error('Copilote : instantané non fusionné, l\'état du jeu n\'a pas avancé', e));
  if (msg && msg.type === 'go' && msg.url) goToGame(msg.url, !!msg.discret);
  if (msg && msg.type === 'scan' && msg.url) scanGo(msg.url).catch(e => console.error('Copilote : onglet de relevé', e));
  if (msg && msg.type === 'scanFin') scanFin().catch(e => console.error('Copilote : fermeture de l\'onglet de relevé', e));
  if (msg && msg.type === 'alert' && msg.text) showAlertWindow(msg.text);
  if (msg && msg.type === 'apiRefresh') apiRefresh(!!msg.force);
});


chrome.storage.onChanged.addListener(async (ch, area) => {
  if (area !== 'local') return;
  if (BADGE_CLES.some(k => ch[k])) badge().catch(e => console.error('Copilote : badge', e));
  if (!ch.pendingAlerts || (ch.pendingAlerts.newValue || []).length) return;
  // Le « OK » des fins de file n'acquitte pas une attaque : elle garde sa notification.
  chrome.notifications.getAll(all => Object.keys(all || {}).filter(id => id.startsWith('tm|')).forEach(id => chrome.notifications.clear(id)));
});

/* Le corps d'une notification de file finie vaut « OK, vu » ; celui d'une
   attaque ne ferme qu'elle. */
chrome.notifications.onClicked.addListener(id => {
  if (String(id).startsWith('tm|')) chrome.storage.local.set({ pendingAlerts: [] });
  else chrome.notifications.clear(id);
});

/**
 * Les attaques à annoncer : celles qui viennent, moins celles déjà sonnées.
 * Pur, pour pouvoir le vérifier sans navigateur.
 * @param {object[]} moves mouvements connus
 * @param {string[]} deja clés des attaques déjà annoncées
 * @param {number} now heure courante (ms)
 * @returns {{cles:string[], neuves:object[]}} les attaques en cours et celles à sonner
 */
function attaquesNeuves(moves, deja, now) {
  const att = (moves || []).filter(m => estAttaque(m, now));
  const cles = att.map(cleMouvement);
  return { cles, neuves: att.filter((m, i) => !(deja || []).includes(cles[i])) };
}

/* Une attaque entrante est l'alerte qui demande le plus vite un geste : elle
   sonne une fois, à sa détection, et sa notification reste jusqu'au clic. Les
   relevés suivants la revoient sans la ressonner. */
async function sonneAttaques(moves, now) {
  const { attaquesSonnees = [], muet } = await chrome.storage.local.get(['attaquesSonnees', 'muet']);
  const { cles, neuves } = attaquesNeuves(moves, attaquesSonnees, now);
  if (cles.join('\n') !== attaquesSonnees.join('\n')) await chrome.storage.local.set({ attaquesSonnees: cles });
  for (const m of neuves) {
    const heure = new Date(m.arrival * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const cible = [m.destName, m.dest && `[${m.dest}]`].filter(Boolean).join(' ');
    chrome.notifications.create('att|' + cleMouvement(m), {
      type: 'basic',
      iconUrl: 'icon128.png',
      title: 'OGame : attaque entrante',
      message: `${OG_MISSIONS[m.mission] || 'attaque'} sur ${cible || 'une de tes planètes'}, arrivée à ${heure}`,
      silent: !!muet,
      requireInteraction: true,
      priority: 2
    });
  }
}
/* L'ancienne question du coucher : son alarme, posée par une version d'avant,
   survit à la mise à jour dans le navigateur. On l'efface une fois pour toutes,
   avec une éventuelle réponse restée en attente. */
chrome.alarms.clear('nuit');
chrome.storage.local.remove('nightAnswer');

const API_TTL = { server: 20 * 3600e3, players: 20 * 3600e3, universe: 24 * 3600e3, scores: 55 * 60e3 };
const attrs = s => Object.fromEntries([...s.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')]));
/* Les faits du serveur, tels que serverData.xml les publie. Lus tels quels et
   nommés une seule fois : la carte Serveur du panneau les affiche, et le reste
   du copilote n'en prend que ce dont il a besoin (anneaux, systèmes, cases
   bonus). Une clé absente d'une version du jeu laisse un trou, pas une erreur. */
const SRV_NUM = ['number', 'galaxies', 'systems', 'bonusFields', 'topScore', 'speed', 'speedFleetPeaceful', 'speedFleetWar', 'speedFleetHolding', 'researchDurationDivisor', 'globalDeuteriumSaveFactor', 'debrisFactor', 'debrisFactorDef', 'repairFactor', 'combatDebrisFieldLimit', 'wfMinimumRessLost', 'wfMinimumLossPercentage', 'wfBasicPercentageRepairable', 'bashlimit', 'newbieProtectionLimit', 'newbieProtectionHigh', 'probeCargo', 'cargoHyperspaceTechMultiplier', 'darkMatterNewAcount'];
const SRV_FLAG = ['donutGalaxy', 'donutSystem', 'acs', 'rapidFire', 'defToTF', 'deuteriumInDebris', 'wfEnabled', 'bashingSystemEnabled', 'marketplaceEnabled', 'characterClassesEnabled'];
const SRV_TXT = ['name', 'language', 'version', 'domain', 'timezone', 'timezoneOffset'];
const tag = (x, name) => { const m = x.match(new RegExp(`<${name}>([^<]*)</${name}>`)); return m ? m[1] : null; };

/* ENH-623 : pour lister les planètes d'un attaquant, chaque planète garde son
   id (le plus grand est la plus récente), son nom et sa lune, que le même
   fichier publie dans une balise `<moon>` imbriquée. Les deux premières
   cases ne bougent pas : les lecteurs d'avant (`occupied`) les lisent seules. */
function planetesUnivers(x) {
  const out = [];
  for (const m of x.matchAll(/<planet\s([^>]*?)(?:\/>|>([\s\S]*?)<\/planet>)/g)) {
    const a = attrs(m[1]), l = m[2] && m[2].match(/<moon\s([^>]*?)\/?>/), lu = l ? attrs(l[1]) : null;
    out.push([a.coords, a.player, a.id || '', a.name || '', lu ? lu.name || '' : null, lu ? +lu.size || 0 : 0]);
  }
  return out;
}

/**
 * Downloads the universe's public statistics files (official OGame API) when stale.
 * @param {boolean} force ignore cache durations
 */
async function apiRefresh(force) {
  const { game = {}, api = {} } = await chrome.storage.local.get(['game', 'api']);
  const host = game.meta && game.meta.host;
  if (!host) return;
  const now = Date.now(), out = { ...api, host }, stale = k => force || !api.at || !api.at[k] || now - api.at[k] > API_TTL[k] || api.host !== host;
  out.at = { ...(api.host === host ? api.at : {}) };
  const get = async path => { const r = await fetch(`https://${host}/api/${path}`, { credentials: 'omit' }); if (!r.ok) throw new Error(`${path} ${r.status}`); return r.text(); };
  try {
    if (stale('server')) {
      const x = await get('serverData.xml');
      const sv = {};
      for (const k of SRV_NUM) { const v = tag(x, k); if (v !== null && v !== '') sv[k] = +v; }
      for (const k of SRV_FLAG) sv[k] = tag(x, k) === '1';
      for (const k of SRV_TXT) { const v = tag(x, k); if (v) sv[k] = v; }
      sv.galaxies = sv.galaxies || 9; sv.systems = sv.systems || 499;
      out.server = sv;
      out.at.server = now;
    }
    if (stale('players')) {
      const x = await get('players.xml'), players = {};
      for (const m of x.matchAll(/<player\s([^>]*?)\/?>/g)) { const a = attrs(m[1]); players[a.id] = [a.name || '', a.status || '', a.alliance || '']; }
      out.players = players; out.at.players = now;
    }
    if (stale('universe')) {
      const x = await get('universe.xml');
      out.planets = planetesUnivers(x); out.at.universe = now; out.uniTs = +(attrs((x.match(/<universe\s([^>]*)>/) || ['', ''])[1]).timestamp || 0) * 1000 || now;
    }
    if (stale('scores')) {
      const x = await get('highscore.xml?category=1&type=0'), scores = {};
      for (const m of x.matchAll(/<player\s([^>]*?)\/?>/g)) { const a = attrs(m[1]); scores[a.id] = [+a.score || 0, +a.position || 0]; }
      out.scores = scores; out.at.scores = now;
    }
    out.error = null;
  } catch (e) { out.error = String(e && e.message || e); }
  await chrome.storage.local.set({ api: out });
}

chrome.alarms.create('api', { periodInMinutes: 30 });
chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name === 'api') { apiRefresh(false); return; }
  // Le son coupé dans le panneau vaut aussi pour ce qui sonne panneau fermé.
  const { muet } = await chrome.storage.local.get('muet');
  if (!alarm.name.startsWith('tm|')) return;
  const { game = {} } = await chrome.storage.local.get('game');
  const t = (game.timers || []).find(x => 'tm|' + timerKey(x) === alarm.name);
  if (!t) return;
  const planet = t.planetId && (game.planets?.[t.planetId]?.name || (game.moons?.[t.planetId] && (game.moons[t.planetId].name || 'Lune')));
  const text = t.label + (planet ? ` · ${planet}` : '');
  /* Une information (transport rentré, chantier suivi d'un autre) ne sonne
     plus : la liste des minuteurs du panneau la montre, sans bruit. Seule une
     fin qui appelle un geste notifie, et la notification reste jusqu'au clic. */
  if (!finDemandeAction(t, game.timers)) return;
  chrome.notifications.create(alarm.name, {
    type: 'basic',
    iconUrl: 'icon128.png',
    title: 'OGame : à faire',
    message: text,
    silent: !!muet,
    requireInteraction: true,
    priority: 2
  });
  await showAlertWindow(text);
});

/**
 * Queues a finished item for the side panel banner and updates the icon badge.
 * @param {string} text finished item
 */
async function showAlertWindow(text) {
  const { pendingAlerts = [] } = await chrome.storage.local.get('pendingAlerts');
  if (pendingAlerts.includes(text)) return;
  pendingAlerts.push(text);
  // l'heure de la fin de file : un compte de critiques d'avant elle ne la cache pas
  await chrome.storage.local.set({ pendingAlerts, fileAt: Date.now() });
  await badge();
}

/* ---------- le badge de l'icône ---------- */
/* Un seul badge pour tout ce qui veut l'icône, et un seul endroit qui le
   compose : chaque source qui l'écrivait elle-même effaçait celle d'à côté.
   Priorité : attaque entrante > version instable > rappel de mise à l'abri de
   la nuit en cours > alertes critiques > files terminées > rappel d'une nuit
   passée > mise à jour disponible. */
const BADGE_CLES = ['game', 'pendingAlerts', 'fileAt', 'critiques', 'versionInstable', 'fsRappelOn', 'majVer'];
/** Une flotte hostile qui vient frapper l'une de mes planètes, et pas encore arrivée. */
const estAttaque = (m, now) => m && m.hostile && !m.ret && [1, 2, 9].includes(+m.mission) && m.arrival * 1000 > now;
/** Vrai si `b` est une version plus récente que `a`, nombre par nombre. */
function versionPlusRecente(a, b) {
  const n = v => String(v || '').split('.').map(x => parseInt(x, 10) || 0), x = n(a), y = n(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((y[i] || 0) !== (x[i] || 0)) return (y[i] || 0) > (x[i] || 0);
  return false;
}
/**
 * Ce que le badge doit montrer, à partir de ce que le stockage porte.
 * Pur, pour pouvoir le vérifier sans navigateur.
 * @returns {{text:string, color:string, quoi:string}}
 */
function badgeEtat(d, now, version) {
  const game = d.game || {};
  if ((game.moves || []).some(m => estAttaque(m, now))) return { text: '!', color: '#e0102b', quoi: 'attaque' };
  if (d.versionInstable) return { text: 'v!', color: '#ff8c1a', quoi: 'instable' };
  const fs = { text: 'FS', color: '#3d7eff', quoi: 'rappel' };
  /* ENH-736 : une file finie attend, une flotte restée à quai la nuit se fait
     détruire. Au réveil le danger est passé : les alertes du jour reprennent
     la place, même si « Vu » n'a pas été cliqué. */
  if (d.fsRappelOn && now < (+d.fsRappelOn.jusqua || 0)) return fs;
  /* Les critiques viennent du panneau, qui les compte à chaque rendu ; les
     files finies viennent des alarmes, qui sonnent panneau fermé. Un compte de
     critiques plus vieux que la dernière fin de file ne la cache donc pas : il
     daterait d'un panneau qui n'a pas vu la file se vider. */
  const fin = (d.pendingAlerts || []).length, c = d.critiques;
  const vieux = !!(c && d.fileAt && c.at < d.fileAt);
  const crit = c && !(vieux && fin) ? +c.n : 0;
  if (crit > 0) return { text: String(Math.min(crit, 99)), color: '#ff4d6d', quoi: 'critiques' };
  if (fin > 0) return { text: String(Math.min(fin, 99)), color: '#ff4d6d', quoi: 'terminé' };
  if (d.fsRappelOn && now - (+d.fsRappelOn.at || 0) < 24 * 3600e3) return fs;
  if (d.majVer && versionPlusRecente(version, d.majVer)) return { text: '↑', color: '#2e9e5b', quoi: 'maj' };
  return { text: '', color: '#ff4d6d', quoi: '' };
}
async function badge() {
  const d = await chrome.storage.local.get(BADGE_CLES);
  const e = badgeEtat(d, Date.now(), chrome.runtime.getManifest().version);
  chrome.action.setBadgeBackgroundColor({ color: e.color });
  chrome.action.setBadgeText({ text: e.text });
}

/* ---------- le rappel de mise à l'abri ---------- */
/* Le panneau pose l'alarme et recopie ici ce dont elle a besoin
   (`fsRappelCfg` : les jours actifs, la durée de la nuit) : le service worker ne lit pas les
   réglages du panneau. Pas de notification système : un badge, qui reste
   jusqu'à ce que le joueur ouvre le plan — le panneau efface `fsRappelOn`. */
chrome.alarms.create('badge', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name === 'badge') { badge().catch(() => {}); return; }
  if (alarm.name !== 'fsRappel') return;
  const { fsRappelCfg } = await chrome.storage.local.get('fsRappelCfg');
  const jours = fsRappelCfg && Array.isArray(fsRappelCfg.jours) ? fsRappelCfg.jours : [0, 1, 2, 3, 4, 5, 6];
  if (!jours.includes(new Date().getDay())) return;
  /* Chrome rouvert au matin rattrape l'alarme de la veille : la fin de la nuit
     se compte depuis l'heure prévue, pas depuis la sonnerie. */
  const duree = +(fsRappelCfg && fsRappelCfg.nuitMs) || 0;
  await chrome.storage.local.set({ fsRappelOn: { at: Date.now(), ...(duree && { jusqua: (alarm.scheduledTime || Date.now()) + duree }) } });
});
badge().catch(() => {});
