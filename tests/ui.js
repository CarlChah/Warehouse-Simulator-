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
    await p.click('#start [data-g=crew][data-k=pickers][data-d="1"]'); await p.click('#start [data-goal="0.98"]'); assert.match(await p.textContent('#start .cstep >> nth=0'), /14/);
    await p.click('#start [data-a=go]'); assert(!(await p.isVisible('#start')), 'the start screen closes');
    const s = await p.evaluate(() => [WHS.app.set.scenario, WHS.app.set.lateP, WHS.app.mode, WHS.app.playing, WHS.app.set.pickers, WHS.app.goal]); assert.deepStrictEqual(s, ['double', 35, 'auto', true, 14, 0.98]); await p.waitForFunction(() => /goal 98%/.test(document.querySelector('#kpis').textContent));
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
    // the person's own mix of rows: as asked when they fit, and one kind makes room for the other in a full building
    const rows = (s, d) => p.waitForFunction(([s, d]) => WHS.app.Gm.stats.rowsS === s && WHS.app.Gm.stats.rowsD === d && !WHS.app.Gm.stats.rowsQ, [s, d], { timeout: 5000 }), set = async (k, n) => { await p.fill(`#mx-${k}`, String(n)); await p.press(`#mx-${k}`, 'Enter'); };
    await p.click('#scen [data-k=rows]'); await p.waitForFunction(() => { const t = WHS.app.Gm.stats; return t.rowsS === t.rowsD && t.rowsS > 5; }, null, { timeout: 5000 }); await set('rowsD', 6); await set('rowsS', 8); await rows(8, 6);
    await p.click('#mixBox [data-k=rowsD][data-d="1"]'); await rows(8, 7); assert.match(await p.textContent('#mixBox'), /room for \d+ single-deep rows/); await set('rowsD', 99); await p.waitForFunction(() => !WHS.app.Gm.stats.rowsS && WHS.app.Gm.stats.rowsD > 20, null, { timeout: 5000 }); assert.doesNotMatch(await p.textContent('#mixBox'), /Only/);
    await set('rowsS', 10); await p.waitForFunction(() => WHS.app.Gm.stats.rowsS === 10 && WHS.app.Gm.stats.rowsD > 10, null, { timeout: 5000 }); assert.match(await p.textContent('#setbar [data-p=storage]'), /10 single, \d+ double/); await p.click('#tabs [data-t=storage]'); assert.match(await p.textContent('#v-dash'), /Your own mix/);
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
  // the business case, from the button to the printed page; the numbers behind it can be changed and are still there after a reload
  async case(p) {
    await go(p); await p.evaluate(() => document.querySelector('#play').click()); await p.click('#tabs [data-t=case]'); assert.match(await p.textContent('#caseTab'), /distribution center or 3PL/);
    await p.click('#caseMatch'); await p.waitForFunction(() => document.activeElement && document.activeElement.dataset.match === 'cases', null, { timeout: 60000 }); await p.keyboard.press('Escape'); assert(!(await p.isVisible('#realBox'))); await p.click('[data-goal="0.98"]');
    await p.click('#findGo'); await p.waitForSelector('#caseTab #findStop'); await p.waitForFunction(() => /Simulated \d+ days/.test(document.querySelector('#caseRun').textContent)); await p.waitForSelector('#casePrint', { timeout: 240000 });
    const txt = () => p.innerText('#caseTab'), K = () => p.evaluate(() => { const K = WHS.caseNow(); return { best: K.B.key, rows: K.L.map(o => ({ key: o.key, on: o.r.onTime, held: o.held, spent: o.m.spent, gain: o.m.gain, pay: o.m.pay, late: o.m.late })) }; });
    let s = await K(); assert.strictEqual(s.rows[0].key, 'today'); assert(s.rows.length >= 5, 'every option is on the table: ' + s.rows.map(r => r.key)); assert.strictEqual(await p.locator('.caset tbody tr').count(), s.rows.length); assert(s.rows.find(r => r.key === s.best).held, 'the one it picks reaches the goal');
    assert.match(await txt(), /You ship \d+(\.\d)?% of orders on time and need 98%[\s\S]*Doing nothing costs\s*\$[\d.]+[KM] a year[\s\S]*Recommended[\s\S]*Pays back in/i); assert.doesNotMatch(await txt(), /NaN|undefined|Infinity/);
    await p.waitForFunction(() => WHS.app.road.hard && !WHS.app.road.hard.on, null, { timeout: 120000 }); await p.waitForFunction(() => { const g = WHS.app.road.grow; return g && Object.values(g).every(x => x.on !== true); }, null, { timeout: 120000 }); await p.waitForTimeout(200);
    assert.strictEqual(await p.locator('#caseTab td small', { hasText: 'running' }).count(), 0, 'every harder day has run'); assert.match(await txt(), /People count the office too: a dock clerk and the supervisor/); assert.match(await txt(), /What if the day is harder[\s\S]*In November[\s\S]*Your peak in November[\s\S]*November ships \d+% more a day[\s\S]*Growth[\s\S]*First steps/i); assert.doesNotMatch(await txt(), /(Plan|unless you add) \d+ (more )?people[^.]*wrappers from/, 'a stretch wrapper is not one of the people to hire'); await p.waitForFunction(() => { const b = WHS.app.road.busy; return b && Object.values(b).every(x => x.on !== true); }, null, { timeout: 120000 });
    assert.match(await txt(), /When would automation win\?[\s\S]*The equipment costs\s+\$[\d.]+[KM]\s+(\$[\d.]+[KM] or less|not even for free)[\s\S]*Shifts a day|this stays the better choice as long as/i);
    { const o = s.rows.find(r => r.key === 'early'); assert(o && o.spent === 0 && o.on > s.rows[0].on, 'overtime is one of the options: ' + JSON.stringify(o)); assert.match(await txt(), /Overtime\s+Same people, starting .* earlier/); if (s.best !== 'early') assert.match(await txt(), /Until it runs, overtime can (stop|cut) the late orders[\s\S]*a month in extra pay/); }
    if (s.rows.find(r => r.key === 'quick')) { const [q, w] = ['quick', 'way'].map(k => s.rows.find(r => r.key === k)); assert(q.held && q.spent < w.spent / 2 && s.rows.indexOf(q) === s.rows.indexOf(w) - 1, 'the smaller step costs less than half: ' + JSON.stringify([q, w])); assert.match(await txt(), /Better (picking|slotting) only/); }
    { const o = s.rows.find(r => r.key === 'later'); assert(o && o.spent === 0 && o.pay === 0 && o.gain > 0 && o.on > s.rows[0].on, 'later pickups are one of the options: ' + JSON.stringify(o)); assert.match(await txt(), /Later pickups\s+Same people, every truck leaving .* later/); assert.match(await txt(), /Ask your carriers first\. If every truck leaves half an hour later[\s\S]*at no extra cost/); }
    // a number of the person's own: worth more, so being late costs more
    await p.click('#caseNums summary'); const late = s.rows[0].late; await p.fill('[data-kase=value]', '50'); await p.press('[data-kase=value]', 'Enter'); s = await K(); assert(Math.abs(s.rows[0].late - 2 * late) < 1, 'twice the value, twice the charges'); assert.match(await p.textContent('#caseNums'), /1 of \d+ changed by you[\s\S]*yours/);
    await p.fill('[data-kase=share]', '999'); await p.press('[data-kase=share]', 'Enter'); assert.strictEqual(await p.inputValue('[data-kase=share]'), '100', 'within its limits'); assert(await p.isVisible('[data-kase=share]'), 'the numbers stay open');
    { const [f] = await Promise.all([p.waitForEvent('download'), p.click('#caseXlsx')]); assert.match(f.suggestedFilename(), /^Business case.*\.xlsx$/); const b = await require('../tools/warehouse/src/xlsx.js').read(new Uint8Array(require('fs').readFileSync(await f.path())).buffer), now = await K(); assert.deepStrictEqual(b.Decision.rows.map(r => Math.round(r['To start'])), now.rows.map(r => Math.round(r.spent)), 'the workbook says the same'); assert.strictEqual(b.Numbers.rows[0].Value, 50, 'with the numbers typed in'); }
    await p.click('#casePrint'); const page = await p.innerText('.brief-sheet'); assert.match(page, /Business case[\s\S]*The options[\s\S]*First steps[\s\S]*Risks[\s\S]*What if the numbers are off[\s\S]*Where the numbers come from[\s\S]*set by you/i); assert.doesNotMatch(page, /NaN|undefined|Infinity/); await p.keyboard.press('Escape');
    await p.click('[data-case-use]'); assert(await p.isVisible('#v-live'), 'the chosen option runs on the floor'); await p.click('#tabs [data-t=case]'); assert.match(await txt(), /has changed since this was worked out/);
    await go(p); assert.strictEqual(await p.evaluate(() => WHS.app.kase.value), 50, 'kept for next time'); await p.click('#tabs [data-t=case]'); assert.match(await txt(), /Work out the case/);
    for (const w of [1440, 760, 390]) { await p.setViewportSize({ width: w, height: 844 }); await noOverflow(p, 'business case at ' + w); }
    // a file with a value for each product: the late charges come from there, weighted by what ships
    const v = await p.evaluate(() => { WHS.app.kase = {}; const d = WHS.app.data, was = d.skus.map(s => s.val); d.skus.forEach((s, i) => { s.val = i ? 10 : null; }); const a = WHS.caseNums().value; d.skus.forEach(s => { s.val = null; }); const b = WHS.caseNums().value; d.skus.forEach((s, i) => { s.val = was[i]; }); return [a, b]; }); assert.deepStrictEqual(v, [10, 25], 'the value of a case');
  },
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
    for (const t of ['best', 'case', 'cmp', 'data', 'dock', 'storage', 'year', 'auto', 'live']) { await p.click(`#tabs [data-t=${t}]`); const n = (await p.textContent(t === 'live' ? '#v-live' : '#v-dash')).length; assert(n > 80, t + ' has content'); }
    const fit = await p.evaluate(() => document.documentElement.scrollHeight - innerHeight); assert(fit <= 0, 'everything fits one screen on a desktop');
  },
  async view3d(p) {
    await go(p, '?go&view=3d'); await p.waitForFunction(() => WHS.view3.v && WHS.view3.v.S.sim, null, { timeout: 60000 });
    for (const k of ['aisle', 'dock', 'yard', 'top', 'overview']) { await p.click(`#ctl3 [data-p=${k}]`); await p.waitForTimeout(80); }
    await p.click('#tour'); await p.waitForFunction(() => document.querySelector('#cap3').textContent.length > 3); await p.click('#tour');   // the flight names what it shows
    await p.evaluate(() => { WHS.app.sel = { agent: WHS.app.man.agents[4] }; WHS.view3.v.follow(WHS.app.sel.agent); }); await p.waitForFunction(() => /Following/.test(document.querySelector('#cap3').textContent)); await p.click('#unfollow');
    await p.click('#dim [data-d="2d"]'); await p.click('#dim [data-d="3d"]'); await p.setViewportSize({ width: 1100, height: 700 }); await p.waitForFunction(() => { const c = document.querySelector('#cv3'), b = document.querySelector('#box'); return c.clientWidth === b.clientWidth && c.clientHeight === b.clientHeight; });
  },
  async realistic(p) {
    await go(p, '?go&view=2d'); await p.click('#realBtn'); await p.waitForSelector('#rbox .rfig li', { timeout: 60000 }); assert.strictEqual(await p.locator('#rbox .rfig li').count(), 6); assert.match(await p.textContent('#rbox .sub'), /of 6 are where published figures/);
    assert(await p.locator('#rbox a[href^="https://"]').count() >= 8, 'the figures have sources'); const t = await clock(p); await p.waitForTimeout(400); assert.strictEqual(await clock(p), t, 'the day waits behind it');
    await p.keyboard.press('Escape'); assert(!(await p.isVisible('#realBox'))); await p.waitForFunction(t => document.querySelector('#clock').textContent !== t, t);
    await p.setViewportSize({ width: 390, height: 844 }); await p.click('#realBtn'); await p.waitForSelector('#rbox .rfig li'); assert(await p.evaluate(() => document.querySelector('#rbox').scrollWidth <= innerWidth + 1 && [...document.querySelectorAll('#rbox .rval, #rbox .rsc')].every(e => e.getBoundingClientRect().right <= innerWidth)), 'it fits a phone');
    // the site's own rates: a wrong entry is refused, a good one changes the pace of the crew everywhere, and the way back is one click
    await p.click('#rbox [data-a=tomatch]'); await p.click('#rbox [data-a=match]'); assert.match(await p.textContent('#mtOut'), /at least one/); await p.fill('[data-match=cases]', '9999'); await p.click('#rbox [data-a=match]'); assert.match(await p.textContent('#mtOut'), /from 10 to 600/);
    await p.fill('[data-match=cases]', '105'); await p.fill('[data-match=real]', '20'); await p.click('#rbox [data-a=match]'); await p.waitForFunction(() => /on time over \d+ days/.test(document.querySelector('#mtOut').textContent), null, { timeout: 90000 }); assert.match(await p.textContent('#mtOut'), /Pickers work at \d+% of the standard pace[\s\S]*105 in yours[\s\S]*Too far apart/);
    await p.waitForFunction(() => { const a = WHS.app, v = a.set.paceP; return v < 100 && v > 60 && a.man.pace.picker === v / 100 && document.querySelector('#paceP').value === String(v); }); assert(await p.evaluate(() => document.querySelector('#rbox').scrollWidth <= innerWidth + 1), 'the match fits a phone');
    await p.waitForSelector('#rbox .rfig li', { timeout: 60000 }); await p.click('#rbox [data-a=unmatch]'); await p.waitForFunction(() => WHS.app.set.paceP === 100 && WHS.app.man.pace.picker === 1); await p.waitForSelector('#rbox .rfig li', { timeout: 60000 }); assert.strictEqual(await p.inputValue('[data-match=cases]'), '105'); assert.strictEqual(await p.textContent('#mtOut'), '');
    await p.click('#rbox [data-a=times]'); assert(await p.isVisible('#stdgrid #std-wrap'), 'the times can be changed'); await p.fill('#std-wrap', '60'); await p.locator('#std-wrap').dispatchEvent('change'); await p.keyboard.press('Escape');
    await p.click('#realBtn'); await p.waitForFunction(() => { const x = [...document.querySelectorAll('#rbox .rfig li')].find(e => /stretch wrapper/.test(e.textContent)); return x && /Above/.test(x.textContent); }, null, { timeout: 60000 });   // a wrapper twice as quick as the real ones is called out
  },
  // less detail only when pictures take long, and back again once they are quick; on a slow computer the part that stands still is kept, not drawn again
  async quality(p) {
    await go(p, '?go&view=3d'); await p.waitForFunction(() => WHS.view3.v && WHS.view3.v.S.sim, null, { timeout: 60000 }); assert.deepStrictEqual(await p.evaluate(() => [WHS.view3.v.soft, WHS.view3.v.pace.level]), [true, 3], 'this browser has no graphics card, which the page notices');
    const r = await p.evaluate(() => {
      const A = WHS.app, v = WHS.view3.v, S = v.S, R = v.renderer, w = () => R.domElement.width, real = R.render.bind(R); A.starting = true; A.bg = 1e9; A.playing = false; v.endIntro(); v.preset('overview', true); let T = performance.now() + 1e6;
      const run = (n, d) => { for (let i = 0; i < n; i++) v.draw(A.man, T += d); return [v.pace.level, w()]; }; R.render = () => {};
      v.pace.setMode('auto'); v.pace.set(0); const out = { start: run(4, 16), slow: run(60, 45) }; for (let i = 0; i < 200; i++) run(1, v.pace.level > 1 ? 16.7 : 45); out.settled = [v.pace.level, w()]; run(2500, 16); out.back = [v.pace.level, w()];
      v.pace.set(3); run(5, 16); R.render = real; let n = 0; const rt = R.setRenderTarget.bind(R); R.setRenderTarget = (...a) => { if (a[0]) n++; rt(...a); };
      const kept = f => { n = 0; f(); return n; }; run(3, 16); out.rest = kept(() => run(6, 16)); out.turn = kept(() => { for (let i = 0; i < 3; i++) { v.cam.position.x += 2; v.ctl.target.x += 2; run(1, 16); } });
      // the kept part and what moves over it make the same picture as drawing it all at once
      const shot = () => { const c = document.createElement('canvas'); c.width = 400; c.height = 150; const g = c.getContext('2d'); g.drawImage(R.domElement, 0, 0, 400, 150); return g.getImageData(0, 0, 400, 150).data; };
      v.pace.set(2); run(3, 3000); const a = shot(); v.pace.set(1); run(3, 3000); const b = shot(); let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); out.diff = d / a.length; out.err = R.getContext().getError(); return out;
    });
    assert(r.start[0] === 0 && r.slow[0] > 0 && r.settled[0] > 1 && r.settled[1] < r.start[1] && r.back[0] === 0 && r.back[1] === r.start[1], JSON.stringify(r)); assert(r.rest === 0 && r.turn === 3, 'drawn again only when the camera turns ' + JSON.stringify(r)); assert(r.diff < 6 && r.err === 0, 'same picture ' + JSON.stringify(r));
    // a paused day with the camera at rest is not drawn at all; a turn of the camera wakes it
    await p.evaluate(() => { WHS.app.starting = false; WHS.app.sel = null; document.querySelector('#play').getAttribute('aria-label') === 'Pause' && document.querySelector('#play').click(); WHS.app.playing = false; const v = WHS.view3.v, d = v.draw; window.N = 0; v.draw = (...a) => { window.N++; d(...a); }; });
    await p.waitForTimeout(3000); const n0 = await p.evaluate(() => window.N); await p.waitForTimeout(600); assert.strictEqual(await p.evaluate(() => window.N), n0, 'nothing changes, nothing is drawn'); await p.click('#zin'); await p.waitForFunction(n => window.N > n, n0);
    // the choice in the key; Sharpest makes a new picture with smooth edges, seen from the same spot
    const at = await p.evaluate(() => WHS.view3.v.cam.position.toArray().map(Math.round)); await p.click('#keyBtn'); await p.click('#pic [data-m=best]'); await p.waitForFunction(() => WHS.view3.v && WHS.view3.v.edges && WHS.view3.v.S.sim, null, { timeout: 60000 });
    const z = await p.evaluate(() => [WHS.view3.v.pace.level, WHS.view3.v.cam.position.toArray().map(Math.round), document.querySelectorAll('#cv3').length]); assert(z[0] === 0 && z[2] === 1 && z[1].every((q, i) => Math.abs(q - at[i]) <= 3), JSON.stringify([at, z])); await p.click('#pic [data-m=auto]');
  },
  // the opening shot: once per visit, it starts with the first trailer, any key or click ends it, and it never plays for people who asked for less motion
  async opening(p) {
    const ready = () => p.waitForFunction(() => window.WHS && WHS.view3.v && WHS.view3.v.S.sim, null, { timeout: 60000 }), on = () => p.evaluate(() => WHS.view3.v.opening());
    await p.goto(URL_ + '?view=3d'); await ready(); await p.click('#start [data-a=go]'); await p.waitForSelector('#opener b'); assert.match(await p.textContent('#opener'), /first trailer pulls in[\s\S]*dock doors/); assert.strictEqual(await p.evaluate(() => getComputedStyle(document.querySelector('.stagel')).pointerEvents), 'none');
    await p.evaluate(() => { WHS.view3.v.S.intro.u = 0.6; }); await p.waitForFunction(() => /cases to ship today/.test(document.querySelector('#opener').textContent)); await p.click('#opener button'); assert(!(await on())); assert(!(await p.isVisible('#opener'))); assert.strictEqual(await p.evaluate(() => WHS.app.playing), true, 'the day runs on');
    await p.click('#setupBtn'); await p.click('#start [data-a=go]'); await p.waitForTimeout(300); assert(!(await on()), 'it plays once');
    await p.goto(URL_ + '?view=3d'); await ready(); await p.click('#start [data-a=go]'); await p.waitForSelector('#opener b'); await p.keyboard.press('Escape'); assert(!(await on()), 'a key ends it');
    await p.emulateMedia({ reducedMotion: 'reduce' }); await p.goto(URL_ + '?view=3d'); await ready(); await p.click('#start [data-a=go]'); await p.waitForTimeout(300); assert(!(await on())); await p.emulateMedia({ reducedMotion: null });
  },
  async upload(p) {
    const said = re => p.waitForFunction(r => new RegExp(r).test(document.querySelector('#dbox [data-filemsg]').textContent), re, { timeout: 15000 }), file = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
    await go(p, '?view=2d'); await p.click('#start [data-k=mine]'); assert(await p.isVisible('#dataBox')); for (const n of ['Products', 'Orders', 'Carriers', 'Inbound', 'Monthly', 'Settings']) assert.match(await p.textContent('.dneed'), new RegExp(n));
    await p.setInputFiles('#file', file('broken.csv', 'a,b\n1,2\n')); await said('not loaded'); assert.strictEqual(await p.evaluate(() => WHS.app.src), 'sample', 'a file that cannot be used changes nothing');
    // column names nobody knows: the window asks which is which, shows the first rows, and loads what it was told
    const lines = ['Bon;Thing;Count;Left']; for (let d = 2; d < 6; d++) for (let i = 0; i < 40; i++) lines.push(`${d}${i >> 2};K${i % 8};${1 + i % 3};0${d}/11/2026`);
    await p.setInputFiles('#file', file('own names.csv', lines.join('\n'))); await p.waitForSelector('.colp'); assert.match(await p.textContent('.colp'), /3 columns are still needed: order number, SKU and quantity[\s\S]*Bon[\s\S]*K0/); assert(await p.isDisabled('[data-a=colgo]')); assert.strictEqual(await p.evaluate(() => WHS.app.src), 'sample');
    for (const [k, t] of [['no', 'Bon'], ['sku', 'Count'], ['qty', 'Thing']]) await p.selectOption(`.colp [data-pk=${k}]`, { label: t }); assert.match(await p.textContent('.colp'), /These are not numbers/); for (const [k, t] of [['sku', 'Thing'], ['qty', 'Count']]) await p.selectOption(`.colp [data-pk=${k}]`, { label: t });
    assert.match(await p.textContent('.colp'), /Everything needed is there[\s\S]*02\/11\/2026 is read as 2 Nov/); await p.selectOption('.colp [data-pk=unit]', 'pallet'); await p.click('[data-a=colgo]'); await said('own names.csv is loaded'); const D0 = () => p.evaluate(() => WHS.app.data.orders.days.map(d => [d.date, d.orders.length, d.cases])); assert.deepStrictEqual((await D0())[0], ['2026-11-02', 10, 79 * 60]); assert.strictEqual((await D0()).length, 4);
    // a second thought: the same form, filled in, from the message; then the item list on its own is put onto these orders
    await p.click('#dbox [data-a=colfix]'); await p.waitForSelector('.colp'); assert.strictEqual(await p.inputValue('.colp [data-pk=unit]'), 'pallet'); await p.click('[data-a=colx]'); assert(await p.isVisible('.dneed [data-n=orders]')); await p.click('#dbox [data-a=colfix]'); await p.selectOption('.colp [data-pk=unit]', 'case'); await p.click('[data-a=colgo]'); await p.waitForFunction(() => WHS.app.data.orders.days[0].cases === 79);
    await p.setInputFiles('#file', file('items.csv', 'Item Number,Item Description,Cases per pallet\n' + [0, 1, 2, 3, 4, 5, 6, 7].map(i => `K${i},Item ${i},${30 + i}`).join('\n'))); await said('items.csv is loaded'); assert.deepStrictEqual(await p.evaluate(() => [WHS.app.data.orders.days.length, WHS.app.data.skus.find(s => s.id === 'K3').cpp, WHS.app.data.name]), [4, 33, 'own names.csv']); assert.match(await p.textContent('.dneed'), /✓ 8 items[\s\S]*✓ 4 days/);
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
  // when the trucks leave and come: set by hand, on the orders of a file and on the sample
  async trucks(p) {
    const lines = ['Order,Item,Qty,Ship date,Route']; for (let d = 2; d < 5; d++) for (let i = 0; i < 160; i++) lines.push(`${d}${i >> 2},K${i % 40},${1 + i % 6},2026-11-0${d},${['North', 'South', 'West'][(i >> 2) % 3]}`); const A = f => p.evaluate(f), box = '#dbox ';
    await go(p, '?view=2d'); await p.click('#start [data-k=mine]'); await p.setInputFiles('#file', { name: 'routes.csv', mimeType: '', buffer: Buffer.from(lines.join('\n')) }); await p.waitForSelector(box + '.fitrow [data-a=trk]'); assert.match(await p.textContent(box + '.fitrow'), /does not say when your trucks leave[\s\S]*3 departures come from your orders[\s\S]*made up/); assert.match(await p.textContent('.dneed [data-n=carriers]'), /check the times/);
    await p.click(box + '.fitrow [data-a=trk]'); assert.strictEqual(await p.locator('[data-tk=name]').count(), 0, 'departures on the orders keep their names'); assert.strictEqual(await p.locator('[data-a=trkdel]').count(), 0); const at = async (i, t) => { await p.fill(`[data-tk=cutoff][data-i="${i}"]`, t); await p.press(`[data-tk=cutoff][data-i="${i}"]`, 'Tab'); await p.waitForTimeout(50); };
    await at(0, '10:00'); await at(1, '12:30'); await at(2, '17:30'); assert.match(await p.textContent('.trk .note'), /shift ends at 14:30: one departure is later/); await p.fill('[data-tk=in-n]', '3'); await p.press('[data-tk=in-n]', 'Tab'); await p.click('[data-a=trkgo]');
    assert.deepStrictEqual(await A(() => [WHS.app.data.carriers.map(c => [c.name, c.cutoff]), WHS.app.data.inbound.length, WHS.app.data.own.carriers]), [[['North', 600], ['South', 750], ['West', 1050]], 3, true]); assert.match(await p.textContent('.dneed'), /✓ 3 departures[\s\S]*✓ 3 trucks/);
    // a truck that leaves after the shift is said, and one click moves the end of the shift
    assert.match(await p.textContent(box + '.fitrow.warn'), /One departure leaves after the shift ends at 14:30/); await p.click('[data-a=trkend]'); assert.strictEqual(await A(() => WHS.app.set.shiftEnd), 1065); assert.strictEqual(await p.locator('.fitrow.warn').count(), 0);
    await p.click(box + '[data-a=done]'); await p.click('#start [data-a=go]'); await p.waitForFunction(() => WHS.app.man.plan ? true : true); await p.waitForTimeout(400); assert.deepStrictEqual(await A(() => WHS.app.man.carriers.map(c => [c.name, Math.round(WHS.app.plan.shift.start / 60 + c.depart / 60)])), [['North', 600], ['South', 750], ['West', 1050]]); const own = await A(() => WHS.app.plan.orders.every(o => ['North', 'South', 'West'].includes(WHS.app.plan.carriers[o.carrier].name))); assert(own);
    // the sample too, from the dock tab: names, shares, one more departure, all later, and back
    await p.click('#setbar [data-p=data]'); await p.click('#sampleBtn'); await p.waitForFunction(() => WHS.app.src === 'sample' && WHS.app.man.carriers.length >= 14); await p.click('#tabs [data-t=dock]'); await p.click('.ptop [data-a=trucks]'); assert.strictEqual(await p.locator('[data-tk=name]').count(), 14); const was = await A(() => WHS.app.data.carriers[0].cutoff);
    for (const w of [390, 760, 1100]) { await p.setViewportSize({ width: w, height: 844 }); const r = await A(() => [document.querySelector('.dneed').getBoundingClientRect().right, document.querySelector('.trk .tablewrap').getBoundingClientRect().right]); assert(Math.max(...r) <= w, `the form fits a screen of ${w}: ${r}`); } await p.setViewportSize({ width: 1440, height: 900 });
    await p.click('[data-a=trkall][data-by="15"]'); await p.click('[data-a=trkadd]'); await p.keyboard.type('Night <b>LTL</b>'); await p.click('[data-a=trkgo]'); assert.deepStrictEqual(await A(() => { const L = WHS.app.data.carriers; return [L.length, L[0].cutoff, L.some(c => c.name === 'Night <b>LTL</b>'), Math.round(100 * L.reduce((a, c) => a + c.share, 0))]; }), [15, was + 15, true, 100]);
    await p.click(box + '[data-a=done]'); await p.waitForTimeout(400); assert.strictEqual(await p.locator('#tabbody b, #dash b').filter({ hasText: /^LTL$/ }).count(), 0); await p.click('#setbar [data-p=shift]'); await p.click('#panel [data-a=trucks], [data-p=shift] [data-a=trucks]'); await p.click('[data-a=trk0]'); assert.deepStrictEqual(await A(() => [WHS.app.data.carriers.length, WHS.app.data.carriers[0].cutoff, !!WHS.app.data.own]), [14, was, false]);
  },
  // names in someone else's file are only ever text: every name, ID and wrong value carries a snippet that would run if it reached the page as markup
  async drawing(p) {
    const { make } = require('./drawings.js'), put = (name, text) => p.setInputFiles('#cadFile', { name, mimeType: '', buffer: Buffer.from(text) }), seen = () => p.waitForFunction(() => !/Reading/.test(document.querySelector('#cbox').textContent)).then(() => p.textContent('#cbox')), use = async () => { await p.click('#cbox [data-a=use]'); await p.waitForSelector('#cadBox', { state: 'hidden' }); };
    await go(p, '?view=2d'); await p.click('#stbox [data-a=cad]'); assert.match(await p.textContent('#cbox'), /DXFOUT/);
    await put('floor.dwg', 'AC1032\0\0\0\0'); assert.match(await seen(), /DWG file \(AutoCAD 2018\).*Save As/s); await put('list.dxf', 'a,b,c'); assert.match(await seen(), /does not look like a DXF/); await put('empty.dxf', '0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n'); assert.match(await seen(), /model space/);
    await p.click('[data-a=cadsample]'); await p.waitForSelector('#cadCv'); assert.match(await p.textContent('#cbox .got'), /420 × 312.*32.*single-deep.*8.*double-deep.*4.*receiving.*7.*shipping.*32 ft/s); await use();
    assert.match(await p.textContent('#stbox .cadopt'), /sample_warehouse\.dxf.*420 × 312 ft, 40 rack rows, 11 dock doors/s); assert.strictEqual(await p.getAttribute('#stbox [data-g=sc][data-k=plan]', 'aria-pressed'), 'true'); await p.click('#stbox [data-a=go]'); await p.waitForTimeout(500);
    const G = await p.evaluate(() => { const G = WHS.app.Gm; return { W: G.W, H: G.H, rows: G.stats.rows, doors: G.DOORS.map(d => d.x), short: G.lines.filter(l => l.runs[0][1] < G.NB).length }; }); assert.deepStrictEqual(G, { W: 420, H: 312, rows: 40, doors: [30, 48, 66, 84, 232, 254, 276, 298, 320, 342, 364], short: 6 });
    await p.evaluate(() => { WHS.app.playing = false; for (let i = 0; i < 120 * 200; i++) WHS.stepSim(WHS.app.man, 0.5); }); assert(await p.evaluate(() => WHS.app.man.k.lines > 500), 'nothing is picked in the drawn building');
    await p.click('#setbar [data-p=building]'); assert(await p.isDisabled('#width') && await p.isDisabled('#depth')); assert.match(await p.textContent('#planHint'), /sample_warehouse\.dxf/); assert.match(await p.textContent('#bldHint'), /420 × 312 ft/);
    await p.click('#setbar [data-p=storage]'); await p.click('.sc[data-k=double]'); await p.waitForTimeout(400); assert(!await p.isDisabled('#width')); assert.strictEqual(await p.evaluate(() => WHS.app.Gm.stats.rowsS), 0); await p.click('.sc[data-k=plan]'); await p.waitForTimeout(400); assert.strictEqual(await p.evaluate(() => WHS.app.Gm.stats.rows), 40);
    // a drawing from elsewhere: millimeters, lying on its side, layers with names that say nothing; the person says what they are
    await p.click('#setbar [data-p=building]'); await p.click('#planBtn'); await p.click('#cbox [data-a=cadother]'); await put('hall.dxf', make({ unit: 'mm', side: 'left', layers: { wall: 'A-100', rack: 'A-200', in: 'A-300', out: 'A-400' }, style: 'lines', gap: 8, rows: 'DDDDSSSSSSSS' }).text); await seen();
    const say = async (layer, role) => { const n = await p.$$eval('#cbox .cadl span', (L, t) => L.findIndex(s => s.title === t), layer); await p.selectOption(`#cbox [data-c=role][data-n="${n}"]`, role); }; for (const [l, r] of [['A-100', 'wall'], ['A-200', 'rack'], ['A-300', 'door'], ['A-400', 'door']]) await say(l, r);
    assert.match(await p.textContent('#cbox .got'), /400 × 300.*8.*single-deep.*4.*double-deep.*3.*receiving.*5.*shipping/s); assert.strictEqual(await p.inputValue('#cbox [data-c=side]'), 'left'); await p.selectOption('#cbox [data-c=unit]', 'cm'); assert.match(await seen(), /Read as centimeters.*Choose another unit/s); await p.selectOption('#cbox [data-c=unit]', 'mm'); await use();
    assert.deepStrictEqual(await p.evaluate(() => [WHS.app.Gm.W, WHS.app.Gm.stats.rows, WHS.app.Gm.lines[0].runs.length, WHS.app.man.t < 600]), [400, 12, 2, true]);
    // it is kept with a setup, and a file can be dropped anywhere
    await p.click('#tabs [data-t=cmp]'); await p.click('#ideas button >> nth=0'); await p.waitForTimeout(300); const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('whs.setups') || '[]')); assert(kept.some(s => s.st.set.scenario === 'plan' && s.st.set.plan.rows.length === 12), 'the drawing is kept with the setup');
    await p.evaluate(t => { const d = new DataTransfer(); d.items.add(new File([t], 'dropped.dxf')); for (const k of ['dragover', 'drop']) document.body.dispatchEvent(new DragEvent(k, { dataTransfer: d, bubbles: true, cancelable: true })); }, make({ rows: 'SSSSSSSS' }).text); await p.waitForSelector('#cadCv'); assert.match(await p.textContent('#cbox .got'), /8.*single-deep/s); await use();
    await go(p); await p.click('#tabs [data-t=cmp]'); await p.waitForTimeout(300); assert(await p.evaluate(() => WHS.app.setups.some(s => s.st.set.plan && s.st.set.plan.rows.length === 12)), 'the drawing is still there after a reload');
  },
  async hostile(p) {
    const X = require('../tools/warehouse/src/xlsx.js'), hit = [], evil = (v, tag) => `${v} "'><img src=x class=evil onerror="console.log('RAN ${tag}')"><b class=evil>${tag}</b>`;
    p.on('console', m => { if (/^RAN /.test(m.text())) hit.push(m.text()); });
    await p.addInitScript(() => { window.EVIL = []; new MutationObserver(() => { for (const e of document.querySelectorAll(':is([class~=evil i], [onerror], img[src=x i]):not([data-seen])')) { e.dataset.seen = 1; const at = e.parentElement.closest('[id],[class]'); window.EVIL.push(`${e.textContent || e.getAttribute('onerror')} in ${at && (at.id || at.className)}`); } }).observe(document, { childList: true, subtree: true }); });
    const clean = async where => { await p.waitForTimeout(120); const e = await p.evaluate(() => window.EVIL.splice(0)); assert.deepStrictEqual([...new Set(e), ...hit.splice(0)], [], `${where}: text from the file became part of the page`); };
    const sku = i => evil('K' + i, 'sku'), car = i => evil('C' + i, 'carrier'), sh = rows => ({ headers: Object.keys(rows[0]), rows: rows.map(r => Object.values(r)) }), pack = b => X.save(Object.entries(b).map(([name, x]) => ({ name, ...x }))).then(Buffer.from), range = n => [...Array(n).keys()];
    const book = wrong => { const w = (v, tag) => wrong ? evil(v, tag) : v; return {
      Products: sh(range(60).map(i => ({ SKU: sku(i), Description: evil('Item ' + i, 'desc'), Category: evil('Cat' + i % 4, 'cat'), 'Cases per day': i === 3 ? w(5, 'cases') : 60 - i, 'Order lines per day': i === 4 ? w(5, 'lines') : 12 - i / 6, 'Cases per pallet': 48, 'Pallets in stock': 5, 'Pick location': evil(`0${1 + i % 4}-0${1 + i % 9}-A1`, 'loc'), 'Pick type': w('Case', 'ptype'), [evil('Extra', 'header')]: evil('x', 'extra') }))),
      Orders: sh(range(300).map(i => ({ 'Order number': evil(Math.floor(i / 3), 'order'), SKU: i === 9 && wrong ? evil('nope', 'unknown') : sku((i * 7) % 60), Quantity: i === 5 ? w(2, 'qty') : 1 + i % 5, Unit: w('case', 'unit'), 'Ship date': i === 6 ? w('2026-11-02', 'date') : `2026-11-0${2 + Math.floor(i / 60)}`, 'Released (HH:MM)': i === 7 ? w('06:00', 'time') : '06:00', Carrier: i === 8 && wrong ? evil('none', 'nocarrier') : car(Math.floor(i / 3) % 4) }))),
      Carriers: sh(range(4).map(i => ({ Carrier: car(i), Type: evil('Fleet', 'ctype'), 'Cut-off (HH:MM)': i === 1 ? w('11:00', 'cutoff') : `1${i}:00`, 'Share of orders': 0.25 }))),
      Inbound: sh(range(4).map(i => ({ 'Appointment (HH:MM)': i === 1 ? w('07:00', 'appt') : `0${6 + i}:00`, Supplier: evil('V' + i, 'vendor'), Pallets: i === 2 ? w(9, 'pallets') : 12, 'Live / drop': w('live', 'mode') }))),
      Monthly: sh(range(12).map(i => ({ Month: i === 1 ? w('2026-02', 'month') : `2026-${String(i + 1).padStart(2, '0')}`, 'Outbound cases': i === 2 ? w(9, 'out') : 30000 + 900 * i, 'Inventory pallets': 300 }))),
      Settings: sh([{ Setting: w('Pickers', 'setting'), Value: w(4, 'value') }, { Setting: 'Storage layout', Value: w('single', 'layout') }]),
      ...(wrong ? { [evil('Tab', 'sheet').replace(/[\[\]:*?/\\]/g, '').slice(0, 200)]: sh([{ a: evil(1, 'cell') }]) } : {}) }; };
    const up = async (name, buffer) => { await p.evaluate(() => { document.querySelector('#dbox [data-filemsg]').innerHTML = '<i id="old"></i>'; }); await p.setInputFiles('#file', { name, mimeType: '', buffer }); await p.waitForFunction(() => { const m = document.querySelector('#dbox [data-filemsg]'); return m && !m.querySelector('#old') && !/Reading/.test(m.textContent) && m.textContent.length > 10; }); await clean('the message after ' + name.slice(0, 12)); return p.textContent('#dbox [data-filemsg]'); };
    await go(p, '?view=2d'); await p.click('#start [data-k=mine]');
    await up(evil('notes', 'file') + '.txt', Buffer.from('x')); await up(evil('bad', 'file') + '.xlsx', Buffer.from('x')); await up(evil('odd', 'file') + '.csv', Buffer.from(`${evil('a', 'h1').replace(/"/g, '')},${evil('b', 'h2').replace(/"/g, '')}\n1,2\n`)); await p.waitForSelector('.colp'); await p.selectOption('.colp [data-pk=kind]', 'orders'); await p.selectOption('.colp [data-pk=no]', '0'); await p.selectOption('.colp [data-pk=sku]', '1'); await clean('the form for the columns');
    { const L = [evil('Bon', 'h1'), evil('Thing', 'h2'), evil('Count', 'h3')]; await up(evil('own', 'file') + '.xlsx', await pack({ [evil('Tab', 'sheet').replace(/[\[\]:*?/\\]/g, '').slice(0, 200)]: sh(range(20).map(i => ({ [L[0]]: evil(i >> 2, 'order'), [L[1]]: sku(i % 5), [L[2]]: 2 }))), Other: sh([{ [evil('x', 'other')]: evil(1, 'cell'), y: 2 }]) }));
      await p.waitForSelector('.colp'); for (const [i, k] of ['no', 'sku', 'qty'].entries()) await p.selectOption(`.colp [data-pk=${k}]`, String(i)); await clean('the form for a workbook'); await p.click('[data-a=colgo]'); await p.waitForFunction(() => /is loaded/.test(document.querySelector('#dbox [data-filemsg]').textContent)); await clean('the message after the form'); await p.click('#dbox [data-a=colfix]'); await p.waitForSelector('.colp'); await clean('the form once more'); await p.click('[data-a=colx]'); }
    await up(evil('wrong', 'file') + '.xlsx', await pack(book(true))); assert.match(await up(evil('good', 'file') + '.xlsx', await pack(book(false))), /is loaded/);
    await p.click('#dbox [data-a=done]'); await clean('the start screen');
    // a drawing with code in its layer and block names, its texts and its file name
    { const { make } = require('./drawings.js'), L = Object.fromEntries(['wall', 'rack', 'in', 'out'].map(k => [k, evil({ wall: 'WALLS', rack: 'RACKS', in: 'DOCK RECEIVING', out: 'DOCK SHIPPING' }[k], 'layer ' + k)])), dxf = make({ layers: L, label: evil("30' CLEAR HEIGHT", 'text'), extra: ({ p, rect }) => { rect(evil('OTHER', 'layer'), 5, 5, 20, 20); } }).text, put = async (name, t) => { await p.setInputFiles('#cadFile', { name, mimeType: '', buffer: Buffer.from(t) }); await p.waitForTimeout(400); };
      await p.click('#stbox [data-a=cad]'); await put(evil('bad', 'file') + '.dxf', dxf.slice(0, 900)); await clean('a broken drawing'); if (await p.locator('#cbox [data-a=cadother]').count()) await p.click('#cbox [data-a=cadother]'); await put(evil('hall', 'file') + '.dxf', dxf); assert.match(await p.textContent('#cbox .got'), /16.*single-deep/s); await clean('the drawing'); await p.click('#cbox summary'); await clean('its layers'); await p.click('#cbox [data-a=use]'); await p.waitForTimeout(400); await clean('the start screen with a drawing'); } await p.click('#start [data-a=go]'); await clean('the live day');
    await p.evaluate(() => { WHS.app.playing = false; for (let i = 0; i < 120 * 150; i++) WHS.stepSim(WHS.app.man, 0.5); });
    // point at everything on the floor, then click everyone, a truck and a pick face
    const box = await p.locator('#box').boundingBox(); for (let x = 0.3; x < 0.72; x += 0.03) for (let y = 0.05; y < 0.98; y += 0.08) await p.mouse.move(box.x + box.width * x, box.y + box.height * y); await clean('the floor tips');
    const n = await p.evaluate(() => WHS.app.man.agents.length); for (let i = 0; i < n; i++) { await p.evaluate(i => { WHS.app.sel = { agent: WHS.app.man.agents[i] }; }, i); await p.waitForTimeout(40); }
    for (const i of [0, 1, 5]) { await p.evaluate(i => { const T = WHS.app.man.trucks[i]; if (T) WHS.app.sel = { truck: T }; }, i); await p.waitForTimeout(300); } await clean('the details card');
    for (const k of ['storage', 'tech', 'building', 'crew', 'pick', 'data', 'shift']) { await p.click(`#setbar [data-p=${k}]`); await clean(`the ${k} settings`); } await p.keyboard.press('Escape');
    for (const v of ['floor', 'dock', 'manager']) { await p.click(`#dviews [data-v=${v}]`); await clean(`the ${v} dashboard`); } await p.click('#evBtn'); await clean('the what-if list'); await p.click('.pop.ev [data-ev=late]'); await p.click('#evBtn'); await p.click('.pop.ev [data-ev=cutoff]'); await clean('an event');
    for (const t of ['cmp', 'data', 'dock', 'storage', 'year', 'auto', 'case', 'best']) { await p.click(`#tabs [data-t=${t}]`); await p.waitForTimeout(400); await clean(`the ${t} tab`); }
    await p.click('#findGo'); await p.waitForSelector('#findStop'); await clean('the progress line'); await p.waitForSelector('#findGo', { timeout: 200000 }); assert(await p.evaluate(() => !!WHS.app.road.R && !WHS.app.road.err)); await clean('the answer');
    for (const k of ['today', 'pick', 'slot', 'auto', 'need']) { await p.click(`#steps [data-step=${k}]`); await p.waitForTimeout(150); await clean(`the ${k} step`); }
    await p.click('#tabs [data-t=case]'); await p.waitForSelector('#casePrint'); await clean('the business case'); await p.click('#casePrint'); await p.waitForSelector('.brief-bar'); await clean('the printed case'); await p.click('.brief-bar [data-b=close]');
    await p.click('#tabs [data-t=cmp]'); await p.click('#ideas button >> nth=1'); await p.fill('.cmp .nm', evil('Mine', 'setup')); await p.press('.cmp .nm', 'Enter'); await p.waitForTimeout(300); await clean('a named setup'); await p.click('#nDays [data-n="1"]'); await clean('the comparison');
    // what the browser kept from last time is checked the same way: snippets where names, choices and numbers belong
    const keep = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('whs.setups')); return s[0]; }), spoil = (o, at) => o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, spoil(v, at + k)])) : evil(o, at);
    const all = spoil(keep, 'kept '), some = JSON.parse(JSON.stringify(keep)); some.st.mode = 'auto'; some.st.tech = { asrs: true, [evil('t', 'tech')]: true }; for (const k of ['height', 'cells', 'afs', 'amrs']) some.st.fleet[k] = evil(9, 'fleet ' + k); some.st.set.pickers = evil(9, 'pickers'); some.st.set.width = 1e9;
    for (const dash of [{ view: evil('floor', 'view') }, { view: 'constructor' }, { view: 'custom', tiles: [evil('x', 'tile'), 'constructor', 'cost', 7], panels: ['__proto__', evil('y', 'panel'), 'work'] }]) {
      const C = await p.context().browser().newContext({ viewport: { width: 1440, height: 900 } }), q = await C.newPage(), errs = []; q.on('pageerror', e => errs.push(e.message)); q.on('console', m => { if (/^RAN /.test(m.text())) hit.push(m.text()); }); await go(q); await q.evaluate(([a, d, l]) => { localStorage.setItem('whs.setups', JSON.stringify(a)); localStorage.setItem('whs.dash', JSON.stringify(d)); localStorage.setItem('whs.labor', JSON.stringify(l)); localStorage.setItem('whs.goal', l.wage); localStorage.setItem('whs.dim', l.wage); }, [[all, some, 7, { st: { set: 1 } }], dash, { wage: evil(20, 'wage'), benefits: evil(20, 'benefits') }]);
      await go(q); await q.click('#tabs [data-t=cmp]'); await q.waitForTimeout(400); assert(await q.locator('.cmp .nm').count() >= 2, 'the setups are still listed'); const s = await q.evaluate(() => WHS.app.setups.map(x => x.st)); for (const x of s) for (const [k, v] of Object.entries({ ...x.set, ...x.fleet })) assert(typeof v !== 'string' || /^[a-z]+$/.test(v), `${k} is not what it should be: ${v}`); assert(s[1].set.width <= 800);
      await q.click('.cmp [data-use] >> nth=1'); await q.waitForTimeout(500); for (const k of ['tech', 'crew', 'building']) await q.click(`#setbar [data-p=${k}]`); await q.keyboard.press('Escape'); await q.waitForTimeout(400);
      assert.strictEqual(await q.locator('[class~=evil i], [onerror], img[src=x i]').count(), 0, 'something the browser kept became part of the page'); assert.deepStrictEqual([errs, hit.splice(0)], [[], []]); await C.close();
    }
    await p.click('#briefBtn'); await p.waitForSelector('.brief-bar', { timeout: 60000 }); await clean('the report'); assert.match(await p.textContent('body'), /class=evil/, 'the names still show, as text');
  },
  async shift(p) {
    await go(p); await p.waitForFunction(() => WHS.app.man.t > 420); await p.click('#skip'); await p.waitForSelector('#endbar:not([hidden])', { timeout: 60000 }); assert.match(await p.textContent('#endbar'), /lines picked[\s\S]*missed their trailer, about \$[\d,]+ in late charges/);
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
    for (const t of ['best', 'case', 'cmp', 'data', 'dock', 'storage', 'year', 'auto']) { await p.click(`#tabs [data-t=${t}]`); await noOverflow(p, t); }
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
