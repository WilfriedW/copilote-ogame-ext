/* ENH-409 : les fins de file qui demandent un geste ne sortent plus dans une
   grosse modale verte qui clignote par-dessus le panneau, mais dans un encart
   sobre en bas de Maintenant. Lancé par test/run.js. */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');

module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const W = ['S', 'REFRESH', 'VIEWS', 'mirrorAlerts', 'finisVus'];
  const charge = () => loadApp(fixtureState(), SOIR, W);
  const maintenant = g => { const v = g.VIEWS.today(); g.REFRESH.today(); return { v, finis: lu(g.html().tdFinis || '') }; };

  t('ENH-409 : plus de modale fixe « OK, vu » par-dessus le panneau', () => {
    const html = fs.readFileSync(path.join(ROOT, 'sidepanel.html'), 'utf8');
    assert.ok(!/bigAlert|big-alert/.test(html), 'la modale a quitté la page');
    const css = fs.readFileSync(path.join(ROOT, 'panel.css'), 'utf8');
    assert.ok(!/\.big-alert/.test(css), 'et ses styles avec');
  });

  t('ENH-409 : l\'encart vit en bas de Maintenant, sous Tes priorités', () => {
    const { v } = maintenant(charge());
    const i = v.indexOf('id="tdFinis"');
    assert.ok(i > 0, 'un emplacement pour les fins');
    assert.ok(i > v.indexOf('id="tdPrios"'), 'en bas, après les priorités');
  });

  t('ENH-409 : sans fin en attente, rien ne s\'affiche', () => {
    const { finis } = maintenant(charge());
    assert.equal(finis.trim(), '');
  });

  t('ENH-409 : une fin en attente s\'affiche dans l\'encart, avec « OK, vu »', () => {
    const g = charge();
    g.mirrorAlerts(["Retour d'expédition", 'Mine de métal · Planète mère']);
    const { finis } = maintenant(g);
    assert.match(finis, /Terminé/);
    assert.match(finis, /Retour d'expédition/);
    assert.match(finis, /Mine de métal · Planète mère/);
    assert.match(finis, /data-finok[^>]*>OK, vu</);
    assert.ok(!/big-alert/.test(finis), 'pas l\'ancienne modale');
  });

  t('ENH-409 : « OK, vu » vide la liste partagée et acquitte les minuteurs', () => {
    const g = charge();
    g.mirrorAlerts(["Retour d'expédition"]);
    g.S.ackBefore = 0;
    g.finisVus();
    assert.deepEqual(g.stored().pendingAlerts, [], 'le worker efface notifications et badge');
    assert.ok(g.S.ackBefore >= SOIR, 'les minuteurs finis sont acquittés');
    assert.equal(maintenant(g).finis.trim(), '');
  });

  t('ENH-409 : la liste vidée ailleurs (clic sur la notification) vide l\'encart', () => {
    const g = charge();
    g.mirrorAlerts(["Retour d'expédition"]);
    g.S.ackBefore = 0;
    g.mirrorAlerts([]);
    assert.ok(g.S.ackBefore >= SOIR);
    assert.equal(maintenant(g).finis.trim(), '');
  });
};
