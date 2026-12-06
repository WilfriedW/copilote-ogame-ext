/* ENH-375 (Geof) : le kit Standard d'une colonisation emporte Robots 10 puis
   Nanites 1, en plus de la base. Lancé par test/run.js. */
module.exports = ({ t, assert, app, lu }) => {
  const BASE = { metal: 8, crystal: 6, deut: 4, solar: 8 };
  const kit = (nom, modif) => app(s => {
    s.colo.kit = nom; s.colo.tr = 'sc'; s.tech.astro = 4; s.tech.computer = 10;
    if (modif) modif(s);
  });
  const somme = (g, lv) => Object.entries(lv).reduce((a, [k, L]) => {
    const c = g.rangeCost(g.B[k], 0, L); return [a[0] + c[0], a[1] + c[1], a[2] + c[2]];
  }, [0, 0, 0]);
  const bloc = g => { g.REFRESH.colony(); return lu(g.html().coFleet || ''); };

  t('ENH-375 : le kit Standard emporte la base, Robots 10 et Nanites 1', () => {
    const F = kit('std').coloFleet();
    assert.deepEqual(F.kit.lv, Object.assign({}, BASE, { robot: 10, nanite: 1 }));
  });

  t('ENH-375 : son coût est calculé, environ 1,42 M / 626 k / 305 k', () => {
    const g = kit('std'), F = g.coloFleet();
    assert.deepEqual(F.kitCost, somme(g, F.kit.lv));
    const [m, c, d] = F.kitCost;
    assert.ok(m > 1.40e6 && m < 1.44e6, 'métal ' + m);
    assert.ok(c > 0.61e6 && c < 0.64e6, 'cristal ' + c);
    assert.ok(d > 0.29e6 && d < 0.32e6, 'deutérium ' + d);
  });

  t('ENH-375 : Ordinateur sous 10, les nanites sortent du kit et le bloc le dit', () => {
    const g = kit('std', s => { s.tech.computer = 9; }), F = g.coloFleet();
    assert.ok(!('nanite' in F.kit.lv), JSON.stringify(F.kit.lv));
    assert.equal(F.kit.lv.robot, 10, 'les robots restent');
    assert.deepEqual(F.kitCost, somme(g, F.kit.lv), 'le coût suit le kit sans nanites');
    assert.ok(/Nanites 1 exclues : Ordinateur 10 requis/.test(bloc(g)), bloc(g));
  });

  t('ENH-375 : Ordinateur 10, rien n\'est exclu', () => {
    assert.ok(!/exclues/.test(bloc(kit('std'))));
  });

  t('ENH-375 : la note liste Robots 10 et Nanites 1, puis l\'ordre conseillé à l\'arrivée', () => {
    const h = bloc(kit('std'));
    assert.ok(/Le kit standard couvre Métal 8, Cristal 6, Deut\. 4, Solaire 8, Robots 10, Nanites 1\./.test(h), h);
    assert.ok(/Ordre conseillé à l'arrivée : Robots 10, puis Nanites 1, puis Solaire 8, Métal 8, Cristal 6, Deut\. 4/.test(h), h);
  });

  t('ENH-375 : les petits transporteurs suivent le nouveau kit, et les grands sont signalés', () => {
    const g = kit('std'), F = g.coloFleet();
    const reste = F.rest[0] + F.rest[1] + F.rest[2];
    assert.equal(F.n, Math.ceil(reste / F.tr.cargoEff));
    assert.ok(F.n > 100, 'plus d\'une centaine de petits : ' + F.n);
    assert.ok(F.grands > 0 && F.grands < F.n, 'les grands en demandent moins : ' + F.grands);
    assert.ok(new RegExp(`${F.grands} grands transporteurs au lieu de ${F.n}`).test(bloc(g)), bloc(g));
  });

  t('ENH-375 : avec des grands transporteurs, pas de conseil de les prendre', () => {
    const g = kit('std', s => { s.colo.tr = 'lc'; });
    assert.ok(!g.coloFleet().grands);
    assert.ok(!/au lieu de/.test(bloc(g)));
  });

  t('ENH-375 : le délai de retour compte l\'accélération des nanites', () => {
    const avec = kit('std').colonyPayback(8), sans = kit('std', s => { s.tech.computer = 9; }).colonyPayback(8);
    assert.ok(avec && sans);
    assert.equal(avec.b.nanite, 1);
    assert.ok(avec.ramp < sans.ramp, `la montée va plus vite avec les nanites : ${avec.ramp} h contre ${sans.ramp} h`);
    assert.ok(avec.upfront > sans.upfront, 'et la mise compte le prix des nanites');
  });

  t('ENH-375 : l\'ancien Standard reste choisissable sous le nom « Léger+ »', () => {
    const F = kit('lightplus').coloFleet();
    assert.equal(F.kit.n, 'Léger+');
    assert.deepEqual(F.kit.lv, Object.assign({}, BASE, { robot: 2 }));
  });

  t('ENH-375 : Léger, Rapide et Avancé ne changent pas', () => {
    assert.deepEqual(kit('light').coloFleet().kit.lv, { metal: 5, crystal: 4, deut: 2, solar: 5 });
    assert.deepEqual(kit('fast').coloFleet().kit.lv, { metal: 12, crystal: 10, deut: 6, solar: 12, robot: 4, shipyard: 2 });
    assert.deepEqual(kit('big').coloFleet().kit.lv, { metal: 15, crystal: 13, deut: 9, solar: 15, robot: 6, shipyard: 4 });
  });
};
