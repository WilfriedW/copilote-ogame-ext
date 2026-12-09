/* ENH-446 : le chemin engagé d'une cible et sa dérive. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'suisChemins', 'cleCible', 'ciblesEnRetard', 'cheminOut', 'cheminIn', 'deriveHtml', 'prevuResume'];
  const H = 3600e3, NOW = SOIR;
  const charge = mod => { const s = fixtureState(); s.planets.forEach(p => { p.stock.at = SOIR; }); s.prio = [{ kind: 'b', pid: 'mere', k: 'lab', lvl: 10 }]; if (mod) mod(s); return loadApp(s, SOIR, W); };
  const chemin = (fin, etapes) => [{ kind: 'b', pid: 'mere', k: 'lab', lvl: 10, p: 0, fin, etapes: etapes || [] }];
  let stamp = 0;
  const releve = (g, fin, etapes) => g.suisChemins(chemin(fin, etapes), NOW, ++stamp, NOW + 72 * H).suivi['b|mere|lab|10'];

  t('ENH-446 : la première fin vue est engagée', () => {
    const g = charge();
    const s = releve(g, NOW + 20 * H);
    assert.equal(g.S.chemin['b|mere|lab|10'].fin, NOW + 20 * H);
    assert.equal(s.etat, 'heure');
  });

  t('ENH-446 : 1 h de décalage ne change rien, 3 h passent en retard au 2e relevé', () => {
    const g = charge();
    releve(g, NOW + 20 * H);
    assert.equal(releve(g, NOW + 21 * H).etat, 'heure');
    assert.equal(releve(g, NOW + 21 * H).etat, 'heure', 'dans la bande morte, même deux fois');
    assert.equal(releve(g, NOW + 23 * H).etat, 'heure', '1er relevé à +3 h : pas encore');
    const s = releve(g, NOW + 23 * H);
    assert.equal(s.etat, 'retard', '2e relevé : en retard');
    assert.equal(s.ecart, 3 * H);
    assert.equal(g.ciblesEnRetard(), 1, 'le compteur de l\'onglet');
  });

  t('ENH-446 : revenir sous +1 h remet à l\'heure, après deux relevés', () => {
    const g = charge();
    releve(g, NOW + 20 * H); releve(g, NOW + 23 * H); releve(g, NOW + 23 * H);
    assert.equal(releve(g, NOW + 21.5 * H).etat, 'retard', 'entre +1 h et +2 h : l\'hystérésis le garde en retard');
    assert.equal(releve(g, NOW + 20.5 * H).etat, 'retard', '1er relevé sous +1 h');
    assert.equal(releve(g, NOW + 20.5 * H).etat, 'heure', '2e : à l\'heure');
  });

  t('ENH-446 : un même calcul relu ne compte qu\'une fois', () => {
    const g = charge();
    g.suisChemins(chemin(NOW + 20 * H), NOW, 'a', NOW + 72 * H);
    g.suisChemins(chemin(NOW + 23 * H), NOW, 'b', NOW + 72 * H);
    const s = g.suisChemins(chemin(NOW + 23 * H), NOW, 'b', NOW + 72 * H).suivi['b|mere|lab|10'];
    assert.equal(s.etat, 'heure');
  });

  t('ENH-446 : un retour d\'expédition chargé met en avance', () => {
    const g = charge();
    releve(g, NOW + 20 * H);
    assert.equal(releve(g, NOW + 16 * H).etat, 'avance');
  });

  t('ENH-446 : un convoi engagé qui n\'est pas parti est nommé', () => {
    const g = charge();
    releve(g, NOW + 20 * H, [{ type: 'convoi', at: NOW - H, de: 1, quoi: 'x' }]);
    const plus = [{ type: 'convoi', at: NOW + 5 * H, de: 1, quoi: 'x' }];
    releve(g, NOW + 24 * H, plus);
    const s = releve(g, NOW + 24 * H, plus);
    assert.equal(s.etat, 'retard');
    const h = g.deriveHtml(chemin(NOW + 24 * H)[0], s);
    assert.match(h, /en retard de 4 h/, h);
    assert.match(h, /Le convoi depuis .* n'est pas parti/, h);
    assert.match(h, /data-chemin-prendre="b\|mere\|lab\|10"/, h);
  });

  t('ENH-446 : une cible retirée oublie son chemin', () => {
    const g = charge();
    releve(g, NOW + 20 * H);
    g.suisChemins([], NOW, ++stamp, NOW + 72 * H);
    assert.deepEqual(g.S.chemin, {});
  });

  t('ENH-446 : le chemin engagé voyage par gid', () => {
    const g = charge(s => { s.planets[0].gid = '101'; s.planets[1].gid = '102'; });
    releve(g, NOW + 20 * H, [{ type: 'convoi', at: NOW + H, de: 1, quoi: 'x' }]);
    const out = g.cheminOut(g.S.chemin);
    assert.ok(out['b|101|lab|10'], Object.keys(out).join());
    assert.equal(out['b|101|lab|10'].etapes[0].de, '102');
    assert.deepEqual(g.cheminIn(out), g.S.chemin, 'aller-retour');
  });
};
