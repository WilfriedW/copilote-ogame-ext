/* ENH-394 : la carte Découverte mène au système le plus proche encore à
   explorer. Relevé sur s284-fr le 2026-12-07 (système 1:92) : positions 1 à 4
   explorables, 5 à 10 dans « 17h 37m 43s », 11 à 15 dans « 1j 18h 36m 40s ».
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');
const { runPage } = require('./page');

module.exports = ({ t, assert }) => {
  const SOIR = new Date(2026, 10, 8, 22, 30, 0).getTime();
  const W = ['S', 'noDecouvertesSain', 'dailyMissions', 'missionDone', 'missionGo', 'decouverteDuJeu', 'decouverteSystemes', 'decouvertesRecoit', 'fondReleve', 'exploreSystems'];
  /** L'application, fixture à 1:142:8 et 1:142:6, emplacements libres. */
  const charge = mod => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.host = 's1-fr.ogame.gameforge.com';
    s.slots = { expo: [0, 2], fleet: [2, 7], at: SOIR }; s.syncAt = SOIR;
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  };
  const carte = g => g.dailyMissions().find(m => m.id === 'discovery');
  /** Un système relu sans aucune position libre, dont la plus proche revient dans `h` heures. */
  const plein = (h = 40) => ({ at: SOIR - 60e3, libres: [], retours: Object.fromEntries(Array.from({ length: 15 }, (_, i) => [i + 1, SOIR + h * 3600e3])) });

  t('ENH-394 : l\'infobulle du jeu donne la fin d\'attente de chaque position', () => {
    const g = charge();
    const d = g.decouverteDuJeu([
      { pos: 1, libre: true }, { pos: 4, libre: true },
      { pos: 5, libre: false, attente: 'La recherche de formes de vie est à nouveau possible dans 17h 37m 43s' },
      { pos: 11, libre: false, attente: 'La recherche de formes de vie est à nouveau possible dans 1j 18h 36m 40s' },
      { pos: 16, libre: true }, { pos: 9, libre: false, attente: null }
    ], 1000);
    assert.deepEqual(d.libres, [1, 4], 'les positions explorables ; la 16 ne s\'explore pas');
    assert.equal(d.retours[5], 1000 + (17 * 3600 + 37 * 60 + 43) * 1000);
    assert.equal(d.retours[11], 1000 + (86400 + 18 * 3600 + 36 * 60 + 40) * 1000);
    assert.ok(!(9 in d.retours), 'sans lien ni attente : rien');
  });

  t('ENH-394 : la Galaxie ouverte relève l\'exploration du système affiché', () => {
    const pos = { 1: 'libre', 2: 'libre', 3: 'libre', 4: 'libre', 5: '17h 37m 43s', 11: '1j 18h 36m 40s' };
    const r = runPage({ search: '?page=ingame&component=galaxy', galaxie: { g: 1, s: 92, pos } });
    const snap = r.envois().find(m => m.type === 'snapshot').data;
    assert.ok(snap.decouverte, 'relevé : ' + JSON.stringify(snap.decouverte));
    assert.equal(snap.decouverte.sys, '1:92');
    assert.deepEqual(snap.decouverte.libres, [1, 2, 3, 4]);
    assert.deepEqual(Object.keys(snap.decouverte.retours).map(Number), [5, 11]);
    const autre = runPage({ search: '?page=ingame&component=research' }).envois().find(m => m.type === 'snapshot').data;
    assert.equal(autre.decouverte, null, 'hors Galaxie, rien');
  });

  t('ENH-394 : sans rien de lu, la carte mène au système de la planète', () => {
    const g = charge();
    const c = carte(g);
    assert.ok(c, 'la carte sort');
    assert.equal(c.what, 'Découverte : système 1:142');
    assert.ok(/galaxy=1&system=142/.test(g.missionGo(c)), 'le lien ouvre la Galaxie dessus : ' + g.missionGo(c));
    assert.ok(/Découverte/.test(c.how[0]) && /Jamais ouvert/.test(c.why), c.why);
  });

  t('ENH-394 : un système relu sans position libre est sauté, le voisin le plus proche vient', () => {
    const g = charge(s => { s.decouvertes = { '1:142': plein(), '1:141': plein() }; });
    assert.equal(carte(g).what, 'Découverte : système 1:143', 'à distance égale, le moins exploré');
  });

  t('ENH-394 : à distance égale, le système relu qui a le plus de positions libres', () => {
    const g = charge(s => {
      s.decouvertes = { '1:142': plein(),
        '1:141': { at: SOIR - 60e3, libres: [1, 2], retours: {} },
        '1:143': { at: SOIR - 60e3, libres: [1, 2, 3, 4], retours: {} } };
    });
    const c = carte(g);
    assert.equal(c.what, 'Découverte : système 1:143');
    assert.ok(/4 positions à explorer, lues dans la Galaxie/.test(c.why), c.why);
  });

  t('ENH-394 : une attente écoulée rend la position', () => {
    const g = charge(s => { s.decouvertes = { '1:142': plein(-1) }; });
    assert.equal(carte(g).what, 'Découverte : système 1:142');
  });

  t('ENH-394 : une découverte vue partir après la lecture prend sa position', () => {
    const g = charge(s => {
      s.decouvertes = { '1:142': { at: SOIR - 3600e3, libres: [3], retours: {} } };
      s.explored = { '1:142:3': SOIR - 60e3 };
    });
    assert.notEqual(carte(g).what, 'Découverte : système 1:142');
  });

  t('ISS-557 : une Galaxie relue sans lien ni attente ne bloque pas le système pour toujours', () => {
    /* La save de Wilfried (2026-12-11) : 13 systèmes autour de ses planètes
       relus sans aucune case de découverte, ni lien ni attente. Comptés comme
       pris pour de bon, ils ne revenaient qu'en rouvrant leur Galaxie, ce que
       seule la carte fait faire : plus de carte du tout. Le système 1:84,
       exploré le 4 et relu ainsi le 11, était pourtant explorable. */
    const vide = { at: SOIR - 3600e3, libres: [], retours: {} };
    const g = charge(s => { s.decouvertes = { '1:142': vide }; s.explored = { '1:142:1': SOIR - 8 * 864e5 }; });
    const c = carte(g);
    assert.equal(c && c.what, 'Découverte : système 1:142', 'relecture muette : on s\'en tient aux missions vues');
    assert.ok(/relue sans ses cases de découverte : jusqu'à 15 positions/.test(c.why), c.why);
    const h = charge(s => {
      s.decouvertes = { '1:142': vide };
      s.explored = Object.fromEntries(Array.from({ length: 15 }, (_, i) => ['1:142:' + (i + 1), SOIR - 2 * 864e5]));
    });
    assert.notEqual(carte(h).what, 'Découverte : système 1:142', 'ses découvertes d\'il y a deux jours le tiennent encore');
  });

  t('ISS-557 : le relevé d\'une Galaxie sans aucune case de découverte ne remplace rien', () => {
    const g = charge();
    assert.equal(g.decouverteDuJeu([{ pos: 1, libre: false, attente: null }, { pos: 2, libre: false, attente: '' }], 1000), null);
    assert.ok(g.decouverteDuJeu([{ pos: 1, libre: false, attente: null }, { pos: 2, libre: true }], 1000), 'une case lue suffit');
  });

  t('ENH-394 : tout le voisinage exploré, pas de carte', () => {
    const g = charge(s => {
      s.decouvertes = {};
      for (let k = 136; k <= 148; k++) s.decouvertes['1:' + k] = plein();
    });
    assert.ok(!carte(g), 'rien à explorer');
    assert.deepEqual(g.exploreSystems(), [], 'Outils › Pillage non plus');
  });

  t('ENH-394 : la carte dit combien d\'emplacements garder pour les expéditions', () => {
    const g = charge();
    assert.ok(/Garde 2 emplacements pour tes expéditions/.test(carte(g).how.join(' ')), carte(g).how.join(' | '));
    const h = charge(s => { s.slots = { expo: [2, 2], fleet: [3, 7], at: SOIR }; });
    assert.ok(!/Garde/.test(carte(h).how.join(' ')), 'toutes parties : rien à garder');
  });

  t('ENH-394 : le relevé de la Galaxie entre dans l\'état, le plus récent l\'emporte', () => {
    const g = charge();
    g.decouvertesRecoit({ '1:150': { at: 2, libres: [1], retours: {} } });
    g.decouvertesRecoit({ '1:150': { at: 1, libres: [1, 2], retours: {} }, 'x': { at: 3, libres: [] } });
    assert.deepEqual(g.S.decouvertes['1:150'].libres, [1], 'une lecture plus ancienne ne remplace pas');
    assert.ok(!('x' in g.S.decouvertes), 'clé invalide ignorée');
  });

  t('ENH-394 : le worker range le relevé par système et n\'en garde que 300', () => {
    /* `fondDecouverte`, découpée dans la source du worker : elle ne touche à aucune API de Chrome. */
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'background.js'), 'utf8');
    const fond = new Function('return ' + /function fondDecouverte[\s\S]*?\n}/.exec(src)[0])();
    const game = {};
    fond(game, { sys: '1:92', libres: [1, 2], retours: { 5: 9 } }, 10);
    fond(game, { sys: 'x', libres: [] }, 11);
    fond(game, null, 12);
    assert.deepEqual(game.decouvertes, { '1:92': { at: 10, libres: [1, 2], retours: { 5: 9 } } });
    for (let k = 1; k <= 300; k++) fond(game, { sys: '2:' + k, libres: [] }, 100 + k);
    assert.equal(Object.keys(game.decouvertes).length, 300);
    assert.ok(!game.decouvertes['1:92'], 'le plus ancien part');
  });

  t('ISS-405 : « Fait » sur la carte Découverte ne cache que son système', () => {
    /* Le cas de Wilfried (2026-12-07) : un « Fait » du matin, posé sur l'id
       nu, cachait la carte toute la journée, quel que soit le système visé. */
    const g = charge(s => { s.daily.done = { discovery: SOIR - 3600e3 }; });
    const c = carte(g);
    assert.ok(c && !g.missionDone(c), 'une ancienne marque sans système ne cache rien');
    g.S.daily.done[c.fait] = SOIR - 60e3;
    assert.ok(g.missionDone(c), 'le système marqué fait est caché');
    const h = charge(s => { s.daily.done = { ['discovery:1:142']: SOIR - 60e3 }; });
    assert.ok(carte(h) && !h.missionDone(carte(h)), 'le système suivant reste proposé');
    assert.notEqual(carte(h).what, 'Découverte : système 1:142');
  });

  t('ENH-470 : la Galaxie s\'ouvre depuis la planète la plus proche du système visé', () => {
    /* Demande de Wilfried (2026-12-09) : le lien partait toujours de la planète
       mère, qui envoyait la découverte de loin, parfois sans les ressources. */
    const g = charge(s => {
      s.planets[0].gid = '101'; s.planets[1].gid = '102'; s.planets[1].coords = '1:160:6';
      s.decouvertes = {};
      for (let k = 136; k <= 148; k++) s.decouvertes['1:' + k] = plein();
    });
    const c = carte(g);
    assert.equal(c.what, 'Découverte : système 1:160');
    assert.ok(/cp=102/.test(g.missionGo(c)), 'depuis la colonie : ' + g.missionGo(c));
    assert.ok(/galaxy=1&system=160/.test(g.missionGo(c)), g.missionGo(c));
  });

  t('ENH-470 : à distance égale, la planète la mieux pourvue envoie', () => {
    const g = charge(s => {
      s.planets[0].gid = '101'; s.planets[1].gid = '102';
      s.planets[0].stock = { m: 100, c: 100, d: 100, at: SOIR };
      s.planets[1].stock = { m: 90000, c: 50000, d: 20000, at: SOIR };
    });
    assert.ok(/cp=102/.test(g.missionGo(carte(g))), g.missionGo(carte(g)));
  });
  t('« Non » sur la carte Découverte n\'écarte que son système, un jour', () => {
    /* Le cas de Wilfried (2026-12-17) : un « Non » posé le 15 sur l'id nu
       avait coupé toutes les découvertes, sans qu'il le sache. */
    const g = charge();
    const c = carte(g);
    assert.equal(c.no, 'm:discovery:' + c.what.split(' ').pop(), 'le refus porte le système');
    g.S.daily.no[c.no] = SOIR - 60e3;
    const d = carte(g);
    assert.ok(d, 'la carte passe au système suivant');
    assert.notEqual(d.what, c.what);
    const h = charge(s => { s.daily.no = { [c.no]: SOIR - 25 * 3600e3 }; });
    assert.equal(carte(h).what, c.what, 'au bout d\'un jour, le système revient');
    h.noDecouvertesSain(SOIR);
    assert.ok(!(c.no in h.S.daily.no), 'le refus échu quitte les cartes mises de côté');
    const k = charge(s => { s.daily.no = { [c.no]: SOIR - 60e3 }; });
    k.noDecouvertesSain(SOIR);
    assert.ok(c.no in k.S.daily.no, 'un refus du jour reste');
  });

  /** La mère à 1:141, garnie ; la colonie à 1:142, avec `stock`. */
  const voisines = (colo, mere = { m: 200000, c: 60000, d: 30000 }, mod) => charge(s => {
    s.planets[0].gid = '101'; s.planets[1].gid = '102'; s.planets[0].coords = '1:141:8';
    s.planets[0].stock = Object.assign({ at: SOIR }, mere); s.planets[1].stock = Object.assign({ at: SOIR }, colo);
    s.decouvertes = { '1:141': plein(), '1:142': { at: SOIR - 60e3, libres: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], retours: {} } };
    if (mod) mod(s);
  });

  t('ISS-744 : la colonie du système ne peut pas payer, la voisine envoie', () => {
    /* Le cas de Wilfried (2026-12-27) : 1:80 proposé depuis Boreas, vide,
       bouton gris « Ressources insuffisantes », alors qu'Echo est à côté. */
    const g = voisines({ m: 3000, c: 1000, d: 0 }), c = carte(g);
    assert.equal(c.what, 'Découverte : système 1:142', 'le système autour de la colonie reste le premier');
    assert.ok(/cp=101/.test(g.missionGo(c)), 'depuis la voisine : ' + g.missionGo(c));
    assert.ok(/50\s000 de métal, 10\s000 de cristal et 5\s000 de deutérium, payé par Planète mère, car Colonie/.test(c.why), c.why);
    const h = voisines({ m: 50000, c: 10000, d: 5000 });
    assert.ok(/cp=102/.test(h.missionGo(carte(h))), 'juste de quoi : la plus proche garde la main');
    const u = voisines({ m: 5000, c: 1000, d: 500 });
    assert.equal(carte(u).what, 'Découverte : système 1:142', 'le système ne change pas parce que sa colonie n\'en paie qu\'une');
    assert.ok(/cp=101/.test(u.missionGo(carte(u))), 'de quoi en payer une seule : la voisine, qui les paie toutes');
    const k = voisines({ m: 50000, c: 10000, d: 4999 });
    assert.ok(/cp=101/.test(k.missionGo(carte(k))), 'une seule ressource manque : la voisine');
  });

  t('ISS-744 : un paiement partiel se dit, un système payable en entier passe devant', () => {
    const vide = s => { for (let k = 135; k <= 148; k++) if (k !== 142) s.decouvertes['1:' + k] = plein(); };
    const g = voisines({ m: 0, c: 0, d: 0 }, { m: 200000, c: 60000, d: 1600 }, vide), c = carte(g);
    assert.ok(/Planète mère peut en payer 3, pour 15\s000/.test(c.why), c.why);
    assert.ok(/une par une/.test(c.how[0]), c.how[0]);
    const h = voisines({ m: 0, c: 0, d: 0 }, { m: 200000, c: 60000, d: 1600 }, s => { vide(s); s.decouvertes['1:140'] = { at: SOIR - 60e3, libres: [1, 2], retours: {} }; });
    assert.equal(carte(h).what, 'Découverte : système 1:140');
    assert.ok(!/une par une/.test(carte(h).how[0]), carte(h).how[0]);
  });

  t('ISS-744 : personne ne peut payer, rien à lancer mais le manque est dit', () => {
    const g = voisines({ m: 3000, c: 1000, d: 0 }, { m: 200000, c: 60000, d: 499 });
    assert.ok(!carte(g), 'pas de carte à lancer');
    const i = g.dailyMissions().find(m => m.id === 'discovery-attente');
    assert.ok(i && i.info, 'une information, pas une action');
    assert.ok(/1:142/.test(i.what) && /Il manque 2\s000 de métal et 500 de deutérium à Colonie/.test(i.why), i.why);
    const h = voisines({ m: 3000, c: 1000, d: 0 }, { m: 200000, c: 60000, d: 30000 }, s => { s.planets[0].coords = '1:149:8'; });
    assert.ok(h.dailyMissions().some(m => m.id === 'discovery'), 'la mère explore chez elle');
    assert.ok(!/1:142/.test(carte(h).what), 'mais ne paie pas au-delà du rayon');
  });
};
