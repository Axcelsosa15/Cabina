import { chromium } from 'playwright';
import { sirvePublicado } from '../test/publicado.mjs';
import { SEMILLA } from '../test/espera.mjs';
const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } });
const pg = await ctx.newPage();
await pg.addInitScript(s => localStorage.setItem('cabina-mnq:v1', s), SEMILLA);
await pg.goto(`http://127.0.0.1:${srv.address().port}/`);
await pg.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 25000 });
const sels = process.argv.slice(2);
const r = await pg.evaluate(ss => {
  const out = {};
  for (const s of ss) {
    out[s] = {};
    for (const el of document.querySelectorAll(s)) {
      const tab = el.closest('.tab');
      const k = tab ? (tab.dataset.tab || '?') : 'FUERA-DE-TAB';
      out[s][k] = (out[s][k] || 0) + 1;
    }
  }
  return out;
}, sels);
for (const [s, m] of Object.entries(r)) {
  const t = Object.values(m).reduce((a, x) => a + x, 0);
  console.log(`${s}  total=${t}`);
  for (const [k, v] of Object.entries(m).sort((a,b)=>b[1]-a[1])) console.log(`    ${k}: ${v}`);
}
await b.close(); srv.close();
