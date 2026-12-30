/**
 * Prépare github/ : le code source et la page de confidentialité, en deux dossiers à glisser dans GitHub.
 * GitHub accepte par navigateur 100 fichiers à la fois et 25 Mio par fichier.
 *   node tools/source.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'github';
const PARTS = {
  'etape-1': ['src', 'LICENSE', 'PRIVACY.md', 'README.md', 'package.json'],
  'etape-2': ['filters', 'tests', 'tools'],
};
const filesOf = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));

const problems = [];
for (const [part, items] of Object.entries(PARTS)) {
  const to = path.join(OUT, part);
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  for (const item of items) fs.cpSync(item, path.join(to, item), { recursive: true });
}
const first = path.join(OUT, 'etape-1');
fs.mkdirSync(path.join(first, 'docs'));
fs.copyFileSync('boutique/confidentialite.html', path.join(first, 'docs/index.html'));
fs.copyFileSync('dist/THIRD_PARTY.md', path.join(first, 'THIRD_PARTY.md'));
// Le dossier de la boutique n'est pas publié : le paragraphe qui y renvoie non plus.
const readme = fs.readFileSync('README.md', 'utf8');
fs.writeFileSync(path.join(first, 'README.md'), readme.slice(0, readme.indexOf('## Publier en boutique')).trimEnd() + '\n');

for (const part of Object.keys(PARTS)) {
  const files = filesOf(path.join(OUT, part));
  if (files.length > 100) problems.push(`${part} : ${files.length} fichiers, 100 au plus`);
  for (const f of files) {
    if (fs.statSync(f).size > 25 * 1024 * 1024) problems.push(`${f} : plus de 25 Mio`);
    if (/[\\/]Users[\\/]|À COMPLÉTER|TO BE COMPLETED/.test(f.includes('filters') || f.endsWith('source.mjs') ? '' : fs.readFileSync(f, 'utf8'))) problems.push(`${f} : chemin personnel ou texte à compléter`);
  }
  console.log(`${part} : ${files.length} fichiers`);
}
for (const p of problems) console.log(`PROBLÈME ${p}`);
process.exit(problems.length ? 1 : 0);
