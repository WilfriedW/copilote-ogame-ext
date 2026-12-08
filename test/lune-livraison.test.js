/* Sur une lune, la page d'un bâtiment propose de se faire livrer. Une lune ne
   produit rien et garde un stock presque vide : c'est tout le coût qui
   manque, et une seule planète l'a rarement (constaté par Wilfried le
   2026-12-01 : base lunaire 4 → 5, 320K/640K/320K, et aucune planète n'avait
   320K de deutérium). La livraison se partage alors entre planètes, comme un
   lot de défense (ENH-275). Lancé par test/run.js. */
module.exports = ({ t, assert, runPage }) => {
  const LUNE = '33671991';
  // Base lunaire, niveau 4 → 5
  const BASE = [['resource metal icon insufficient tooltip js_hideTipOnMobile', 320000],
    ['resource crystal icon insufficient tooltip js_hideTipOnMobile', 640000],
    ['resource deuterium icon insufficient tooltip js_hideTipOnMobile', 320000]];
  const donneuse = (n, st, lc, o = {}) => ({ n, st, lc, sc: 0, sec: [600, 900], f: [0, 0], cp: '336' + n.length,
    vers: '1:88:4', mission: 3, t: 3, ...o });
  // l'empire de la capture : la mère a tout sauf le deutérium, une colonie en a un peu
  const DONS = [donneuse('HQ', [27e6, 4.2e6, 125000], 1599, { sec: [20, 20], cp: '33657643' }),
    donneuse('C 90 3', [335000, 360000, 216000], 248, { sec: [1800, 2400], cp: '33662252' }),
    donneuse('M 79 8', [2.9e6, 933000, 81000], 139, { sec: [3600, 4800], cp: '33659673' })];
  // une lune ne produit rien : le panneau ne publie pas son débit
  const SKIN = { hints: {}, rates: {}, lean: false, cargo: [25000, 5000], donors: { [LUNE]: DONS } };
  const lunePage = (skin, o = {}) => {
    const r = runPage({ planetId: LUNE, planetType: 'moon', skin, search: '?page=ingame&component=facilities',
      tiles: [41], niveaux: { 41: 4 }, stock: [0, 0, 0], ...o });
    r.detailArrive(41, BASE);
    return r;
  };

  t('lune : personne ne couvre seul, la livraison se partage, un bouton par planète', () => {
    const r = lunePage(SKIN);
    const v = r.read();
    assert.ok(/^Livré en 30m depuis HQ \+ C 90 3$/m.test(v.eta || ''), v.eta);
    const liens = r.liens();
    assert.equal(liens.length, 2, 'la troisième n\'a plus rien à donner : ' + JSON.stringify(liens));
    // la plus proche d'abord : la mère donne tout son deutérium, la suivante le reste
    assert.ok(/cp=33657643/.test(liens[0].href) && /cpcharge=320000-640000-125000(&|$)/.test(liens[0].href), liens[0].href);
    assert.ok(/cpcharge=0-0-195000(&|$)/.test(liens[1].href), liens[1].href);
    assert.ok(liens.every(x => /type=3(&|$)/.test(x.href)), 'chaque part vise la lune');
    // chaque part emporte le chantier qu'elle paie : la première arrivée le pose
    assert.ok(liens.every(x => new RegExp('cpprio=' + LUNE + '-41-5(&|$)').test(x.href)), liens.map(x => x.href).join('\n'));
  });

  t('lune : une planète qui couvre seule livre comme sur une planète, charge au bouton', () => {
    const riche = { ...SKIN, donors: { [LUNE]: [donneuse('HQ', [27e6, 4.2e6, 900000], 1599, { sec: [20, 20] })] } };
    const v = lunePage(riche).read();
    assert.ok(/^Livré en 1m depuis HQ$/m.test(v.eta || ''), v.eta);
    assert.ok(/^→ Livrer 320K métal, 640K cristal, 320K deutérium · /.test(v.etaLinkText || ''), v.etaLinkText);
    assert.ok(/type=3(&|$)/.test(v.etaLink) && /cpprio=33671991-41-5(&|$)/.test(v.etaLink), v.etaLink);
  });

  // 2026-12-08, choix de Wilfried : une planète partage aussi (planete-livraison.test.js)
  t('sur une planète, un bâtiment que personne ne couvre seul se partage aussi', () => {
    const r = lunePage({ ...SKIN, donors: { [LUNE]: DONS } }, { planetType: 'planet' });
    assert.equal(r.liens().length, 2, JSON.stringify(r.liens()));
    // ENH-315 : le message « aucune planète » ne parle que d'un lot de défense
    assert.ok(!/Aucune planète/.test(r.read().eta || ''), r.read().eta);
  });

  /* Repris des vérifications du partage des lots de défense (ENH-275) :
     depuis ENH-315, seule la lune partage encore. */
  t('lune : le partage prend le moins de planètes possible', () => {
    const petites = [1, 2, 3, 4, 5, 6].map(i => donneuse('P' + i, [60000, 120000, 60000], 10, { cp: '3360' + i }));
    const r = lunePage({ ...SKIN, donors: { [LUNE]: [...petites, donneuse('Grosse', [300000, 600000, 300000], 60, { cp: '33690' })] } });
    const liens = r.liens();
    assert.equal(liens.length, 2, liens.map(x => x.txt).join(' | '));
    assert.ok(/cp=33690/.test(liens[0].href), 'la grosse d\'abord');
  });

  t('lune : un partage qui ne couvre pas tout le dit', () => {
    const v = lunePage({ ...SKIN, donors: { [LUNE]: [donneuse('Proche', [100000, 0, 50000], 60)] } }).read();
    assert.ok(/^Livrable en partie depuis Proche \(il manquerait encore 220K métal, 640K cristal, 270K deutérium\)$/m.test(v.eta || ''), v.eta);
  });

  t('lune : le deutérium du vol reste au sol, la soute borne la part', () => {
    // 2 GT seulement, chacun brûle 1 000 deut. : 48 000 de charge au plus
    const liens = lunePage({ ...SKIN, donors: { [LUNE]: [donneuse('Proche', [500000, 0, 2000], 2, { f: [1000, 0] })] } }).liens();
    assert.equal(liens.length, 1);
    assert.ok(/cpcharge=48000-0-0(&|$)/.test(liens[0].href) && /am203=2(&|$)/.test(liens[0].href), liens[0].href);
  });
};
