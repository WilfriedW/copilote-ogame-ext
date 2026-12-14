/* ENH-464 : sur une planète à deut (groupe ENH-436), la mine de deutérium
   montait toujours après le métal : en rentabilité pure, elle reste deux à
   trois niveaux dessous, même au froid. Cas réel de Wilfried : colonie à deut
   M5 / C4 / D3, la carte proposait Mine de métal 6. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'pickBuildings', 'stockNow', 'mineDuGroupeEnRetard'];
  const regles = mod => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    const g = r.regles.find(x => x.id === 'RES_MINE_GROUPE');
    if (g && mod) mod(g);
    return r;
  };
  const charge = (b, mod, modRegle) => {
    const s = fixtureState();
    const c = s.planets[1];
    c.coords = '1:142:12'; c.tmax = -20;
    Object.assign(c.b, { metal: 5, crystal: 4, deut: 3, solar: 10, robot: 2 }, b);
    c.stock = { m: 6000, c: 6000, d: 3000, at: SOIR };
    if (mod) mod(s);
    return loadApp(s, SOIR, W, undefined, undefined, undefined, regles(modRegle));
  };
  /* Les mines candidates de la colonie, dans l'ordre où le plan les essaie. */
  const mines = g => {
    const p = g.S.planets[1];
    return g.pickBuildings(Object.assign({}, p, { st: g.stockNow(p) }), { T: SOIR, iv: 2, goals: [] })
      .filter(o => ['metal', 'crystal', 'deut'].includes(o.k));
  };

  t('ENH-464 : planète à deut M5 / C4 / D3, la mine de deutérium passe devant', () => {
    const l = mines(charge());
    assert.equal(l[0] && l[0].k, 'deut', l.map(o => o.k).join(','));
    assert.equal(l[0].lvl, 4);
    assert.match(l[0].why, /groupe deutérium/);
  });
  t('ENH-464 : mine de deutérium à la hauteur de la plus haute, rien n\'est poussé', () => {
    /* ENH-586 : par défaut, la mine du groupe vise un niveau d'avance ;
       à écart 0, la règle d'ENH-464 (rattraper seulement) reste. */
    const g = charge({ deut: 5 }, null, r => { r.parametres.ecart = 0; });
    assert.equal(g.mineDuGroupeEnRetard(g.S.planets[1]), null);
  });
  t('ENH-464 : le groupe choisi dans Réglages l\'emporte sur la position', () => {
    const g = charge({ metal: 4, crystal: 5, deut: 3 }, s => { s.settings.grpPl = { colo: 'metal' }; });
    assert.equal(g.mineDuGroupeEnRetard(g.S.planets[1]).k, 'metal');
    assert.equal(mines(g)[0].k, 'metal');
  });
  t('ENH-464 : l\'écart permis se règle dans rules.json', () => {
    const g = charge(null, null, r => { r.parametres.ecart = 2; });
    assert.equal(g.mineDuGroupeEnRetard(g.S.planets[1]), null);
    assert.notEqual(mines(g)[0].k, 'deut', 'retour au classement par rentabilité');
  });
  t('ENH-464 : règle coupée, le classement par rentabilité reprend (témoin)', () => {
    const g = charge(null, null, r => { r.actif_par_defaut = false; });
    assert.notEqual(mines(g)[0].k, 'deut');
  });
};
