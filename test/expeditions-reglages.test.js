/* ENH-384 : la configuration des expéditions vit sous la liste d'Aujourd'hui ›
   Expéditions, plus dans Outils › Flotte. Lancé par test/run.js. */
module.exports = ({ t, assert, app, lu, JOUR, flotteDExpedition }) => {
  const carteExpeditions = h => {
    const m = h.match(/<div class="carte" data-carte="expeditions">([\s\S]*?)<\/div><div class="carte"|<div class="carte" data-carte="expeditions">([\s\S]*)<\/section>$/);
    return m ? (m[1] || m[2]) : '';
  };

  t('ENH-384 : les volets d\'expédition sont dans Aujourd\'hui › Expéditions, sous la liste', () => {
    const g = app(s => { flotteDExpedition(s); s.tech.astro = 7; }, JOUR);
    const h = lu(g.VIEWS.today());
    const c = carteExpeditions(h);
    for (const cle of ['fl:expo', 'fl:stats']) assert.ok(c.includes(`data-fold="${cle}"`), cle + ' dans la carte Expéditions');
    for (const id of ['expoFret', 'expoRes', 'expoHold', 'expoPf', 'top1', 'expoOut', 'expoNote']) assert.ok(c.includes(`id="${id}"`), id + ' dans la carte Expéditions');
    assert.ok(c.indexOf('id="expoBloc"') < c.indexOf('data-fold="fl:expo"'), 'sous la liste des planètes');
  });

  t('ENH-384 : Outils › Flotte ne porte plus la configuration d\'expédition', () => {
    const g = app(s => { flotteDExpedition(s); s.tech.astro = 7; }, JOUR);
    const h = lu(g.VIEWS.fleet());
    for (const x of ['fl:expo', 'fl:stats', 'fl:calib', 'id="expoFret"', 'id="expoPf"', 'id="expoOut"'])
      assert.ok(!h.includes(x), x + ' a quitté Outils › Flotte');
    assert.ok(/Flotte cible/.test(h) && /data-fold="fl:vol"/.test(h), 'le reste de la page demeure');
  });

  t('ENH-384 : le plafond d\'expédition se calcule dans Aujourd\'hui', () => {
    const g = app(s => { flotteDExpedition(s); s.tech.astro = 7; }, JOUR);
    g.REFRESH.today();
    assert.match(lu(g.html().expoOut || ''), /Métal max/);
    assert.match(lu(g.html().expoNote || ''), /Expéditions simultanées/);
  });

  t('ENH-384 : le bloc Expéditions ne renvoie plus vers Outils › Flotte', () => {
    const g = app(s => { flotteDExpedition(s); s.tech.astro = 7; }, JOUR);
    assert.ok(!/Outils › Flotte/.test(lu(g.expoHtml().html)));
  });

  /* ENH-410 : à l'arrivée, une seule ligne ouverte, la planète du jeu ou à
     défaut la première qui a une expédition ; les réglages fermés. */
  const ouvertes = h => [...h.matchAll(/<details[^>]*?( open)?>\s*<summary data-fold="([^"]+)"/g)].filter(m => m[1]).map(m => m[2]);
  const avecGid = s => { flotteDExpedition(s); s.tech.astro = 7; s.planets.forEach((p, i) => { p.gid = 100 + i; }); };

  /* ENH-483 (accord de Wilfried) : Expéditions n'a plus de lignes par planète ;
     les envois se montrent tous, quelle que soit la planète du jeu. */
  t('ENH-410 : Expéditions n\'ouvre que la ligne de la planète du jeu', () => {
    const g = app(s => { avecGid(s); s.cur = 100; s.__ui = { etats: { 'expo:colo': 'open' } }; }, JOUR);
    const h = g.expoHtml().html;
    assert.match(h, /data-ck="expo:mere"/, 'préalable : une expédition à lancer');
    assert.deepEqual(ouvertes(h).filter(k => k.startsWith('expo:')), [], 'plus de ligne à ouvrir');
  });

  t('ENH-410 : sans expédition sur la planète du jeu, la première qui en a une s\'ouvre, seule', () => {
    const g = app(s => { avecGid(s); s.cur = 101; }, JOUR);
    const h = g.expoHtml().html;
    assert.match(h, /data-ck="expo:mere"/, 'l\'expédition de la mère se voit depuis la colonie');
    assert.ok(!/data-fold="expo:/.test(h), 'sans ligne par planète');
  });

  t('ENH-410 : les réglages d\'expédition sont fermés à l\'arrivée, même ouverts avant', () => {
    const g = app(s => { avecGid(s); s.cur = 100; s.__ui = { etats: { 'fl:expo': 'open', 'fl:stats': 'open', 'fl:calib': 'open' } }; }, JOUR);
    const c = carteExpeditions(lu(g.VIEWS.today()));
    for (const k of ['fl:expo', 'fl:stats']) assert.ok(c.includes(`data-fold="${k}"`), k + ' dessiné');
    assert.deepEqual(ouvertes(c).filter(k => k.startsWith('fl:')), [], 'aucun réglage ouvert');
  });
};
