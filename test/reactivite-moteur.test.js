/* ENH-479 : sur la sauvegarde de Wilfried (9 planètes, huit labos 10), une
   journée simulée appelait `production` 165 000 fois. Deux sources : le
   centre, qui départage à labos égaux par la production, se recalculait pour
   chaque lecture des priorités, même quand seule la recherche visée comptait ;
   et le classement d'une planète relisait goulot et besoin de l'empire jusqu'à
   huit fois. Les résultats ne changent pas : seuls les calculs inutiles
   partent. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const charge = (modif) => {
    const s = fixtureState();
    if(modif) modif(s);
    return loadApp(s, SOIR, ['S', 'centreIndex', 'besoinPriorites', 'prios', 'goulot', 'besoinEmpire', 'sousTenue', 'production', 'vocations'], null, true);
  };

  t('ENH-479 : à labos égaux, le centre reste la planète qui produit le plus', () => {
    const g = charge(s => { s.centre = null; s.planets.forEach(p => { p.b.lab = 10; }); });
    const P = g.S.planets;
    if(P.length < 2) throw new Error('il faut deux planètes');
    // la dernière produit nettement plus : elle l'emporte
    P[P.length - 1].b.metal = 40; P[P.length - 1].b.solar = 40;
    assert.equal(g.centreIndex(true), P.length - 1);
    // un labo plus haut l'emporte, production ou pas
    P[0].b.lab = 11;
    assert.equal(g.centreIndex(true), 0);
  });

  t('ENH-479 : le besoin des priorités ne cherche pas le centre', () => {
    const g = charge(s => { s.centre = null; s.prio = [{kind:'t', k:'astro', lvl:(s.tech.astro || 0) + 1}]; });
    const avant = g.besoinPriorites();
    assert.ok(avant.some(x => x > 0), 'une recherche visée a un coût');
    // chaque lecture des niveaux d'une planète est comptée : chercher le
    // centre les lirait toutes, une liste de coûts de recherche n'en lit aucune
    let lus = 0;
    g.S.planets.forEach(p => { const b = p.b; Object.defineProperty(p, 'b', {get(){ lus++; return b; }, configurable:true}); });
    assert.deepEqual(g.besoinPriorites(), avant);
    assert.equal(lus, 0, `niveaux lus ${lus} fois : le centre a été recherché`);
  });

  t('ENH-479 : goulot et besoin gardés le temps d\'un classement, pas au-delà', () => {
    const g = charge(s => { s.prio = [{kind:'t', k:'astro', lvl:(s.tech.astro || 0) + 3}]; });
    const P = g.S.planets;
    const avant = JSON.stringify(g.besoinEmpire());
    const dedans = g.sousTenue(() => {
      const a = g.besoinEmpire();
      a[0] = 999;
      P.forEach(p => { p.b.metal += 10; });
      return JSON.stringify(g.besoinEmpire());
    });
    assert.equal(dedans, avant, 'dans un classement, la lecture est gardée et protégée');
    assert.notEqual(JSON.stringify(g.besoinEmpire()), avant, 'hors du classement, l\'empire changé se relit');
  });
  t('ENH-503 : pendant un classement, le centre ne se cherche qu\'une fois', () => {
    const g = charge(s => { s.centre = null; s.planets.forEach(p => { p.b.lab = 10; }); });
    const attendu = g.centreIndex();
    let lus = 0;
    const lit = () => { g.S.planets.forEach(p => { const b = p.b; Object.defineProperty(p, 'b', {get(){ lus++; return b; }, configurable:true}); }); };
    const vus = g.sousTenue(() => {
      const a = g.centreIndex();
      lit(); lus = 0;
      const b = g.centreIndex();
      return [a, b, lus];
    });
    assert.deepEqual(vus, [attendu, attendu, 0], 'le second appel ne relit aucune planète');
    lus = 0; g.centreIndex();
    assert.ok(lus > 0, 'hors du classement, le centre se recalcule');
  });
};
