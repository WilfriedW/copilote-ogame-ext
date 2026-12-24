/* ENH-722 : la Chambre de disruption et le Transformateur donnent de l'énergie,
   souvent moins cher que la centrale solaire. Lancé par test/run.js. */
module.exports = ({ t, assert, app, appRegles, SOIR }) => {
  const fs = require('fs'), path = require('path');
  const fichier = () => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules.json'), 'utf8'));
  const cas = (nom, lvl, cost, eff) => ({ lvl, state: 'ok', next: lvl + 1, cost, secs: 60, eff: eff === undefined ? null : eff, nom });
  /** Des mines trop hautes pour la centrale : l'énergie manque. */
  const planete = plus => s => {
    const p = s.planets[0]; p.gid = '101'; p.sats = 0; p.crawlers = 0;
    Object.assign(p.b, { metal: 28, crystal: 25, deut: 25, solar: 26, fusion: 0 });
    p.lf = { 12101: cas('Enclave stoïque', 25, [10, 4, 0]), 12102: cas('Culture du cristal', 25, [10, 4, 0]),
      12106: cas('Fusion magmatique', 5, [100, 0, 0], 0), 12107: cas('Chambre de disruption', 3, [100000, 100000, 0]) };
    s.prod = Object.assign({}, s.prod, { 101: { at: SOIR, rows: [
      { label: 'Mine de métal (Niveau 28)', v: [90000, 0, 0, 4000] }, { label: 'Mine de cristal (Niveau 25)', v: [0, 40000, 0, 2600] },
      { label: 'Synthétiseur de deutérium (Niveau 25)', v: [0, 0, 20000, 5400] },
      { label: 'Centrale électrique solaire (Niveau 26)', v: [0, 0, 0, 6000] }, { label: 'Satellite solaire (Nombre : 5)', v: [0, 0, 0, 200] }] } });
    if (plus) plus(p, s);
  };
  const liste = g => g.lfCandidates(g.S.planets[0], 'lfbuilding');
  const vise = g => g.lfPourEnergie(g.S.planets[0]);
  const eCons = g => g.production(g.S.planets[0]).eCons;
  const large = p => { p.sats = 500; };

  t('ENH-722 : l\'énergie manque, la Chambre de disruption passe devant et dit son gain', () => {
    const g = app(planete()), l = liste(g), v = vise(g);
    assert.equal(l[0].id, 12107);
    // 1,5 % de 6 200 produits, 0,5 % de ce que consomment les mines
    assert.equal(v.gain, Math.floor(6200 * 0.015 + eCons(g) * 0.005));
    assert.match(l[0].why, /^Donne environ .* d'énergie, dont cette planète a besoin, .*moins cher qu'avec la centrale solaire\./);
  });

  t('ENH-722 : le Transformateur se compte sa propre consommation déduite', () => {
    const v = vise(app(planete(p => { p.lf = { 13101: cas('Chaîne de production', 25, [10, 4, 0]), 13107: cas('Transformateur hyperpuissant', 0, [1000, 0, 0]) }; })));
    assert.deepEqual([v.id, v.gain], [13107, 20], '62 donnés, 42 consommés');
  });

  t('ENH-722 : rien quand l\'énergie suffit, même pour la prochaine mine', () => {
    assert.equal(vise(app(planete(large))), null);
  });

  t('ENH-722 : l\'énergie suffit mais la meilleure mine attend une centrale', () => {
    const g = app(planete()), p = g.S.planets[0];
    p.eAdj = (p.eAdj || 0) - g.production(p).eBal; // juste à l'équilibre
    assert.equal(g.production(p).eBal, 0);
    assert.equal(vise(g).id, 12107);
  });

  t('ENH-722 : plus chère que la centrale solaire, elle ne se propose pas', () => {
    assert.equal(vise(app(planete(p => { p.lf[12107].cost = [9e9, 0, 0]; }))), null);
  });

  t('ENH-722 : rien sans tableau de production, ni quand un niveau est déjà lancé', () => {
    assert.equal(vise(app(planete((p, s) => { s.prod = {}; }))), null);
    const g = app(planete()); g.S.planets[0].lfMonte = { 12107: 1 };
    assert.equal(vise(g), null);
  });

  const verrou = plus => planete(p => {
    p.lf[12106] = Object.assign(cas('Fusion magmatique', 1, [500, 0, 0], 0), { seen: { 2: [500, 0, 0], 3: [900, 0, 0] } });
    p.lf[12107] = { lvl: 0, state: 'locked', nom: 'Chambre de disruption', secs: 60, seen: { 1: [1000, 0, 0], 2: [2000, 0, 0], 3: [9e8, 0, 0] } };
    if (plus) plus(p);
  });

  t('ENH-722 : verrouillée, ce qui l\'ouvre se propose, sans compter les niveaux qui renchérissent', () => {
    const g = app(verrou(p => { p.lf[12103] = cas('Centre technologique runique', 5, [9, 0, 0]); })), v = vise(g);
    assert.deepEqual([v.id, JSON.stringify(v.manque)], [12107, '{"12106":3}']);
    assert.equal(v.gain, Math.floor(2 * (6200 * 0.015 + eCons(g) * 0.005)), 'deux niveaux, pas le troisième hors de prix');
    assert.match(liste(g).find(c => c.id === 12106).why, /^Ouvre Chambre de disruption, qui donne l'énergie .*Il faut Fusion magmatique 3\./);
  });

  t('ENH-722 : la population de niveau 2 passe devant une énergie encore à ouvrir', () => {
    const plus = p => { p.lf[12103] = cas('Centre technologique runique', 5, [9, 0, 0]); p.lf[12104] = cas('Forge runique', 2, [2000, 1000, 0]); p.vie = { pop: 50e6, n2: 1e6, n3: 0 }; };
    assert.deepEqual(liste(app(verrou(plus))).slice(0, 2).map(c => c.id), [12104, 12106]);
    assert.equal(liste(app(planete(plus)))[0].id, 12107, 'ouverte, l\'énergie d\'abord');
  });

  t('ENH-722 : la part de chaque niveau se règle dans rules.json', () => {
    const f = fichier(); f.lfEnergie.batiments = {};
    assert.equal(vise(appRegles(f, planete())), null);
  });
};
