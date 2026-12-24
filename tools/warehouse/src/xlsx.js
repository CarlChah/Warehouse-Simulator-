/* Minimal .xlsx reader and writer (no dependencies). Reader: deflate via DecompressionStream. Writer: a plain zip, or a compressed one where the browser can. */
const XLSX_MIN = (() => {
  const td = new TextDecoder();
  const u16 = (b, o) => b[o] | (b[o + 1] << 8);
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const ent = s => s.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (m, e) => e === 'amp' ? '&' : e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'quot' ? '"' : e === 'apos' ? "'" : e[1] === 'x' ? String.fromCodePoint(parseInt(e.slice(2), 16)) : String.fromCodePoint(parseInt(e.slice(1), 10)));
  async function inflate(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const buf = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
    return new Uint8Array(buf);
  }
  async function unzip(ab) {
    const b = new Uint8Array(ab); let e = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 70000); i--) if (u32(b, i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('This file is not a valid .xlsx workbook.');
    const n = u16(b, e + 10); let p = u32(b, e + 16); const files = {};
    for (let k = 0; k < n; k++) {
      if (u32(b, p) !== 0x02014b50) break;
      const method = u16(b, p + 10), csize = u32(b, p + 20), nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), lo = u32(b, p + 42);
      const name = td.decode(b.subarray(p + 46, p + 46 + nl));
      const ds = lo + 30 + u16(b, lo + 26) + u16(b, lo + 28);
      files[name] = { method, data: b.subarray(ds, ds + csize) };
      p += 46 + nl + xl + cl;
    }
    return files;
  }
  async function text(files, name) { const f = files[name]; if (!f) return null; return td.decode(f.method === 8 ? await inflate(f.data) : f.data); }
  const colIdx = ref => { let n = 0; for (const ch of ref) { const c = ch.charCodeAt(0); if (c < 65 || c > 90) break; n = n * 26 + (c - 64); } return n - 1; };
  async function read(ab) {
    const files = await unzip(ab);
    const wbx = await text(files, 'xl/workbook.xml'); if (!wbx) throw new Error('Workbook part missing: is this an .xlsx file?');
    const rels = (await text(files, 'xl/_rels/workbook.xml.rels')) || '';
    const relMap = {}; rels.replace(/<Relationship\b[^>]*>/g, m => { const id = /Id="([^"]+)"/.exec(m), t = /Target="([^"]+)"/.exec(m); if (id && t) relMap[id[1]] = t[1]; return ''; });
    const ssx = await text(files, 'xl/sharedStrings.xml'); const ss = [];
    if (ssx) ssx.replace(/<si>([\s\S]*?)<\/si>/g, (m, inner) => { let s = ''; inner.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, (mm, t) => { s += t; return ''; }); ss.push(ent(s)); return ''; });
    const out = {};
    const sheetTags = wbx.match(/<sheet\b[^>]*>/g) || [];
    for (const tag of sheetTags) {
      const name = ent((/name="([^"]*)"/.exec(tag) || [])[1] || ''); const rid = (/r:id="([^"]+)"/.exec(tag) || [])[1];
      let target = relMap[rid] || ''; target = target.replace(/^\/?xl\//, '').replace(/^\//, '');
      const xml = await text(files, 'xl/' + target); if (!xml) continue;
      const rows = [];
      const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g; let rm;
      while ((rm = rowRe.exec(xml))) {
        const cells = []; const cRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let cm;
        while ((cm = cRe.exec(rm[1]))) {
          const attrs = cm[1], body = cm[2] || '';
          const r = (/\br="([A-Z]+)\d+"/.exec(attrs) || [])[1]; const t = (/\bt="([^"]+)"/.exec(attrs) || [])[1] || 'n';
          let v = null;
          if (t === 'inlineStr') { let s = ''; body.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, (mm, x) => { s += x; return ''; }); v = ent(s); }
          else { const vm = /<v>([\s\S]*?)<\/v>/.exec(body); if (vm) { const raw = vm[1]; v = t === 's' ? ss[+raw] : t === 'str' || t === 'e' ? ent(raw) : t === 'b' ? raw === '1' : +raw; } }
          if (v === '' ) v = null;
          if (r) cells[colIdx(r)] = v;
        }
        rows.push(cells);
      }
      let hi = rows.findIndex(r => r && r.some(v => v != null)); if (hi < 0) { out[name] = { headers: [], rows: [] }; continue; }
      const headers = rows[hi].map(h => h == null ? '' : String(h).trim());
      const objs = [];
      for (let i = hi + 1; i < rows.length; i++) {
        const r = rows[i]; if (!r || !r.some(v => v != null)) continue;
        const o = {}; headers.forEach((h, j) => { if (h) o[h] = r[j] === undefined ? null : r[j]; }); objs.push(o);
      }
      out[name] = { headers: headers.filter(Boolean), rows: objs, grid: rows.slice(hi).filter(r => r && r.some(v => v != null)) };
    }
    return out;
  }
  // ---------- writer ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const te = new TextEncoder();
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const colName = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  function zip(entries) {
    const parts = [], cds = []; let off = 0;
    for (const { name, data: raw, packed } of entries) {
      const data = packed || raw, mth = packed ? 8 : 0, nb = te.encode(name), crc = crc32(raw), h = new Uint8Array(30 + nb.length), dv = new DataView(h.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0x0800, true); dv.setUint16(8, mth, true); dv.setUint32(14, crc, true); dv.setUint32(18, data.length, true); dv.setUint32(22, raw.length, true); dv.setUint16(26, nb.length, true); h.set(nb, 30);
      parts.push(h, data);
      const c = new Uint8Array(46 + nb.length), cv = new DataView(c.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, mth, true); cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, raw.length, true); cv.setUint16(28, nb.length, true); cv.setUint32(42, off, true); c.set(nb, 46);
      cds.push(c); off += h.length + data.length;
    }
    const cdSize = cds.reduce((a, c) => a + c.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true); ev.setUint32(12, cdSize, true); ev.setUint32(16, off, true);
    const all = [...parts, ...cds, end], total = all.reduce((a, p) => a + p.length, 0), outb = new Uint8Array(total); let q = 0;
    for (const p of all) { outb.set(p, q); q += p.length; }
    return outb;
  }
  // sheets: [{name, headers:[...], rows:[[...]], widths:[...], formats:{colIndex:'int'|'dec'|'pct'|'dec2'}}]; a cell is a value, or { v: value, f: formula, s: style }; wide: prints on landscape pages as wide as the sheet
  function parts(sheets) {
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="0.0"/><numFmt numFmtId="165" formatCode="0.0%"/><numFmt numFmtId="166" formatCode="&quot;$&quot;#,##0;\-&quot;$&quot;#,##0"/></numFmts><fonts count="4"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font><font><sz val="10"/><color rgb="FF0B57D0"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F3A5F"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="17"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="166" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="3" fontId="3" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="164" fontId="3" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="165" fontId="3" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="4" fontId="3" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="166" fontId="3" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    const FMT = { int: 2, dec: 3, pct: 4, dec2: 5, money: 6, moneyB: 7, bold: 8, wrap: 9, in: 10, inInt: 11, inDec: 12, inPct: 13, in2: 14, inMoney: 15, years: 16 };
    const entries = [];
    const ct = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'];
    let wbs = '', wrels = '', live = false;
    sheets.forEach((sh, i) => {
      ct.push(`<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
      wbs += `<sheet name="${esc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`;
      wrels += `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`;
      const cols = (sh.widths || sh.headers.map(h => Math.max(10, Math.min(48, String(h).length + 3)))).map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join('');
      let rowsXml = '';
      const all = [sh.headers, ...sh.rows];
      all.forEach((r, ri) => {
        let cx = '';
        r.forEach((v, ci) => {
          if (v === null || v === undefined || v === '') return;
          const ref = colName(ci) + (ri + 1);
          if (ri === 0) { cx += `<c r="${ref}" t="inlineStr" s="1"><is><t>${esc(v)}</t></is></c>`; return; }
          if (typeof v === 'object') {   // a cell with its own style, and a formula next to the value it has now
            const st = v.s ? ` s="${FMT[v.s]}"` : '', num = typeof v.v === 'number'; if (num && !isFinite(v.v)) return; const body = `${v.f ? `<f>${esc(v.f)}</f>` : ''}${num || v.f ? `<v>${esc(v.v)}</v>` : `<is><t xml:space="preserve">${esc(v.v)}</t></is>`}`;
            cx += `<c r="${ref}"${st}${num ? '' : v.f ? ' t="str"' : ' t="inlineStr"'}>${body}</c>`; live = live || !!v.f; return;
          }
          if (typeof v === 'number' && isFinite(v)) { const f = sh.formats && sh.formats[ci]; cx += `<c r="${ref}"${f ? ` s="${FMT[f]}"` : ''}><v>${v}</v></c>`; }
          else cx += `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
        });
        rowsXml += `<row r="${ri + 1}"${ri === 0 ? ` ht="${sh.wide ? 45 : 30}" customHeight="1"` : ''}>${cx}</row>`;
      });
      const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${sh.wide ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : ''}<sheetViews><sheetView workbookViewId="0"${i === 0 ? ' tabSelected="1"' : ''}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="13"/><cols>${cols}</cols><sheetData>${rowsXml}</sheetData>${sh.wide ? '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>' : ''}</worksheet>`;
      entries.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: te.encode(xml) });
    });
    ct.push('</Types>');
    entries.unshift(
      { name: '[Content_Types].xml', data: te.encode(ct.join('')) },
      { name: '_rels/.rels', data: te.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
      { name: 'xl/workbook.xml', data: te.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbs}</sheets>${live ? '<calcPr calcId="191029" fullCalcOnLoad="1"/>' : ''}</workbook>`) },
      { name: 'xl/_rels/workbook.xml.rels', data: te.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wrels}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
      { name: 'xl/styles.xml', data: te.encode(styles) },
    );
    return entries;
  }
  const write = sheets => zip(parts(sheets));
  async function save(sheets) {   // the same workbook, about ten times smaller
    const E = parts(sheets);
    try { for (const e of E) e.packed = new Uint8Array(await new Response(new Blob([e.data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); } catch (err) { E.forEach(e => { delete e.packed; }); }
    return zip(E);
  }
  // compact column encoding for embedding sheets in a page
  function pack(sheets, names) {
    const o = {};
    for (const n of names) {
      const sh = sheets[n]; if (!sh) continue;
      const cols = sh.headers.map(h => {
        const vals = sh.rows.map(r => r[h] === undefined ? null : r[h]);
        if (vals.every(v => v === null || typeof v === 'number')) return vals;
        const dict = [], idx = new Map(), ix = vals.map(v => { if (v === null) return -1; const k = typeof v + ':' + v; if (!idx.has(k)) { idx.set(k, dict.length); dict.push(v); } return idx.get(k); });
        return { d: dict, i: ix };
      });
      o[n] = { h: sh.headers, c: cols, n: sh.rows.length };
    }
    return o;
  }
  function unpack(p) {
    const o = {};
    for (const [n, s] of Object.entries(p)) {
      const rows = new Array(s.n);
      for (let r = 0; r < s.n; r++) { const ob = {}; s.h.forEach((h, j) => { const c = s.c[j]; ob[h] = Array.isArray(c) ? c[r] : (c.i[r] < 0 ? null : c.d[c.i[r]]); }); rows[r] = ob; }
      o[n] = { headers: s.h.slice(), rows };
    }
    return o;
  }
  return { read, write, save, pack, unpack };
})();
if (typeof module !== 'undefined') module.exports = XLSX_MIN;
