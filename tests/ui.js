// Clicks through the built page the way a person would, in a headless browser.
// Usage: node build.js && node tests/ui.js [case ...]     needs Playwright with Chromium
const path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), URL_ = 'file://' + path.join(ROOT, 'index.html');
const clock = p => p.textContent('#clock');
const go = async (p, q = '?go&view=2d') => { await p.goto(URL_ + q); await p.waitForFunction(() => window.WHS && WHS.app.man); };
const noOverflow = async (p, what) => { const o = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert(o <= 0, `${what}: the page is ${o}px wider than the screen`); };

const CASES = {
  async start(p) {
    await go(p, '?view=2d'); assert(await p.isVisible('#start'), 'the start screen shows first');
    await p.click('#start [data-g=sc][data-k=double]'); await p.click('#start [data-g=sit][data-k=late]'); await p.click('#start [data-g=op][data-k=assist]');
    await p.click('#start [data-a=go]'); assert(!(await p.isVisible('#start')), 'the start screen closes');
    const s = await p.evaluate(() => [WHS.app.set.scenario, WHS.app.set.lateP, WHS.app.mode, WHS.app.playing]); assert.deepStrictEqual(s, ['double', 35, 'auto', true]);
    const t0 = await clock(p); await p.waitForTimeout(1600); assert.notStrictEqual(await clock(p), t0, 'the clock runs');
    await p.click('#sits [data-k=typical]'); assert.strictEqual(await p.evaluate(() => WHS.app.set.lateP), 8, 'leaving a kind of day restores the settings');
    await p.click('#setupBtn'); await p.click('#start [data-g=op][data-k=manual]'); await p.click('#start [data-a=tune]'); assert(await p.isVisible('#settings [data-p=building]'), 'fine-tune opens the building settings');
  },
  async settings(p) {
    await go(p); await p.evaluate(() => document.querySelector('#play').click());
    for (const k of ['storage', 'tech', 'building', 'crew', 'pick', 'data', 'shift']) { await p.click(`#setbar [data-p=${k}]`); assert(await p.isVisible(`#settings section[data-p=${k}]`), k + ' opens'); }
    await p.click('#setbar [data-p=crew]'); await p.fill('#pickers', '20'); await p.waitForFunction(() => WHS.app.man.agents.filter(a => a.role === 'picker').length === 20, null, { timeout: 5000 });
    assert.match(await p.textContent('#setbar [data-p=crew]'), /20 pickers/);
    await p.click('#sits [data-k=short]'); assert(await p.evaluate(() => WHS.app.man.agents.filter(a => a.role === 'picker').length) < 20, 'a short crew has fewer people'); await p.click('#sits [data-k=typical]'); assert.strictEqual(await p.evaluate(() => WHS.app.man.agents.filter(a => a.role === 'picker').length), 20);
    await p.keyboard.press('Escape'); assert(!(await p.isVisible('#settings')), 'Escape closes the settings');
    await p.click('#setbar [data-p=storage]'); await p.click('#scen [data-k=dense]'); await p.waitForFunction(() => WHS.app.Gm.stats.rowsQ > 0, null, { timeout: 5000 });
  },
  async picking(p) {
    await go(p); await p.evaluate(() => document.querySelector('#play').click()); await p.click('#setbar [data-p=pick]');
    const run = min => p.evaluate(m => { for (let i = 0; i < m * 120; i++) WHS.stepSim(WHS.app.man, 0.5); }, min), after = f => p.waitForFunction(f, null, { timeout: 5000 });
    await p.click('#pickSeg [data-k=zone]'); await after(() => WHS.app.man.zones.length === 3); assert(await p.isVisible('#zones'), 'zone picking asks how many zones'); assert(!(await p.isVisible('#palSeg')), 'one pallet at a time between zones');
    await p.fill('#zones', '5'); await after(() => WHS.app.man.zones.length === 5); await run(90); assert(await p.evaluate(() => WHS.app.man.k.handoffs) > 5, 'pallets pass between zones');
    await p.click('#pickSeg [data-k=wave]'); assert(await p.isVisible('#waveMin')); await after(() => WHS.app.man.waves.length > 1);
    await p.click('#pickSeg [data-k=batch]'); await p.click('#palSeg [data-n="2"]'); await p.click('#routeSeg [data-k=best]'); await p.click('#placeSeg [data-k=family]'); await after(() => { const o = WHS.app.man.ops; return o.route === 'best' && o.palTrip === 2 && o.placement === 'family'; });
    await run(60); await p.evaluate(() => { WHS.app.sel = { agent: WHS.app.man.agents.find(a => a.job && a.job.stops && a.job.stops.some(s => !s.done)) }; }); await p.waitForTimeout(500); assert.match(await p.textContent('#card') || '', /ft to walk|/);
    assert.match(await p.textContent('#setbar [data-p=pick]'), /Batch picking.*Shortest route, 2 pallets/);
    await p.click('#dviews [data-v=manager]'); assert.match(await p.textContent('#panels'), /Where picker time goes.*Walking/);
  },
  async events(p) {
    await go(p); await p.evaluate(() => { document.querySelector('#play').click(); for (let i = 0; i < 11000; i++) WHS.stepSim(WHS.app.man, 0.5); }); const has = k => p.evaluate(k => WHS.app.man.happened.some(r => r.kind === k), k);
    for (const k of ['fork', 'spill', 'wrapper', 'door', 'rush', 'cutoff', 'late', 'leave', 'temps', 'flex', 'hold']) { await p.click('#evBtn'); await p.click(`.pop.ev [data-ev=${k}]`); assert(await has(k), k + ' happened'); assert(!(await p.locator('.pop').count()), 'the list closes'); }
    await p.waitForFunction(() => document.querySelectorAll('#issues button').length >= 4); assert.match(await p.textContent('#issues'), /broken down.*until \d\d:\d\d/); assert(await p.locator('#track .mk.ev').count() >= 11, 'each event is marked on the timeline');
    await p.click('#issues button >> nth=1'); await p.evaluate(() => { WHS.app.playing = false; for (let i = 0; i < 12000; i++) WHS.stepSim(WHS.app.man, 0.5); }); await p.waitForFunction(() => !document.querySelectorAll('#issues button').length);
    await p.click('#evBtn'); await p.click('.pop.ev [data-tr=rough]'); assert.strictEqual(await p.evaluate(() => WHS.app.man.surprises.length), 7); await p.click('#sits [data-k=typical]');
  },
  async best(p) {
    await go(p); await p.evaluate(() => document.querySelector('#play').click()); await p.click('#tabs [data-t=best]'); await p.uncheck('[data-allow=crew]'); await p.uncheck('[data-allow=how]'); await p.click('[data-goal="0.95"]');
    await p.click('#findGo'); await p.waitForSelector('#findStop'); await p.waitForSelector('#findUse', { timeout: 100000 }); assert.match(await p.textContent('#fres'), /on time for \$[\d,]+ a day[\s\S]*Stretch wrappers1 → 2/); assert(await p.locator('#srch .hit').count() >= 3, 'each setup tried is a point');
    await p.click('#findUse'); assert.strictEqual(await p.evaluate(() => WHS.app.man.wrappers.length), 2, 'the setup it found runs on the floor'); assert(await p.isVisible('#v-live'));
    await p.click('#tabs [data-t=cmp]'); assert.match(await p.inputValue('.cmp .nm'), /^Before/); await p.click('#nDays [data-n="1"]');   // the setup from before stays, to go back to
    await p.waitForFunction(() => document.querySelectorAll('#cmpBody tr:first-child b').length === 2, null, { timeout: 60000 }); assert.match(await p.textContent('#cmpBody'), /Orders on time.*%.*Cost of the day\$/);
    await p.fill('.cmp .nm', 'One wrapper'); await p.press('.cmp .nm', 'Enter'); await p.click('#tabs [data-t=live]'); await p.reload(); await p.waitForFunction(() => window.WHS && WHS.app.man); await p.click('#tabs [data-t=cmp]'); assert.strictEqual(await p.inputValue('.cmp .nm'), 'One wrapper', 'saved setups are still there after a reload');
    await p.click('.cmp [data-del]'); assert.strictEqual(await p.locator('.cmp .nm').count(), 0);
  },
  // the same runs without web workers, in slices of the page's own time
  async noworkers(p) {
    await p.addInitScript(() => { window.Worker = class { constructor() { throw new Error('no workers here'); } }; }); await go(p); await p.evaluate(() => document.querySelector('#play').click()); await p.click('#tabs [data-t=cmp]'); await p.click('#nDays [data-n="1"]'); await p.click('#ideas button >> nth=1');
    await p.waitForFunction(() => document.querySelectorAll('#cmpBody tr:first-child b').length === 2, null, { timeout: 90000 }); assert.strictEqual(await p.evaluate(() => WHS.pool.size), 1);
  },
  async year(p) {
    await go(p); await p.evaluate(() => document.querySelector('#play').click()); await p.click('#tabs [data-t=year]'); await p.click('#crewPlanBtn'); await p.waitForFunction(() => WHS.app.year, null, { timeout: 90000 });
    const r = await p.evaluate(() => WHS.app.year.rows.map(x => x.man.need.picker)); assert.strictEqual(r.length, 12); assert(Math.max(...r) > Math.min(...r) + 4, 'the busy months need more pickers'); assert.match(await p.textContent('#v-dash'), /Pickers?/);
  },
  async dashboard(p) {
    await go(p); await p.evaluate(() => { document.querySelector('#play').click(); for (let i = 0; i < 24000; i++) WHS.stepSim(WHS.app.man, 0.5); });
    for (const v of ['dock', 'manager', 'floor']) { await p.click(`#dviews [data-v=${v}]`); assert.strictEqual(await p.locator('#kpis .k').count(), 6); assert.strictEqual(await p.locator('#panels .pn').count(), 3); }
    await p.click('#custBtn'); assert(await p.isDisabled('.pop [data-tile=wait]'), 'the seventh number waits for a free place'); await p.uncheck('.pop [data-tile=cost]'); await p.check('.pop [data-tile=wait]');
    assert.match(await p.textContent('#kpis'), /Truck wait/); assert.doesNotMatch(await p.textContent('#kpis'), /Labor cost/); await p.keyboard.press('Escape');
    for (const t of ['best', 'cmp', 'dock', 'storage', 'year', 'auto', 'live']) { await p.click(`#tabs [data-t=${t}]`); const n = (await p.textContent(t === 'live' ? '#v-live' : '#v-dash')).length; assert(n > 80, t + ' has content'); }
    const fit = await p.evaluate(() => document.documentElement.scrollHeight - innerHeight); assert(fit <= 0, 'everything fits one screen on a desktop');
  },
  async view3d(p) {
    await go(p, '?go&view=3d'); await p.waitForFunction(() => WHS.view3.v && WHS.view3.v.S.sim, null, { timeout: 60000 });
    for (const k of ['aisle', 'dock', 'yard', 'top', 'overview']) { await p.click(`#ctl3 [data-p=${k}]`); await p.waitForTimeout(80); }
    await p.click('#tour'); await p.waitForTimeout(300); assert((await p.textContent('#cap3')).length > 3, 'the tour names what it shows'); await p.click('#tour');
    await p.evaluate(() => { WHS.app.sel = { agent: WHS.app.man.agents[4] }; WHS.view3.v.follow(WHS.app.sel.agent); }); await p.waitForTimeout(600); assert.match(await p.textContent('#cap3'), /Following/); await p.click('#unfollow');
    await p.click('#dim [data-d="2d"]'); await p.click('#dim [data-d="3d"]'); await p.setViewportSize({ width: 1100, height: 700 }); await p.waitForTimeout(300);
    const s = await p.evaluate(() => { const c = document.querySelector('#cv3'), b = document.querySelector('#box'); return [c.clientWidth - b.clientWidth, c.clientHeight - b.clientHeight]; }); assert.deepStrictEqual(s, [0, 0]);
  },
  async upload(p) {
    const said = re => p.waitForFunction(r => new RegExp(r).test(document.querySelector('#dbox [data-filemsg]').textContent), re, { timeout: 15000 }), file = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
    await go(p, '?view=2d'); await p.click('#start [data-k=mine]'); assert(await p.isVisible('#dataBox')); for (const n of ['Products', 'Orders', 'Carriers', 'Inbound', 'Monthly', 'Settings']) assert.match(await p.textContent('.dneed'), new RegExp(n));
    await p.setInputFiles('#file', file('broken.csv', 'a,b\n1,2\n')); await said('not loaded'); assert.strictEqual(await p.evaluate(() => WHS.app.src), 'sample', 'a file that cannot be used changes nothing');
    await p.setInputFiles('#file', path.join(ROOT, 'templates', 'warehouse_sim_template.xlsx')); await said('is loaded'); assert.strictEqual(await p.evaluate(() => WHS.app.src), 'mine'); assert.match(await p.textContent('.dneed'), /✓ 900 items[\s\S]*✓ 1 day/);
    await p.click('#dbox [data-a=done]'); await p.click('#start [data-a=go]'); assert.match(await p.textContent('#setbar [data-p=data]'), /Nov 16.*114 orders/);
    // an export of orders alone, dropped on the running page
    await p.click('#setbar [data-p=data]'); await p.click('#ownBtn');
    const rows = ['Order,Item,Qty,Date']; for (let d = 2; d < 7; d++) for (let o = 0; o < 20 + 10 * d; o++) for (let l = 0; l < 4; l++) rows.push(`${d}-${o},SKU${(o * 7 + l * 3) % 40},${1 + (o + l) % 6},2026-11-0${d}`);
    await p.evaluate(t => { const dt = new DataTransfer(); dt.items.add(new File([t], 'orders-export.csv')); for (const k of ['dragover', 'drop']) window.dispatchEvent(Object.assign(new DragEvent(k, { bubbles: true, cancelable: true, dataTransfer: dt }))); }, rows.join('\n')); await said('orders-export.csv is loaded');
    await p.click('#dbox [data-a=done]'); assert.strictEqual(await p.locator('#dbars button').count(), 5); await p.click('#dbars button:last-child'); await p.waitForFunction(() => WHS.app.plan.date === '2026-11-06'); assert.strictEqual(await p.evaluate(() => WHS.app.plan.orders.length), 80);
    await p.click('#sits [data-k=peak]'); assert.match(await p.textContent('#seasonHint'), /busiest one/); await p.click('#seasonSeg [data-s=avg]'); await p.waitForFunction(() => WHS.app.plan.date === null);
    await p.click('#sampleBtn'); await p.waitForFunction(() => WHS.app.src === 'sample' && !WHS.app.data.orders);
  },
  async shift(p) {
    await go(p); await p.click('#skip'); await p.waitForSelector('#endbar:not([hidden])', { timeout: 60000 }); assert.match(await p.textContent('#endbar'), /lines picked/);
    const s = await p.evaluate(() => ({ late: WHS.app.man.k.late, lines: WHS.app.man.k.lines, plan: WHS.app.plan.d.pickLines, adv: WHS.advice(WHS.app.man) })); assert(s.lines > 0.9 * s.plan, 'the day gets picked');
    if (s.adv && s.adv.act) { await p.click('#advBtn'); assert.strictEqual(await p.evaluate(k => WHS.app.set[k], s.adv.key), s.adv.val, 'the advice button applies the change'); }
    await p.click('#restart'); assert(!(await p.isVisible('#endbar')));
  },
  async automated(p) {
    await go(p); await p.click('#setbar [data-p=tech]'); await p.click('#mode [data-m=auto]'); await p.check('#techs [data-tech=arms]'); await p.waitForFunction(() => WHS.app.auto && WHS.app.auto.auto, null, { timeout: 8000 });
    await p.click('#show [data-v=man]'); await p.click('#show [data-v=auto]'); await p.evaluate(() => { WHS.app.basis = 'day'; }); await p.click('#skip'); await p.waitForSelector('#endbar:not([hidden])', { timeout: 90000 });
    await p.click('#endbar [data-e=auto]'); await p.waitForFunction(() => /payback/i.test(document.querySelector('#v-dash').textContent), null, { timeout: 5000 });
    assert.doesNotMatch(await p.textContent('#v-dash'), /NaN|undefined|Infinity/, 'every figure is a number');
  },
  async phone(p) {
    await p.setViewportSize({ width: 390, height: 844 }); await go(p, '?view=2d'); await noOverflow(p, 'start'); await p.click('#start [data-a=go]'); await noOverflow(p, 'live');
    await p.click('#setbar [data-p=storage]'); assert(await p.isVisible('#settings')); await p.click('#dClose');
    for (const t of ['best', 'cmp', 'dock', 'storage', 'year', 'auto']) { await p.click(`#tabs [data-t=${t}]`); await noOverflow(p, t); }
  },
};

(async () => {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CASES), b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let bad = 0; const queue = names.slice();
  const worker = async () => { while (queue.length) { const n = queue.shift(), t = Date.now(), p = await b.newPage({ viewport: { width: 1440, height: 900 } }), errs = []; p.setDefaultTimeout(20000); p.on('pageerror', e => errs.push(e.message));
    try { await CASES[n](p); assert.strictEqual(errs.length, 0, 'page errors: ' + errs.join(' | ')); console.log(`ok    ${n} (${((Date.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { bad++; console.log(`FAIL  ${n}: ${e.message.slice(0, 900)}${errs.length ? '\n      page errors: ' + errs.join(' | ') : ''}`); }
    await p.close(); } };
  await Promise.all([worker(), worker(), worker()]); await b.close(); console.log(bad ? `${bad} of ${names.length} failed` : `all ${names.length} passed`); process.exit(bad ? 1 : 0);
})();
