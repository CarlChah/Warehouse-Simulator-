// Site navigation bar injected at the top of every tool page by the build, so the tools and the site
// share one way around. Dark, self-contained styles (prefixed .gnav) so it sits on light or dark pages.
// This repo holds only the simulator, so the other tools link to the live site.
const SITE = 'https://gehirn.cc';
const LINKS = [[SITE + '/dock', 'Dock Control'], ['./index.html', 'Warehouse Simulator'], [SITE + '/preslot', 'Pre-slotting'], [SITE + '/network', 'Network Optimization']];
const LOGO = '<svg width="22" height="22" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#16171a"/><g fill="#4b92f1"><rect x="8" y="17.04" width="8" height="29.92" rx="2"/><rect x="18" y="10" width="8" height="44" rx="2"/><rect x="28" y="21" width="8" height="22" rx="2"/><rect x="38" y="10" width="8" height="44" rx="2"/><rect x="48" y="17.04" width="8" height="29.92" rx="2"/></g></svg>';
const CSS = `.gnav{display:flex;align-items:center;gap:16px;padding:0 18px;height:52px;background:#0c0d0f;border-bottom:1px solid rgba(255,255,255,.1);font:500 14px/1 'IBM Plex Sans',system-ui,sans-serif;color:#ecebe8;position:relative;z-index:20}
.gnav a{color:inherit;text-decoration:none}.gnav .gb{display:inline-flex;align-items:center;gap:8px;font:600 20px/1 'Barlow Condensed','Arial Narrow',sans-serif;letter-spacing:.01em;margin-right:auto}
.gnav .gl{display:flex;gap:8px;align-items:center;overflow-x:auto;scrollbar-width:none}
.gnav .gl a{padding:8px 13px;border:1px solid rgba(255,255,255,.16);border-radius:999px;white-space:nowrap;transition:background .15s,border-color .15s}
.gnav .gl a:hover{border-color:rgba(255,255,255,.4);background:rgba(255,255,255,.05)}
.gnav .gl a[aria-current=page]{border-color:#4b92f1;background:rgba(75,146,241,.14)}
.gnav .gl a.gc{background:#ecebe8;color:#0c0d0f;border-color:#ecebe8;font-weight:600}.gnav .gl a.gc:hover{background:#fff}
.gnav a:focus-visible{outline:2px solid #4b92f1;outline-offset:2px}
.gnav .gm{display:none;position:relative}
.gnav .gm summary{list-style:none;display:grid;place-items:center;width:40px;height:36px;border:1px solid rgba(255,255,255,.16);border-radius:10px;cursor:pointer}
.gnav .gm summary::-webkit-details-marker{display:none}.gnav .gm[open] summary{background:rgba(255,255,255,.08)}
.gnav .gm .gmenu{position:absolute;right:0;top:44px;min-width:230px;padding:6px;background:#141518;border:1px solid rgba(255,255,255,.15);border-radius:12px;box-shadow:0 14px 40px rgba(0,0,0,.5);display:flex;flex-direction:column}
.gnav .gm .gmenu a{padding:12px;border-radius:8px;font-size:15px}.gnav .gm .gmenu a:active,.gnav .gm .gmenu a:hover{background:rgba(255,255,255,.06)}
.gnav .gm .gmenu a[aria-current=page]{background:rgba(75,146,241,.14);color:#cfe1fb}
@media (max-width:1080px){.gnav .gl a:not(.gc){display:none}.gnav .gm{display:block}}
@media (max-width:760px){.gnav{gap:8px;padding:0 12px}.gnav .gl a:not(.gc){display:none}.gnav .gl a.gc{padding:9px 12px;font-size:13.5px}.gnav .gm{display:block}}
@media (max-width:370px){.gnav .gb span{display:none}}
`;
const MENU = [[SITE + '/', 'Home'], ...LINKS, [SITE + '/simulate?tool=sim', 'Use your own data']];
const BURGER = '<svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><path d="M1 1h16M1 7h16M1 13h16" stroke="#ecebe8" stroke-width="1.8" stroke-linecap="round"/></svg>';
// closes the phone menu on a tap outside it or on Escape
const MENU_JS = "document.addEventListener('click',function(e){var d=document.querySelector('.gnav .gm[open]');if(d&&!d.contains(e.target))d.open=false});document.addEventListener('keydown',function(e){if(e.key==='Escape'){var d=document.querySelector('.gnav .gm[open]');if(d)d.open=false}});";
function gnav(current) {
  const cur = h => h === current ? ' aria-current="page"' : '';
  const links = LINKS.map(([h, l]) => `<a href="${h}"${cur(h)}>${l}</a>`).join('');
  const menu = MENU.map(([h, l]) => `<a href="${h}"${cur(h)}>${l}</a>`).join('');
  return `<style>${CSS}</style><nav class="gnav" aria-label="gehirn"><a class="gb" href="${SITE}/">${LOGO}<span>gehirn</span></a><div class="gl">${links}<a class="gc" href="${SITE}/simulate?tool=sim">Simulate your warehouse</a></div><details class="gm"><summary aria-label="Menu">${BURGER}</summary><div class="gmenu">${menu}</div></details></nav><script>${MENU_JS}</script>`;
}
module.exports = { gnav, LINKS };
