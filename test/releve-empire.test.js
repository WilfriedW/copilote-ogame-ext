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
    'releveEnCours', 'RELEVE_NUIT', 'releveARelire', 'releveGrille', 'boutonMaj'];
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

  /* ENH-707 (Wilfried, 2026-12-23) : « même si ça prend 30 ou 40 secondes à
     relire, je veux que ce soit le maximum à jour possible ». Remplace les
     deux sauts d'ENH-430 (production inchangée, formes de vie de moins de 24 h). */
  const TOUT_FRAIS = s => {
    s.lfMenu = true;
    s.lus = {};
    s.prod = {};
    s.planets.forEach(p => {
      p.lf = { 11101: { lvl: 3, state: 'ok', next: 4, cost: [100, 50, 0], secs: 600 } };
      s.prod[p.gid] = { at: SOIR };
      for (const c of ['resourcesettings', 'lfbuildings', 'lfresearch']) s.lus[p.gid + '|' + c] = SOIR;
    });
  };

  t('ENH-707 : production et formes de vie se relisent partout, même lues à l\'instant', () => {
    const g = charge(TOUT_FRAIS);
    const e = arrets(g.releveEtapes().filter(x => !x.global));
    for (const page of ['overview', 'resourcesettings', 'lfbuildings', 'lfresearch'])
      for (const gid of ['101', '102']) assert.ok(e.includes(`${page}:${gid}`), `${page}:${gid}`);
    assert.equal(e.length, 8, 'et rien que cela : Empire donne le reste');
  });

  t('ENH-707 : la grille d\'un relevé complet n\'a aucun tiret', () => {
    const g = charge(TOUT_FRAIS);
    const r = g.releveGrille(g.releveEtapes(), [], 0);
    assert.ok(r.lignes.every(l => l.cases.every(c => c.etat !== 'so')));
  });

  ta('ENH-707 : page Empire muette, les formes de vie sont relues quand même, et on l\'a attendue 9 s', async () => {
    const h = horloge();
    const g = charge(TOUT_FRAIS, h);
    const fin = g.faitLeReleve();
    assert.equal(h.liste.filter(x => x.on).pop().ms, 9000, 'la page la plus lente a plus de temps');
    for (let i = 0; i < 80 && h.expire(); i++) await attend();
    await auBout(fin);
    const vues = g.scans().map(m => m.url);
    for (const page of ['supplies', 'lfbuildings', 'lfresearch', 'resourcesettings'])
      for (const gid of ['101', '102']) assert.ok(vues.some(u => u.includes(`component=${page}&cp=${gid}`)), `${page}:${gid}`);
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
    // le paramétrage lu garde sa date
    const game = { planets: { 5: { b: { metal: 3 }, sats: 2 } }, tech: { plasma: 1 } };
    prodLu(game, { planetId: '5', prodPanel: 'Total par heure', at: 77 });
    assert.equal(game.prod[5].at, 77);
  });

  t('ENH-430 : le panneau garde la date du paramétrage lu', () => {
    const g = charge();
    lu(g, { prod: { 101: { text: 'Total par heure:\t1\t1\t1\t0/0', at: SOIR } } });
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

  t('ISS-477 : un manque sur une page globale seule (vols, lunes) se relit au clic, avec tout le reste', () => {
    /* Wilfried, 2026-12-10 : après un relevé, le bouton restait rouge et le
       clic ne faisait rien. Le bilan ne gardait qu'une page globale ; sans
       page de planète, le relevé ciblé se croyait vide. */
    for (const page of ['movement', 'empirelunes', 'empire']) {
      const g = charge(s => {
        s.planets[1].lune = { gid: '201', nom: 'Lune', b: {}, bLu: 0 };
        s.releveBilan = { at: SOIR - 60e3, manque: [{ gid: '101', page, global: true }] };
      });
      assert.equal(g.releveARelire().sort, true, page + ' : le bouton sort');
      g.boutonMaj();
      assert.match(g.scans()[0].url, /component=empire/, page + ' : le clic lance le relevé');
      const pages = g.releveEtapes().map(x => x.page);
      assert.ok(pages.includes(page) && pages.includes('resourcesettings'), page + ' : et il relit tout (ENH-707)');
    }
  });
};
