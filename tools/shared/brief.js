/* One-page design brief shared by the tools: a Letter-size sheet (key numbers, small charts, takeaways, design basis)
   shown over the page and printed or saved as PDF from the browser. The tools build the content with these helpers. */
const BRIEF = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const CSS = `
.brief-ov{position:fixed;inset:0;z-index:100;background:rgba(8,9,10,.84);overflow:auto;padding:64px 16px 48px}
.brief-bar{position:fixed;top:0;left:0;right:0;z-index:101;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:center;padding:10px 14px;background:rgba(12,13,15,.96);border-bottom:1px solid rgba(255,255,255,.1);font:13px 'IBM Plex Sans',system-ui,sans-serif;color:#c4c3bf}
.brief-bar span{margin-right:6px}
.brief-sheet{width:8.5in;min-height:11in;margin:0 auto;background:#fff;color:#16181b;padding:.42in .45in;box-shadow:0 24px 70px rgba(0,0,0,.55);font:9.6px/1.42 'IBM Plex Sans',system-ui,-apple-system,'Segoe UI',sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.brief-sheet *{box-sizing:border-box}
.b-head{display:grid;grid-template-columns:1fr auto;gap:4px 16px;align-items:end;padding-bottom:9px;border-bottom:2px solid #16181b}
.b-kick{display:flex;align-items:center;gap:6px;font:600 9px 'IBM Plex Mono',monospace;letter-spacing:.06em;text-transform:uppercase;color:#4b92f1}
.b-head h1{margin:3px 0 1px;font:700 28px/1 'Barlow Condensed','Arial Narrow',sans-serif;letter-spacing:.01em}
.b-sub{color:#45484d;font-size:10.2px}
.b-meta{text-align:right;font:9px/1.5 'IBM Plex Mono',monospace;color:#5d5f63}
.b-tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:10px}
.b-tile{border:1px solid #dfe1e3;border-radius:6px;padding:6px 8px 7px;min-height:58px}
.b-tile .l{font:600 8px 'IBM Plex Mono',monospace;letter-spacing:.05em;text-transform:uppercase;color:#6a6d72}
.b-tile .v{font:600 20px/1.12 'Barlow Condensed','Arial Narrow',sans-serif;margin-top:2px;color:#16181b}.b-tile .v small{font:500 9.5px 'IBM Plex Sans',sans-serif;color:#6a6d72;margin-left:3px}
.b-tile .s{font-size:8.6px;color:#55585d;margin-top:1px;line-height:1.3}
.b-tile.bad .v{color:#c2410c}.b-tile.good .v{color:#15803d}.b-tile.hl{border-color:#4b92f1;background:#f4f8fe}
.b-sec{margin-top:11px}
.b-sec h2{margin:0 0 5px;padding-bottom:3px;border-bottom:1px solid #e3e5e7;font:700 12px/1.1 'Barlow Condensed','Arial Narrow',sans-serif;letter-spacing:.09em;text-transform:uppercase;color:#2c2f33}
.b-charts{display:grid;gap:10px}
.b-chart .t{font:600 10px 'IBM Plex Sans',sans-serif;color:#2c2f33}.b-chart .c{font-size:8.4px;color:#6a6d72;min-height:11px}
.b-chart svg{display:block;width:100%;height:auto;margin-top:2px}
.b-chart .c i{display:inline-block;width:12px;height:0;border-top:2px solid;vertical-align:middle;margin:0 3px 0 0}.b-chart .c i.d{border-top-style:dashed}.b-chart .c i.sq{width:8px;height:8px;border:0;border-radius:2px;vertical-align:-1px}
.b-take{margin:0;padding:0;list-style:none;counter-reset:t;display:grid;gap:5px}
.b-take li{counter-increment:t;display:grid;grid-template-columns:16px 1fr;gap:6px;font-size:9.9px;line-height:1.42}
.b-take li::before{content:counter(t);display:grid;place-items:center;width:15px;height:15px;border-radius:50%;background:#16181b;color:#fff;font:600 8.5px 'IBM Plex Mono',monospace;margin-top:1px}
.b-take b{font-weight:600}
.b-basis{display:grid;grid-template-columns:1fr 1fr;gap:0 18px}
.b-basis div{display:grid;grid-template-columns:104px 1fr;gap:6px;padding:2.5px 0;border-bottom:1px solid #f0f1f2;font-size:8.8px}
.b-basis dt{color:#6a6d72}.b-basis dd{margin:0;color:#16181b}
.brief-sheet .b-tab{width:100%;border-collapse:collapse;font-size:9px;font-variant-numeric:tabular-nums}.brief-sheet .b-tab th{font:600 8px 'IBM Plex Mono',monospace;letter-spacing:.04em;text-transform:uppercase;color:#6a6d72;text-align:left;padding:3px 6px;border-bottom:1px solid #d5d8db;background:none;position:static;white-space:nowrap}.brief-sheet .b-tab td{padding:3px 6px;border-bottom:1px solid #f0f1f2;color:#16181b;white-space:nowrap}.brief-sheet .b-tab .r{text-align:right}.b-tab tr.hl td{background:#f4f8fe;font-weight:600}.b-tab td.bad{color:#c2410c}.b-tab td.good{color:#15803d}
.b-foot{margin-top:10px;padding-top:6px;border-top:1px solid #e3e5e7;display:flex;justify-content:space-between;gap:16px;font-size:8.2px;color:#6a6d72}
@media print{
  @page{size:letter portrait;margin:.42in .45in}
  :root{color-scheme:light!important}
  html,body{background:#fff!important;height:auto!important;overflow:visible!important}
  body.brief-open>*:not(.brief-ov){display:none!important}
  .brief-ov{position:static!important;inset:auto!important;background:none!important;padding:0!important;overflow:visible!important}
  .brief-bar{display:none!important}
  .brief-sheet{box-shadow:none!important;margin:0!important;padding:0!important;width:auto!important;min-height:0!important}
  .b-sec{break-inside:avoid}.b-sec h2{break-after:avoid}
}
@media (max-width:860px){.brief-ov{padding:96px 8px 40px}}`;
  let ov = null, sheet = null, oldTitle = '', lastFocus = null;
  function ensure() {
    if (ov) return;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    ov = document.createElement('div'); ov.className = 'brief-ov'; ov.hidden = true; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Design brief');
    ov.innerHTML = `<div class="brief-bar"><span><span data-b-pages></span>, Letter size. In the print dialog choose <b>Save as PDF</b> to keep a file.</span><button type="button" class="btn pri" data-b="print">Print or save as PDF</button><button type="button" class="btn" data-b="close">Close</button></div><div class="brief-sheet"></div>`;
    document.body.appendChild(ov); sheet = ov.querySelector('.brief-sheet');
    ov.addEventListener('click', e => { const b = e.target.closest('[data-b]'); if (b && b.dataset.b === 'print') window.print(); else if (b && b.dataset.b === 'close') close(); else if (e.target === ov) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && ov && !ov.hidden) close(); });
  }
  function open(html, opts = {}) {
    ensure(); lastFocus = document.activeElement; sheet.innerHTML = html; ov.hidden = false; ov.scrollTop = 0;
    document.body.classList.add('brief-open'); oldTitle = document.title; if (opts.file) document.title = opts.file;   // the browser uses the title as the PDF file name
    ov.querySelector('[data-b-pages]').textContent = sheet.scrollHeight > 11.1 * 96 ? 'Two pages' : 'One page';
    ov.querySelector('[data-b="print"]').focus();
  }
  function close() { if (!ov) return; ov.hidden = true; document.body.classList.remove('brief-open'); if (oldTitle) document.title = oldTitle; if (lastFocus && lastFocus.focus) lastFocus.focus(); }

  /* ---- building blocks ---- */
  const logo = '<svg width="14" height="14" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#16181b"/><g fill="#4b92f1"><rect x="8" y="17" width="8" height="30" rx="2"/><rect x="18" y="10" width="8" height="44" rx="2"/><rect x="28" y="21" width="8" height="22" rx="2"/><rect x="38" y="10" width="8" height="44" rx="2"/><rect x="48" y="17" width="8" height="30" rx="2"/></g></svg>';
  const head = ({ tool, title, sub, meta }) => `<div class="b-head"><div><div class="b-kick">${logo}${esc(tool)}</div><h1>${esc(title)}</h1><div class="b-sub">${sub}</div></div><div class="b-meta">${meta.map(esc).join('<br>')}</div></div>`;
  const tiles = (list, cols = 4) => `<div class="b-tiles" style="grid-template-columns:repeat(${cols},1fr)">${list.map(t => `<div class="b-tile ${t.cls || ''}"><div class="l">${esc(t.l)}</div><div class="v">${esc(t.v)}${t.u ? `<small>${esc(t.u)}</small>` : ''}</div><div class="s">${t.s || ''}</div></div>`).join('')}</div>`;
  const sec = (title, body) => `<div class="b-sec"><h2>${esc(title)}</h2>${body}</div>`;
  const takeaways = items => `<ol class="b-take">${items.filter(Boolean).map(x => `<li><span>${x}</span></li>`).join('')}</ol>`;
  const basis = pairs => { const half = Math.ceil(pairs.length / 2), col = a => a.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join(''); return `<dl class="b-basis" style="margin:0"><div style="display:block;border:0;padding:0">${col(pairs.slice(0, half))}</div><div style="display:block;border:0;padding:0">${col(pairs.slice(half))}</div></dl>`; };
  const foot = (left, right) => `<div class="b-foot"><span>${left}</span><span style="white-space:nowrap">${right}</span></div>`;
  function niceMax(v) { const p = Math.pow(10, Math.floor(Math.log10(Math.max(1e-9, v)))), n = v / p; return ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 10].find(k => n <= k + 1e-9) || 10) * p; }
  const fmtN = v => v >= 1000 ? Math.round(v).toLocaleString('en-US') : v >= 10 ? String(Math.round(v)) : String(+v.toFixed(1));
  // o: { title, caption, labels, series: [{ name, values, col }], color(i, j), lines: [{ v, label, col, dash }], label(i) -> text above bar i, fmt, h }
  function chart(o) {
    const W = 300, H = o.h || 128, L = 34, R = 4, T = 13, B = 15, n = o.labels.length, S = o.series, f = o.fmt || fmtN;
    const all = S.flatMap(s => s.values).concat((o.lines || []).map(l => l.v)).filter(v => v != null && isFinite(v));
    const top = niceMax(Math.max(1e-9, ...all) * 1.06), y = v => T + (H - T - B) * (1 - v / top), bw = (W - L - R) / n, gw = (bw - 3) / S.length;
    let g = '';
    for (const t of [0, top / 2, top]) g += `<line x1="${L}" x2="${W - R}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" stroke="#eceeef"/><text x="${L - 4}" y="${(y(t) + 3).toFixed(1)}" text-anchor="end" font-size="7.5" fill="#7a7d82" font-family="IBM Plex Mono,monospace">${f(t)}</text>`;
    for (let i = 0; i < n; i++) {
      S.forEach((s, j) => {
        const v = s.values[i]; if (v == null) return;
        const x = L + i * bw + 1.5 + j * gw, w = Math.max(1, gw - (S.length > 1 ? 0.8 : 0)), yy = y(v), hh = Math.max(0.5, H - B - yy), r = Math.min(2, w / 2, hh);
        g += `<path d="M${x.toFixed(1)},${H - B} V${(yy + r).toFixed(1)} Q${x.toFixed(1)},${yy.toFixed(1)} ${(x + r).toFixed(1)},${yy.toFixed(1)} H${(x + w - r).toFixed(1)} Q${(x + w).toFixed(1)},${yy.toFixed(1)} ${(x + w).toFixed(1)},${(yy + r).toFixed(1)} V${H - B} Z" fill="${o.color ? o.color(i, j) : s.col}"/>`;
      });
      const lab = o.label && o.label(i); if (lab) { const v = Math.max(...S.map(s => s.values[i] || 0)); g += `<text x="${(L + i * bw + bw / 2).toFixed(1)}" y="${(y(v) - 3).toFixed(1)}" text-anchor="middle" font-size="7.5" font-weight="600" fill="#16181b" font-family="IBM Plex Mono,monospace">${esc(lab)}</text>`; }
      if (!o.every || i % o.every === 0) g += `<text x="${(L + i * bw + bw / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle" font-size="7.5" fill="#5d6065" font-family="IBM Plex Mono,monospace">${esc(o.labels[i])}</text>`;
    }
    for (const l of o.lines || []) g += `<line x1="${L}" x2="${W - R}" y1="${y(l.v).toFixed(1)}" y2="${y(l.v).toFixed(1)}" stroke="${l.col}" stroke-width="1.2"${l.dash ? ' stroke-dasharray="3 2.5"' : ''}/>`;
    const cap = [...(S.length > 1 ? S.map(s => `<i class="sq" style="background:${s.col}"></i>${esc(s.name)}`) : []), ...(o.lines || []).map(l => `<i class="${l.dash ? 'd' : ''}" style="border-color:${l.col}"></i>${esc(l.label)}`), ...(o.caption ? [o.caption] : [])].join(' · ');
    return `<div class="b-chart"><div class="t">${esc(o.title)}</div><div class="c">${cap}</div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title)}">${g}</svg></div>`;
  }
  const charts = list => `<div class="b-charts" style="grid-template-columns:repeat(${list.length},1fr)">${list.join('')}</div>`;
  const today = () => new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  // headers: [label, align('r'|'')], rows: [[cells]], hl: row index to highlight; cells may hold { v, cls }
  const table = (headers, rows, hl = -1) => `<table class="b-tab"><thead><tr>${headers.map(([l, a]) => `<th class="${a || ''}">${esc(l)}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr class="${i === hl ? 'hl' : ''}">${r.map((c, j) => { const o = c && typeof c === 'object' ? c : { v: c }; return `<td class="${headers[j][1] || ''} ${o.cls || ''}">${esc(o.v)}</td>`; }).join('')}</tr>`).join('')}</tbody></table>`;
  return { CSS, open, close, head, tiles, sec, takeaways, basis, foot, chart, charts, table, plural, esc, today, stamp };
})();
if (typeof module !== 'undefined') module.exports = BRIEF;
