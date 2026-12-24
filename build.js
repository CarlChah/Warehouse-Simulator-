// Rebuilds index.html (one self-contained page) and the templates from the sources in tools/.
// Usage: node build.js      Node 18 or newer, no npm packages needed.
const fs = require('fs');
const path = require('path'), crypto = require('crypto');
const HERE = __dirname, T = path.join(HERE, 'tools');
const X = require('./tools/warehouse/src/xlsx.js'), SD = require('./tools/warehouse/src/simdata.js');
const mod = f => fs.readFileSync(path.join(T, f), 'utf8').replace(/\nif \(typeof module[^\n]*\n?/, '\n');
const swap = (s, from, to) => { if (!s.includes(from)) throw new Error('marker not found: ' + from); return s.replace(from, () => to); };

// three.js is bundled from vendor/three.entry.js (see README); its license is kept next to it and at the top of the page.
const three = fs.readFileSync(path.join(HERE, 'vendor', 'three.min.js'), 'utf8').trim();
if (/<\/script/i.test(three)) throw new Error('vendor/three.min.js would close the script tag');
// the simulation itself is one script of its own: the page hands its text to web workers to run whole days in the background
const core = ['shared/validate.js', 'warehouse/src/columns.js', 'warehouse/src/simdata.js', 'warehouse/src/site.js', 'warehouse/src/slot.js', 'warehouse/src/events.js', 'warehouse/src/engine.js', 'warehouse/src/costs.js', 'warehouse/src/lab.js', 'warehouse/src/profile.js', 'warehouse/src/fit.js'].map(mod).join('\n');
const mods = ['warehouse/src/xlsx.js', 'warehouse/src/cad.js', 'warehouse/src/ops.js', 'warehouse/src/reality.js', 'warehouse/src/match.js', 'warehouse/src/case.js', 'warehouse/src/casebook.js', 'shared/brief.js', 'shared/kpi.js', 'warehouse/src/detail.js', 'warehouse/src/scenery3d.js', 'warehouse/src/view3d.js'].map(mod).join('\n');
let sim = fs.readFileSync(path.join(T, 'warehouse', 'pages', 'sim.src.html'), 'utf8');
sim = swap(sim, '/*@@THREE@@*/', three);
sim = swap(sim, '/*@@CORE@@*/', core);
sim = swap(sim, '/*@@MODULES@@*/', mods);
// the days of the sample that were run beforehand (tools/warehouse/known.js), as long as they come from this very simulation
const coreId = crypto.createHash('sha256').update(core).digest('hex').slice(0, 16), KF = path.join(T, 'warehouse', 'src', 'known.txt'), [knownId, ...known] = fs.existsSync(KF) ? fs.readFileSync(KF, 'utf8').trim().split('\n') : [''];
if (knownId !== coreId) console.warn('The simulation has changed, so the sample runs live for now. To have its answer ready again: node tools/warehouse/known.js');
sim = swap(sim, '@@CORE-ID@@', coreId);
sim = swap(sim, '/*@@KNOWN@@*/', knownId === coreId ? known.join('') : '');
fs.writeFileSync(path.join(HERE, 'index.html'), sim);

const tpl = path.join(HERE, 'templates'), E = require('./tools/warehouse/src/engine.js'), D = SD.sampleData(), day = E.makePlan(SD.SAMPLE_SEED, D, { ...SD.DEFAULTS });
fs.mkdirSync(tpl, { recursive: true });
fs.writeFileSync(path.join(tpl, 'warehouse_sim_products.csv'), SD.csv(D));
fs.writeFileSync(path.join(tpl, 'warehouse_sim_orders.csv'), SD.ordersCsv(D, day));
fs.writeFileSync(path.join(tpl, 'warehouse_sim_monthly.csv'), SD.monthlyCsv(D));
global.WHS_SITE = require('./tools/warehouse/src/site.js');
fs.writeFileSync(path.join(tpl, 'sample_warehouse.dxf'), require('./tools/warehouse/src/cad.js').sample());
X.save(SD.sheets(D, SD.DEFAULTS, SD.orderRows(D, day))).then(b => { fs.writeFileSync(path.join(tpl, 'warehouse_sim_template.xlsx'), b); console.log('built index.html and templates/'); });
