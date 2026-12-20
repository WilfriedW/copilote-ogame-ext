/* ENH-644, lot Flotte : une page Flotte qui vient d'être lue fait foi. Une
   carte qui demande plus de vaisseaux que la page n'en montre est recomposée
   (petits transporteurs à la place des grands absents) ou attend avec ce que
   la page a dit ; chaque écart entre le sol estimé et le sol lu va au journal.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert, lu }) => {
  const MIDI = new Date(2026, 11, 20, 14, 0, 0).getTime(), MIN = 60e3, H = 3600e3;
  const W = ['S', 'confronte', 'confronteCarte', 'lectureFlotte', 'trieAuSol', 'noteEcartFlotte', 'shipStats', 'applyGame', 'attenteAuSol', 'vaisseauxRecomposes', 'VIEWS', 'REFRESH'];
  const charge = (o = {}) => {
    const s = fixtureState();
    s.host = 's284-fr.ogame.gameforge.com';
    const p = s.planets[0];
    p.ships = o.ships || { sc: 1494 }; p.shipsAt = MIDI - (o.age == null ? 2 * MIN : o.age); p.shipsPage = 'fleetdispatch';
    if (o.moves) s.moves = o.moves;
    s.planets.forEach(q => { q.stock.at = MIDI; });
    return loadApp(s, MIDI, W);
  };
  const carte = o => Object.assign({ id: 'palier', p: 0, mission: 3, dest: '1:142:6', ships: { lc: 14 }, res: [300000, 0, 0], what: 'Livrer le palier' }, o);

  t('ENH-644 : 14 GT demandés, 0 au sol et 1 494 PT : la carte part en petits transporteurs', () => {
    const g = charge();
    const v = g.confronteCarte(carte(), MIDI);
    assert.equal(v.verdict, 'recomposee');
    const n = Math.ceil(14 * g.shipStats('lc').cargoEff / g.shipStats('sc').cargoEff);
    assert.deepEqual(v.ships, { sc: n }, 'la même soute en PT, plus aucun GT');
    assert.match(v.raison, /La page Flotte lue à \d\d:\d\d montre 0 grand transporteur, la carte en demandait 14/);
    const tri = g.trieAuSol([carte()], [], MIDI);
    assert.equal(tri.refusees.length, 0);
    assert.deepEqual(tri.missions[0].ships, { sc: n });
    assert.match(tri.missions[0].why, /Recomposée/);
  });

  t('ENH-644 : la page dit « aucun vaisseau » : la carte quitte À faire avec la raison du jeu (ISS-581)', () => {
    const g = charge({ ships: {} });
    const v = g.confronteCarte(carte({ mission: 15, ships: { lc: 40, pf: 1 } }), MIDI);
    assert.equal(v.verdict, 'refusee');
    assert.match(v.raison, /^Il n'y a aucun vaisseau sur cette planète \(la page Flotte lue à/);
    const tri = g.trieAuSol([], [carte({ kind: 'transfer' })], MIDI);
    assert.equal(tri.acts.length, 0, 'l\'acte sort de la session');
    assert.equal(tri.refusees.length, 1);
  });

  t('ENH-644 : une carte refusée dit quand ce qui manque revient', () => {
    const retour = { camp: 'own', hostile: false, ret: true, mission: 3, origin: '1:142:8', dest: '1:142:6', arrival: (MIDI + H) / 1000, ships: { lc: 20 } };
    const g = charge({ ships: { bs: 3 }, moves: [retour] });
    const v = g.confronteCarte(carte(), MIDI);
    assert.equal(v.verdict, 'refusee', 'pas de PT pour remplacer');
    assert.equal(v.libreA, MIDI + H, 'au retour des 20 GT');
  });

  t('ENH-644 : une carte possible ne bouge pas', () => {
    const g = charge({ ships: { lc: 30, sc: 10 } });
    const c = carte();
    assert.equal(g.confronteCarte(c, MIDI).verdict, 'possible');
    const tri = g.trieAuSol([c], [], MIDI);
    assert.equal(tri.missions[0], c, 'la même carte, pas une copie');
  });

  t('ENH-644 : une lecture vieillie, ou suivie d\'un vol posé, ne fait plus foi', () => {
    assert.equal(charge({ age: 20 * MIN }).lectureFlotte(charge({ age: 20 * MIN }).S.planets[0], false, MIDI), null, 'au-delà de fraicheMin');
    const pose = { camp: 'own', hostile: false, ret: true, mission: 3, origin: '1:142:8', dest: '1:142:6', arrival: (MIDI - MIN) / 1000, ships: { lc: 14 } };
    const g = charge({ moves: [pose] });
    assert.equal(g.lectureFlotte(g.S.planets[0], false, MIDI), null, 'un retour posé depuis la lecture');
    assert.equal(g.confronteCarte(carte(), MIDI).verdict, 'possible');
    const frais = charge();
    assert.ok(frais.lectureFlotte(frais.S.planets[0], false, MIDI), 'fraîche et sans vol : elle fait foi');
  });

  t('ENH-644 : une carte sans vaisseaux ou une info n\'est pas confrontée', () => {
    const g = charge({ ships: {} });
    assert.equal(g.confronteCarte(carte({ ships: {} }), MIDI).verdict, 'possible');
    assert.equal(g.confronteCarte(carte({ info: true }), MIDI).verdict, 'possible');
    assert.equal(g.confronteCarte(carte({ mission: 0 }), MIDI).verdict, 'possible');
  });

  t('ENH-644 : le relevé note l\'écart entre le sol estimé et le sol lu', () => {
    const g = charge({ ships: { lc: 14, sc: 10 }, age: H });
    const p = g.S.planets[0];
    g.noteEcartFlotte(p, { sc: 1494 }, MIDI, 'fleetdispatch');
    assert.equal(g.S.ecarts.length, 1);
    assert.deepEqual(g.S.ecarts[0], { at: MIDI, page: 'fleetdispatch', pid: p.id, objet: 'vaisseaux', estime: { sc: 10, lc: 14 }, lu: { sc: 1494, lc: 0 } });
    g.noteEcartFlotte(p, { lc: 14, sc: 10 }, MIDI + MIN, 'fleetdispatch');
    assert.equal(g.S.ecarts.length, 1, 'pas d\'écart, pas de ligne');
    for (let i = 0; i < 120; i++) g.noteEcartFlotte(p, { sc: i }, MIDI + i, 'fleetdispatch');
    assert.equal(g.S.ecarts.length, 100, 'borné par ecartsMax');
  });

  t('ENH-644 : le relevé du jeu passe par le journal avant d\'écraser le compte', () => {
    const g = charge({ ships: { lc: 14 }, age: H });
    const p = g.S.planets[0];
    g.applyGame({ meta: { host: 's284-fr.ogame.gameforge.com' }, timers: [], moves: [], planets: { '101': { name: p.name, coords: p.coords, b: {}, ships: { sc: 1494 }, shipsAt: MIDI, shipsPage: 'fleetdispatch' } } });
    const q = g.S.planets.find(x => x.coords === p.coords);
    assert.deepEqual(q.ships, { sc: 1494 }, 'préalable : le relevé a pris');
    assert.equal(q.shipsPage, 'fleetdispatch');
    assert.equal((g.S.ecarts || []).length, 1, JSON.stringify(g.S.ecarts));
    assert.deepEqual(g.S.ecarts[0].estime, { lc: 14, sc: 0 });
  });

  t('ENH-644 : la page Flotte ouverte par une carte dit ce qui manque au sol, sans toucher au jeu', () => {
    const { runPage } = require('./page');
    const lien = '?page=ingame&component=fleetdispatch&cp=101&galaxy=1&system=142&position=6&type=1&mission=3&am203=14&am202=5';
    const page = runPage({ search: lien, solFlotte: true, tiles: [202, 203], niveaux: { 202: { nombre: 1494 }, 203: { nombre: 0 } } });
    const g = page.geste();
    assert.equal(g.n, 1, 'un encart');
    assert.ok(g.premier, 'en tête de la page');
    assert.match(g.txt, /grand transporteur : 0 au sol, 14 demandés/);
    assert.ok(!/petit transporteur/.test(g.txt), 'les PT demandés sont là : rien à dire');
    const vide = runPage({ search: lien, solFlotte: true, avertissementFlotte: true });
    assert.match(vide.geste().txt, /^Il n'y a aucun vaisseau sur cette planète\./);
    const assez = runPage({ search: lien, solFlotte: true, tiles: [202, 203], niveaux: { 202: { nombre: 10 }, 203: { nombre: 30 } } });
    assert.equal(assez.geste().n, 0, 'tout est au sol : pas d\'encart');
    const chargement = runPage({ search: lien, solFlotte: true });
    assert.equal(chargement.geste().n, 0, 'page à moitié chargée : elle ne dit rien');
    const sansCarte = runPage({ search: '?page=ingame&component=fleetdispatch', solFlotte: true, tiles: [203], niveaux: { 203: { nombre: 0 } } });
    assert.equal(sansCarte.geste().n, 0, 'ouverte sans carte : rien à confronter');
    assert.deepEqual(page.envois().find(m => m.type === 'snapshot').data.ships, { 202: 1494, 203: 0 }, 'le relevé lit toujours le sol');
  });

  t('ENH-644 : Maintenant range la carte refusée en attente et redit les vaisseaux recomposés', () => {
    const g = charge({ ships: {} });
    const tri = g.trieAuSol([carte({ whatHtml: '<div class="route"><span class="vx">14 GT</span></div>' })], [], MIDI);
    const l = g.attenteAuSol(tri.refusees[0]);
    assert.equal(l.p, 0);
    assert.match(lu(l.html), /<li class="wait">/);
    assert.match(lu(l.html), /Page Flotte<\/span> Livrer le palier/);
    assert.match(lu(l.html), /à la prochaine lecture/);
    assert.match(lu(l.html), /aucun vaisseau sur cette planète/);
    const pt = charge();
    const r = pt.trieAuSol([carte({ whatHtml: '<div class="route"><span class="vx">14 GT</span></div>' })], [], MIDI).missions[0];
    assert.match(pt.vaisseauxRecomposes(r).whatHtml, /<span class="vx">\d+ PT<\/span>/);
    assert.equal(pt.vaisseauxRecomposes(carte()).ships.lc, 14, 'une carte non recomposée reste telle quelle');
  });

  t('ENH-644 : Aujourd\'hui se dessine avec une page Flotte fraîche', () => {
    const g = charge({ ships: { lc: 40, sc: 5 } });
    g.VIEWS.today(); g.REFRESH.today();
    assert.ok((g.html().tdNow || '').length > 0, 'Maintenant est dessiné');
  });

  t('ENH-644 : Réglages › Données montre le journal des écarts et le bouton pour le copier', () => {
    const vide = charge();
    assert.match(lu(vide.VIEWS.settings()), /Aucun écart noté/);
    const g = charge();
    g.S.ecarts = [{ at: MIDI, page: 'fleetdispatch', pid: 'mere', objet: 'vaisseaux', estime: { lc: 14 }, lu: { lc: 0 } }];
    const h = lu(g.VIEWS.settings());
    assert.match(h, /Journal des écarts/);
    assert.match(h, /Planète mère · page fleetdispatch · GT 14 → 0/);
    assert.match(h, /id="ecartsCopie"/);
  });

  t('ISS-652 : un convoi préparé puis parti n\'est pas un écart, le reste de la baisse l\'est', () => {
    const g = charge({ ships: { lc: 1126 }, age: MIN });
    const p = g.S.planets[0];
    g.S.envois = [{ de: p.coords, dest: '1:142:6', mission: 3, ships: { lc: 326 }, avant: { lc: 1126 }, charge: [1, 0, 0], at: MIDI - 30e3, parti: 0 }];
    g.noteEcartFlotte(p, { lc: 800 }, MIDI, 'fleetdispatch');
    assert.equal((g.S.ecarts || []).length, 0, 'le départ du convoi : ' + JSON.stringify(g.S.ecarts));
    g.noteEcartFlotte(p, { lc: 700 }, MIDI + 1, 'fleetdispatch');
    assert.deepEqual(g.S.ecarts[0].estime, { lc: 800 }, '100 GT de plus que le convoi : noté');
    assert.deepEqual(g.S.ecarts[0].lu, { lc: 700 });
    const autre = charge({ ships: { lc: 1126 }, age: MIN });
    autre.S.envois = [{ de: '1:142:6', dest: '1:142:8', mission: 3, ships: { lc: 326 }, avant: {}, charge: [1, 0, 0], at: MIDI - 30e3, parti: 0 }];
    autre.noteEcartFlotte(autre.S.planets[0], { lc: 800 }, MIDI, 'fleetdispatch');
    assert.equal(autre.S.ecarts.length, 1, 'un envoi d\'une autre planète ne couvre rien');
  });

  t('ISS-652 : une baisse lue sur la page Ferrailleur est une vente, une hausse reste un écart', () => {
    const g = charge({ ships: { bs: 92, pf: 62, lc: 10 }, age: MIN });
    const p = g.S.planets[0];
    g.noteEcartFlotte(p, { pf: 2, lc: 10 }, MIDI, 'trader');
    assert.equal((g.S.ecarts || []).length, 0, 'la vente de 92 VB et 60 éclaireurs : ' + JSON.stringify(g.S.ecarts));
    g.noteEcartFlotte(p, { bs: 92, pf: 62, lc: 40 }, MIDI + 1, 'trader');
    assert.deepEqual(g.S.ecarts[0].estime, { lc: 10 }, 'des GT de plus que prévu : noté');
    const flotte = charge({ ships: { bs: 92 }, age: MIN });
    flotte.noteEcartFlotte(flotte.S.planets[0], { bs: 0 }, MIDI, 'fleetdispatch');
    assert.equal(flotte.S.ecarts.length, 1, 'ailleurs que chez le ferrailleur, la baisse reste notée');
  });
};
