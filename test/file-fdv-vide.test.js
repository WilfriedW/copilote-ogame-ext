/* ISS-368 : une file de forme de vie vide dont le bâtiment conseillé attend
   ses ressources. Comme la file de construction (ISS-166) : un convoi de
   l'empire la remplit quand il le peut, sinon la ligne se lit « Pour info »,
   avec ce qu'elle attend, et ne compte pas. Et la carte d'Alertes ne répète
   plus sous elle un « Ouvrir » que son clic fait déjà.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const pagePlan = require('./page-lue');
  const W = ['VIEWS', 'REFRESH', 'S', 'simulateDay', 'conseilHtml', 'conseilLignes', 'conseilAFaire', 'constats', 'repondA'];
  /** La colonie Humains, file de bâtiments de forme de vie vide, vise une case
      qu'elle mettrait des heures à payer seule ; la mère, riche, a des
      transporteurs. */
  const empire = (modifier, rules) => {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach(p => { p.stock.at = SOIR; p.b.solar = 22; });
    s.slots = { fleet: [0, 8], at: SOIR }; s.syncAt = SOIR;
    const fin = SOIR + 3 * 3600e3;
    // les deux files de bâtiments tournent : seule la forme de vie est vide
    s.timers = [{ id: 'b1', kind: 'b', pid: 'mere', k: 'metal', lvl: 15, end: fin },
      { id: 'b2', kind: 'b', pid: 'colo', k: 'metal', lvl: 21, end: fin },
      { id: 't1', kind: 't', pid: 'mere', k: 'computer', lvl: 3, end: fin }];
    s.planets[1].gid = '102';
    Object.assign(s.planets[1].b, { metal: 20, crystal: 18, deut: 15, smetal: 5, scrystal: 5, sdeut: 5, robot: 8, shipyard: 6 });
    s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR };
    s.planets[1].lf = { 11101: { lvl: 30, nom: 'Secteur résidentiel' }, 11102: { lvl: 30, state: 'short', eff: 0, nom: 'Ferme biosphérique', cost: [150000, 60000, 0], next: 31, secs: 3600 } };
    s.planets[0].stock = { m: 400000, c: 300000, d: 50000, at: SOIR };
    s.planets[0].ships = Object.assign({}, s.planets[0].ships, { lc: 50 });
    // un convoi d'essai sous le minimum de convoi (ENH-341) : plancher retiré
    Object.assign(s.settings, { convoiMin: 0, convoiCarburant: 1 });
    if (modifier) modifier(s);
    return loadApp(s, SOIR, W, null, false, null, rules);
  };
  const fileVide = plan => plan.constats.find(c => c.regle === 'FDV_QUEUE_EMPTY' && c.pid === 'colo');
  const remplir = plan => plan.sessions[0].acts.filter(a => a.titre === 'Remplir la file · Transporter');

  t('ISS-368 : sans convoi possible, la file de forme de vie vide se lit En attente et ne compte pas', () => {
    const g = empire(s => { s.planets[0].ships = {}; });
    const plan = g.simulateDay(), c = fileVide(plan);
    assert.ok(c && !c.servi, 'préalable : le constat, que rien ne sert');
    assert.equal(c.niveau, 'important');
    assert.match(c.why, /Rien de payable, même avec le reste de l'empire : Ferme biosphérique 31 vers .+\./);
    const l = g.conseilLignes(plan).find(x => x.regle === 'FDV_QUEUE_EMPTY' && x.pid === 'colo');
    assert.ok(!g.conseilAFaire(l), 'pas « à faire » : rien de payable');
    const h = pagePlan(g);
    assert.match(h.section('Colonie', 'attente'), /Ferme biosphérique 31/, 'ce qu\'elle attend se lit En attente');
    assert.ok(!/File des bâtiments de forme de vie vide|Lancer le bâtiment conseillé/.test(h.tout), 'plus d\'invitation à un chantier impayable');
  });

  t('ISS-368 : l\'empire paie le bâtiment de forme de vie : un convoi remplit la file', () => {
    const g = empire();
    const plan = g.simulateDay(), c = fileVide(plan), a = remplir(plan);
    assert.equal(a.length, 1, plan.sessions[0].acts.map(x => x.what).join(' | '));
    assert.equal(a[0].dest, '1:142:6');
    assert.equal(a[0].remplit, 1);
    assert.equal(a[0].remplitKind, 'lfbuilding');
    assert.match(a[0].why, /De quoi lancer Ferme biosphérique 31 sur .*Colonie/);
    assert.ok(c && c.servi, 'le convoi sert le constat');
    assert.ok(!/File des bâtiments de forme de vie vide sur Colonie/.test(lu(pagePlan(g).tout)), 'plus de doublon');
  });

  t('ISS-368 : le convoi d\'une file de forme de vie ne répond pas à la file de construction', () => {
    const g = empire();
    const a = { kind: 'transfer', p: 0, remplit: 1, remplitKind: 'lfbuilding' };
    assert.ok(g.repondA({ repond: { kinds: ['lf'], lfq: 'lfbuilding', remplit: 'lfbuilding' } }, a, 1));
    assert.ok(!g.repondA({ repond: { kinds: ['b'], remplit: 'b' } }, a, 1));
    assert.ok(!g.repondA({ repond: { kinds: ['lf'], lfq: 'lfresearch', remplit: 'lfresearch' } }, a, 1));
  });

  t('ISS-368 : une carte d\'Alertes à faire n\'a plus de bouton « Ouvrir » : la carte entière ouvre la page', () => {
    const g = empire(s => { s.planets[0].stock = { m: 9e7, c: 9e7, d: 9e7, at: SOIR }; });
    const l = { sev: 'warn', niveau: 'important', domaine: 'installations', regle: 'INST_QUEUE_EMPTY', pid: 'mere',
      what: 'File de construction vide', why: 'Rien ne se construit ici.', action: 'Usine de robots 7', cost: [25600, 7680, 0] };
    assert.ok(g.conseilAFaire(l), 'préalable : à faire');
    const li = lu(g.conseilHtml(l, false));
    assert.match(li, /^<li data-go=/, 'la carte mène au jeu');
    assert.ok(!/c-ouvrir|>Ouvrir</.test(li), li);
  });
};
