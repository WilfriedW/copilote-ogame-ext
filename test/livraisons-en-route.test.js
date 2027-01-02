/* ENH-311 : demande de Wilfried (2026-12-01). Un transport envoyé d'une
   planète à l'autre disparaissait de Maintenant au départ, et rien ne
   rappelait pour quel chantier il volait. Maintenant garde une carte
   « Livraison en route » sous la planète qui reçoit, jusqu'à l'arrivée.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const pagePlan = require('./page-lue');
  const W = ['S', 'simulateDay', 'REFRESH', 'VIEWS', 'livraisonsEnRoute', 'actHtml', 'envoiPrepare', 'envoisSuivis', 'mouvements', 'livPourRecoit', 'DEF'];
  const H = 3600e3, HOST = 's1-fr.ogame.gameforge.com';
  /* Un convoi de Colonie vers la planète mère, `dans` ms après le relevé. */
  const convoi = (at, dans, o) => Object.assign({ id: '77', mission: 3, ret: false, arrival: Math.round((at + dans) / 1000), camp: 'own', hostile: false,
    origin: '1:142:6', dest: '1:142:8', originName: 'Colonie', destName: 'Planète mère', ships: { lc: 30 }, cargo: [300000, 200000, 50000] }, o);
  const charge = (modifier, now, plus) => {
    const s = fixtureState(), at = now == null ? SOIR : now;
    s.host = HOST;
    s.planets.forEach((p, i) => { p.stock.at = at; p.gid = String(101 + i); });
    // la planète mère à sec : le convoi est ce qui finance son prochain chantier
    s.planets[0].stock = { m: 20000, c: 5000, d: 1000, at };
    if (modifier) modifier(s, at);
    return loadApp(s, at, W.concat(plus || []));
  };
  const maintenant = g => { g.VIEWS.today(); g.REFRESH.today(); return lu(g.html().tdNow || ''); };
  const cartes = h => [...h.matchAll(/<li class="livraison"[^>]*>[\s\S]*?<\/li>/g)].map(x => x[0]);
  /* La ligne d'une planète dans Maintenant : son résumé et son corps. */
  const ligne = (h, id, cle = 'maintenant') => {
    const i = h.indexOf(`data-fold="${cle}:${id}"`);
    if (i < 0) return null;
    const fin = h.indexOf('</details>', i);
    return { sum: h.slice(i, h.indexOf('</summary>', i)), corps: h.slice(i, fin) };
  };

  t('une livraison en route se range dans En cours, pas dans À faire (2026-12-21)', () => {
    const g = charge((s, at) => { s.moves = [convoi(at, 2 * H)]; });
    const h = pagePlan(g);
    assert.equal(cartes(h.partout('afaire')).length, 0, 'rien à lancer avant l\'arrivée');
    assert.equal(cartes(lu(h.partout('encours'))).length, 1, 'elle est en cours');
  });

  t('ENH-311 : un convoi en vol fait une carte sous la planète qui reçoit', () => {
    const g = charge((s, at) => { s.moves = [convoi(at, 2 * H)]; });
    const l = g.livraisonsEnRoute(g.simulateDay(), SOIR);
    assert.equal(l.length, 1, 'un convoi, une livraison');
    assert.equal(l[0].p, 0, 'rangée sous la planète mère');
    assert.ok(l[0].chantier, 'le chantier que le convoi finance est nommé');
    assert.match(l[0].chantier.what, /Centrale électrique solaire/);
    const h = maintenant(g), mere = ligne(h, 'mere');
    assert.ok(mere, 'la planète mère a sa ligne dans En cours : ' + h.slice(0, 600));
    const c = cartes(pagePlan(g).section('Planète mère', 'encours')).map(lu);
    assert.equal(c.length, 1, 'la carte est sous sa planète : ' + mere.corps.slice(0, 800));
    assert.ok(c[0].includes('Livraison en route'), c[0]);
    assert.ok(c[0].includes('Colonie'), 'elle dit d\'où : ' + c[0]);
    assert.match(c[0], /300.000 métal/, 'elle dit quoi : ' + c[0]);
    assert.match(c[0], /data-impact="\d+"/, 'le compte à rebours de l\'arrivée');
    assert.ok(/À l.arrivée/.test(c[0]) && c[0].includes('Centrale électrique solaire'), 'et le chantier à lancer : ' + c[0]);
    assert.match(c[0], /data-go="[^"]*openTech=\d+&cpvise=\d+/, 'le lien ouvre la case du chantier');
    assert.match(mere.sum, /\d+ en cours/, 'le résumé de la ligne le dit replié : ' + mere.sum);
  });

  t('ENH-311 : la carte de livraison ne compte pas dans le chiffre de sa planète', () => {
    const g = charge((s, at) => { s.moves = [convoi(at, 2 * H)]; }), h = pagePlan(g);
    assert.equal(cartes(h.tout).length, 1, 'préalable : une carte de livraison');
    const n = +((/À faire <span>(\d+)/.exec(h.section('Planète mère', 'afaire')) || [])[1] || 0);
    assert.ok(n > 0, 'préalable : des cartes à lancer');
    assert.match(h.planete('Planète mère').split('</summary>')[0], new RegExp(`class="pl-afaire[^"]*"[^>]*>${n}<`));
  });

  t('ENH-311 : ni arrivé, ni hostile, ni expédition, ni retour, ni sans cargaison', () => {
    for (const [nom, o, dans] of [
      ['arrivé', {}, -60e3], ['hostile', { hostile: true, camp: 'hostile' }, 2 * H], ['expédition', { mission: 15, dest: '1:142:16' }, 2 * H],
      ['retour', { ret: true }, 2 * H], ['vide', { cargo: [0, 0, 0] }, 2 * H], ['allié', { camp: 'neutral', origin: '3:3:3' }, 2 * H]]) {
      const g = charge((s, at) => { s.moves = [convoi(at, dans, o)]; });
      assert.equal(g.livraisonsEnRoute(g.simulateDay(), SOIR).length, 0, nom);
    }
  });

  t('ENH-311 : Stationner livre aussi, et sans chantier prévu la carte le dit', () => {
    const g = charge((s, at) => { s.planets[0].stock = { m: 9e9, c: 9e9, d: 9e9, at }; s.moves = [convoi(at, 2 * H, { mission: 4, cargo: [1000, 0, 0] })]; });
    const l = g.livraisonsEnRoute(g.simulateDay(), SOIR);
    assert.equal(l.length, 1, 'Stationner porte une charge');
    const h = maintenant(g), c = cartes(h);
    assert.equal(c.length, 1);
    if (!l[0].chantier) assert.match(c[0], /rejoint le stock/, c[0]);
  });

  t('ENH-311 : ouvrir une carte de transport de Maintenant retient l\'envoi', () => {
    const g = charge();
    const a = { kind: 'transfer', q: 'Flotte · Colonie', what: 'Transporter', p: 1, dest: '1:142:8', mission: 3, ships: { lc: 2 }, res: [5000, 0, 0], dur: 600, end: SOIR + 600e3 };
    const html = g.actHtml(a, true);
    const m = html.match(/data-envoi="([^"]+)"/);
    assert.ok(m, 'la carte porte son envoi : ' + html);
    const e = JSON.parse(lu(m[1]));
    assert.equal(e.de, '1:142:6');
    assert.equal(e.dest, '1:142:8');
    assert.deepEqual(e.charge, [5000, 0, 0]);
    // une carte sans charge (un aller à vide) n'a rien à rappeler
    assert.ok(!/data-envoi/.test(g.actHtml(Object.assign({}, a, { res: [0, 0, 0] }), true)));
  });
  t('ENH-311 : un lot de défense livré depuis la page Défense se nomme sur la carte', () => {
    const g = charge((s, at) => { s.moves = [convoi(at, 2 * H)]; });
    // la page Flotte a dit, juste avant l'envoi, ce que la charge vient payer
    g.livPourRecoit([{ gid: '101', tech: 406, n: 20, at: SOIR - 60e3 }], SOIR);
    const l = g.livraisonsEnRoute(g.simulateDay(), SOIR);
    assert.equal(l[0].chantier.kind, 'def', 'le lot, pas le plan : ' + l[0].chantier.what);
    assert.equal(l[0].chantier.what, '20 ' + g.DEF.pt.p);
    const c = cartes(maintenant(g))[0];
    assert.ok(c.includes('20 ' + g.DEF.pt.p), c);
    assert.match(c, /data-go="[^"]*component=defenses[^"]*openTech=406&cpnombre=20/, 'le clic ouvre la case, le nombre posé : ' + c);
    // un lot demandé pour une autre planète, ou trop vieux, ne compte pas
    const autre = charge((s, at) => { s.moves = [convoi(at, 2 * H)]; });
    autre.livPourRecoit([{ gid: '102', tech: 406, n: 20, at: SOIR - 60e3 }, { gid: '101', tech: 406, n: 5, at: SOIR - 30 * H }], SOIR);
    const la = autre.livraisonsEnRoute(autre.simulateDay(), SOIR)[0];
    assert.notEqual(la.chantier.kind, 'def', la.chantier.what);
    // un relevé illisible ne s'accueille pas
    autre.livPourRecoit([{ gid: '<b>', tech: 406, n: 3, at: SOIR }, { gid: '101', tech: 999, n: 3, at: SOIR }, null], SOIR);
    assert.equal(autre.S.livPour.length, 1, JSON.stringify(autre.S.livPour));
  });

  /* Cas de Wilfried (2026-12-08) : il a fait venir à la main le métal et le
     deutérium d'une Usine de nanites 2 qu'il s'était posée en priorité. Le
     vol lu dans le jeu se rattachait au premier chantier du plan, qui n'était
     pas celui-là : le « pourquoi » du vol se perdait. */
  t('Livrer tout le manque : un vol envoyé à la main nomme la priorité posée sur la planète qui reçoit', () => {
    const g = charge((s, at) => {
      s.moves = [convoi(at, 2 * H)];
      const mere = s.planets[0];
      s.prio = [{ kind: 'b', pid: mere.id, k: 'nanite', lvl: (mere.b.nanite || 0) + 1 }];
    });
    const [l] = g.livraisonsEnRoute(g.simulateDay(), SOIR);
    assert.ok(l && l.chantier, 'un chantier nommé');
    assert.match(l.chantier.what, /nanites/i, 'la priorité du joueur, pas la devinette du plan : ' + l.chantier.what);
    assert.equal(l.chantier.kind, 'b');
    const c = cartes(maintenant(g))[0];
    assert.match(c, /data-go="[^"]*openTech=15&cpvise=\d+/, 'le lien ouvre l\'Usine de nanites : ' + c);
  });

  /* ISS-769 : capture de Wilfried (2027-01-01), « on voit pas les couleurs et en
     plus on a les chiffres version longue ». */
  t('ISS-769 : la livraison en route écrit des montants courts et colorés, l\'exact au survol', () => {
    const g = charge((s, at) => { s.moves = [convoi(at, 2 * H, { cargo: [3247915, 1512229, 257899] })]; });
    const c = cartes(maintenant(g))[0], vu = c.replace(/<[^>]*>/g, '');
    assert.match(vu, /3,2 M métal · 1,5 M cristal · 257 k deut/, vu);
    assert.match(c, /class="c-m" title="3.247.915"/, 'l\'exact au survol : ' + c);
    assert.match(c, /Charge exacte : 3.247.915 métal/, 'et derrière le ⓘ : ' + c);
  });
  t('ISS-769 : un redessin automatique rejoue la passe de couleurs', () => {
    const g = charge((s, at) => { s.moves = [convoi(at, 2 * H)]; s.timers = [{ id: 'x', kind: 'f', k: 'f', end: at + 60e3, done: false }]; }, undefined,
      ['cartesSync', 'tickTimers', 'document']);
    let passes = 0;
    g.document.createTreeWalker = () => { passes++; return { nextNode: () => null }; };
    g.cartesSync();
    assert.ok(passes > 0, 'le battement de 30 s dessine puis appelle cartesSync');
    passes = 0;
    g.S.timers[0].end = SOIR - 1;
    g.tickTimers();
    assert.ok(passes > 0, 'la fin d\'un minuteur');
  });
};
