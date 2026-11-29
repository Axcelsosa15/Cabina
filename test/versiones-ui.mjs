/* FORMULARIO DE VERSIONES DEL CONTRATO DE UNA FIRMA.

   `versiones.mjs` comprueba la fachada (`FUT.addRuleset` / `pinRuleset` /
   `rulesetFor`). Esta prueba pulsa el panel del editor: crear una versión
   nueva sin mutar la que rige, anclar, soltar, y que una cuenta plana siga
   escribiendo en `a.rules`. */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sirvePublicado } from './publicado.mjs';
import { quieto } from './espera.mjs';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(raiz, 'index.html'), 'utf8');
const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;

const HOY = '2026-09-18';
const F = new Date(HOY + 'T14:00:00Z').getTime();

const CUENTA = (id, extra) => Object.assign({
  id, firm: 'Firma UI', name: 'Cuenta UI', kind: 'Evaluación',
  size: 25000, dd: 1000, ddKind: 'trailing_lock', trailBase: 'intradia',
  limit: 50, total: 0, best: 0, target: 1500, status: 'activa', ledger: [],
}, extra || {});

const V1 = { id: 'v1', version: 'v1 · mar 2026', from: '2026-03-01', verifiedAt: '2026-03-01',
  rules: { maxContracts: 10, maxLoss: 1100, instruments: 'MNQ, MES', version: 'v1 · mar 2026' } };
const V2 = { id: 'v2', version: 'v2 · sep 2026', from: '2026-09-01', verifiedAt: '2026-09-01',
  rules: { maxContracts: 2, maxLoss: 200, instruments: 'MNQ', version: 'v2 · sep 2026' } };

const SEMILLA = {
  settings: {
    meta: { acct: 'conVersiones' },
    accounts: [
      CUENTA('conVersiones', { name: 'Por fecha', rulesets: [V1, V2] }),
      CUENTA('plana', { name: 'Contrato plano',
        rules: { maxContracts: 5, maxLoss: 500, instruments: 'MES', version: 'plano' } }),
      CUENTA('anclaRota', { name: 'Ancla rota', rulesets: [V1], rulesetId: 'noExiste',
        rules: { maxContracts: 7, maxLoss: 700 } }),
      /* Sin burnedOn/lesson: crear una versión no debe inventarlos en blanco. */
      CUENTA('sinOpcionales', { name: 'Sin opcionales', status: 'quemada',
        rulesets: [V1], rules: { maxContracts: 3, maxLoss: 300 } }),
    ],
  },
};

const nav = await chromium.launch();
const errs = [];
const ctx = await nav.newContext({ viewport: { width: 1500, height: 1200 } });
await ctx.addInitScript(`{const F=${F};const R=Date;class D extends R{constructor(...a){if(!a.length)super(F);else super(...a);}static now(){return F;}}window.Date=D;}`);
await ctx.addInitScript(s => { try { if (!localStorage.getItem('cabina-mnq:v1')) localStorage.setItem('cabina-mnq:v1', JSON.stringify(s)); } catch (e) { } }, SEMILLA);
const p = await ctx.newPage();
p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE, { waitUntil: 'load' });
await p.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
await quieto(p, 60, 2500);

const abrirEditor = async id => {
  await p.evaluate(i => { try { FUT.setSelectedAccount(i); } catch (e) { } }, id);
  await p.evaluate(() => { const d = document.getElementById('cabOpsFold'); if (d) d.open = true; });
  await quieto(p, 40, 1500);
  const card = `#accts article.acct[data-id="${id}"]`;
  await p.waitForSelector(card, { timeout: 8000 });
  await p.click(`${card} [data-act="menu"]`);
  await quieto(p, 30, 800);
  await p.click(`${card} button[data-act="cfg"]`);
  await p.waitForSelector('#rsPanel', { timeout: 8000 });
};

const rs = (id, fecha) => p.evaluate(([i, f]) => FUT.rulesetFor(i, f), [id, fecha || HOY]);

console.log('\n═══ 1 · el panel aparece al editar una cuenta con versiones ═══');
await abrirEditor('conVersiones');
ok(await p.isVisible('#rsPanel'), 'el panel de versiones está en el editor');
ok(await p.isVisible('#rsPanel [data-rs-new]'), 'con el botón de nueva versión');
const filas = await p.locator('#rsPanel .rs-row').count();
ok(filas === 2, 'lista las dos versiones existentes', filas);
ok(await p.locator('#rsPanel .rs-row[data-rs-id="v2"] .chip.good').count() > 0,
  'marca cuál rige hoy (v2 por fecha)');
await p.click('#edCancel');
await quieto(p, 40, 1200);

console.log('\n═══ 2 · Nueva versión no muta la que rige ═══');
const antesV2 = await p.evaluate(() => {
  const a = FUT.account('conVersiones');
  const v2 = (a.rulesets || []).find(x => x.id === 'v2');
  return { n: (a.rulesets || []).length, maxC: v2 && v2.rules.maxContracts, maxL: v2 && v2.rules.maxLoss };
});
await abrirEditor('conVersiones');
await p.click('#rsPanel [data-rs-new]');
ok(await p.isVisible('#ef_rs_from'), 'aparece la fecha de vigencia');
ok((await p.inputValue('#ef_rs_from')) === HOY,
  'Nueva versión prellena hoy (no se pierde al repintar)', await p.inputValue('#ef_rs_from'));
await p.fill('#ef_r_version', 'v3 · oct 2026');
await p.fill('#ef_rs_from', '2026-09-10');
await p.fill('#ef_r_maxContracts', '1');
await p.fill('#ef_r_maxLoss', '100');
await p.fill('#ef_r_instruments', 'MNQ');
await p.fill('#ef_r_verifiedAt', '2026-09-10');
await p.click('#edSave');
await quieto(p, 60, 2500);
await p.waitForTimeout(600);
const trasAdd = await p.evaluate(() => {
  const a = FUT.account('conVersiones');
  const v2 = (a.rulesets || []).find(x => x.id === 'v2');
  const v3 = (a.rulesets || []).find(x => /v3/.test(x.version || ''));
  return {
    n: (a.rulesets || []).length,
    v2maxC: v2 && v2.rules.maxContracts,
    v2maxL: v2 && v2.rules.maxLoss,
    v3id: v3 && v3.id,
    v3maxC: v3 && v3.rules.maxContracts,
    v3from: v3 && v3.from,
  };
});
ok(trasAdd.n === antesV2.n + 1, 'hay una versión más', `${antesV2.n} → ${trasAdd.n}`);
ok(trasAdd.v2maxC === 2 && trasAdd.v2maxL === 200, 'la v2 que regía no se modificó',
  JSON.stringify({ c: trasAdd.v2maxC, l: trasAdd.v2maxL }));
ok(!!trasAdd.v3id && trasAdd.v3maxC === 1 && trasAdd.v3from === '2026-09-10',
  'la v3 entró con sus números y su vigencia', JSON.stringify(trasAdd));
const rige = await rs('conVersiones');
ok(rige.version && /v3/.test(rige.version.version || ''), 'sin ancla, la v3 pasa a regir por fecha',
  rige.version && rige.version.version);

console.log('\n═══ 3 · anclar y soltar desde el panel ═══');
await abrirEditor('conVersiones');
await p.click('#rsPanel .rs-row[data-rs-id="v1"] [data-rs-pin="v1"]');
await quieto(p, 40, 1500);
const anclado = await rs('conVersiones');
ok(anclado.origen === 'anclada' && anclado.version && anclado.version.id === 'v1',
  'Anclar deja la cuenta en la v1', `${anclado.origen} · ${anclado.version && anclado.version.id}`);
ok(anclado.rules.maxContracts === 10, 'con los números de la v1', anclado.rules.maxContracts);
ok((await p.inputValue('#ef_r_maxContracts')) === '10',
  'y el formulario muestra el contrato anclado', await p.inputValue('#ef_r_maxContracts'));
await p.click('#rsPanel [data-rs-unpin]');
await quieto(p, 40, 1500);
const suelto = await rs('conVersiones');
ok(suelto.origen === 'por_fecha' && suelto.version && /v3/.test(suelto.version.version || ''),
  'Soltar ancla vuelve a la vigente por fecha', `${suelto.origen} · ${suelto.version && suelto.version.version}`);
await p.click('#edCancel');
await quieto(p, 40, 1200);

console.log('\n═══ 4 · cuenta plana: editar sigue escribiendo a.rules ═══');
await abrirEditor('plana');
ok(await p.isVisible('#rsPanel'), 'también tiene panel (vacío de versiones)');
ok(await p.locator('#rsPanel .rs-empty').count() > 0, 'explica que aún no hay versiones');
ok((await p.inputValue('#ef_r_maxContracts')) === '5', 'carga el contrato plano',
  await p.inputValue('#ef_r_maxContracts'));
await p.fill('#ef_r_maxContracts', '4');
await p.fill('#ef_r_maxLoss', '450');
await p.click('#edSave');
await quieto(p, 60, 2500);
await p.waitForTimeout(600);
const plana = await p.evaluate(() => {
  const a = FUT.account('plana');
  return { maxC: a.rules && a.rules.maxContracts, maxL: a.rules && a.rules.maxLoss,
    n: (a.rulesets || []).length, origen: FUT.rulesetFor('plana').origen };
});
ok(plana.maxC === 4 && plana.maxL === 450, 'guardar sin versiones escribe a.rules', JSON.stringify(plana));
ok(plana.n === 0 && plana.origen === 'contrato_plano', 'sigue siendo contrato plano', JSON.stringify(plana));

console.log('\n═══ 5 · ancla perdida se dice y se puede soltar ═══');
const chip = await p.evaluate(() => {
  const card = document.querySelector('.acct[data-id="anclaRota"]');
  const c = card && card.querySelector('.cttr');
  return c ? c.textContent.trim() : '';
});
ok(/ancla perdida/i.test(chip), 'el chip de la tarjeta dice ancla perdida', chip);
await abrirEditor('anclaRota');
ok(await p.locator('#rsPanel .rs-warn').count() > 0, 'el panel advierte del ancla perdida');
ok(await p.locator('#rsPanel [data-rs-unpin]').count() > 0,
  'y ofrece Soltar ancla aunque ninguna versión coincida');
await p.click('#rsPanel [data-rs-unpin]');
await quieto(p, 40, 1500);
const trasUnpin = await rs('anclaRota');
ok(trasUnpin.origen !== 'ancla_perdida', 'soltar limpia el ancla roto', trasUnpin.origen);
ok((await p.evaluate(() => FUT.account('anclaRota').rulesetId || '')) === '',
  'y rulesetId queda vacío');
await p.click('#edCancel');
await quieto(p, 40, 1200);

console.log('\n═══ 6 · nueva versión no inventa burnedOn/lesson ausentes ═══');
const antesOp = await p.evaluate(() => {
  const a = FUT.account('sinOpcionales');
  return {
    burned: Object.prototype.hasOwnProperty.call(a, 'burnedOn'),
    lesson: Object.prototype.hasOwnProperty.call(a, 'lesson'),
  };
});
ok(!antesOp.burned && !antesOp.lesson, 'la cuenta arranca sin esos campos', JSON.stringify(antesOp));
await abrirEditor('sinOpcionales');
await p.click('#rsPanel [data-rs-new]');
await p.fill('#ef_r_version', 'v2 · sin opcionales');
await p.fill('#ef_rs_from', '2026-09-10');
await p.fill('#ef_r_maxContracts', '2');
await p.click('#edSave');
await quieto(p, 60, 2500);
await p.waitForTimeout(600);
const trasOp = await p.evaluate(() => {
  const a = FUT.account('sinOpcionales');
  return {
    n: (a.rulesets || []).length,
    burned: Object.prototype.hasOwnProperty.call(a, 'burnedOn'),
    lesson: Object.prototype.hasOwnProperty.call(a, 'lesson'),
    burnedVal: a.burnedOn,
    lessonVal: a.lesson,
  };
});
ok(trasOp.n === 2, 'se añadió la versión', trasOp.n);
ok(!trasOp.burned && !trasOp.lesson,
  'siguen ausentes burnedOn y lesson (no «en blanco»)', JSON.stringify(trasOp));

console.log('\n═══ 7 · ningún error de página ═══');
ok(errs.length === 0, 'sin errores de JavaScript', errs.join(' | ') || 'ninguno');

await nav.close(); srv.close();
console.log(`\n  fallos: ${fallos.length}${fallos.length ? ' → ' + fallos.join(' · ') : ''}`);
process.exit(fallos.length ? 1 : 0);
