/* ENH-720 : la population de niveau 2 ouvre les recherches de forme de vie, le
   plan propose donc le bâtiment qui la crée. Lancé par test/run.js. */
module.exports = ({ t, assert, app, appRegles }) => {
  const fs = require('fs'), path = require('path');
  const fichier = () => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules.json'), 'utf8'));
  const cas = (nom, lvl, cost, eff) => ({ lvl, state: 'ok', next: lvl + 1, cost, secs: 60, eff: eff === undefined ? null : eff, nom });
  /** Des Roctas, 50 M d'habitants, une Forge runique au niveau 2 : 1 M de niveau 2. */
  const forge = plus => s => {
    const p = s.planets[0];
    p.lf = { 12101: cas('Enclave stoïque', 25, [10, 4, 0]), 12102: cas('Culture du cristal', 25, [10, 4, 0]),
      12104: cas('Forge runique', 2, [2000, 1000, 0]), 12106: cas('Fusion magmatique', 5, [100, 0, 0], 0) };
    p.vie = { pop: 50e6, n2: 1e6, n3: 0 };
    if (plus) plus(p, s);
  };
  const liste = g => g.lfCandidates(g.S.planets[0], 'lfbuilding');
  const vise = g => g.lfVersN2(g.S.planets[0]);

  t('ENH-720 : le bâtiment qui ouvre une recherche passe devant, et dit pourquoi', () => {
    const l = liste(app(forge()));
    assert.equal(l[0].id, 12104);
    assert.match(l[0].why, /^Ouvre l'emplacement de recherche 7 : .*niveau 2, atteints au niveau 3\./);
  });

  t('ENH-720 : le niveau visé suit le seuil du prochain emplacement fermé', () => {
    // le 7 est ouvert dans le jeu : le 8 demande 3 M, soit 6 % de 50 M
    const v = vise(app(forge(p => { p.lf[12207] = cas('Sondage en profondeur', 1, [10, 0, 0]); })));
    assert.deepEqual([v.id, v.rang, v.niveau, v.seuil], [12104, 8, 6, 3e6]);
  });

  t('ENH-720 : un emplacement dont la population suffit déjà ne se vise plus', () => {
    assert.equal(vise(app(forge(p => { p.lf[12104].lvl = 3; p.lf[12104].next = 4; }))).rang, 8);
  });

  t('ENH-720 : chaque race a son bâtiment', () => {
    for (const [id, x] of [[11104, 111], [13104, 131], [14104, 141]]) {
      const v = vise(app(forge(p => { p.lf = { [x * 100 + 1]: cas('Logement', 25, [10, 4, 0]), [id]: cas('Convertisseur', 2, [2000, 1000, 0]) }; })));
      assert.ok(v && v.id === id, String(id));
    }
  });

  t('ENH-720 : rien sans relevé de population, ni quand tout est ouvert', () => {
    assert.equal(vise(app(forge(p => { delete p.vie; }))), null);
    assert.equal(vise(app(forge(p => { p.vie.pop = 0; }))), null);
    assert.equal(vise(app(forge(p => { p.lf[12104].lvl = 22; p.lf[12104].next = 23; }))), null);
  });

  t('ENH-720 : une montée trop chère ne se propose pas, la limite se règle dans rules.json', () => {
    const cher = forge(p => { p.lf[12104].cost = [9e9, 0, 0]; }), f = fichier();
    assert.equal(vise(app(cher)), null);
    f.lfRecherchesN2.heuresProd = 1e9;
    assert.equal(vise(appRegles(f, cher)).niveau, 3);
  });

  t('ENH-720 : ce qui ouvre une recherche ne se compare pas au retour des mines', () => {
    const g = app(forge()), c = liste(g)[0];
    assert.equal(g.lfTropLent(Object.assign({}, c, { retour: 1e6 }), 1), false);
    assert.equal(g.lfTropLent(Object.assign({}, c, { retour: 1e6, n2: false }), 1), true);
  });
};
