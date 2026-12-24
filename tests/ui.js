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
    await p.click('#start [data-g=crew][data-k=pickers][data-d="1"]'); await p.click('#start [data-goal="0.98"]'); assert.match(await p.textContent('#start .cstep >> nth=0'), /17/);
    await p.click('#start [data-a=go]'); assert(!(await p.isVisible('#start')), 'the start screen closes');
    const s = await p.evaluate(() => [WHS.app.set.scenario, WHS.app.set.lateP, WHS.app.mode, WHS.app.playing, WHS.app.set.pickers, WHS.app.goal]); assert.deepStrictEqual(s, ['double', 35, 'auto', true, 17, 0.98]); await p.waitForFunction(() => /goal 98%/.test(document.querySelector('#kpis').textContent));
    const t0 = await clock(p); await p.waitForFunction(t => document.querySelector('#clock').textContent !== t, t0);   // the clock runs
    await p.click('#sits [data-k=typical]'); assert.strictEqual(await p.evaluate(() => WHS.app.set.lateP), 8, 'leaving a kind of day restores the settings');
    await p.click('#setupBtn'); await p.click('#start [data-g=op][data-k=manual]'); await p.click('#start [data-a=tune]'); assert(await p.isVisible('#settings [data-p=building]'), 'fine-tune opens the building settings');
  },
  // the walkthrough: every stop lights up something on the screen, the card never leaves it, and the lit part can be used
  async around(p) {
    const stop = async (i, size) => { await p.waitForFunction(i => document.querySelector('.acard small').textContent.startsWith(i + ' of'), i); 
      const room = () => { const c = document.querySelector('.acard').getBoundingClientRect(), r = document.querySelector('.aring').getBoundingClientRect(); return [c.left, c.top, innerWidth - c.right, innerHeight - c.bottom, r.width - 60, r.height - 30]; };
      await p.waitForFunction(`(${room})().every(v => v >= 0)`).catch(async () => assert.fail(`${size}, stop ${i}: the card or the light is off the screen ${(await p.evaluate(room)).map(Math.round)}`)); };
    for (const [w, h] of [[1440, 900], [1280, 720], [390, 844]]) {
      await p.setViewportSize({ width: w, height: h }); await go(p, '?view=2d'); await p.click('#start [data-a=tour]'); for (let i = 1; i <= 6; i++) { await stop(i, w); if (i < 6) await p.click(`.acard [data-n="${i}"].pri`); } await noOverflow(p, 'walkthrough');
      assert.strictEqual(await p.evaluate(() => WHS.app.tab), 'best'); await p.keyboard.press('ArrowLeft'); await stop(5, w); await p.keyboard.press('Escape'); assert.strictEqual(await p.locator('.around').count(), 0);
    }
    await p.setViewportSize({ width: 1440, height: 900 }); await p.click('#tourBtn'); await stop(1); await p.click('#start [data-k=mine]'); await p.waitForSelector('.acard', { state: 'hidden' });   // the data window gets the screen to itself
    await p.click('#dbox [data-a=done]'); await stop(1);
    await p.click('.acard [data-n="1"]'); await p.click('.acard [data-n="2"]'); await p.click('.acard [data-n="3"]'); await p.click('.acard [data-n="4"]'); await stop(5); await p.click('#setbar [data-p=pick]'); await p.click('#routeSeg [data-k=best]'); assert.strictEqual(await p.evaluate(() => WHS.app.set.route), 'best', 'the lit part can be used');
    await p.click('.acard [data-n="5"]'); await stop(6); await p.click('.acard [data-n=data]'); assert(await p.isVisible('#dataBox')); assert.strictEqual(await p.locator('.around').count(), 0);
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
  // the Improve tab: every what-if runs the same days, each step explains itself, and an answer can go on the floor
  async best(p) {
    await go(p); await p.evaluate(() => document.querySelector('#play').click()); await p.click('#tabs [data-t=best]'); assert.strictEqual(await p.locator('#steps .step').count(), 5); await p.click('[data-goal="0.95"]');
    await p.click('#findGo'); await p.waitForSelector('#findStop'); await p.waitForSelector('#findGo', { timeout: 200000 }); assert(await p.evaluate(() => WHS.app.road.R && !WHS.app.road.err), 'every what-if finished');
    const R = await p.evaluate(() => WHS.app.road.opts.map(x => ({ stage: x.stage, key: x.key, on: x.r.onTime, miles: x.r.miles, need: x.need && x.need.all.onTime, people: x.need && x.need.all.people }))), of = k => R.filter(x => x.stage === k);
    assert.deepStrictEqual([of('pick').length, of('slot').length, of('auto').length], [8, 4, 3]); assert(of('slot').find(x => x.key === 'smart').miles < 0.85 * of('today')[0].miles, 'better slotting means less walking');
    assert.match(await p.textContent('#roadSay'), /Today \d+(\.\d)?% of orders leave on time with \d+ people\. You need \d+ to reach (9[5-9]|100)(\.\d)?%/); assert.match(await p.textContent('#sdet'), /day by day[\s\S]*Without changing how you work/);
    const step = async (k, re) => { await p.click(`#steps [data-step=${k}]`); assert.match(await p.textContent('#sdet'), re); };
    await step('pick', /8 ways to pick[\s\S]*Miles walked/); await step('auto', /Three levels of automation[\s\S]*Pays back in/); await step('need', /Your warehouse at 95% on time[\s\S]*You need[\s\S]*Pickers/); assert(await p.locator('#srch .hit').count() >= 3, 'each setup tried is a point');
    await step('slot', /Move \d+ of \d+ products/); const [f] = await Promise.all([p.waitForEvent('download'), p.click('#slotCsv')]), csv = require('fs').readFileSync(await f.path(), 'utf8').trim().split('\n'); assert.match(csv[0], /^Order of work,SKU/); assert(csv.length > 100, 'the move list is complete');
    const said = await p.evaluate(() => WHS.simBrief().replace(/<[^>]*>/g, ' ')); assert.match(said, /Takeaways[\s\S]*of orders on time with \d+ people[\s\S]*What it takes to ship 95% on time[\s\S]*What if: slotting[\s\S]*What you need[\s\S]*What changes:[\s\S]*Scorecard/); assert.doesNotMatch(said, /undefined|NaN/);
    await p.click('#steps [data-step=need]'); await p.click('[data-use-step=need]'); assert(await p.isVisible('#v-live')); const N = await p.evaluate(() => [WHS.app.road.all.best.job.set, WHS.app.man.wrappers.length, WHS.app.man.agents.filter(a => a.role === 'picker').length]); assert.deepStrictEqual([N[1], N[2]], [N[0].wrappers, N[0].pickers], 'the answer runs on the floor');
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
    for (const t of ['best', 'cmp', 'data', 'dock', 'storage', 'year', 'auto', 'live']) { await p.click(`#tabs [data-t=${t}]`); const n = (await p.textContent(t === 'live' ? '#v-live' : '#v-dash')).length; assert(n > 80, t + ' has content'); }
    const fit = await p.evaluate(() => document.documentElement.scrollHeight - innerHeight); assert(fit <= 0, 'everything fits one screen on a desktop');
  },
  async view3d(p) {
    await go(p, '?go&view=3d'); await p.waitForFunction(() => WHS.view3.v && WHS.view3.v.S.sim, null, { timeout: 60000 });
    for (const k of ['aisle', 'dock', 'yard', 'top', 'overview']) { await p.click(`#ctl3 [data-p=${k}]`); await p.waitForTimeout(80); }
    await p.click('#tour'); await p.waitForFunction(() => document.querySelector('#cap3').textContent.length > 3); await p.click('#tour');   // the flight names what it shows
    await p.evaluate(() => { WHS.app.sel = { agent: WHS.app.man.agents[4] }; WHS.view3.v.follow(WHS.app.sel.agent); }); await p.waitForFunction(() => /Following/.test(document.querySelector('#cap3').textContent)); await p.click('#unfollow');
    await p.click('#dim [data-d="2d"]'); await p.click('#dim [data-d="3d"]'); await p.setViewportSize({ width: 1100, height: 700 }); await p.waitForFunction(() => { const c = document.querySelector('#cv3'), b = document.querySelector('#box'); return c.clientWidth === b.clientWidth && c.clientHeight === b.clientHeight; });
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
    // it does not say what the warehouse looks like: one click sizes one, and the floor runs in it
    assert.match(await p.textContent('#dbox [data-fit]'), /does not describe the warehouse/); await p.click('#dbox [data-a=fit]'); await p.waitForFunction(() => /Sized for your data/.test(document.querySelector('#dbox [data-fit]').textContent), null, { timeout: 60000 });
    const S = await p.evaluate(() => { const s = WHS.app.set; return { crew: s.pickers + s.forklifts + s.receivers + s.shippers, sqft: s.width * s.depth, floor: WHS.app.man.agents.filter(a => a.role === 'picker').length === s.pickers && WHS.app.man.G.W === s.width }; }); assert(S.crew < 15 && S.sqft < 60000 && S.floor, 'a small file gets a small warehouse: ' + JSON.stringify(S));
    await p.click('#dbox [data-a=done]'); await p.click('#tabs [data-t=data]'); assert.match(await p.textContent('#dataCard'), /orders-export\.csv: 40 products[\s\S]*5 days of orders[\s\S]*What it means here[\s\S]*An order has 4 lines/); assert.doesNotMatch(await p.textContent('#dataCard'), /NaN|undefined|Infinity/);
    await p.click('[data-see=pick]'); assert.strictEqual(await p.getAttribute('#steps [data-step=pick]', 'aria-selected'), 'true'); await p.click('#tabs [data-t=live]'); assert.strictEqual(await p.locator('#dbars button').count(), 5); await p.click('#dbars button:last-child'); await p.waitForFunction(() => WHS.app.plan.date === '2026-11-06'); assert.strictEqual(await p.evaluate(() => WHS.app.plan.orders.length), 80);
    await p.click('#sits [data-k=peak]'); assert.match(await p.textContent('#seasonHint'), /busiest one/); await p.click('#seasonSeg [data-s=avg]'); await p.waitForFunction(() => WHS.app.plan.date === null);
    await p.click('#sampleBtn'); await p.waitForFunction(() => WHS.app.src === 'sample' && !WHS.app.data.orders);
  },
  async shift(p) {
    await go(p); await p.waitForFunction(() => WHS.app.man.t > 420); await p.click('#skip'); await p.waitForSelector('#endbar:not([hidden])', { timeout: 60000 }); assert.match(await p.textContent('#endbar'), /lines picked/);
    const [live, lab] = await p.evaluate(() => { const pick = r => [r.lines, r.cases, r.late, Math.round(r.miles * 100), r.stops]; return [pick(WHS.LAB.result(WHS.app.man, WHS.todayJob())), pick(WHS.LAB.run(WHS.todayJob(), WHS.app.data))]; }); assert.deepStrictEqual(live, lab, 'the day on screen and the same day in the background end the same');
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
    for (const t of ['best', 'cmp', 'data', 'dock', 'storage', 'year', 'auto']) { await p.click(`#tabs [data-t=${t}]`); await noOverflow(p, t); }
  },
};

(async () => {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CASES), b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let bad = 0; const queue = names.slice();
  const worker = async () => { while (queue.length) { const n = queue.shift(), t = Date.now(), p = await b.newPage({ viewport: { width: 1440, height: 900 } }), errs = []; p.setDefaultTimeout(process.env.CI ? 60000 : 20000); p.on('pageerror', e => errs.push(e.message));
    try { await CASES[n](p); assert.strictEqual(errs.length, 0, 'page errors: ' + errs.join(' | ')); console.log(`ok    ${n} (${((Date.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { bad++; console.log(`FAIL  ${n}: ${e.message.slice(0, 900)}${errs.length ? '\n      page errors: ' + errs.join(' | ') : ''}`); }
    await p.close(); } };
  await Promise.all(Array.from({ length: process.env.CI ? 1 : 3 }, worker)); await b.close(); console.log(bad ? `${bad} of ${names.length} failed` : `all ${names.length} passed`); process.exit(bad ? 1 : 0);
})();
