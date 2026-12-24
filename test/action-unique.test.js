/* ENH-713, demande de Wilfried (2026-12-24) : une planète qui n'a qu'une
   action à faire l'ouvre d'un clic sur sa ligne repliée ; le « + » déplie.
   Le harnais ne fait pas remonter les clics : on rejoue ici ce que la poignée
   déléguée voit, sur le HTML que la page dessine vraiment. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'VIEWS', 'REFRESH', 'carteUnique', 'planetesHtml', 'poseChoixPlanete'];
  const VIDES = new Set(['input', 'br', 'img', 'hr']);
  /* Un arbre minimal lu depuis le HTML, avec les seuls sélecteurs dont le code a besoin. */
  const arbre = html => {
    const noeud = (tag, attrs, parent) => {
      const e = { tag, attrs, parent, parentElement: parent, enfants: [], open: 'open' in attrs };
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
};
