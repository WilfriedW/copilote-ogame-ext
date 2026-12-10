/* ENH-491 : un clic n'importe où sur une carte fait son action principale.
   Le harnais ne fait pas remonter les clics jusqu'au panneau : on rejoue ici
   ce que la poignée déléguée voit, un élément et ses ancêtres, avec un petit
   arbre qui comprend les sélecteurs qu'emploie boutonDeCarte. La vérification
   en vrai se fait sous Playwright. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  /** Un nœud : balise, classes, attributs, enfants. */
  const n = (tag, o = {}, enfants = []) => {
    const e = { tag, cls: o.cls || [], attrs: o.attrs || {}, enfants, parent: null };
    enfants.forEach(c => { c.parent = e; });
    return e;
  };
  /* Un sélecteur simple : balise, .classe, [attribut], et « A > B ». */
  const simple = (e, s) => {
    const m = s.match(/^([a-z]*)((?:\.[\w-]+)*)((?:\[[\w-]+\])*)$/);
    if (!m) throw new Error('sélecteur non prévu par le test : ' + s);
    if (m[1] && e.tag !== m[1]) return false;
    if (m[2] && !m[2].split('.').filter(Boolean).every(c => e.cls.includes(c))) return false;
    if (m[3] && !m[3].match(/[\w-]+/g).every(a => a in e.attrs)) return false;
    return true;
  };
  const colle = (e, sel) => sel.split(',').map(x => x.trim()).some(s => {
    const parts = s.split(/\s*>\s*/);
    if (parts.length === 1) return simple(e, s);
    return simple(e, parts[1]) && !!e.parent && simple(e.parent, parts[0]);
  });
  const outille = e => {
    e.closest = sel => { for (let x = e; x; x = x.parent) if (colle(x, sel)) return x; return null; };
    e.querySelectorAll = sel => { const r = []; const va = x => x.enfants.forEach(c => { if (colle(c, sel)) r.push(c); va(c); }); va(e); return r; };
    e.querySelector = sel => e.querySelectorAll(sel)[0] || null;
    e.enfants.forEach(outille);
    return e;
  };
  /* Une carte « Dépenser » : Ouvrir et Non en haut à droite, un remède. */
  const carte = () => {
    const ouvrir = n('button', { cls: ['btn'], attrs: { 'data-prep': '' } }), non = n('button', { attrs: { 'data-ign': '' } });
    const titre = n('div', { cls: ['c-titre'] }), sur = n('span', { cls: ['c-sur'] }, [n('button', { cls: ['i'] })]);
    const remBt = n('button', { attrs: { 'data-prep': '' } }), remTxt = n('span', { cls: ['c-objet'] });
    const rem = n('div', { cls: ['c-rem'] }, [remTxt, remBt]);
    const pourquoi = n('div', { cls: ['why'] }, [n('p')]);
    const coord = n('span', { cls: ['go'], attrs: { 'data-go': '' } });
    const li = n('li', { attrs: { 'data-niv': '' } }, [n('div', { cls: ['c-tete'] }, [sur, n('span', { cls: ['c-bt'] }, [ouvrir, non])]), titre, n('div', { cls: ['c-faits'] }, [coord]), rem, pourquoi]);
    const ul = outille(n('ul', { cls: ['advice', 'cartes'] }, [li]));
    return { ul, li, ouvrir, non, titre, sur, rem, remBt, remTxt, pourquoi, coord };
  };
  const g = () => loadApp(fixtureState(), SOIR, ['boutonDeCarte']);

  t('ENH-491 : le corps de la carte joue son bouton principal', () => {
    const { boutonDeCarte } = g(), c = carte();
    assert.equal(boutonDeCarte(c.titre), c.ouvrir, 'le titre = Ouvrir');
    assert.equal(boutonDeCarte(c.li), c.ouvrir, 'le fond de la carte = Ouvrir');
  });

  t('ENH-491 : une ligne de remède joue son propre bouton', () => {
    const { boutonDeCarte } = g(), c = carte();
    assert.equal(boutonDeCarte(c.remTxt), c.remBt);
  });

  t('ENH-491 : les boutons, le ⓘ, son texte et un lien gardent leur rôle', () => {
    const { boutonDeCarte } = g(), c = carte();
    assert.equal(boutonDeCarte(c.non), null, 'Non');
    assert.equal(boutonDeCarte(c.ouvrir), null, 'le bouton joue déjà seul');
    assert.equal(boutonDeCarte(c.sur.enfants[0]), null, 'le ⓘ');
    assert.equal(boutonDeCarte(c.pourquoi.enfants[0]), null, 'le texte du ⓘ (Selon la vitesse, À recopier)');
    assert.equal(boutonDeCarte(c.coord), null, 'une coordonnée liée ouvre la galaxie');
  });

  t('ENH-491 : une carte sans bouton d\'action ne joue rien, une carte-lien garde son lien', () => {
    const { boutonDeCarte } = g();
    const titre = n('div', { cls: ['c-titre'] });
    outille(n('ul', { cls: ['advice'] }, [n('li', {}, [titre, n('button', { attrs: { 'data-done': '' } })])]));
    assert.equal(boutonDeCarte(titre), null, 'Fait n\'est pas une action de carte');
    const t2 = n('div', { cls: ['c-titre'] });
    outille(n('ul', { cls: ['acts'] }, [n('li', { attrs: { 'data-go': '' } }, [t2, n('button', { attrs: { 'data-prep': '' } })])]));
    assert.equal(boutonDeCarte(t2), null, 'data-go : la poignée de la carte ouvre déjà sa page');
    const t3 = n('div', { cls: ['c-titre'] });
    outille(n('ul', { cls: ['advice'] }, [n('li', {}, [t3, n('div', { cls: ['why'] }, [n('button', { attrs: { 'data-prep': '' } })])])]));
    assert.equal(boutonDeCarte(t3), null, 'un bouton rangé derrière le ⓘ ne se joue pas à l\'aveugle');
    const hors = n('p'); outille(n('div', {}, [hors, n('button', { attrs: { 'data-prep': '' } })]));
    assert.equal(boutonDeCarte(hors), null, 'hors d\'une carte, rien');
  });
};
