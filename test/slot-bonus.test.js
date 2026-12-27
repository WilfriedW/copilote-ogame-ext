/* ENH-734 : un objet de la boutique donne un emplacement d'expédition pour
   quelques jours. Le « /5 » lu sur la page Flotte restait après sa fin, et le
   panneau proposait une expédition que le jeu refuse. Lancé par test/run.js. */
const fs = require('fs');
const path = require('path');
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, ta, assert, runPage, chargeWorker }) => {
  const H = 3600e3, J = 24 * H, T = new Date(2026, 11, 27, 2, 21, 0).getTime();
  const { slotsExpoBoost } = new Function(fs.readFileSync(path.join(__dirname, '..', 'ids.js'), 'utf8') + '\nreturn { slotsExpoBoost };')();
  /* Le texte est celui de la capture de Wilfried (2026-12-27) ; le balisage,
     celui des objets de la page Empire. */
  const objet = (nom, effet, reste, duree, attr = 'data-tooltip-title') => `<li><div class="item_img" ${attr}="${nom}|&lt;span class=&quot;restTime&quot;&gt;Temps restant : ${reste}&lt;/span&gt;&lt;br /&gt;Phase actuelle : Actif&lt;br /&gt;${effet}&lt;br /&gt;Durée : ${duree}"></div></li>`;
  const SLOT = objet('Slots d`expédition bronze', '+1 slots d`expédition supplémentaires', '2j 5h 29m 48s', '3j');
  const METAL = objet('Booster de métal en or', '+60% de production', '1j 2h 3m 4s', '1s');
  const RESTE = (2 * 86400 + 5 * 3600 + 29 * 60 + 48);

  t('ENH-734 : l\'objet se lit avec son reste et sa durée, parmi les autres', () => {
    assert.deepEqual(slotsExpoBoost(METAL + SLOT + METAL), [{ n: 1, reste: RESTE, duree: 3 * 86400 }]);
    assert.deepEqual(slotsExpoBoost(METAL), []);
    assert.deepEqual(slotsExpoBoost(''), []);
    const code = objet('Slots', '&amp;#43;2 slots d&amp;#96;exp&amp;eacute;dition suppl', '4h 5s', '1s', 'title');
    assert.deepEqual(slotsExpoBoost(code), [{ n: 2, reste: 4 * 3600 + 5, duree: 604800 }], 'encodé deux fois, durée d\'une semaine');
    assert.equal(slotsExpoBoost(SLOT.replace(/Temps restant[^&]*/, '')), null, 'sans fin lisible, on ne conclut rien');
  });

  t('ENH-734 : la Vue d\'ensemble publie la fin, les autres pages rien', () => {
    const lu = (component, buffBar) => runPage({ search: '?page=ingame&component=' + component, buffBar }).envois().find(m => m.type === 'snapshot').data.slotsBoost;
    const b = lu('overview', SLOT);
    assert.equal(b.liste[0].n, 1);
    assert.ok(Math.abs(b.liste[0].fin - (performance.timeOrigin + RESTE * 1000)) <= 31e3);
    assert.equal(b.liste[0].debut, b.liste[0].fin - 3 * J);
    assert.deepEqual(lu('overview', METAL).liste, [], 'plus d\'objet : une liste vide');
    assert.ok(!lu('supplies', SLOT));
    assert.ok(!lu('overview', SLOT.replace(/Temps restant[^&]*/, '')));
  });

  ta('ENH-734 : le relevé garde la lecture la plus récente et la donne au panneau', async () => {
    let stock = { game: { planets: {}, moons: {}, tech: {} } };
    const w = chargeWorker({ get: async () => JSON.parse(JSON.stringify(stock)), set: async o => { stock = { ...stock, ...o }; } });
    const page = slotsBoost => ({ planetId: '101', planetType: 'planet', page: 'overview', planets: [{ id: '101' }], levels: {}, stock: {}, timers: [], moves: [], at: T, slotsBoost });
    const un = { at: T, liste: [{ n: 1, fin: T + J, debut: T - 2 * J }] };
    await w.merge(page(un)); await w.merge(page({ at: T - H, liste: [] })); await w.merge(page(null));
    assert.deepEqual(stock.game.slotsBoost, un, 'un vieil onglet ou une autre page n\'efface rien');
    const g = loadApp(fixtureState(), T, ['S', 'applyGame']);
    g.applyGame({ meta: {}, planets: {}, moves: [], timers: [], slotsBoost: stock.game.slotsBoost });
    assert.deepEqual(g.S.slotsBoost, un);
    await w.merge(page({ at: T + 1, liste: [] }));
    assert.deepEqual(stock.game.slotsBoost.liste, []);
  });

  const etat = (o, enVol = 0) => {
    const s = fixtureState();
    s.tech.astro = 17; s.settings.cls = 'collector'; s.syncAt = T; s.timers = []; s.listeVue = T - 60e3;
    s.moves = [...Array(enVol)].map((_, i) => ({ mission: 15, ret: true, camp: 'own', origin: '1:79:8', dest: '1:7' + i + ':16', arrival: Math.floor(T / 1000) + 3600 + i * (o.pas == null ? 60 : o.pas) }));
    if (o.max) s.slots = { fleet: [enVol, 15], expo: [Math.min(enVol, o.max), o.max], at: o.lu || T - 5 * 60e3 };
    if (o.liste) s.slotsBoost = { at: T, liste: o.liste };
    return loadApp(s, T, ['S', 'expoCap', 'expoEtat', 'expoHtml']);
  };
  const actif = [{ n: 1, fin: T + 2 * J, debut: T - J }], fini = [{ n: 1, fin: T - H, debut: T - H - 3 * J }];

  t('ENH-734 : cinq emplacements pendant l\'objet, quatre dès sa fin', () => {
    const e = etat({ max: 5, liste: actif }, 5).expoEtat(T);
    assert.equal(e.pris + '/' + e.max, '5/5');
    const f = etat({ max: 5, lu: T - 24 * H, liste: fini }, 4).expoEtat(T);
    assert.equal(f.pris + '/' + f.max, '4/4', 'le « /5 » lu hier contenait l\'objet');
    assert.equal(f.lancables, 0);
    assert.equal(etat({ max: 4, liste: fini }).expoCap(), 4, 'lu après la fin : rien à retirer');
  });

  t('ENH-734 : activé depuis la lecture il s\'ajoute, prolongé il ne compte pas deux fois', () => {
    assert.equal(etat({ max: 4, lu: T - 2 * J, liste: actif }).expoCap(), 5);
    assert.equal(etat({ max: 5, lu: T - 2 * J, liste: actif }).expoCap(), 5);
    assert.equal(etat({ liste: actif }).expoCap(), 5, 'page Flotte jamais lue');
    assert.equal(etat({ max: 5 }).expoCap(), 5, 'objet jamais lu : le chiffre du jeu');
  });

  t('ENH-734 : le plan compte les emplacements de l\'heure où il lance', () => {
    const g = etat({ max: 5, liste: actif });
    assert.equal(g.expoCap(17, T + J), 5);
    assert.equal(g.expoCap(17, T + 3 * J), 4);
    assert.equal(g.expoCap(25, T + 3 * J), 5, 'Astrophysique 25 en ajoute un');
  });

  t('ENH-734 : deux expéditions qui rentrent à la même seconde en font deux', () => {
    const g = etat({ max: 5, pas: 0 }, 5);
    g.S.slots.expo[0] = 3; // lu avant les deux derniers départs
    assert.equal(g.expoEtat(T).pris, 5);
  });

  t('ENH-734 : l\'aide de la carte dit d\'où vient l\'emplacement', () => {
    assert.match(JSON.stringify(etat({ max: 5, liste: actif }, 5).expoHtml()), /Dont 1 par un objet de la boutique/);
    assert.ok(!/objet de la boutique/.test(JSON.stringify(etat({ max: 5, liste: fini }, 4).expoHtml())));
  });
};
