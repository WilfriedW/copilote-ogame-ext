/* ISS-674 : trois conseils faux, vus sur les sauvegardes de Wilfried des 19 et
   20/12/2026. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const H = 3600e3;
  const W = ['S', 'applyGame', 'constats', 'lfCandidates', 'popFrein', 'rechercheVisee', 'dailyMissions'];
  /* HQ 88 4 : 45,1 M d'habitants pour 56,7 M de logement, rien en réserve. */
  const VIE = { pop: 45135586, logement: 56712796, rassasies: 45135586, affames: 0, croissance: 868.087, nour: 0, nourCap: 225579, surprod: 0, conso: 0 };
  const charge = modifier => {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com'; s.planets[0].gid = '101'; s.planets[1].gid = '102';
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.planets[0].lf = { 11101: { lvl: 20, nom: 'Secteur résidentiel' },
      11102: { lvl: 18, nom: 'Ferme biosphérique', cost: [1, 1, 0], next: 19, secs: 60 },
      11104: { lvl: 2, state: 'pop', nom: 'Académie des sciences', raison: 'La population est trop faible.' } };
    if (modifier) modifier(s);
    return loadApp(s, SOIR, W);
  };
  const releve = (g, vie) => g.applyGame({ planets: { 101: { vie } }, timers: [], moves: [] });
  const pop = g => JSON.stringify(g.constats().find(c => c.regle === 'FDV_POP_LIMIT'));
  const pousse = g => g.lfCandidates(g.S.planets[0], 'lfbuilding').map(c => c.id);
  const deux = (h, seconde = {}) => {
    const g = charge(s => { s.planets[0].vie = { ...VIE, at: SOIR - h * H }; });
    releve(g, { ...VIE, at: SOIR, ...seconde });
    return g;
  };

  t('ISS-674 : une population figée entre deux relevés propose la ferme, pas d\'attendre', () => {
    const g = deux(13);
    assert.match(pop(g), /population inchangée depuis 13h 00m/);
    assert.doesNotMatch(pop(g), /il suffit d'attendre/);
    assert.equal(pousse(g)[0], 11102, 'la ferme en tête');
    assert.ok(!pousse(g).includes(11101), 'pas le logement : il a de la place');
  });
  t('ISS-674 : la durée se compte depuis le premier relevé identique, pas depuis le dernier', () => {
    const g = charge(s => { s.planets[0].vie = { ...VIE, at: SOIR - 5 * H }; });
    for (const h of [4, 3, 2, 1, 0]) releve(g, { ...VIE, at: SOIR - h * H });
    assert.match(pop(g), /inchangée depuis 5h 00m/);
  });
  t('ISS-674 : elle bouge, ou les relevés sont trop proches : attendre reste le bon conseil', () => {
    for (const g of [deux(13, { pop: VIE.pop + 1 }), deux(13, { logement: VIE.logement + 1 }), deux(2), deux(13, { nour: 500 }), deux(13, { surprod: 4 })]) {
      assert.match(pop(g), /il suffit d'attendre/);
      assert.ok(!pousse(g).includes(11102), 'rien à pousser');
    }
  });
  t('ISS-674 : figée au ras de son logement, c\'est le logement qui manque', () => {
    const plein = { ...VIE, logement: VIE.pop };
    const g = charge(s => { s.planets[0].vie = { ...plein, at: SOIR - 13 * H }; Object.assign(s.planets[0].lf[11101], { cost: [1, 1, 0], next: 21, secs: 60 }); });
    releve(g, { ...plein, at: SOIR });
    assert.equal(pousse(g)[0], 11101);
    assert.doesNotMatch(pop(g), /inchangée/);
  });
  t('ISS-674 : figée sans case refusée, personne n\'est affamé et rien ne l\'annonce', () => {
    const g = charge(s => { delete s.planets[0].lf[11104]; s.planets[0].vie = { ...VIE, at: SOIR - 13 * H }; });
    releve(g, { ...VIE, at: SOIR });
    assert.ok(!g.constats().some(c => c.regle === 'FDV_FAMINE'));
  });

  t('ISS-674 : la vitesse de recherche ne se chiffre pas sur la recherche qui tourne', () => {
    const pose = fin => charge(s => {
      s.prio = [{ kind: 't', k: 'weapons', lvl: 1 }, { kind: 't', k: 'energy', lvl: 5 }];
      if (fin) s.timers = [{ id: 'r', kind: 't', pid: 'mere', k: 'weapons', end: fin }];
    }).rechercheVisee();
    assert.deepEqual(pose(0), { k: 'weapons', lvl: 1 });
    assert.deepEqual(pose(SOIR + 9 * H), { k: 'energy', lvl: 5 }, 'la suivante');
    assert.deepEqual(pose(SOIR - H), { k: 'weapons', lvl: 1 }, 'finie, elle ne bloque plus');
  });
  t('ISS-674 : une cible à plusieurs niveaux reste visée pendant que l\'un d\'eux monte', () => {
    const g = charge(s => { s.prio = [{ kind: 't', k: 'weapons', lvl: 3 }]; s.timers = [{ id: 'r', kind: 't', pid: 'mere', k: 'weapons', end: SOIR + H }]; });
    assert.deepEqual(g.rechercheVisee(), { k: 'weapons', lvl: 3 });
  });
  t('ISS-674 : sans priorité, la feuille de route saute aussi la recherche en cours', () => {
    const libre = charge().rechercheVisee();
    const g = charge(s => { s.timers = [{ id: 'r', kind: 't', pid: 'mere', k: libre.k, end: SOIR + H }]; });
    assert.notEqual((g.rechercheVisee() || {}).k, libre.k);
  });

  t('ISS-674 : les quatre races trouvées, la carte Découverte cite encore leur expérience', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'plan', 'missions.js'), 'utf8');
    assert.ok(!/plus que des artefacts/.test(src));
    assert.match(src, /l\\'expérience qui monte le niveau de tes races/);
  });
};
