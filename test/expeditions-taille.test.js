/* Taille d'expédition (2026-12-11, retour de Wilfried) : la ligne « Points du
   n°1 » disparaît quand le classement public les donne ; les explications
   passent dans un ⓘ ; et un chiffre tapé dans un champ ne recalcule plus le
   plan d'un trait. Lancé par test/run.js. */
module.exports = ({ t, ta, assert, loadApp, fixtureState, SOIR }) => {
  const WANT = ['S', 'expoReglagesHtml', 'poseApi', 'changed', 'planPlusTard', 'dernierPlan', 'simulateDay', 'journeeSimulee'];
  const charge = () => loadApp(fixtureState(), SOIR, WANT, null, true);

  /* Wilfried (2026-12-11) : le ⓘ disait que le réglage ne servirait plus,
     donc plus de ligne du tout. Le plafond suit le classement public, et à
     défaut le dernier choix gardé dans les réglages. */
  t('Taille d\'expédition : plus de ligne « Points du n°1 », classement lu ou non', () => {
    const g = charge();
    assert.ok(!/data-set="top1"|Points du n°1 de l'univers/.test(g.expoReglagesHtml()), 'sans classement lu');
    g.poseApi({ scores: { 1: [150e6, 1], 2: [3e6, 2] }, at: SOIR });
    assert.ok(!/data-set="top1"|Points du n°1 de l'univers/.test(g.expoReglagesHtml()), 'classement lu');
  });

  t('Taille d\'expédition : les explications vivent dans un ⓘ, plus sous les champs', () => {
    const h = charge().expoReglagesHtml().split('<details')[1];
    for (const k of ['expoFret', 'expoRes', 'expoHold']) {
      const champ = h.split(`data-set="${k}"`)[0].split('<label').pop();
      assert.ok(/class="infob"/.test(champ), k + ' : un ⓘ à côté du nom');
    }
    assert.ok(!/<span class="note">/.test(h.split('<div class="bascules">')[0]), 'aucune note sous les champs');
    assert.ok(/id="expoNote"/.test(h.split('</summary>')[0]), 'l\'estimation du plafond dans le ⓘ du titre');
  });

  ta('Taille d\'expédition : un réglage changé se garde tout de suite, le plan suit par tranches', async () => {
    const decoupe = f => { global.requestAnimationFrame = f => setTimeout(f, 0); try { return f(); } finally { delete global.requestAnimationFrame; } };
    const vivant = setInterval(() => {}, 1000);
    try {
      const g = charge();
      const avant = g.simulateDay();
      g.S.settings.expoFret = 777;
      decoupe(() => g.changed());
      assert.equal(g.dernierPlan(), avant, 'pas de plan d\'un trait au clic');
      await new Promise(ok => decoupe(() => g.planPlusTard(ok)));
      assert.notEqual(g.dernierPlan(), avant, 'le plan du nouvel état arrive ensuite');
      // deux demandes de suite : le dessin de la première n'est pas perdu
      const vus = [];
      await new Promise(ok => decoupe(() => { g.S.settings.expoFret = 778; g.planPlusTard(() => vus.push('a')); g.planPlusTard(() => { vus.push('b'); if(vus.length >= 3) ok(); }); }));
      // les deux se dessinent, et le dernier repasse sur le plan de l'état neuf (ISS-524)
      assert.deepEqual(vus, ['a', 'b', 'b']);
    } finally { clearInterval(vivant); }
  });
};
