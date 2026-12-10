/* ENH-430 : le relevé « Empire d'abord » (étape 2 du relevé fiable validé par
   Wilfried le 2026-12-09). La page Empire du jeu donne en une page stock,
   niveaux, flotte, défense, formes de vie et recherches de tout l'empire ; la
   Vue d'ensemble de chaque planète donne ses files et leurs heures de fin
   (pages enregistrées par Wilfried). Le reste ne se lit que s'il a changé.
   Si la page Empire ne rend rien, l'ancien parcours prend la suite.
   Lancé par test/run.js. */
const fs = require('fs');
const path = require('path');

module.exports = ({ t, ta, assert, loadApp, fixtureState, SOIR, runPage }) => {
  const W = ['S', 'header', 'render', 'releveEtapes', 'releveManques', 'applyGame', 'faitLeReleve',
    'releveEnCours', 'RELEVE_NUIT', 'releveARelire', 'releveDemande'];
  const MIN = 60e3;
  const horloge = () => {
    const liste = [];
    return { liste,
      set: (fn, ms) => { liste.push({ fn, ms, on: true }); return liste.length; },
      clear: id => { if (liste[id - 1]) liste[id - 1].on = false; },
      expire() { const m = liste.filter(x => x.on && x.ms >= 4000 && x.ms <= 9000).pop(); if (m) { m.on = false; m.fn(); } return !!m; } };
  };
  const charge = (mod, h) => {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach((p, i) => { p.stock.at = SOIR; p.gid = String(101 + i); p.def = 0; });
    if (mod) mod(s);
    if (h) s.__minuteries = h;
    const g = loadApp(s, SOIR, W, null, true);
    g.scans = () => g.sent().filter(m => m.type === 'scan');
    return g;
  };
  const attend = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };
  const auBout = async fin => {
    const r = await Promise.race([fin.then(() => 'fini'), attend().then(() => 'bloqué')]);
    assert.equal(r, 'fini', 'le relevé est allé au bout');
  };
  const lu = (g, extra) => g.applyGame(Object.assign({ planets: {}, timers: [], moves: [] }, extra));
  const arrets = e => e.map(x => `${x.page}:${x.gid}`);
  const SECOURS = ['supplies', 'shipyard', 'defenses', 'facilities', 'research'];
  const ids = () => new Function(fs.readFileSync(path.join(__dirname, '..', 'ids.js'), 'utf8') + '\nreturn { prodSig };')();

  t('ENH-430 : le relevé part de la page Empire, puis la Vue d\'ensemble de chaque planète, et finit sur les vols', () => {
    const g = charge();
    const e = g.releveEtapes();
    assert.equal(e[0].page, 'empire');
    assert.equal(e[0].global, true, 'une page pour tout l\'empire');
    assert.match(e[0].url, /page=standalone&component=empire&cp=101$/);
    assert.deepEqual(arrets(e.slice(1, 3)), ['overview:101', 'overview:102']);
    assert.match(e[1].url, /component=overview&cp=101$/);
    assert.equal(e[e.length - 1].page, 'movement');
    for (const page of SECOURS) assert.equal(e.filter(x => x.page === page).length, 0, page + ' : la page Empire le donne');
  });

  t('ENH-430 : l\'arrêt Empire porte l\'ancien parcours en secours', () => {
    const g = charge();
    assert.deepEqual(g.releveEtapes()[0].secours, SECOURS);
  });

  t('ENH-430 : le paramétrage de production ne se relit que si une mine, l\'énergie ou la recherche ont changé', () => {
    const { prodSig } = ids();
    const g = charge();
    const prod = () => g.releveEtapes().filter(x => x.page === 'resourcesettings').map(x => x.gid);
    assert.deepEqual(prod(), ['101', '102'], 'jamais lu : relu');
    g.S.prod = { 101: { at: SOIR - 600 * MIN, sig: prodSig(g.S.planets[0], g.S.tech) },
      102: { at: SOIR - 600 * MIN, sig: prodSig(g.S.planets[1], g.S.tech) } };
    assert.deepEqual(prod(), [], 'rien n\'a changé depuis sa lecture');
    g.S.planets[1].b.metal++;
    assert.deepEqual(prod(), ['102'], 'une mine a monté');
    g.S.tech.plasma = (g.S.tech.plasma || 0) + 1;
    assert.deepEqual(prod(), ['101', '102'], 'la recherche plasma vaut pour toutes');
    g.S.prod[101] = { at: SOIR };
    assert.ok(prod().includes('101'), 'lu sans signature (avant ENH-430) : relu une fois');
  });

  t('ENH-430 : la signature de production suit mines, centrales, satellites, foreuses, plasma et énergie', () => {
    const { prodSig } = ids();
    const p = { b: { metal: 30, crystal: 25, deut: 20, solar: 20, fusion: 5, robot: 10 }, sats: 40, crawlers: 100 };
    const t0 = { plasma: 10, energy: 12, astro: 9 };
    const s = prodSig(p, t0);
    assert.notEqual(prodSig({ ...p, sats: 41 }, t0), s);
    assert.notEqual(prodSig({ ...p, crawlers: 99 }, t0), s);
    assert.notEqual(prodSig({ ...p, b: { ...p.b, fusion: 6 } }, t0), s);
    assert.notEqual(prodSig(p, { ...t0, energy: 13 }), s);
    assert.equal(prodSig({ ...p, b: { ...p.b, robot: 11 } }, t0), s, 'les robots ne changent pas la production');
    assert.equal(prodSig(p, { ...t0, astro: 10 }), s);
    assert.equal(prodSig(null, null), prodSig({}, {}), 'rien de connu ne lève pas');
  });

  t('ENH-430 : une page de forme de vie lue depuis le plafond, toutes cases chiffrées, n\'est pas relue', () => {
    const chiffree = { lvl: 3, state: 'ok', next: 4, cost: [100, 50, 0], secs: 600 };
    const g = charge(s => { s.lfMenu = true; s.planets.forEach(p => { p.lf = { 11101: chiffree, 11201: chiffree }; }); });
    const lf = () => arrets(g.releveEtapes().filter(x => x.page.startsWith('lf')));
    assert.equal(lf().length, 4, 'jamais lues sur ce poste : relues');
    g.S.lus = { '101|lfbuildings': SOIR - 60 * MIN, '101|lfresearch': SOIR - 60 * MIN,
      '102|lfbuildings': SOIR - 60 * MIN, '102|lfresearch': SOIR - 30 * 3600e3 };
    assert.deepEqual(lf(), ['lfresearch:102'], 'seule la page plus vieille que le plafond (24 h)');
    g.S.planets[0].lf[11102] = { lvl: 1, state: 'ok' };
    assert.deepEqual(lf(), ['lfbuildings:101', 'lfresearch:102'], 'une case sans prix rouvre sa page');
  });

  t('ENH-430 : le relevé du coucher passe par Empire, les files et les vols', () => {
    const g = charge();
    const nuit = g.releveEtapes(g.RELEVE_NUIT);
    assert.deepEqual([...new Set(nuit.map(e => e.page))], ['empire', 'overview', 'movement']);
    assert.deepEqual(nuit[0].secours, ['supplies', 'shipyard'], 'en secours : le sol et la soute');
  });

  t('ENH-430 : une liste de pages sans Empire se prend à la lettre', () => {
    const g = charge();
    assert.deepEqual(arrets(g.releveEtapes(['supplies'])), ['supplies:101', 'supplies:102']);
  });

  ta('ENH-430 : la page Empire lue, le relevé passe aux files sans l\'ancien parcours', async () => {
    const h = horloge();
    const g = charge(null, h);
    const fin = g.faitLeReleve();
    assert.match(g.scans()[0].url, /component=empire/);
    lu(g, { cur: '101', page: 'empire', lus: { '101|empire': SOIR } }); await attend();
    assert.match(g.scans()[1].url, /component=overview&cp=101/);
    // la suite ne répond pas : peu importe ici, seul compte l'ordre
    for (let i = 0; i < 40 && h.expire(); i++) await attend();
    await auBout(fin);
    assert.equal(g.scans().filter(m => /component=supplies/.test(m.url)).length, 0, 'pas de secours');
  });

  ta('ENH-430 : une page Empire chargée sans données ne compte pas, et l\'ancien parcours prend la suite', async () => {
    const h = horloge();
    const g = charge(null, h);
    const fin = g.faitLeReleve();
    // la page s'est chargée (planète et page vues), mais le service worker n'a rien noté
    lu(g, { cur: '101', page: 'empire', lus: {} }); await attend();
    assert.equal(g.scans().length, 1, 'l\'arrêt attend encore');
    h.expire(); await attend();
    assert.match(g.scans()[1].url, /component=supplies&cp=101/, 'le secours suit aussitôt');
    /* Chaque page de secours répond : la planète et la page que nomme son
       adresse sont notées lues, comme le ferait le service worker. */
    const lus = {};
    for (let i = 0; i < 40; i++) {
      const u = new URL(g.scans().slice(-1)[0].url), cle = u.searchParams.get('cp') + '|' + u.searchParams.get('component');
      const n = g.scans().length;
      lus[cle] = SOIR; lu(g, { lus: { ...lus } }); await attend();
      if (g.scans().length === n) break;
    }
    const pages = new Set(Object.keys(lus).map(k => k.split('|')[1]));
    for (const page of SECOURS) assert.ok(pages.has(page), page + ' relu en secours');
    await auBout(fin);
    assert.deepEqual(g.S.releveBilan.manque, [], 'le secours a tout relu : rien ne manque');
  });

  t('ENH-430 : le service worker ne note la page Empire lue que si elle a rendu ses planètes', () => {
    const noop = () => {};
    const ev = { addListener: noop };
    const chrome = { runtime: { onMessage: ev, onInstalled: ev, onStartup: ev, getManifest: () => ({ version: '0' }) },
      storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} }, session: { get: async () => ({}) }, onChanged: ev },
      alarms: { create: noop, clear: noop, onAlarm: ev }, action: { setBadgeText: noop, setBadgeBackgroundColor: noop, onClicked: ev },
      notifications: { create: noop, clear: noop, getAll: noop, onClicked: ev, onButtonClicked: ev },
      tabs: { onUpdated: ev, onActivated: ev, onRemoved: ev, query: noop, update: noop, create: noop },
      sidePanel: { setOptions: noop, setPanelBehavior: () => ({ catch: noop }) }, scripting: { executeScript: noop }, windows: { update: noop } };
    const src = fs.readFileSync(path.join(__dirname, '..', 'ids.js'), 'utf8') + '\n'
      + fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8') + '\nreturn { pageLue, prodLu };';
    const { pageLue, prodLu } = new Function('chrome', 'importScripts', 'fetch', src)(chrome, noop, async () => ({ ok: false }));
    assert.equal(pageLue({ planetId: '1', page: 'supplies' }), true);
    assert.equal(pageLue({ planetId: '1', page: 'empire', empire: null }), false, 'page vide : pas lue');
    assert.equal(pageLue({ planetId: '1', page: 'empire', empire: { planets: [{ id: '9', type: 3 }] } }), false, 'des lunes seules ne sont pas les planètes');
    assert.equal(pageLue({ planetId: '1', page: 'empire', empire: { planets: [{ id: '9', type: 1 }] } }), true);
    assert.equal(pageLue({ page: 'supplies' }), false);
    // le paramétrage lu garde la signature des niveaux qu'il reflète
    const game = { planets: { 5: { b: { metal: 3 }, sats: 2 } }, tech: { plasma: 1 } };
    prodLu(game, { planetId: '5', prodPanel: 'Total par heure', at: 77 });
    assert.equal(game.prod[5].at, 77);
    assert.equal(game.prod[5].sig, ids().prodSig(game.planets[5], game.tech));
  });

  t('ENH-430 : le panneau garde la signature du paramétrage lu', () => {
    const g = charge();
    lu(g, { prod: { 101: { text: 'Total par heure:\t1\t1\t1\t0/0', at: SOIR, sig: '1-2-3' } } });
    assert.equal(g.S.prod[101].sig, '1-2-3');
    assert.equal(g.S.prod[101].at, SOIR);
  });

  t('ENH-430 : la page Empire se nomme « empire » dans son relevé', () => {
    // le jeu l'ouvre par page=standalone&component=empire : deux noms, dont un cadre
    const r = runPage({ search: '?page=standalone&component=empire' });
    assert.equal(r.envois().find(m => m.type === 'snapshot').data.page, 'empire');
  });

  t('ENH-430 : la Vue d\'ensemble nomme son chantier par son bouton d\'annulation', () => {
    const { ogTechAnnulee } = new Function(fs.readFileSync(path.join(__dirname, '..', 'ids.js'), 'utf8') + '\nreturn { ogTechAnnulee };')();
    // onclick relevés sur la Vue d'ensemble enregistrée par Wilfried (2026-12-09)
    assert.equal(ogTechAnnulee('cancelbuilding(4, 3467479, "Interrompre la construction de Centrale électrique solaire niveau 31 ?"); return false;'), '4');
    assert.equal(ogTechAnnulee('cancelresearch(124, 3449558, "Recherche : voulez-vous vraiment annuler ?"); return false;'), '124');
    assert.equal(ogTechAnnulee('doUpgrade(14, 1, 1)'), null);
    assert.equal(ogTechAnnulee(null), null);
    const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
    assert.match(src, /querySelector\('\[onclick\*="cancel"\]'\)/, 'content.js s\'en sert pour les minuteurs');
  });

  t('ISS-477 : un manque sur une page globale seule (vols, lunes) se relit au clic', () => {
    /* Wilfried, 2026-12-10 : après un relevé, le bouton restait rouge et le
       clic ne faisait rien. Le bilan ne gardait qu'une page globale ; sans
       page de planète, le relevé ciblé se croyait vide. */
    for (const page of ['movement', 'empirelunes', 'empire']) {
      const g = charge(s => {
        s.planets[1].lune = { gid: '201', nom: 'Lune', b: {}, bLu: 0 };
        s.releveBilan = { at: SOIR - 60e3, manque: [{ gid: '101', page, global: true }] };
      });
      assert.equal(g.releveARelire().sort, true, page + ' : le bouton sort');
      const e = g.releveEtapes(g.releveDemande());
      assert.deepEqual(e.map(x => x.page), [page], page + ' : le clic relit cette page');
    }
  });
};
