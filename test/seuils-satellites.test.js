/* ENH-245, 1re partie : les seuils ponctuels d'énergie. Des satellites pour
   lancer un Terraformeur (dernière case ou priorité du joueur) ou la Graviton
   (priorité du joueur), même quand les satellites sont refusés comme énergie
   de base. Lancé par test/run.js. */
module.exports = ({ t, assert, app, SOIR }) => {
  /* La colonie de Poutinia (ISS-226) : Collecteur, tmax 16, Terraformeur 4 → 5. */
  const POUTINIA = s => {
    s.settings.cls = 'collector'; s.settings.sats = true;
    const p = s.planets[1]; p.gid = '102'; p.tmax = 16;
    Object.assign(p.b, { metal: 20, crystal: 18, deut: 16, solar: 10, robot: 10, nanite: 1, shipyard: 6, terra: 4 });
    p.cases = { pris: 198, max: 199 };
    p.stock = { m: 9e6, c: 9e6, d: 9e6, at: SOIR };
    s.tech.energy = 12;
  };
  const prod = (cible, i) => g => { const p = g.S.planets[i == null ? 1 : i]; p.eAdj = 0; p.eAdj = cible - g.production(p).eProd; return g; };
  const cartes = g => { const s = g.simulateDay().sessions[0]; return s.acts.concat(s.waits); };
  const sats = (g, i) => cartes(g).find(a => a.kind === 'sats' && a.p === (i == null ? 1 : i));

  t('ENH-245 : satellites refusés, la dernière case a quand même sa carte, en exception', () => {
    const g = prod(12570)(app(s => { POUTINIA(s); s.settings.sats = false; }));
    assert.equal(g.satsOk(g.S.planets[1]), false);
    const c = sats(g);
    assert.ok(c, 'une carte de satellites');
    assert.match(c.what, /^120 Satellites solaires, puis Terraformeur 5$/, c.what);
    assert.match(c.why, /^Exception : seuil ponctuel\. Les satellites sont refusés comme énergie de base, mais utiles ici le temps du lancement\./, c.why);
    assert.match(c.why, /vérifiée qu'au lancement/);
  });

  t('ENH-245 : satellites autorisés, pas d\'étiquette d\'exception', () => {
    const c = sats(prod(12570)(app(POUTINIA)));
    assert.ok(c && !/Exception/.test(c.why), c && c.why);
  });

  t('ENH-245 : Terraformeur en priorité avec 20 cases libres, les satellites d\'abord', () => {
    const g = prod(12570)(app(s => { POUTINIA(s); s.settings.sats = false; s.planets[1].cases = { pris: 179, max: 199 };
      s.prio = [{ kind: 'b', pid: s.planets[1].id, k: 'terra', lvl: 5 }]; }));
    const c = sats(g);
    assert.ok(c, 'une carte de satellites');
    assert.match(c.what, /^120 Satellites solaires, puis Terraformeur 5$/, c.what);
    assert.match(c.why, /Exception : seuil ponctuel/);
    assert.match(c.why, /que tu as mis en priorité/);
  });

  t('ENH-245 : sans priorité ni dernière case, le plan ne vise pas le Terraformeur', () => {
    const g = prod(12570)(app(s => { POUTINIA(s); s.settings.sats = false; s.planets[1].cases = { pris: 179, max: 199 }; }));
    assert.ok(!sats(g), JSON.stringify(sats(g)));
  });

  /* Deux planètes au labo 12 ; la colonie est la plus chaude, il lui manque le
     moins de satellites. */
  const GRAVITON = (prio) => s => {
    POUTINIA(s); s.settings.sats = false;
    s.planets[1].cases = { pris: 150, max: 199 }; s.planets[1].tmax = 148;
    s.planets.forEach(p => { p.b.lab = 12; p.b.shipyard = Math.max(6, p.b.shipyard || 0); p.stock = { m: 9e8, c: 9e8, d: 9e8, at: SOIR }; });
    s.planets[0].tmax = 20;
    s.day.focus = 'eco'; // pas de colonisation : le chantier de la colonie reste libre
    if(prio) s.prio = [{ kind: 't', k: 'graviton', lvl: 1 }];
  };

  t('ENH-245 : la Graviton existe, 300 000 d\'énergie au niveau 1, triplée ensuite, labo 12', () => {
    const g = app();
    assert.equal(g.T.graviton.n, 'Technologie Graviton');
    assert.equal(g.energieRequise(g.T.graviton, 1), 300000);
    assert.equal(g.energieRequise(g.T.graviton, 2), 900000);
    assert.deepEqual(g.levelCost(g.T.graviton, 1), [0, 0, 0]);
    assert.equal(g.T.graviton.req.lab, 12);
  });

  t('ENH-245 : Graviton en priorité, les satellites sur la planète qui en demande le moins', () => {
    const g = prod(16000, 0)(prod(16000)(app(GRAVITON(true))));
    const p = g.S.planets[1], n = g.satsPourEnergie(p, 300000 - 16000);
    // 148 °C : 48 d'énergie par satellite, 52,8 avec le Collecteur (l'issue dit « environ 53 »)
    assert.equal(g.satEnergy(148), 48);
    assert.equal(g.satsPourEnergie(p, 52.8), 1);
    const c = sats(g);
    assert.ok(c, 'une carte sur la colonie : ' + JSON.stringify(cartes(g).filter(a => a.kind === 'sats')));
    assert.equal(c.what, `${n} Satellites solaires, puis Technologie Graviton 1`);
    assert.match(c.why, /lance-la depuis là/);
    assert.ok(!sats(g, 0), 'rien sur la planète froide');
    // la recherche, qui ne coûte rien, ne part pas avant l'énergie
    assert.ok(!cartes(g).some(a => a.kind === 't' && a.k === 'graviton'), 'pas de Graviton lancée sans l\'énergie');
  });

  t('ENH-245 : l\'énergie couverte, la Graviton part de la planète qui la produit', () => {
    const g = prod(16000, 0)(prod(300500)(app(GRAVITON(true))));
    const r = cartes(g).find(a => a.kind === 't' && a.k === 'graviton');
    assert.ok(r, 'la Graviton est lancée');
    assert.equal(r.p, 1);
    assert.match(r.why, /^Depuis Colonie.{1,3}sa production d'énergie couvre les .+ exigés\./, r.why);
  });

  t('ENH-245 : sans priorité, ni Graviton ni satellites pour elle', () => {
    const g = prod(16000, 0)(prod(300500)(app(GRAVITON(false))));
    assert.ok(!cartes(g).some(a => (a.kind === 't' && a.k === 'graviton') || /Graviton/.test(a.what || '')));
  });
};
