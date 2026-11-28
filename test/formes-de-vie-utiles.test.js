/* ENH-143 : les formes de vie ne montent que ce qui sert. Lancé par test/run.js. */
module.exports = ({ t, assert, app, appRegles, SOIR }) => {
  const fs = require('fs'), path = require('path');
  const fichier = () => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules.json'), 'utf8'));
  const cas = (lvl, cost, plus) => Object.assign({ lvl, state: 'ok', next: lvl + 1, cost, secs: 60 }, plus);
  /** Des Humains sur la mère : la base au-dessus de son palier, une case qui produit, une case muette. */
  const humains = (lf, modif) => s => {
    s.host = 's1-fr.ogame.gameforge.com'; s.planets[0].gid = '101';
    s.planets[0].lf = Object.assign({
      11101: cas(25, [1000, 400, 0], { nom: 'Secteur résidentiel' }),
      11102: cas(25, [900, 300, 0], { nom: 'Ferme biosphérique' }),
      11103: cas(3, [50, 50, 0], { nom: 'Centre de recherche' }),
      11202: cas(2, [5000, 2000, 0], { nom: 'Extracteurs à haute performance', eff: 0 })
    }, lf || {});
    if (modif) modif(s);
  };
  const ids = (g, q) => g.lfCandidates(g.S.planets[0], q || 'lfbuilding').map(c => c.id);

  t('ENH-143 : la base et une case muette ne sont plus proposées au prix', () => {
    const g = app(humains());
    assert.deepEqual(ids(g), [], 'ni habitat, ni nourriture, ni Centre de recherche : ' + ids(g));
    assert.deepEqual(ids(g, 'lfresearch'), [11202], 'la case qui produit reste');
  });

  t('ENH-143 : la population qui bloque rend la base proposable', () => {
    const g = app(humains({ 11104: { lvl: 0, state: 'pop', nom: 'Académie des sciences' } }));
    assert.deepEqual(ids(g).slice(0, 2), [11102, 11101]);
    assert.ok(!ids(g).includes(11103), 'le Centre de recherche, lui, reste muet');
  });

  t('ENH-143 : une case muette que rules.json dit utile redevient proposable', () => {
    const r = fichier(); r.lfUtiles = [11103];
    assert.deepEqual(ids(appRegles(r, humains())), [11103]);
  });

  t('ENH-143 : une priorité du joueur sert une case muette', () => {
    const g = app(humains(null, s => { s.prio = [{ kind: 'lf', pid: 'mere', k: 11103, lvl: 5 }]; }));
    assert.equal(ids(g)[0], 11103);
  });

  t('ENH-143 : Ambassadeurs intergalactiques plafonnés au niveau 1 sur le compte', () => {
    const r = fichier();
    assert.deepEqual({ niveau: r.lfPlafonds['11201'].niveau, portee: r.lfPlafonds['11201'].portee }, { niveau: 1, portee: 'compte' });
    /* Rendue proposable par lfUtiles, pour que seul le plafond la retienne. */
    r.lfUtiles = [11201];
    const amb = lvl => ({ 11201: cas(lvl, [10, 10, 0], { nom: 'Ambassadeurs intergalactiques' }) });
    assert.ok(ids(appRegles(r, humains(amb(0))), 'lfresearch').includes(11201), 'au niveau 0, le niveau 1 sert');
    assert.ok(!ids(appRegles(r, humains(amb(1))), 'lfresearch').includes(11201), 'au niveau 1, plus rien à gagner');
    const ailleurs = appRegles(r, humains(amb(0), s => { s.planets[1].lf = { 11201: cas(1, [10, 10, 0]) }; }));
    assert.ok(!ids(ailleurs, 'lfresearch').includes(11201), 'une autre planète au niveau 1 suffit');
    const voulue = appRegles(r, humains(amb(1), s => { s.prio = [{ kind: 'lf', pid: 'mere', k: 11201, lvl: 3 }]; }));
    assert.equal(ids(voulue, 'lfresearch')[0], 11201, 'une priorité du joueur reste servie');
  });

  t('ENH-143 : un plafond de portée planète ne regarde que la planète', () => {
    const r = fichier(); r.lfPlafonds = { 11202: { niveau: 2, portee: 'planete' } };
    assert.ok(!ids(appRegles(r, humains()), 'lfresearch').includes(11202), 'au niveau 2 ici : au plafond');
    const r2 = fichier(); r2.lfPlafonds = { 11202: { niveau: 3, portee: 'planete' } };
    const g = appRegles(r2, humains(null, s => { s.planets[1].lf = { 11202: cas(5, [1, 1, 0]) }; }));
    assert.ok(ids(g, 'lfresearch').includes(11202), 'le niveau 5 d\'une autre planète ne compte pas');
  });

  t('ENH-143 : à prix proche, la case productive la moins montée passe devant', () => {
    const deux = (c1, c2) => humains({ 11202: cas(8, c1, { eff: 0 }), 11203: cas(3, c2, { nom: 'Moteurs à fusion', eff: 1 }) });
    assert.deepEqual(ids(app(deux([1000, 0, 0], [1100, 0, 0])), 'lfresearch'), [11203, 11202], '10 % d\'écart : la moins montée');
    assert.deepEqual(ids(app(deux([1000, 0, 0], [5000, 0, 0])), 'lfresearch'), [11202, 11203], 'cinq fois plus cher : le prix');
  });

  t('ENH-143 : une file sans case utile ne se dit pas vide', () => {
    const g = app(humains());
    assert.ok(!g.constats().some(x => x.regle === 'FDV_QUEUE_EMPTY' && x.pid === 'mere'), 'rien d\'utile à y mettre');
    assert.ok(g.constats().some(x => x.regle === 'FDV_RESEARCH_IDLE' && x.pid === 'mere'), 'la recherche, elle, a sa case qui produit');
  });

  t('ENH-143 : une case qu\'on monte au-delà de son plafond est signalée, en Conseil', () => {
    const amb = { 11201: cas(9, [10, 10, 0], { nom: 'Ambassadeurs intergalactiques' }) };
    assert.ok(!app(humains(amb)).constats().some(x => x.regle === 'FDV_OVER_CAP'), 'au repos : silence');
    const g = app(humains(amb, s => { s.timers = [{ id: 'g1', game: true, kind: 'x', queue: 'lfresearch', techId: 11201, pid: 'mere', end: SOIR + 3600e3, done: false }]; }));
    const c = g.constats().find(x => x.regle === 'FDV_OVER_CAP');
    assert.ok(c, 'pendant qu\'elle monte');
    assert.equal(c.niveau, 'conseil');
    assert.match(c.what, /^Ambassadeurs intergalactiques 9 : au-delà du niveau 1, aucun effet/);
    assert.match(c.why, /sur une seule planète du compte/);
  });

  t('ENH-143 : le rappel des découvertes sort une fois, sur la première planète qui a une race', () => {
    const g = app(humains(null, s => { s.planets[1].lf = { 11101: cas(1, [1, 1, 0]) }; }));
    const cs = g.constats().filter(x => x.regle === 'FDV_DISCOVERY_REMINDER');
    assert.deepEqual(cs.map(x => x.pid), ['mere']);
    assert.equal(cs[0].niveau, 'conseil');
    assert.ok(!app().constats().some(x => x.regle === 'FDV_DISCOVERY_REMINDER'), 'sans forme de vie, pas de rappel');
  });
};
