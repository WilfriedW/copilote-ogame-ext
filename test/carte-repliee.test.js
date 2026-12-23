/* ENH-710 : une carte repliée se réduit à la ligne de son titre, sans le vide
   que laissait le `gap` de .card. Lancé par test/run.js. */
const fs = require('fs'), path = require('path');
module.exports = ({ t, assert }) => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'panel.css'), 'utf8');
  t('carte repliée : pas de vide sous le titre', () => {
    const r = /^details\.card:not\(\[open\]\)\{([^}]*)\}/m.exec(css);
    assert.ok(r, 'la règle existe');
    assert.match(r[1], /(^|;)gap:0(;|$)/);
    assert.match(r[1], /padding-block:var\(--sp-1\)/);
    assert.ok(r.index > css.search(/^\.card\{/m), 'après .card');
    assert.ok(r.index < css.indexOf('details.card.ligne:not([open])'), 'les lignes de planète gardent la leur');
  });
};
