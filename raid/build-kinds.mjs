// Writes raid/kinds.mjs from the shared skill list, so the raid server knows what each ability does.
// Run it after changing docs/expedition/skills.js:  node raid/build-kinds.mjs
import fs from 'fs';
const dir = new URL('.', import.meta.url);
const S = new Function(fs.readFileSync(new URL('../docs/expedition/skills.js', dir), 'utf8') + ';return SKILLS')();
const out = Object.fromEntries(Object.entries(S.AB).map(([k, a]) => [k, [a[1], S.UTIL[a[2]] ? S.UTIL[a[2]].m : a[5], a[2]]]));
fs.writeFileSync(new URL('kinds.mjs', dir), '// Built by build-kinds.mjs. Don\'t edit.\nexport default ' + JSON.stringify(out) + ';\n');
console.log(Object.keys(out).length, 'abilities');
