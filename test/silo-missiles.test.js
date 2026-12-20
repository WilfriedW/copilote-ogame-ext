/* ENH-621 : le silo de missiles et les missiles d'interception. Le joueur
   s'est fait raser sa défense par des missiles interplanétaires sans un seul
   missile d'interception : le copilote ne lisait ni ne proposait rien.
   Lancé par test/run.js. */
const fs = require('fs');
const path = require('path');

module.exports = ({ t, assert, loadApp, fixtureState, relie, SOIR }) => {
  const W = ['S', 'simulateDay', 'pickBuildings', 'commandeUrl', 'production', 'VIEWS', 'B', 'levelCost', 'mse',
    'siloVise', 'siloAMonter', 'interceptionsManquantes', 'missilesAuSol', 'addBuilt', 'SHIP_COST', 'shipList', 'chantierHints'];
  /** La mère : défense relevée, chantier libre, stock large, colonie faite. */
  function decor(mod) {
    const s = fixtureState();
    relie(s); s.colo.built = true;
    s.planets.forEach(p => { p.stock.at = SOIR; });
    const p = s.planets[0];
    p.defs = { rl: 50 }; p.def = 50; p.defsAt = SOIR;
    p.stock = { m: 5e6, c: 2e6, d: 1e6, at: SOIR };
    p.ships = { lc: 50, sc: 20, pr: 10 };
    p.cases = { pris: 120, max: 250 };
    Object.assign(p.b, { metal: 30, crystal: 28, deut: 25, solar: 40 });
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  }
  const acts = g => g.simulateDay().sessions.flatMap(x => x.acts);
  const candidats = (g, p) => g.pickBuildings(Object.assign({}, p, { st: [9e6, 9e6, 9e6] }), { T: SOIR, iv: 1.5, goals: [] });

  /* ---------- le niveau visé ---------- */

  t('ENH-621 : le silo visé suit la taille de la planète', () => {
    const g = decor();
    const p = g.S.planets[0];
    p.cases = { pris: 100, max: 130 };
    assert.equal(g.siloVise(p), 2, 'petite planète : le minimum, celui des missiles d\'interception');
    p.cases = { pris: 100, max: 250 };
    assert.equal(g.siloVise(p), 4, '250 cases : un niveau par 60 cases');
    p.cases = { pris: 100, max: 600 };
    assert.equal(g.siloVise(p), 5, 'plafonné');
  });

  t('ENH-621 : le silo visé suit la production de la planète', () => {
    const g = decor(s => { Object.assign(s.planets[0].b, { metal: 1, crystal: 1, deut: 0, solar: 1 }); });
    const p = g.S.planets[0];
    p.cases = { pris: 10, max: 600 };
    assert.equal(g.siloVise(p), 2, 'une planète qui ne paie pas un niveau en 24 h reste au minimum');
  });

  /* ---------- les missiles lus ---------- */

  t('ENH-621 : les missiles d\'interception remplissent le silo, deux places par interplanétaire', () => {
    const g = decor(s => { const p = s.planets[0]; p.b.silo = 3; p.missiles = { abm: 4, ipm: 2 }; p.missilesAt = SOIR; });
    const p = g.S.planets[0];
    const im = g.interceptionsManquantes(p, SOIR);
    assert.equal(im.places, 26, '30 places moins 2 × 2');
    assert.equal(im.manque, 22);
    p.missiles = null;
    assert.equal(g.interceptionsManquantes(p, SOIR), null, 'jamais relevés : rien ne se propose');
    p.missiles = { abm: 0, ipm: 0 }; p.b.silo = 1;
    assert.equal(g.interceptionsManquantes(p, SOIR), null, 'silo 1 : pas de missile d\'interception');
  });

  t('ENH-621 : un missile construit entre au silo, pas dans la défense au sol', () => {
    const g = decor(s => { const p = s.planets[0]; p.missiles = { abm: 3, ipm: 0 }; });
    const p = g.S.planets[0];
    g.addBuilt(p, { abm: 5 });
    assert.deepEqual(p.missiles, { abm: 8, ipm: 0 });
    assert.equal(p.def, 50, 'le total de défense ne bouge pas');
    assert.deepEqual(p.defs, { rl: 50 });
  });

  t('ENH-621 : la page Défense et l\'Empire relèvent les missiles à part', () => {
    const ids = fs.readFileSync(path.join(__dirname, '..', 'ids.js'), 'utf8');
    const { OG_MISSILES, ogNorm, OG_MISSILE_NOMS } = new Function(ids + '\nreturn { OG_MISSILES, ogNorm, OG_MISSILE_NOMS };')();
    assert.deepEqual(OG_MISSILES, { 502: 'abm', 503: 'ipm' });
    assert.equal(OG_MISSILE_NOMS[ogNorm('Missile d\'interception')], 'abm', 'le nom de la file du chantier');
    const content = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
    assert.match(content, /if \(mis\) \{ \(missiles = missiles \|\| \{\}\)\[mis\] = n; return; \}\n\s+def \+= n;/, 'compté avant le total, puis écarté');
    const bg = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
    assert.match(bg, /lv\[502\]/, 'l\'Empire porte les missiles');
    assert.match(bg, /if \(s\.missiles\)/, 'le relevé de page les range');
  });

  /* ---------- le plan ---------- */

  t('ENH-621 : sans silo, le plan propose le Silo de missiles', () => {
    const g = decor(s => { s.planets[0].b.silo = 0; });
    const c = candidats(g, g.S.planets[0]);
    const silo = c.find(o => o.k === 'silo');
    assert.ok(silo, 'silo candidat : ' + c.map(o => o.k).join(', '));
    assert.equal(silo.lvl, 1);
    assert.match(silo.why, /missiles d'interception/);
  });

  t('ENH-621 : silo au niveau visé, ou planète sans défense voulue : plus de silo', () => {
    const g = decor(s => { s.planets[0].b.silo = 4; });
    const p = g.S.planets[0];
    assert.equal(g.siloAMonter(p), null, 'niveau 4 visé sur 250 cases : atteint');
    p.b.silo = 0; p.defPalier = 'off';
    assert.equal(g.siloAMonter(p), null, '« Pas de défense ici »');
    assert.ok(!candidats(g, p).some(o => o.k === 'silo'));
  });

  t('ENH-621 : silo au niveau 2 sans missile : une carte de missiles d\'interception, sur la case 502', () => {
    const g = decor(s => { const p = s.planets[0]; p.b.silo = 2; p.missiles = { abm: 0, ipm: 0 }; p.missilesAt = SOIR; });
    const a = acts(g).find(x => x.p === 0 && x.ships && x.ships.abm);
    assert.ok(a, 'carte attendue : ' + acts(g).filter(x => x.p === 0).map(x => x.what).join(' | '));
    assert.equal(a.kind, 'def', 'rangée sous Défense');
    assert.equal(a.ships.abm, 20, '10 places par niveau');
    assert.deepEqual(a.cost, [160000, 0, 40000], '8 000 métal et 2 000 deutérium chacun');
    assert.match(a.what, /20 missiles d'interception/);
    assert.match(g.commandeUrl(a), /component=defenses.*openTech=502&cpnombre=20/);
  });

  t('ENH-621 : silo plein : plus de carte de missiles', () => {
    const g = decor(s => { const p = s.planets[0]; p.b.silo = 2; p.missiles = { abm: 20, ipm: 0 }; p.missilesAt = SOIR; });
    assert.ok(!acts(g).some(x => x.p === 0 && x.ships && x.ships.abm));
  });

  t('ENH-621 : des missiles en file ne se redemandent pas', () => {
    const g = decor(s => {
      const p = s.planets[0]; p.b.silo = 2; p.missiles = { abm: 0, ipm: 0 }; p.missilesAt = SOIR;
      p.fileChantier = { at: SOIR, lots: [{ id: 502, nom: 'Missile d\'interception', n: 20 }], uniteFin: SOIR + 60e3, fileFin: SOIR + 3600e3 };
    });
    const p = g.S.planets[0];
    const im = g.interceptionsManquantes(p, SOIR);
    assert.equal(im.file, 20);
    assert.equal(im.manque, 0);
  });

  t('ENH-621 : Outils › Défense dit le silo et ses missiles', () => {
    const g = decor(s => { const p = s.planets[0]; p.b.silo = 2; p.missiles = { abm: 5, ipm: 0 }; p.missilesAt = SOIR; });
    const h = g.VIEWS.defense();
    assert.match(h, /Silo de missiles 2 sur 4 visés/);
    assert.match(h, /5 missiles d&#39;interception sur 20 places|5 missiles d'interception sur 20 places/);
  });

  /* ISS-631 : la carte du silo ouvrait la page Ressources ; il est sur Installations. */
  t('ISS-631 : silo, terraformeur, dépôt et dock ouvrent la page Installations', () => {
    const g = decor(s => { s.planets[0].b.silo = 0; });
    for (const k of ['silo', 'terra', 'depot', 'dock', 'robot']) {
      const url = g.commandeUrl({ kind: 'b', k, lvl: 1, p: 0 });
      assert.match(url, /component=facilities/, k + ' : ' + url);
    }
    for (const k of ['metal', 'solar', 'smetal']) assert.match(g.commandeUrl({ kind: 'b', k, lvl: 1, p: 0 }), /component=supplies/, k);
  });
};
