// Runs the business case on the sample in a browser and keeps the result of every simulated day in src/known.txt.
// The page brings those along, so the sample's answer is there at once. Run it after a change to the simulation:
//   node tools/warehouse/known.js      (needs Playwright, like the page tests; two to four minutes)
const { chromium } = require('playwright'), { execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const ROOT = path.join(__dirname, '..', '..'), FILE = path.join(__dirname, 'src', 'known.txt'), build = () => execFileSync(process.execPath, [path.join(ROOT, 'build.js')], { stdio: 'inherit' });
// one case from the button to the last of its harder days, with every day it needed; live: without the days kept so far
async function once(b, live) {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); await p.goto('file://' + path.join(ROOT, 'index.html') + '?go&view=2d' + (live ? '&live' : '')); await p.waitForFunction(() => window.WHS && WHS.app.man);
  await p.evaluate(() => { WHS.app.playing = false; const run = WHS.pool.run; window.RUNS = {}; window.fresh = 0; WHS.pool.run = (jobs, each, o) => run(jobs, (i, r, had) => { RUNS[WHS.known.key(jobs[i])] = r; if (!had) window.fresh++; if (each) each(i, r, had); }, o); });
  await p.click('#tabs [data-t=case]'); await p.click('#findGo'); await p.waitForSelector('#casePrint', { timeout: 600000 });
  await p.waitForFunction(() => { const X = WHS.app.road; return X.hard && !X.hard.on && X.grow && X.busy && X.room && [...Object.values(X.grow), ...Object.values(X.busy), ...Object.values(X.room)].every(x => x && x.on !== true); }, null, { timeout: 600000 });
  const r = await p.evaluate(() => ({ core: document.querySelector('#known').dataset.core, fresh: window.fresh, json: JSON.stringify({ data: WHS.known.sig(), runs: RUNS }) })); await p.close(); return r;
}
(async () => {
  build(); const b = await chromium.launch(), all = { data: '', runs: {} };
  for (let i = 0; i < 4; i++) {   // the search may try things in another order when the days come at once, so it runs again until nothing is missing
    const r = await once(b, i === 0); if (i && !r.fresh) break; const d = JSON.parse(r.json); all.data = d.data; Object.assign(all.runs, d.runs);
    const text = zlib.deflateRawSync(JSON.stringify(all), { level: 9 }).toString('base64'); fs.writeFileSync(FILE, r.core + '\n' + text.replace(/.{1,160}/g, '$&\n'));
    console.log(`${Object.keys(all.runs).length} days, ${r.fresh} of them new, ${Math.round(text.length / 1024)} KB`); build();
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
