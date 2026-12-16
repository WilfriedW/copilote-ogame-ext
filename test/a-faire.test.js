/* ENH-279 : un chiffre d'onglet, une pastille de météo ou le chiffre d'une
   planète dans Empire ne comptent que ce qui se fait maintenant. Ce qui n'a
   aucun geste possible reste affiché pour information. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const W = ['S', 'simulateDay', 'aFaire', 'surplusListe', 'surplusCarte', 'niveauSurplus', 'surplusAFaire', 'conseilAFaire', 'conseilFaisable',
    'conseilLignes', 'conseilsHtml', 'resumeAFaire', 'resumeDe', 'RESUMES', 'cartesPresentes', 'REFRESH', 'VIEWS', 'render', 'meteoElements',
    'domainColor', 'sansAction', 'constats', 'ignKey', 'securiteHtml', 'poseRappel', 'lignePlanete', 'uiNote', 'renderReleve', 'UI'];
  const H = 3600e3;
  const charge = (modifier, now) => {
    const s = fixtureState(), at = now == null ? SOIR : now;
    s.planets.forEach(p => { p.stock.at = at; });
    if (modifier) modifier(s);
    return loadApp(s, at, W);
  };
  /* La mère déborde de métal sans rien pouvoir en faire : pas de cristal ni de
     deutérium pour dépenser, une première fois au plafond (pas de hangar). La
     colonie, elle, va déborder et peut dépenser sur place. */
  const PLEINE = s => {
    Object.assign(s.planets[0].b, { metal: 20, solar: 1, smetal: 0 });
    s.planets[0].stock = { m: 9e9, c: 0, d: 0, at: SOIR };
    /* ENH-599 : un hangar de métal, tout en métal, serait son chantier
       d'attente ; le joueur l'a refusé (accord de Wilfried, 2026-12-16). */
    s.daily = Object.assign({}, s.daily, { no: Object.assign({}, (s.daily || {}).no, { 'b:mere:smetal': 1 }) });
  };
  /* La mère déborde de métal sans hangar, et sa prochaine mine coûte plus que
     sa capacité : agrandir le hangar se justifie. Le plan, lui, lui fait monter
     une centrale. La colonie ne peut que dépenser sur la file que le plan prend. */
  const HANGAR = s => {
    Object.assign(s.planets[0].b, { metal: 20, smetal: 0 });
    s.planets[0].stock = { m: 9e9, c: 3e5, d: 1e5, at: SOIR };
  };
  const ligneDe = (l, pid) => l.find(x => x.p.id === pid && x.k === 0);

  t('ENH-279 : une ressource au plafond sans solution descend en Conseil et ne compte pas', () => {
    const g = charge(PLEINE);
    const af = g.aFaire(g.simulateDay()), x = ligneDe(af.surplus, 'mere');
    assert.ok(x, 'préalable : la mère est au plafond');
    assert.equal(x.solutions.length, 0, 'préalable : aucune solution');
    assert.equal(x.c.niveau, 'critique', 'le constat brut reste critique');
    assert.equal(g.niveauSurplus(x), 'conseil');
    assert.equal(x.aFaire, false);
    assert.ok(g.sansAction(x.c), 'la météo le saura');
  });

  /* ENH-419 : la dépense de la colonie prend la file que le plan occupe déjà ;
     le niveau d'une ligne qui a une solution se lit donc avant ce tri. */
  t('ENH-279 : une ressource au plafond avec une solution garde son niveau et compte', () => {
    const g = charge(PLEINE);
    const l = g.surplusListe(g.simulateDay()), x = ligneDe(l, 'colo');
    assert.ok(x && x.solutions.length, 'préalable : la colonie peut dépenser sur place');
    assert.equal(g.niveauSurplus(x), x.c.niveau);
    assert.equal(g.surplusAFaire(x), true);
    assert.equal(g.surplusAFaire(ligneDe(l, 'mere')), false, 'la mère n\'a rien à faire de son métal');
  });

  t('ENH-279 : le niveau sans solution se lit dans rules.json', () => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    const de = id => r.regles.find(x => x.id === id);
    assert.equal(de('RES_STORAGE_FULL').parametres.niveauSansSolution, 'conseil');
    assert.equal(de('RES_STORAGE_SOON').parametres.niveauSansSolution, 'conseil');
    de('RES_STORAGE_FULL').parametres.niveauSansSolution = 'important';
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    PLEINE(s);
    const g = loadApp(s, SOIR, W, null, null, null, r);
    const x = ligneDe(g.aFaire(g.simulateDay()).surplus, 'mere');
    assert.equal(g.niveauSurplus(x), 'important');
  });

  /* ENH-419 : plus d'onglet Ressources en trop. Un plafond qui a un remède est
     une carte de Maintenant, et compte ; sans remède, il se lit dans Conseils,
     pour information, sans chiffre. */
  t('ENH-419 : un plafond avec remède compte dans Maintenant, sans remède il se lit dans Conseils', () => {
    const g = charge(HANGAR);
    g.VIEWS.today(); g.REFRESH.today();
    const now = lu(g.html().tdNow || ''), cons = lu(g.html().tdAlerts || '');
    assert.match(now, /Métal au plafond sur Planète mère/, 'le métal de la mère, qui peut agrandir son hangar');
    assert.match(now, /Agrandir/);
    assert.ok(!/Métal au plafond[^<]*sur Colonie/.test(now), 'la colonie n\'a plus de remède : pas dans Maintenant');
    assert.match(cons, /Métal au plafond[^<]*sur Colonie/, 'elle se lit dans Conseils');
    assert.ok(!g.cartesPresentes('today').some(x => x.c.cardId === 'surplus'), 'plus d\'onglet Ressources en trop');
    assert.equal(g.RESUMES.alertes.count, 0, 'Conseils sans chiffre le jour');
  });

  t('ENH-279 : resumeAFaire compte les éléments à faire, total compris', () => {
    const g = charge();
    assert.deepEqual(g.resumeAFaire([{ sev: 'bad', aFaire: false }, { sev: 'warn', aFaire: true }, { sev: 'info', aFaire: false }], 'x'),
      { count: 1, total: 3, maxLevel: 'imp', critiques: [] });
    assert.deepEqual(g.resumeAFaire([], 'x'), { count: 0, total: 0, maxLevel: null, critiques: [] });
  });

  t('ENH-279 : une ligne d\'Alertes ne compte que si elle est Important ou Critique et faisable', () => {
    const g = charge();
    const l = (o) => Object.assign({ niveau: 'important', pid: 'mere', vars: {} }, o);
    assert.ok(g.conseilAFaire(l({ action: 'Coloniser' })), 'une action sans prix se fait');
    assert.ok(!g.conseilAFaire(l({ action: '' })), 'sans action, rien à faire');
    assert.ok(g.conseilAFaire(l({ action: '', vars: { url: 'https://x/?page=y' } })), 'un Scanner se fait toujours');
    assert.ok(!g.conseilAFaire(l({ niveau: 'conseil', action: 'Coloniser' })), 'un Conseil ne compte jamais');
    assert.ok(!g.conseilAFaire(l({ action: 'Mine', cost: [9e12, 0, 0] })), 'pas encore payable');
    assert.ok(g.conseilAFaire(l({ action: 'Mine', cost: [1, 0, 0] })), 'payable maintenant');
  });

  /* ENH-419 : ce qui se fait monte dans Maintenant ; Conseils garde le reste. */
  t('ENH-419 : les alertes à faire comptent dans Maintenant, Conseils garde le reste sans chiffre', () => {
    const g = charge(HANGAR);
    g.REFRESH.today();
    const af = g.aFaire(g.simulateDay()), faire = af.alertes.filter(x => x.aFaire);
    assert.ok(faire.length && af.alertes.some(x => !x.aFaire), 'préalable : des lignes à faire et pour information');
    assert.equal(g.RESUMES.alertes.count, 0);
    // Conseils : les lignes qui ne se font pas, plus les plafonds sans remède
    assert.equal(g.RESUMES.alertes.total, af.alertes.length - faire.length + af.surplus.filter(x => !x.aFaire).length);
    const now = lu(g.html().tdNow || '');
    for (const l of faire) assert.ok(now.includes(l.what), l.what + ' : dans Maintenant');
    assert.ok(g.RESUMES.maintenant.count >= faire.length);
  });

  /* Wilfried : Alertes se lit comme Ressources en trop, une ligne par planète. */
  t('ENH-279 : Alertes range chaque planète dans sa ligne, avec son chiffre', () => {
    const g = charge(s => { s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR }; s.cur = '102'; s.planets[1].gid = '102'; });
    const plan = g.simulateDay(), h = lu(g.conseilsHtml(plan));
    const af = g.aFaire(plan), info = af.alertes.filter(x => !x.aFaire);
    assert.ok(info.length, 'préalable');
    assert.equal((h.match(/<li[^>]* class="pour-info"/g) || []).length, info.length, 'chaque ligne sans geste est en retrait');
    const l = h.split('<details class="card ligne pl-onglet"').slice(1);
    assert.equal(l.length, g.S.planets.length, 'toutes les planètes');
    g.S.planets.forEach(p => {
      const ligne = l.find(x => x.includes(`<b>${p.name}</b>`)), tete = ligne.split('</summary>')[0];
      const n = af.alertes.filter(x => x.aFaire && x.pid === p.id).length;
      if (n) assert.match(tete, new RegExp(`class="pl-afaire[^"]*"[^>]*>${n}</span>`), p.name);
      else assert.ok(!/pl-afaire/.test(tete), p.name + ' : rien à faire, pas de chiffre');
      assert.equal((ligne.match(/<li/g) || []).length, af.alertes.filter(x => x.pid === p.id).length, p.name + ' : ses lignes, et elles seules');
    });
  });

  /* Remplace ENH-279 (choix de Wilfried, 2026-12-02) : la météo dit l'état de
     l'empire. Une file vide reste une file vide, même sans geste possible. */
  t('Météo état réel : une file vide sans rien de payable met Activité à l\'orange', () => {
    /* La colonie, file vide, ne peut rien payer ; personne ne peut la livrer. */
    const g = charge(s => {
      s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR };
      s.planets[0].stock = { m: 0, c: 0, d: 0, at: SOIR }; s.planets[0].ships = {};
    });
    const af = g.aFaire(g.simulateDay());
    const l = af.alertes.find(x => x.regle === 'INST_QUEUE_EMPTY' && x.pid === 'colo');
    assert.ok(l && !l.aFaire, 'préalable : rien à faire : ' + (l && l.why));
    const el = g.meteoElements().filter(e => e.pid === 'colo' && e.regle === 'INST_QUEUE_EMPTY');
    assert.equal(el.length, 1);
    assert.equal(el[0].niveau, 'important', 'baissée d\'un cran (ISS-166), mais toujours là');
    assert.equal(g.domainColor(g.meteoElements(), 'colo', 'act'), 'warn');
  });

  t('ENH-279 : Sécurité ne compte rien le jour, même rappel allumé', () => {
    const midi = new Date(2026, 10, 9, 14, 0, 0).getTime();
    const g = charge(null, midi);
    g.poseRappel({ at: midi - 2 * H });
    g.REFRESH.today();
    assert.ok(!g.RESUMES.securite, JSON.stringify(g.RESUMES.securite));
    assert.equal(g.securiteHtml([]).abri, 0);
  });

  t('ENH-279 : la nuit, Sécurité compte les planètes qui ont un abri proposé', () => {
    /* La mère, chargée et pourvue de transporteurs, a un coffre-fort où aller. */
    const g = charge(s => {
      s.planets[0].ships = { lc: 30, sc: 2 }; s.planets[0].stock = { m: 2e6, c: 1e6, d: 3e5, at: SOIR };
      s.settings.secu = { vaults: ['colo'], rappel: '22:00', jours: [0, 1, 2, 3, 4, 5, 6] };
    });
    const sc = g.securiteHtml([]);
    assert.ok(sc.abri > 0, 'préalable : un abri proposé à 22:30');
    g.REFRESH.today();
    assert.equal(g.RESUMES.securite.count, sc.abri);
  });

  /* ENH-419 : un plafond sans remède se lit dans Conseils, sous sa planète. */
  t('ENH-419 : un plafond sans remède se lit dans Conseils, sous sa planète, pour information', () => {
    const g = charge(s => { PLEINE(s); s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR }; });
    g.REFRESH.today();
    const l = lu(g.html().tdAlerts || '').split('<details class="card ligne pl-onglet"').slice(1);
    const mere = l.find(x => /<b>Planète mère<\/b>/.test(x)), colo = l.find(x => /<b>Colonie<\/b>/.test(x));
    assert.ok(mere && /Métal au plafond sur Planète mère/.test(mere.split('Pour info')[1] || ''), 'sous la mère, pour information');
    assert.ok(colo && !/au plafond/.test(colo), 'pas sous la colonie');
  });

  /* Demande de Wilfried (2026-12-01) : passer sur une planète dans le jeu
     ouvre sa ligne dans le panneau, une fois ; refermée ensuite, elle le reste
     jusqu'au prochain passage sur cette planète. */
  t('changer de planète dans le jeu ouvre sa ligne, une fois', () => {
    const g = charge(s => { s.planets.forEach((p, i) => { p.gid = 100 + i; }); });
    const [mere, colo] = g.S.planets;
    const ouverte = p => /^<details[^>]* open>/.test(g.lignePlanete({p, cle:'conseils', resume:'', n:0}).trim());
    g.S.cur = colo.gid;
    assert.ok(ouverte(colo), 'la planète ouverte dans le jeu s\'ouvre, même sans rien à faire');
    assert.ok(!ouverte(mere), 'les autres gardent leur état');
    g.uiNote('conseils:' + colo.id, false);
    assert.ok(!ouverte(colo), 'refermée par le joueur, elle ne se rouvre pas au relevé suivant');
    g.S.cur = mere.gid;
    assert.ok(ouverte(mere), 'passer sur l\'autre planète ouvre la sienne');
    g.S.cur = colo.gid;
    assert.ok(ouverte(colo), 'revenir sur la planète la rouvre');
  });

  /* ENH-285 garde le squelette d'Aujourd'hui quand un relevé ne change que
     des chiffres : le changement de planète doit quand même ouvrir les lignes. */
  t('un relevé sur une autre planète ouvre ses lignes d\'Aujourd\'hui', () => {
    const g = charge(s => { s.planets.forEach((p, i) => { p.gid = 100 + i; }); });
    const colo = g.S.planets[1];
    g.renderReleve();
    g.S.cur = colo.gid;
    g.renderReleve();
    for (const cle of ['conseils'])
      assert.equal(g.UI.etats[cle + ':' + colo.id], 'open', cle + ' : la ligne de la planète du jeu s\'ouvre au relevé');
    // ENH-410 : Expéditions ouvre la planète du jeu si elle a une expédition, sinon la première qui en a une
    const expo = g.S.planets.filter(p => g.UI.etats['expo:' + p.id] === 'open');
    assert.ok(expo.length <= 1, 'expo : une seule ligne ouverte');
  });

  /* Demande de Wilfried (2026-12-01) : Maintenant aussi se lit planète par
     planète, à la couleur de la planète ; les lignes suivent l'ordre du jeu,
     comme partout (même jour, choix suivant de Wilfried). */
  t('Maintenant : une ligne par planète, dans l\'ordre du jeu', () => {
    const g = charge();
    const plan = g.simulateDay(), a0 = plan.sessions[0].acts;
    assert.ok(a0.length, 'préalable : le plan propose des cartes');
    g.VIEWS.today(); g.REFRESH.today();
    const h = g.html().tdNow;
    const lignes = [...h.matchAll(/<details class="card ligne pl-onglet"[^>]*>\s*<summary data-fold="maintenant:([^"]+)"/g)].map(x => x[1]);
    assert.ok(lignes.length, 'des lignes par planète : ' + h.slice(0, 300));
    const rangs = lignes.map(id => g.S.planets.findIndex(p => p.id === id));
    assert.deepEqual(rangs, rangs.slice().sort((a, b) => a - b), 'les lignes suivent l\'ordre des planètes : ' + rangs);
    // l'ordre du jeu retourné : les lignes suivent, quelle que soit la carte à suivre
    const r = charge(s => { s.planets.reverse(); });
    r.VIEWS.today(); r.REFRESH.today();
    const ids = [...r.html().tdNow.matchAll(/<summary data-fold="maintenant:([^"]+)"/g)].map(x => x[1]);
    const rr = ids.map(id => r.S.planets.findIndex(p => p.id === id));
    assert.ok(ids.length > 1, 'préalable : plusieurs planètes ont des cartes');
    assert.deepEqual(rr, rr.slice().sort((a, b) => a - b), 'ordre du jeu retourné : ' + rr);
    assert.equal(new Set(lignes).size, lignes.length, 'une seule ligne par planète');
    assert.match(h, /pl-onglet"[^>]*style="--pc:var\(--p\d+\)"/, 'à la couleur de la planète');
  });
};
