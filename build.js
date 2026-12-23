// Rebuilds index.html (one self-contained page) and the templates from the sources in tools/.
// Usage: node build.js      Node 18 or newer, no npm packages needed.
const fs = require('fs');
const path = require('path');
const HERE = __dirname, T = path.join(HERE, 'tools');
const X = require('./tools/warehouse/src/xlsx.js'), SD = require('./tools/warehouse/src/simdata.js');
const { gnav } = require('./tools/shared/gnav.js');
const mod = f => fs.readFileSync(path.join(T, f), 'utf8').replace(/\nif \(typeof module[^\n]*\n?/, '\n');
const swap = (s, from, to) => { if (!s.includes(from)) throw new Error('marker not found: ' + from); return s.replace(from, () => to); };

// three.js is bundled from vendor/three.entry.js (see README); its license is kept next to it and at the top of the page.
const three = fs.readFileSync(path.join(HERE, 'vendor', 'three.min.js'), 'utf8').trim();
if (/<\/script/i.test(three)) throw new Error('vendor/three.min.js would close the script tag');
const mods = ['warehouse/src/xlsx.js', 'shared/validate.js', 'warehouse/src/simdata.js', 'warehouse/src/site.js', 'warehouse/src/engine.js', 'warehouse/src/costs.js', 'shared/handoff.js', 'shared/brief.js', 'shared/kpi.js', 'warehouse/src/view3d.js'].map(mod).join('\n');
let sim = fs.readFileSync(path.join(T, 'warehouse', 'pages', 'sim.src.html'), 'utf8');
sim = swap(sim, '/*@@THREE@@*/', three);
sim = swap(sim, '/*@@MODULES@@*/', mods);
// On gehirn.cc a separate upload page hands files over here. This copy uses the simulator's own upload instead.
sim = swap(sim, '/*@@RECEIVE@@*/', '');
sim = sim.replace(/<body([^>]*)>/, m => m + gnav('./index.html'));
fs.writeFileSync(path.join(HERE, 'index.html'), sim);

const tpl = path.join(HERE, 'templates');
fs.mkdirSync(tpl, { recursive: true });
fs.writeFileSync(path.join(tpl, 'warehouse_sim_template.xlsx'), X.write(SD.sheets(SD.sampleData(), SD.DEFAULTS)));
fs.writeFileSync(path.join(tpl, 'warehouse_sim_products.csv'), SD.csv(SD.sampleData()));
fs.writeFileSync(path.join(tpl, 'warehouse_sim_monthly.csv'), SD.monthlyCsv(SD.sampleData()));
console.log('built index.html and templates/');
