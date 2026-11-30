/* ENH-239 : le mode mineur. La flotte de combat ne sert qu'aux expéditions :
   tout ce qui n'est ni kit, ni soute, ni outil est du surplus, partagé entre
   le remplissage des prochaines expéditions et le ferrailleur.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const WANT = ['fleetTarget', 'flotteCible', 'expoFleet', 'expoCap', 'partageSurplus', 'exposPrevues',
    'valeurFerrailleur', 'mineurReglages', 'modeMineur', 'S', 'SHIP_COST', 'EXPO_XP'];
  /* Trois emplacements (Astrophysique 9), un gros vaisseau, la plus haute
     tranche de points pour que la place sous le plafond se lise bien. */
  const charge = (modifier, rules) => {
    const s = fixtureState();
    s.tech.astro = 9; s.tech.hyperdrive = 6; s.tech.impulse = 6;
    s.settings.top1 = 5e9; s.settings.cls = 'explorer';
    s.planets[0].ships = { lc: 300, pr: 3, ds: 1 };
    s.planets[1].ships = {};
    if (modifier) modifier(s);
    s.planets.forEach(p => { p.stock.at = MIDI; });
    return loadApp(s, MIDI, WANT, undefined, undefined, undefined, rules);
  };
  const regles = over => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    r.modeMineur = Object.assign({}, r.modeMineur, over);
    return r;
  };
  /* Une seule planète : celle qui part en expédition. */
  const seule = (g, ships, mineur) => g.fleetTarget({ planets: [{ id: 'm', ships, prod: 1, besoin: 0, reserve: 0 }],
    nKits: 3, cls: 'explorer', mineur });

  t('ENH-239 : mode coupé, la flotte cible ne change pas', () => {
    const g = charge(s => { s.planets[0].ships.bb = 300; });
    assert.equal(g.modeMineur(), false);
    const r = g.flotteCible(MIDI);
    assert.equal(r.surplus, null);
    // le combat se répartit toujours à parts égales
    assert.ok(r.par.mere.combat.bb > 0 && r.par.colo.combat.bb > 0, JSON.stringify(r.par.colo.combat));
  });

  t('ENH-239 : 3 emplacements et 200 éclaireurs, 4 gardés et 196 en surplus', () => {
    const g = charge();
    const r = seule(g, { lc: 1000, pr: 3, ds: 1, pf: 200 }, { nExpos: 0, margeEclaireurs: 1 });
    const t0 = r.par.m;
    assert.equal(t0.kits.filter(Boolean).length, 3);
    const gardes = (t0.kitShips.pf || 0) + (t0.autres.pf || 0);
    assert.equal(gardes, 4, JSON.stringify({ kit: t0.kitShips, autres: t0.autres }));
    assert.equal(t0.surplus.pf, 196);
    // sans expédition attendue, tout part au ferrailleur
    assert.equal(t0.ferrailleur.pf, 196);
  });

  t('ENH-239 : la marge d\'éclaireurs se règle', () => {
    const g = charge();
    const r = seule(g, { lc: 1000, pr: 3, ds: 1, pf: 200 }, { nExpos: 0, margeEclaireurs: 3 });
    assert.equal(r.par.m.surplus.pf, 194);
  });

  t('ENH-239 : 300 bombardiers, la part que les expéditions absorbent va au remplissage', () => {
    const g = charge();
    const r = seule(g, { lc: 1000, pr: 3, ds: 1, pf: 3, bb: 300 }, { nExpos: 2, margeEclaireurs: 1 });
    const s = r.surplus, t0 = r.par.m;
    // le kit part sans remplissage : la place sous le plafond est mesurée
    const kit = t0.kits[0];
    assert.ok(!kit.ships.bb, JSON.stringify(kit.ships));
    assert.equal(s.places, kit.ptsCap - kit.pts);
    const attendu = Math.min(300, Math.floor(s.places * 2 / g.EXPO_XP.bb));
    assert.ok(attendu > 0 && attendu < 300, 'le cas partage vraiment : ' + attendu);
    assert.equal(t0.remplissage.bb, attendu);
    assert.equal(t0.ferrailleur.bb, 300 - attendu);
    // le surplus reste où il est : aucun bombardier à déplacer
    assert.equal(t0.cible.bb, 300);
  });

  t('ENH-239 : la valeur au ferrailleur suit le taux réglé', () => {
    const base = charge();
    const v = base.valeurFerrailleur({ bb: 10 });
    assert.deepEqual([v.m, v.c, v.d], [175000, 87500, 52500]);
    const g = charge(null, regles({ tauxFerrailleur: 0.5 }));
    const w = g.valeurFerrailleur({ bb: 10 });
    assert.deepEqual([w.m, w.c, w.d], [250000, 125000, 75000]);
  });

  t('ENH-239 : le remplissage prend d\'abord ce qui brûle le moins par point', () => {
    const g = charge();
    // 1 000 points de place : les Traqueurs (premiers de l'ordre) passent devant les Bombardiers
    const r = g.partageSurplus({ bb: 10, bc: 10, pf: 5 }, 1000, 1);
    assert.deepEqual(r.remplissage, { bc: 2 });
    assert.deepEqual(r.ferrailleur, { bb: 10, bc: 8, pf: 5 });
  });

  t('ENH-239 : les réglages se lisent dans rules.json, valeurs absurdes écartées', () => {
    assert.deepEqual(charge().mineurReglages(), { jours: 2, exposParJour: 3, tauxFerrailleur: 0.35, margeEclaireurs: 1 });
    assert.equal(charge(null, regles({ margeEclaireurs: 3 })).mineurReglages().margeEclaireurs, 3);
    assert.deepEqual(charge(null, regles({ jours: -1, tauxFerrailleur: 7, exposParJour: 'x', margeEclaireurs: null })).mineurReglages(),
      { jours: 2, exposParJour: 3, tauxFerrailleur: 0.35, margeEclaireurs: 1 });
  });

  t('ENH-239 : expéditions attendues, sans historique puis avec', () => {
    const g = charge();
    assert.equal(g.exposPrevues(3, MIDI), 18, '3 emplacements × 3 par jour × 2 jours');
    const h = charge(s => {
      s.expoLog = Array.from({ length: 14 }, (_, i) => ({ cle: 'e' + i, at: MIDI - (i + 1) * 12 * 3600e3, aller: MIDI - (i + 1) * 12 * 3600e3, sys: '1:142', de: '1:142:8', dest: '1:142:16', envoi: null }));
    });
    // 14 départs sur 7 jours : 2 par jour, 4 sur l'horizon de 2 jours
    assert.equal(h.exposPrevues(3, MIDI), 4);
    const r = charge(null, regles({ exposParJour: 6 }));
    assert.equal(r.exposPrevues(3, MIDI), 36);
  });

  t('ENH-239 : un vaisseau en vol n\'est pas du surplus avant d\'être posé', () => {
    const g = charge();
    const r = g.fleetTarget({ planets: [{ id: 'm', ships: { lc: 300, pr: 3, ds: 1, pf: 3, bb: 150 }, sol: { lc: 300, pr: 3, ds: 1, pf: 3, bb: 100 },
      prod: 1, besoin: 0, reserve: 0 }], nKits: 3, cls: 'explorer', mineur: { nExpos: 0, margeEclaireurs: 1 } });
    assert.equal(r.par.m.surplus.bb, 150);
    assert.equal(r.par.m.ferrailleur.bb, 100);
    assert.equal(r.surplus.enVol.bb, 50);
  });

  t('ENH-239 : le profil allume le mode, et le surplus ne se déplace pas', () => {
    const g = charge(s => { s.planets[0].ships.cr = 193; s.profil = Object.assign({}, s.profil, { flotteExpo: true }); });
    assert.equal(g.modeMineur(), true);
    // une sauvegarde bricolée n'allume pas le mode
    assert.equal(charge(s => { s.profil = Object.assign({}, s.profil, { flotteExpo: 'oui' }); }).modeMineur(), false);
    const r = g.flotteCible(MIDI);
    assert.ok(r.surplus && r.surplus.ships.cr === 193, JSON.stringify(r.surplus && r.surplus.ships));
    assert.equal(r.par.mere.surplus.cr, 193);
    assert.ok(!r.par.colo.gap.plus.cr, 'aucun croiseur envoyé vers la colonie');
    assert.ok(!r.par.mere.gap.moins.cr, 'ni compté en trop pour un déplacement');
  });

  t('ENH-239 : un kit sans remplissage n\'emporte que noyau et fret', () => {
    const g = charge();
    const k = g.expoFleet({ lc: 300, pr: 3, pf: 3, ds: 1, bb: 300 }, { expoRes: 0, sansRemplissage: true });
    assert.deepEqual(Object.keys(k.ships).sort(), ['ds', 'lc', 'pf', 'pr']);
    assert.equal(k.plein, false);
    const plein = g.expoFleet({ lc: 300, pr: 3, pf: 3, ds: 1, bb: 300 }, { expoRes: 0 });
    assert.ok(plein.ships.bb > 0 && plein.ships.ds === 1, 'hors mode, le remplissage reste et un seul gros vaisseau');
  });
};
