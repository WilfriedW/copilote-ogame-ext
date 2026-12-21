/* Demande de Wilfried (2026-12-01) : Maintenant sans le volet « Comment lire
   ces cartes », « En attente de ressources » et « Déjà en cours » rangés par
   planète à sa couleur, des cartes mises de côté qui se nomment, et le
   « Pourquoi ce classement » d'Empire passé dans un ⓘ. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const pagePlan = require('./page-lue');
  const W = ['S', 'simulateDay', 'REFRESH', 'VIEWS', 'noLabel', 'noListe', 'noCourt', 'planetRef', 'dailyMissions'];
  const charge = (modifier, now) => {
    const s = fixtureState(), at = now == null ? SOIR : now;
    s.planets.forEach(p => { p.stock.at = at; });
    if (modifier) modifier(s);
    return loadApp(s, at, W);
  };
  const aujourdhui = g => { g.VIEWS.today(); g.REFRESH.today(); return lu(g.html().tdNow || ''); };

  t('Maintenant : plus de volet « Comment lire ces cartes »', () => {
    const h = aujourdhui(charge());
    assert.ok(h.length, 'préalable : la vue se dessine');
    assert.ok(!/Comment lire ces cartes/.test(h), 'le volet a disparu');
    assert.ok(!/data-fold="aide"/.test(h), 'et son état de pli avec lui');
  });

  t('Plan : ce qui attend et ce qui tourne se lit sous chaque planète, à sa couleur, dans l\'ordre du jeu', () => {
    const g = charge(s => {
      // des planètes à sec : le plan attend des ressources partout
      s.planets.forEach(p => { p.stock = { m: 0, c: 0, d: 0, at: SOIR }; });
      s.timers = (s.timers || []).concat(s.planets.map((p, i) => ({ id: 'tt' + i, kind: 'b', k: 'metal', lvl: (p.b.metal || 0) + 1, pid: p.id, end: SOIR + (i + 1) * 3600e3 })));
    });
    const h = pagePlan(g), ids = h.lignes.map(l => /data-fold="maintenant:([^"]+)"/.exec(l)[1]);
    assert.deepEqual(ids, g.S.planets.map(p => p.id), 'une ligne par planète, dans l\'ordre du jeu');
    for (const l of h.lignes) assert.match(l.split('>')[0], /style="--pc:var\(--p\d+\)"/, 'à la couleur de la planète');
    for (const p of g.S.planets) assert.match(h.section(p.name, 'encours'), /<li class="busy">/, p.name + ' : son chantier');
    assert.match(h.partout('attente'), /<li class="wait">/);
  });

  t('Cartes mises de côté : une mise à l\'abri ou un rééquilibrage absents se nomment', () => {
    const g = charge();
    const [a, b] = g.S.planets;
    assert.equal(g.noLabel('m:night:' + a.id, []), `Mettre à l'abri · ${g.planetRef(a)}`);
    assert.equal(g.noLabel(`m:reequilibre:${a.id}>${b.id}`, []), `Rééquilibrer · ${g.planetRef(a)} → ${g.planetRef(b)}`);
    assert.equal(g.noLabel('m:raid', []), 'Espionner des inactifs');
    // une planète oubliée ne laisse pas son identifiant dans le libellé
    assert.equal(g.noLabel('m:night:zzz', []), 'Mettre à l\'abri');
    g.S.daily.no['m:night:' + a.id] = SOIR;
    const html = g.noListe();
    assert.ok(!html.includes('night:' + a.id + '<'), 'plus d\'identifiant brut : ' + html);
  });

  t('Cartes mises de côté : une mise à l\'abri présente se nomme court, sa phrase au survol', () => {
    const g = charge();
    const miss = g.dailyMissions(), m = miss.find(x => /^night/.test(x.id) && g.S.planets[x.p]);
    assert.ok(m, 'préalable : le soir, une mise à l\'abri est proposée');
    const k = 'm:' + m.id, p = g.S.planets[m.p];
    assert.equal(g.noCourt(k, miss), `Mettre à l'abri · ${g.planetRef(p)}`);
    g.S.daily.no[k] = SOIR;
    const html = lu(g.noListe());
    assert.ok(html.includes(`>Mettre à l'abri · ${g.planetRef(p)}<`), 'le nom court dans la liste : ' + html);
    assert.ok(html.includes(`title="${g.noLabel(k, miss)}"`), 'la phrase entière au survol : ' + html);
  });

  t('Empire : « Pourquoi ce classement » vit dans un ⓘ, plus dans un volet', () => {
    const g = charge();
    const tout = lu(g.VIEWS.planets());
    assert.ok(tout.includes('empireRes'), 'préalable : la carte Empire est dessinée');
    assert.ok(!/data-fold="mix"/.test(tout), 'le volet a disparu');
    assert.match(tout, /<span class="infob"[^>]*aria-label="Pourquoi ce classement">ⓘ<span class="bulle"[^>]*><span class="note" id="empireMix">/, 'le mélange est dans la bulle du ⓘ');
  });

  /* ENH-387 : demande de Wilfried, les cartes mises de côté ne se remettent
     que depuis Maintenant ; Réglages › Données les montrait en double. */
  t('Cartes mises de côté : dans Maintenant, plus dans Réglages', () => {
    const g = charge();
    const m = g.dailyMissions().find(x => /^night/.test(x.id) && g.S.planets[x.p]);
    assert.ok(m, 'préalable : le soir, une mise à l\'abri est proposée');
    g.S.daily.no['m:' + m.id] = SOIR;
    aujourdhui(g);
    const h = lu(g.html().tdCote || '');
    assert.ok(h.includes('data-noone="m:' + m.id + '"'), 'Maintenant la remet : ' + h.slice(-600));
    const r = lu(g.VIEWS.settings());
    assert.ok(r.includes('ioSave'), 'préalable : Réglages › Données est dessiné');
    assert.ok(!/data-noone|data-noclear|Cartes mises de côté/.test(r), 'Réglages ne la montre plus');
  });
};
