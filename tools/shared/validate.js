/* Upload checks shared by every tool: file type, sheets, columns (missing, duplicate, extra, near-miss names),
   cell values, and a report that tells the user exactly what to fix. Pure functions; the page renders the report. */
const UPLOAD_CHECK = (() => {
  const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();   // Quantité and quantite are one name
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const lev = (a, b) => {   // edit distance, for "did you mean"
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
    return prev[n];
  };

  // A report collects issues. level: 'error' stops the load, 'warn' is fixed or ignored automatically.
  function report(source) {
    const R = { source, errors: [], warnings: [], notes: [], ok: true };
    R.error = (code, text, fix, where) => { R.errors.push({ code, text, fix, where }); R.ok = false; return R; };
    R.warn = (code, text, fix, where) => { R.warnings.push({ code, text, fix, where }); return R; };
    R.note = text => { R.notes.push(text); return R; };
    // Many issues of one kind on many rows become one line with the first few row numbers.
    R.rows = (level, code, sheet, col, rows, what, fix) => {
      if (!rows.length) return R;
      const shown = rows.slice(0, 6).join(', ') + (rows.length > 6 ? ` and ${rows.length - 6} more` : '');
      const text = `${sheet}, column "${col}": ${what} on row${rows.length > 1 ? 's' : ''} ${shown}.`;
      return level === 'error' ? R.error(code, text, fix, sheet) : R.warn(code, text, fix, sheet);
    };
    return R;
  }

  // File-level checks before parsing.
  function file(R, name, size, accept) {
    const ext = (/\.([a-z0-9]+)$/i.exec(name || '') || [])[1]?.toLowerCase() || '';
    if (!accept.includes(ext)) {
      R.error('file-type', `"${name}" is a${/^[aeiou]/.test(ext) ? 'n' : ''} ${ext ? '.' + ext : 'file without an extension'}, which this tool cannot read.`,
        `Upload the Excel template (.xlsx)${accept.includes('csv') ? ' or a .csv file' : ''}. Real Excel files from before 2007: open in Excel and use Save As › Excel Workbook (.xlsx).`);
      return false;
    }
    if (size === 0) { R.error('file-empty', `"${name}" is empty (0 bytes).`, 'Save the file again and re-upload it.'); return false; }
    if (size > 25 * 1024 * 1024) { R.error('file-size', `"${name}" is ${(size / 1048576).toFixed(0)} MB; the limit is 25 MB.`, 'Remove sheets the tool does not use, or keep only the columns in the template.'); return false; }
    return true;
  }
  function unreadable(R, name, e) {
    return R.error('file-read', `"${name}" could not be opened as a spreadsheet${e && e.message ? ` (${e.message})` : ''}.`,
      'It may be damaged, password-protected or not really an Excel file. Open it in Excel, remove any password, and use Save As › Excel Workbook (.xlsx).');
  }

  // Find a sheet by its exact name, then by a loose match; reports when it is missing.
  function sheet(R, sheets, name, { required = true, aliases = [], purpose = '' } = {}) {
    const names = Object.keys(sheets || {});
    let hit = names.find(n => n === name) || names.find(n => norm(n) === norm(name)) || names.find(n => aliases.some(a => norm(n) === norm(a)));
    if (hit && hit !== name) R.warn('sheet-renamed', `Read the sheet "${hit}" as "${name}".`, `Rename it to "${name}" to silence this note.`, hit);
    if (!hit && required) {
      const near = names.map(n => [n, lev(norm(n), norm(name))]).sort((a, b) => a[1] - b[1])[0];
      R.error('sheet-missing', `No sheet named "${name}"${purpose ? ` (${purpose})` : ''}. Sheets found: ${names.length ? names.map(n => `"${n}"`).join(', ') : 'none'}.`,
        near && near[1] <= 3 ? `Rename "${near[0]}" to "${name}".` : `Add a sheet named "${name}" with the template's columns, or start from the downloaded template.`, name);
    }
    return hit ? sheets[hit] : null;
  }

  // spec: [{ key, label, required, aliases: [string|RegExp] }]. Returns { col: key -> header, missing: [] }. map: key -> header, when that is already known.
  function columns(R, sheetName, headers, spec, { extraOk = false, map = null } = {}) {
    const hs = (headers || []).map(h => String(h ?? '').trim());
    const col = {}, used = new Set(), seen = Object.create(null);
    hs.forEach((h, i) => { const k = norm(h); if (!k) return; if (seen[k] != null) R.warn('col-dup', `${sheetName}: the column "${h}" appears twice (columns ${seen[k] + 1} and ${i + 1}). The first one is used.`, 'Delete or rename the second copy.', sheetName); else seen[k] = i; });
    const hit = test => hs.find(h => !used.has(h) && (test instanceof RegExp ? test.test(norm(h)) : norm(h) === norm(test)));
    for (const c of spec) {
      let h = map ? hs.find(x => x === map[c.key]) : hit(c.label);
      if (!h && !map) for (const a of c.aliases || []) { h = hit(a); if (h) break; }
      if (h) { col[c.key] = h; used.add(h); if (norm(h) !== norm(c.label)) R.note(`${sheetName}: read "${h}" as "${c.label}".`); }
    }
    const missing = spec.filter(c => c.required && !col[c.key]);
    for (const c of missing) {
      const near = hs.filter(h => !used.has(h)).map(h => [h, lev(norm(h), norm(c.label))]).sort((a, b) => a[1] - b[1])[0];
      R.error('col-missing', `${sheetName} is missing the column "${c.label}"${c.what ? ` (${c.what})` : ''}.`,
        near && near[1] <= Math.min(4, Math.ceil(c.label.length / 3)) ? `Did you mean "${near[0]}"? Rename it to "${c.label}".` : `Add a column with the header "${c.label}" in row 1.`, sheetName);
    }
    const req = spec.filter(c => c.required);
    if (req.length >= 2 && missing.length === req.length && hs.some(h => h)) R.errors.splice(R.errors.length - missing.length, 0, { code: 'wrong-file', text: `None of the required columns of ${sheetName} were found (row 1 reads: ${hs.filter(h => h).slice(0, 5).map(h => `"${h}"`).join(', ')}${hs.filter(h => h).length > 5 ? '…' : ''}).`, fix: 'Check that this is the right file and that the headers are in row 1, or start from the downloaded template.', where: sheetName });
    const extra = hs.filter(h => h && !used.has(h) && !/^_|^column\d*$|^unnamed/i.test(h));
    if (extra.length && !extraOk) R.warn('col-extra', `${sheetName} has ${extra.length} column${extra.length > 1 ? 's' : ''} the simulator does not use: ${extra.slice(0, 8).map(h => `"${h}"`).join(', ')}${extra.length > 8 ? ` and ${extra.length - 8} more` : ''}. ${extra.length > 1 ? 'They were' : 'It was'} ignored.`, 'Nothing to fix unless one of them holds data the tool needs under a different name; then rename it to the template header.', sheetName);
    if (!hs.some(h => h)) R.error('header-missing', `${sheetName} has no header row.`, 'Row 1 must hold the column names from the template, with data starting in row 2.', sheetName);
    return { col, missing: missing.map(c => c.label), extra };
  }

  const XERR = /^#(N\/A|REF!|DIV\/0!|VALUE!|NAME\?|NUM!|NULL!|SPILL!|CALC!)$/i;
  const blank = v => v === null || v === undefined || String(v).trim() === '' || XERR.test(String(v).trim());
  // Numbers as people type them: "1,234", "12 %", "$5", " 7 ", "1.250,50". Returns NaN when it is not a number.
  function num(v, decimalComma) {
    if (typeof v === 'number') return v;
    if (blank(v)) return NaN;
    let s = String(v).trim().replace(/[$€£\s]/g, '').replace(/^(\d.*)-$/, '-$1');   // some systems write the minus last
    s = decimalComma || /^-?\d{1,3}(\.\d{3})+,\d+%?$/.test(s) ? s.replace(/\./g, '') : s.replace(/,(?=\d{3}\b)/g, '');
    if (!s) return NaN;
    const pc = /%$/.test(s), n = Number(s.replace(/%$/, '').replace(',', '.'));
    return pc ? n / 100 : n;
  }
  // "07:30", "7:30 PM", Excel day fractions, Date objects -> minutes after midnight, or null.
  function time(v) {
    if (blank(v)) return null;
    if (v instanceof Date) return v.getHours() * 60 + v.getMinutes();
    if (typeof v === 'number') { if (v >= 0 && v < 1) return Math.round(v * 1440); if (v >= 1 && v < 2) return Math.round((v % 1) * 1440); if (v > 20000 && v < 80000 && v % 1) return Math.round((v % 1) * 1440) % 1440; return null; }   // an Excel date-time keeps its time
    const m = /^(\d{1,2})(?::|h)(\d{2})(?::\d{2})?\s*(am|pm)?$/i.exec(String(v).trim().replace(/^.*[ T](\d{1,2}:\d{2})/, '$1'));
    if (!m) return null;
    let h = +m[1], mi = +m[2]; if (mi > 59) return null;
    if (m[3]) { const pm = /pm/i.test(m[3]); if (h > 12) return null; if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
    return h <= 23 ? h * 60 + mi : null;
  }

  // A calendar day as 'YYYY-MM-DD', or null: Date objects, Excel serial days (date-times too), 2026-11-16, 20261116, 11/16/2026, 16 Nov 2026, Nov 16, 2026.
  // dayFirst: 03/11/2026 is 3 November.
  const MONS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function date(v, dayFirst) {
    if (blank(v)) return null;
    const iso = (y, m, d) => { if (y < 100) y += 2000; const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d && y >= 1990 && y <= 2100 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null; };
    if (v instanceof Date && !isNaN(v)) return iso(v.getFullYear(), v.getMonth() + 1, v.getDate());
    if (typeof v === 'number') { if (v >= 19900101 && v <= 21001231) return date(String(v)); if (v < 20000 || v > 80000) return null; const t = new Date(Math.round((Math.floor(v) - 25569) * 86400000)); return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
    const s = String(v).trim().toLowerCase().replace(/[ t]\d{1,2}:\d{2}.*$/, '').replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,? /, '').trim(); let m;
    if ((m = /^(\d{4})(\d{2})(\d{2})(\d{4}(\d{2})?)?$/.exec(s))) return iso(+m[1], +m[2], +m[3]);
    if ((m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/.exec(s))) return iso(+m[1], +m[2], +m[3]);
    if ((m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})$/.exec(s))) return +m[1] > 12 || (dayFirst && +m[2] <= 12) ? iso(+m[3], +m[2], +m[1]) : iso(+m[3], +m[1], +m[2]);   // US order unless the first part cannot be a month
    if ((m = /^(\d{1,2})[ -]([a-z]{3})[a-z]*\.?[ ,-]*(\d{2,4})$/.exec(s)) && MONS.includes(m[2])) return iso(+m[3], MONS.indexOf(m[2]) + 1, +m[1]);
    if ((m = /^([a-z]{3})[a-z]*\.?[ -](\d{1,2}),?[ -](\d{2,4})$/.exec(s)) && MONS.includes(m[1])) return iso(+m[3], MONS.indexOf(m[1]) + 1, +m[2]);
    if (/^\d{5}(\.\d+)?$/.test(s)) return date(+s);
    return null;
  }
  // The text of a file: UTF-8, what Excel saves as "Unicode text" (UTF-16), or the Windows code page older exports use.
  function text(buffer) {
    const b = new Uint8Array(buffer), as = (enc, o) => new TextDecoder(enc, o).decode(b); if (b[0] === 0xff && b[1] === 0xfe) return as('utf-16le'); if (b[0] === 0xfe && b[1] === 0xff) return as('utf-16be');
    try { return as('utf-8', { fatal: true }); } catch (e) { return as('windows-1252'); }
  }
  /* What separates the fields: Excel's own "sep=;" line when there is one, otherwise the mark that turns up the same number of times on the most lines.
     Titles above the table and commas inside a text do not fool it. */
  function delimiter(t) {
    const L = t.slice(0, 60000).split(/\r?\n/).filter(l => l.trim()).slice(0, 30).map(l => l.replace(/"[^"]*"/g, '')); let best = ',', most = 0;
    for (const d of [',', ';', '\t', '|']) { const n = new Map(); for (const l of L) { const k = l.split(d).length - 1; if (k) n.set(k, (n.get(k) || 0) + 1); } for (const [k, c] of n) if (k * c > most) { most = k * c; best = d; } }
    return best;
  }
  // CSV with a comma, semicolon, tab or bar between the fields, quoted fields, a BOM, and blank lines. grid: the rows as they are, for a table that starts lower down.
  function csv(text) {
    text = String(text || '').replace(/^\ufeff/, ''); const sep = /^sep=(.)\r?\n/i.exec(text); if (sep) text = text.slice(sep[0].length); const d = sep ? sep[1] : delimiter(text);
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
      if (c === '"') q = true; else if (c === d) { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    const clean = rows.filter(r => r.some(x => String(x).trim() !== ''));
    if (!clean.length) return { headers: [], rows: [], delimiter: d };
    const headers = clean[0].map(h => String(h).trim());
    return { headers, rows: clean.slice(1).map(r => Object.fromEntries(headers.map((h, i) => [h, r[i] === undefined ? null : r[i]]))), delimiter: d, grid: clean };
  }

  // HTML for the report: errors first (what is wrong, how to fix), then what was adjusted automatically.
  function html(R, okText) {
    let h = '';
    if (!R.ok) h += `<p class="vr-head bad">The file was not loaded: ${R.errors.length} problem${R.errors.length > 1 ? 's' : ''} to fix.</p><ol class="vr-list">${R.errors.map(e => `<li><b>${esc(e.text)}</b>${e.fix ? `<span>${esc(e.fix)}</span>` : ''}</li>`).join('')}</ol>`;
    else h += `<p class="vr-head ok">${esc(okText || 'Loaded.')}</p>`;
    if (R.warnings.length) h += `<details class="vr-more"${R.ok ? '' : ' open'}><summary>${R.warnings.length} thing${R.warnings.length > 1 ? 's' : ''} adjusted or ignored</summary><ul class="vr-list">${R.warnings.map(w => `<li>${esc(w.text)}${w.fix ? `<span>${esc(w.fix)}</span>` : ''}</li>`).join('')}</ul></details>`;
    if (R.notes.length) h += `<details class="vr-more"><summary>Column names read</summary><ul class="vr-list">${R.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></details>`;
    return h;
  }
  const CSS = `.vr-head{margin:0 0 6px;font-weight:600;font-size:12.5px}.vr-head.bad{color:#f29a9a}.vr-head.ok{color:#6ee26e}
.vr-list{margin:0 0 6px;padding-left:18px;font-size:12.5px;color:var(--ink2,#c4c3bf)}.vr-list li{margin:3px 0}.vr-list li b{font-weight:600;color:var(--ink,#ecebe8)}.vr-list li span{display:block;color:var(--muted,#8e8d89);font-size:12px}
.vr-more{font-size:12.5px;color:var(--muted,#8e8d89);margin:4px 0}.vr-more summary{cursor:pointer}
.vr-help summary{cursor:pointer;font-size:12.5px;color:var(--ink2,#c4c3bf)}.vr-help ul{margin:6px 0 0;padding-left:18px;font-size:12px;color:var(--muted,#8e8d89)}.vr-help li{margin:4px 0}.vr-help li b{color:var(--ink2,#c4c3bf);font-weight:600}`;

  // The problems people run into most, with the fix. Shown next to every upload box.
  const COMMON = [
    ['Wrong file type', 'Upload .xlsx (or .csv where offered). PDFs, Numbers files, Google Sheets links and Excel files from before 2007 cannot be read: export or save as .xlsx first.'],
    ['Sheet renamed or missing', 'Keep the sheet names from the template (for example "Products"). Extra sheets are fine and are ignored.'],
    ['Column header changed or missing', 'The names of common systems are recognized and reported. For any other name, the tool asks you to point at the column.'],
    ['Data not starting in row 2', 'A title above the table is fine when the headers can be recognized. If they are not, delete the rows above them, and any merged cells across the header row.'],
    ['Text in a number column', 'Numbers only: "12", "1,250" and "8%" are fine; "approx. 12", "n/a" or "-" are not. Leave a cell blank instead.'],
    ['Times in the wrong format', 'Use 24-hour HH:MM such as 07:30 or 14:15, or an Excel time cell. "7.30" or "730" are not read as times.'],
    ['Duplicate IDs', 'Each SKU or truck ID should appear once; later duplicates are skipped and listed.'],
    ['Values out of range', 'Settings outside the allowed range are clamped to the nearest limit and listed, so the run still works.'],
    ['Formulas showing errors', 'Cells showing #N/A, #REF! or #DIV/0! are read as blank. Fix the formula or paste values.'],
    ['Password or protected file', 'Remove the password in Excel (File › Info › Protect Workbook) and save again.'],
  ];
  function helpHtml(extra = []) {
    return `<details class="vr-help"><summary>Common upload problems and how to fix them</summary><ul>${[...extra, ...COMMON].map(([a, b]) => `<li><b>${esc(a)}.</b> ${esc(b)}</li>`).join('')}</ul></details>`;
  }
  return { report, file, unreadable, sheet, columns, num, blank, time, date, text, csv, html, helpHtml, CSS, COMMON, norm };
})();
if (typeof module !== 'undefined') module.exports = UPLOAD_CHECK;
