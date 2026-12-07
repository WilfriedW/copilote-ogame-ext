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
};
