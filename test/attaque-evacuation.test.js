/* ENH-400 : pendant une attaque, l'onglet Attaque dit, cible par cible, quoi
   faire et dans quel ordre — dépenser, évacuer, rappeler — et une attaque
   sur une lune se lit sur la lune, plus sur sa planète. Cas réel de Wilfried
   (2026-12-07) : une flotte hostile vers Lune [1:88:4], où le panneau
   montrait le stock et les vaisseaux de la planète. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');
const { runPage } = require('./page');

module.exports = ({ t, assert, lu }) => {
  const SOIR = new Date(2026, 10, 8, 22, 0, 0).getTime(), H = 3600e3;
  const W = ['S', 'mouvements', 'attaquesEntrantes', 'planSecurite', 'securiteHtml', 'abriReglages'];
  /** Trois planètes : Tourtierion (1:142:8), Poutinia (1:300:8, coffre-fort, une lune), Erablis (2:142:8, coffre-fort). */
  function charge(modif) {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.planets[0].name = 'Tourtierion'; s.planets[0].gid = '101'; s.planets[0].ships = { lc: 30, sc: 2, pr: 1 };
    s.planets.push({ id: 'pout', gid: '202', name: 'Poutinia', coords: '1:300:8', tmax: 40, b: { ...s.planets[1].b }, sats: 0, ships: { sc: 3 }, shipsAt: 0,
      stock: { m: 1000, c: 1000, d: 1000, at: SOIR } });
    s.planets.push({ id: 'erab', gid: '303', name: 'Erablis', coords: '2:142:8', tmax: 40, b: { ...s.planets[1].b }, sats: 0, ships: {}, shipsAt: 0,
      stock: { m: 0, c: 0, d: 0, at: SOIR } });
    s.settings.secu = { vaults: ['pout', 'erab'], rappel: '22:00', jours: [0, 1, 2, 3, 4, 5, 6] };
    /* La lune de Poutinia telle que le relevé la garde (luneFond) : son stock
       et ses vaisseaux viennent de la dernière page de lune ouverte. */
    const moons = { 909: { stock: { m: 310000, c: 120000, d: 40000, at: SOIR }, ships: { lc: 8, rec: 4 } } };
    if (modif) modif(s);
    const g = loadApp(s, SOIR, W.concat(['luneFond']));
    g.S.planets.find(p => p.id === 'pout').lune = g.luneFond({ id: '909', name: 'Lune' }, moons[909]);
    return g;
  }
  const attaque = (dans, coords, lune) => ({ id: String(dans), mission: 1, ret: false, arrival: Math.round((SOIR + dans) / 1000), camp: 'hostile', hostile: true,
    origin: '1:19:9', dest: coords, originName: 'Méchant', destName: lune ? 'Lune' : '', ships: {}, cargo: null, ...(lune ? { destLune: true } : {}) });

  t('ENH-400 : l\'encart des événements dit si la cible est une lune', () => {
    const futur = Math.round(Date.now() / 1000) + 3600;
    const r = runPage({ evenements: [
      { id: 'eventRow-1', mission: 1, arrival: futur, camp: 'hostile', origin: '1:19:9', dest: '1:88:4', destType: 'moon', originType: 'moon' },
      { id: 'eventRow-2', mission: 1, arrival: futur + 60, camp: 'hostile', origin: '1:19:9', dest: '1:88:4', destType: 'planet' }
    ] });
    const moves = r.envois().find(m => m.type === 'snapshot').data.moves;
    assert.equal(moves.length, 2);
    assert.equal(moves[0].destLune, true, 'la figure moon de la cellule de destination');
    assert.equal(moves[0].originLune, true);
    assert.ok(!moves[1].destLune, 'une planète n\'est pas une lune');
  });

  t('ENH-400 : une attaque sur une lune se lit sur la lune : stock, vaisseaux, départ', () => {
    const g = charge(s => { s.moves = [attaque(H, '1:300:8', true)]; });
    const a = g.attaquesEntrantes(SOIR);
    assert.equal(a.length, 1);
    assert.equal(a[0].lune, true);
    const pl = g.planSecurite('attaque', SOIR, []);
    assert.equal(pl.length, 1);
    const x = pl[0];
    assert.equal(x.lune, true);
    assert.deepEqual(x.expose, [310000, 120000, 40000], 'le stock de la lune, pas celui de la planète');
    assert.deepEqual(x.depenses, [], 'une lune ne dépense rien de ce que propose une planète');
    assert.ok(x.transport, 'la flotte de la lune part');
    assert.deepEqual(JSON.parse(JSON.stringify(x.transport.ships)), { lc: 8, rec: 4 });
    assert.notEqual(x.transport.dest.id, 'pout', 'jamais vers sa propre planète');
    const h = lu(g.securiteHtml([]).alerte);
    assert.ok(h.includes('Attaque sur Poutinia (lune)'));
    assert.ok(/data-prep="[^"]*cp=909[^"]*"/.test(h), 'Préparer part de la lune');
    assert.ok(!/1 · Dépenser/.test(h));
    assert.ok(h.includes('1 · Évacuer'));
  });

  t('ENH-400 : une lune attaquée ne rend pas sa planète « visée »', () => {
    const g = charge(s => { s.moves = [attaque(H, '1:142:8'), attaque(2 * H, '1:300:8', true)]; });
    const pl = g.planSecurite('attaque', SOIR, []);
    assert.equal(pl.length, 2, 'une carte par cible');
    const t1 = pl.find(x => x.p.name === 'Tourtierion' && !x.lune);
    assert.equal(t1.transport.dest.name, 'Poutinia', 'Poutinia reste un abri : seule sa lune est visée');
    const lune = pl.find(x => x.lune);
    assert.ok(lune && lune.p.name === 'Poutinia');
  });

  t('ENH-400 : la planète et sa lune attaquées font deux cartes', () => {
    const g = charge(s => { s.moves = [attaque(H, '1:300:8'), attaque(H, '1:300:8', true)]; });
    const pl = g.planSecurite('attaque', SOIR, []);
    assert.equal(pl.filter(x => x.p.name === 'Poutinia').length, 2);
    assert.deepEqual(pl.filter(x => x.p.name === 'Poutinia').map(x => !!x.lune).sort(), [false, true]);
  });

  t('ENH-400 : étapes numérotées, fenêtre de départ et reste pillable', () => {
    const conv = { id: '77', mission: 3, ret: false, arrival: Math.round((SOIR + H - 5 * 60e3) / 1000), camp: 'own', hostile: false,
      origin: '1:142:6', dest: '1:142:8', originName: 'Colonie', destName: '', ships: { lc: 10 }, cargo: [180000, 0, 0] };
    const g = charge(s => { s.planets[0].stock = { m: 5e6, c: 3e6, d: 1e6, at: SOIR }; s.moves = [attaque(H, '1:142:8'), conv]; });
    const x = g.planSecurite('attaque', SOIR, [])[0];
    const marge = g.abriReglages().margeDepart;
    assert.equal(marge, 2, 'rules.json abri.margeDepartMin');
    assert.equal(x.transport.departMax, SOIR + H - marge * 60e3, 'au plus tard l\'impact moins la marge');
    const h = lu(g.securiteHtml([]).alerte);
    assert.ok(h.includes('1 attaque · premier impact'), 'l\'en-tête compte les attaques');
    for (const e of ['1 · Dépenser', '2 · Évacuer', '3 · Rappeler']) assert.ok(h.includes(e), e);
    assert.ok(h.indexOf('1 · Dépenser') < h.indexOf('2 · Évacuer') && h.indexOf('2 · Évacuer') < h.indexOf('3 · Rappeler'), 'dans cet ordre');
    assert.ok(/Pars avant \d\d:\d\d/.test(h), 'l\'heure limite de départ');
    assert.ok(h.includes('Reste au sol'), 'ce que l\'attaquant trouvera');
    const nDep = (h.slice(h.indexOf('1 · Dépenser'), h.indexOf('2 · Évacuer')).match(/class="c-rem"/g) || []).length;
    assert.ok(nDep >= 1 && nDep <= 3, `au plus 3 constructions (${nDep})`);
    assert.ok(!/data-launch|data-sent/.test(h), 'aucun envoi automatique');
  });

  t('ENH-400 : sans flotte à quai ni dépense, la carte le dit sans étape vide', () => {
    const g = charge(s => { s.planets[0].ships = {}; s.planets[0].stock = { m: 0, c: 0, d: 0, at: SOIR }; s.moves = [attaque(H, '1:142:8')]; });
    const h = lu(g.securiteHtml([]).alerte);
    assert.ok(!h.includes('Dépenser') && !h.includes('Évacuer'));
    assert.ok(h.includes('Aucun vaisseau à quai'));
  });
};
