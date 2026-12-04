/* ENH-371 : demande de Wilfried (2026-12-04). Une livraison envoyée se
   rappelait dans le panneau (ENH-311) mais pas sur la page du jeu, où l'on
   joue : « Livraison en cours pour telle construction » doit s'y lire.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, runPage, SOIR }) => {
  const H = 3600e3;
  const convoi = (at, dans, o) => Object.assign({ id: '77', mission: 3, ret: false, arrival: Math.round((at + dans) / 1000), camp: 'own', hostile: false,
    origin: '1:142:6', dest: '1:142:8', originName: 'Colonie', destName: 'Planète mère', ships: { lc: 30 }, cargo: [300000, 200000, 50000] }, o);
  const charge = modifier => {
    const s = fixtureState(), at = SOIR;
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach((p, i) => { p.stock.at = at; p.gid = String(101 + i); });
    s.planets[0].stock = { m: 20000, c: 5000, d: 1000, at };
    if (modifier) modifier(s, at);
    return loadApp(s, at, ['S', 'simulateDay', 'livData', 'gameSkin']);
  };

  t('ENH-371 : le panneau publie la livraison pour la planète qui reçoit, chantier nommé', () => {
    const g = charge((s, at) => { s.moves = [convoi(at, 2 * H)]; });
    const d = g.livData(g.simulateDay(), SOIR);
    assert.deepEqual(Object.keys(d), ['101'], 'rangée sous le gid de la planète mère : ' + JSON.stringify(d));
    const l = d['101'][0];
    assert.equal(l.de, 'Colonie');
    assert.deepEqual(l.cargo, [300000, 200000, 50000]);
    assert.equal(l.arrivee, SOIR + 2 * H);
    assert.match(l.pour, /Centrale électrique solaire/, 'le chantier que le convoi paie');
    assert.match(l.heure, /\d\d:\d\d/, 'l\'heure dite comme dans le panneau : ' + l.heure);
    // et gameSkin la porte à la page
    const sk = g.gameSkin([], [], [], g.simulateDay());
    assert.deepEqual(Object.keys(sk.livs || {}), ['101']);
    // sans vol, rien
    const vide = charge();
    assert.deepEqual(vide.livData(vide.simulateDay(), SOIR), {});
  });

  const LIV = { '101': [{ de: 'Colonie', cargo: [300000, 200000, 0], arrivee: 0, heure: '21:40', pour: 'Usine de robots 12' }] };
  const avec = (dans, pour) => ({ livs: { '101': LIV['101'].map(l => Object.assign({}, l, { arrivee: Date.now() + dans }, pour === undefined ? {} : { pour })) } });
  const TUILES = [{ id: '101', nom: 'Planète mère', coords: '1:142:8' }, { id: '102', nom: 'Colonie', coords: '1:142:6' }];

  t('ENH-371 : la page de la planète qui reçoit dit la livraison et son chantier', () => {
    const r = runPage({ skin: avec(H), planetId: '101', planetes: TUILES, search: '?page=ingame&component=overview' });
    const e = r.livraisons();
    assert.ok(e, 'un encart est posé');
    assert.equal(e.lignes.length, 1);
    const x = e.lignes[0];
    assert.match(x, /Livraison en cours pour Usine de robots 12/, x);
    assert.match(x, /de Colonie/, x);
    assert.match(x, /300K métal/, x);
    assert.match(x, /200K cristal/, x);
    assert.ok(!/deutérium/.test(x), 'une ressource absente ne se dit pas : ' + x);
    assert.match(x, /arrivée 21:40/, x);
    // reposée sans doublon à chaque dessin
    r.secousse(); r.majSkin(avec(H));
    assert.equal(r.livraisons().n, 1, 'un seul encart');
  });

  t('ENH-371 : sans chantier prévu, la livraison se dit quand même', () => {
    const r = runPage({ skin: avec(H, ''), planetId: '101', planetes: TUILES });
    assert.match(r.livraisons().lignes[0], /^Livraison en cours · de Colonie/);
  });

  t('ENH-371 : rien sur une autre planète, rien après l\'arrivée', () => {
    assert.equal(runPage({ skin: avec(H), planetId: '102', planetes: TUILES }).livraisons(), null, 'la planète qui envoie');
    assert.equal(runPage({ skin: avec(-60e3), planetId: '101', planetes: TUILES }).livraisons(), null, 'déjà arrivée');
    const r = runPage({ skin: avec(H), planetId: '101', planetes: TUILES });
    r.majSkin({});
    assert.equal(r.livraisons(), null, 'le panneau ne la publie plus : l\'encart part');
  });

  t('ENH-371 : la liste des planètes porte un camion sur celle qui attend, le nom intact', () => {
    const r = runPage({ skin: avec(H), planetId: '102', planetes: TUILES });
    const c = r.camions();
    assert.deepEqual(Object.keys(c), ['101'], JSON.stringify(c));
    assert.match(c['101'], /Livraison en cours pour Usine de robots 12/, c['101']);
    assert.match(c['101'], /arrivée 21:40/);
    assert.deepEqual(r.planetesJeu().map(p => p.id), ['101', '102']);
    assert.equal(r.nomsPlanetes()[0], 'Planète mère', 'le nom relu ne change pas');
    r.majSkin({});
    assert.deepEqual(r.camions(), {}, 'le camion part avec la livraison');
  });
};
