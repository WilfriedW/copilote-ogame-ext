/* ENH-713, demande de Wilfried (2026-12-24) : une planète qui n'a qu'une
   action à faire l'ouvre d'un clic sur sa ligne repliée ; le « + » déplie.
   Le harnais ne fait pas remonter les clics : on rejoue ici ce que la poignée
   déléguée voit, sur le HTML que la page dessine vraiment. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'VIEWS', 'REFRESH', 'carteUnique', 'carteDuChoix', 'planetesHtml', 'poseChoixPlanete'];
  const VIDES = new Set(['input', 'br', 'img', 'hr']);
  /* Un arbre minimal lu depuis le HTML, avec les seuls sélecteurs dont le code a besoin. */
  const arbre = html => {
    const noeud = (tag, attrs, parent) => {
      const e = { tag, attrs, parent, parentElement: parent, enfants: [], open: 'open' in attrs,
        dataset: Object.fromEntries(Object.entries(attrs).filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5), v])) };
      const cls = (attrs.class || '').split(/\s+/);
      const un = s => { const m = /^([a-z]*)((?:\.[\w-]+)*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(s);
        if (!m) throw new Error('sélecteur non prévu par le test : ' + s);
        return (!m[1] || tag === m[1]) && m[2].split('.').filter(Boolean).every(c => cls.includes(c))
          && (!m[3] || (m[3] in attrs && (m[4] === undefined || attrs[m[3]] === m[4]))); };
      e.colle = sel => { const [a, b] = sel.split(/\s*>\s*/); return b ? un(b) && !!e.parent && e.parent.colle(a) : un(a); };
      e.closest = sel => { for (let x = e; x; x = x.parent) if (x.colle(sel)) return x; return null; };
      e.querySelectorAll = sel => e.enfants.flatMap(c => (c.colle(sel) ? [c] : []).concat(c.querySelectorAll(sel)));
      e.querySelector = sel => e.querySelectorAll(sel)[0] || null;
      if (parent) parent.enfants.push(e);
      return e;
    };
    const racine = noeud('div', {}, null); let ici = racine;
    for (const m of html.matchAll(/<(\/?)([a-z][\w-]*)((?:\s+[\w-]+(?:=(?:"[^"]*"|'[^']*'))?)*)\s*\/?>/gi)) {
      if (m[1]) { if (ici.parent) ici = ici.parent; continue; }
      const attrs = {}; for (const a of m[3].matchAll(/([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'))?/g)) attrs[a[1]] = a[2] ?? a[3] ?? '';
      const e = noeud(m[2], attrs, ici);
      if (!VIDES.has(m[2])) ici = e;
    }
    return racine;
  };
  const LIEN = '<li data-go="https://jeu/flotte"><b>Envoyer</b><button data-launch="{}">Lancé</button></li>';
  const BOUTON = '<li><b>Dépenser</b><button data-prep="https://jeu/a">Ouvrir</button><button data-ign="x">Non</button><div class="why"><button data-prep="https://jeu/b"></button></div></li>';
  const DEUX = '<li><b>Stock</b><button data-prep="https://jeu/a">Ouvrir</button><button data-prep="https://jeu/b">Préparer</button></li>';
  const MUETTE = '<li><b>À savoir</b><button data-done="x">Fait</button></li>';
  /* La ligne de la première planète, « Toutes les planètes » affichées. */
  const ligne = (cartes, autres = {}, vide = 'Rien') => {
    const g = loadApp(fixtureState(), SOIR, W);
    g.poseChoixPlanete('');
    const c = l => (l || []).map(html => ({ html, p: 0, court: 'Geste' }));
    const h = g.planetesHtml({ afaire: c(cartes), attente: c(autres.attente), encours: c(autres.encours), soir: [], conseils: [] }, () => vide);
    const d = arbre(h).querySelector('details.pl-onglet');
    d.open = false;
    return { g, d, nom: d.querySelector('summary').enfants[0], sous: d.querySelector('.pl-sous'), plus: d.querySelector('.pl-plus'), li: d.querySelector('li') };
  };

  t('ENH-713 : une seule action, la ligne repliée joue sa carte', () => {
    for (const html of [LIEN, BOUTON]) {
      const { g, nom, sous, li } = ligne([html], { attente: [MUETTE, LIEN], encours: [LIEN] });
      assert.ok(li, 'préalable');
      assert.equal(g.carteUnique(nom), li, 'le nom');
      assert.equal(g.carteUnique(sous), li, 'le résumé');
    }
  });

  t('ENH-713 : le « + » et le clavier déplient, une ligne ouverte se replie', () => {
    const { g, d, nom, plus } = ligne([LIEN]);
    assert.ok(plus, 'le « + » est un élément qu\'on peut viser');
    assert.equal(g.carteUnique(plus), null, 'le « + »');
    assert.equal(g.carteUnique(nom, true), null, 'Entrée ou Espace');
    d.open = true;
    assert.equal(g.carteUnique(nom), null, 'déjà ouverte');
  });

  t('ENH-713 : rien, un choix à faire ou rien à ouvrir, la ligne se déplie', () => {
    for (const [cartes, quoi] of [[[], 'aucune action'], [[LIEN, BOUTON], 'deux cartes'], [[DEUX], 'deux remèdes'], [[MUETTE], 'aucune page à ouvrir']]) {
      const { g, nom } = ligne(cartes, { attente: [LIEN] });
      assert.equal(g.carteUnique(nom), null, quoi);
    }
    const { g, nom } = ligne([], { encours: [LIEN] }, '');
    assert.equal(g.carteUnique(nom), null, 'une carte d\'En cours n\'est pas une action à faire');
  });

  t('ENH-713 : un clic dans le corps de la ligne n\'est pas celui de son en-tête', () => {
    const { g, li } = ligne([LIEN]);
    assert.equal(g.carteUnique(li), null);
  });

  /* ENH-764, demande de Wilfried (2027-01-01) : la même chose depuis le sélecteur de planète. */
  const selecteur = (cartes, choix, page = 'plan-pl') => {
    const g = loadApp(fixtureState(), SOIR, W), [mere, colo] = g.S.planets;
    g.poseChoixPlanete(choix === undefined ? colo.id : choix);
    const h = g.planetesHtml({ afaire: cartes.map(html => ({ html, p: 0, court: 'Geste' })).concat({ html: BOUTON, p: 1 }), attente: [], encours: [], soir: [], conseils: [] }, () => 'Rien');
    const r = arbre(`<div class="${page}">${h}</div>`);
    const bouton = (cls, id) => r.querySelectorAll(cls).find(b => b.dataset.defpl === id);
    const li = k => r.querySelectorAll('.pl-onglet')[k].querySelector('li');
    return { g, mere, colo, li: li(0), liColo: li(1), bouton };
  };

  t('ENH-764 : une pastille ou la liste ouvre la seule action de la planète choisie', () => {
    for (const choix of [undefined, '', 'mere']) {
      const { g, mere, colo, li, liColo, bouton } = selecteur([LIEN], choix);
      assert.equal(g.carteDuChoix(bouton('.defnav-pts > button', mere.id)), li, 'la pastille');
      assert.equal(g.carteDuChoix(bouton('.defnav-opt', mere.id)), li, 'la liste');
      assert.equal(g.carteDuChoix(bouton('.defnav-pts > button', colo.id)), liColo, 'chaque pastille, la carte de sa planète');
    }
  });

  t('ENH-764 : les flèches, « Toutes », un choix à faire et les autres pages n\'ouvrent rien', () => {
    const { g, mere, bouton } = selecteur([LIEN]);
    assert.ok(bouton('.defnav-ar', mere.id), 'préalable : une flèche mène à cette planète');
    assert.equal(g.carteDuChoix(bouton('.defnav-ar', mere.id)), null, 'une flèche');
    assert.equal(g.carteDuChoix(bouton('.defnav-opt', '')), null, 'Toutes les planètes');
    for (const [cartes, page] of [[[], 'plan-pl'], [[LIEN, LIEN], 'plan-pl'], [[DEUX], 'plan-pl'], [[LIEN], 'autre']]) {
      const x = selecteur(cartes, undefined, page);
      assert.equal(x.g.carteDuChoix(x.bouton('.defnav-pts > button', x.mere.id)), null, `${cartes.length} carte(s), ${page}`);
    }
  });
};
