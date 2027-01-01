/* Mejoras-10: verificación por mejora, casos cerrados a mano.
 * Módulos puros (inside-tools, trazabilidad) con datos sintéticos y
 * comprobaciones estáticas de cableado en app.js / index.html. */
import '../inside-tools.js';
import '../trazabilidad.js';
import * as QE from '../engine/quant/index.js';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';

const T = globalThis.CabinaInsideTools;
const Z = globalThis.CabinaTraza;
const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d == null ? '' : ' · ' + d}`); if (!c) fallos.push(t); };
const near = (a, b, eps = 1e-9) => a != null && Math.abs(a - b) <= eps;

console.log('\n═══ M1 · recuperación de drawdown (fórmula cerrada) ═══');
{
  const r50 = T.recuperacion({ caidaPct: 50 });
  ok(near(r50.necesariaPct, 100), 'caer 50% exige ganar 100%', r50.necesariaPct);
  ok(near(T.recuperacion({ caidaPct: 20 }).necesariaPct, 25), 'caer 20% exige 25%');
  ok(near(T.recuperacion({ caidaPct: 10 }).necesariaPct, 100 / 9, 0.01), 'caer 10% exige 11.11%');
  ok(r50.tabla.find(f => f.caidaPct === 50).necesariaPct === 100
    && r50.tabla.find(f => f.caidaPct === 25).necesariaPct === 33.33, 'la tabla sale de la misma fórmula');
  ok(!!T.recuperacion({ caidaPct: 100 }).error && !!T.recuperacion({ caidaPct: 0 }).error,
    '0% y 100% son error honesto, no un número');
  ok(/\(1 − caída\)/.test(r50.formula), 'fórmula visible y trazable');
}

console.log('\n═══ M2 · ritmo al objetivo (expectancy en $) ═══');
{
  const r = T.ritmo({ winRate: 50, payoffR: 2, riskUSD: 200, targetUSD: 1000, cushionUSD: 2000 });
  ok(near(r.expectancyUSD, 100) && r.opsObjetivo === 10, 'E=+$100/op → 10 ops para $1.000', r.opsObjetivo);
  ok(r.opsColchon === null, 'con ventaja positiva no hay ritmo de quema que mostrar');
  const neg = T.ritmo({ winRate: 30, payoffR: 1, riskUSD: 100, targetUSD: 500, cushionUSD: 400 });
  ok(near(neg.expectancyUSD, -40) && neg.opsObjetivo === null && neg.opsColchon === 10,
    'E=−$40/op → objetivo inalcanzable y colchón agotado en 10 ops', neg.opsColchon);
  ok(/no se alcanza/.test(neg.nota), 'la nota dice que no se llega, sin maquillar');
  ok(!!T.ritmo({ winRate: 50, payoffR: 2 }).error, 'sin riesgo en $ no se inventa un ritmo');
  // Positive sub-cent expectation has mathematical sign; rounding is display only.
  const micro = T.ritmo({ winRate: 0.502, payoffR: 1, riskUSD: 1, targetUSD: 1, cushionUSD: 1 });
  ok(micro.opsObjetivo === 250, 'E=0.004/op no se redondea a cero para calcular el ritmo', JSON.stringify(micro));
  const fraccion = T.ritmo({ winRate: 30, payoffR: 1, riskUSD: 100, cushionUSD: 410 });
  ok(fraccion.opsColchon === 11, 'E=−$40/op con colchón $410 se agota al cruzar 0 en la operación 11', fraccion.opsColchon);
  const inseguro = T.ritmo({winRate:.5000000000000001,payoffR:1,riskUSD:1,targetUSD:100000});
  ok(inseguro.opsObjetivo === null && inseguro.objetivoFueraRango && /precisión/.test(inseguro.nota), 'no se muestra un entero fuera de precisión junto a break-even', inseguro);
  const infinito = T.ritmo({winRate:.5000000000000001,payoffR:1,riskUSD:5e-308,targetUSD:10});
  ok(infinito.opsObjetivo === null && infinito.objetivoFueraRango, 'no se muestra Infinity en el horizonte');
  const quema = T.ritmo({winRate:.4999999999999999,payoffR:1,riskUSD:1,cushionUSD:100000});
  ok(quema.opsColchon === null && quema.colchonFueraRango, 'colchón junto a break-even no muestra entero inseguro');
  const gigante = T.ventaja({winRate:50,payoffR:2,riskUSD:1e307,cushionUSD:1e308});
  ok(Number.isFinite(gigante.expectancyUSD) && Number.isFinite(gigante.riesgoKellyUSD), 'un valor finito no se convierte en Infinity al redondear');

}

console.log('\n═══ M3 · racha ganadora (espejo exacto de QE) ═══');
{
  const r = T.rachas(QE.probabilidadDeRacha, { winRate: 60, horizon: 100, lengths: [3, 5] });
  ok(near(r.filasGanadoras.find(f => f.ganadasSeguidas === 5).probabilidad,
    QE.probabilidadDeRacha(0.6, 5, 100)), 'ganadoras usan p en la misma DP de QE');
  ok(near(r.filas.find(f => f.perdidasSeguidas === 5).probabilidad,
    QE.probabilidadDeRacha(0.4, 5, 100)), 'perdedoras siguen usando q, sin tocar lo que había');
  ok(r.filasGanadoras[0].probabilidad > r.filas[0].probabilidad, 'con p=60% la racha ganadora es más probable');
}

console.log('\n═══ M10 · Kelly convertido a $ sobre el colchón ═══');
{
  const v = T.ventaja({ winRate: 50, payoffR: 2, riskUSD: 200, cushionUSD: 2000 });
  ok(near(v.riesgoKellyUSD, 500) && near(v.riesgoMedioKellyUSD, 250),
    'Kelly 25% de $2.000 = $500 · medio Kelly = $250', v.riesgoMedioKellyUSD);
  const sinColchon = T.ventaja({ winRate: 50, payoffR: 2, riskUSD: 200 });
  ok(sinColchon.riesgoKellyUSD === null && sinColchon.riesgoMedioKellyUSD === null,
    'sin colchón no hay conversión: null honesto');
  const sinVentaja = T.ventaja({ winRate: 30, payoffR: 1, cushionUSD: 2000 });
  ok(sinVentaja.riesgoKellyUSD === null, 'con ventaja negativa no se sugiere ni un dólar');
}

console.log('\n═══ M4–M8 (módulo) · derivadas y drawdown de trazabilidad ═══');
{
  const mixed = [
    {id:'a',date:'2026-01-05',pnlEff:100,rReal:1},
    {id:'b',date:'2026-01-06',pnlEff:null,rReal:-2},
  ];
  const c = Z.composicion(mixed,{}), d = Z.derivadas(c);
  ok(near(d.winRate.valor,.5) && near(d.totalR.valor,-1) && near(d.expectancy.valor,50),
    'métricas derivadas incluyen el resultado R-only igual que el resumen sin inventar P&L', JSON.stringify({winRate:d.winRate.valor,totalR:d.totalR.valor,expectancy:d.expectancy.valor}));
  ok(c.n===1 && c.sinPnl===1 && c.total===100, 'la composición monetaria sigue separando importe desconocido');
}

{
  const trades = [
    { id: 'a', date: '2026-01-05', time: '10:00', instrument: 'MNQ', direction: 'largo', cuenta: 'A', pnlEff: 300, rReal: 2 },
    { id: 'b', date: '2026-01-06', time: '10:00', instrument: 'MNQ', direction: 'largo', cuenta: 'A', pnlEff: 100, rReal: 0.5 },
    { id: 'c', date: '2026-01-07', time: '10:00', instrument: 'MNQ', direction: 'corto', cuenta: 'A', pnlEff: -50, rReal: null },
    { id: 'd', date: '2026-01-08', time: '10:00', instrument: 'MNQ', direction: 'largo', cuenta: 'A', pnlEff: -200, rReal: -2.5 },
  ];
  const comp = Z.composicion(trades, {});
  const d = Z.derivadas(comp);
  ok(near(d.winRate.valor, 0.5) && d.winRate.insumos.ganadoras === 2 && d.winRate.insumos.cerradas === 4,
    'win rate = 2 ganadoras ÷ 4 cerradas (la misma definición de futStats)');
  /* La tile define concentración como mejor día ÷ PnL NETO (bestShare):
   * 300 ÷ 150 = 2. La hoja debe verificar esa cifra, no otra. */
  ok(near(d.concentracion.valor, 2) && d.concentracion.insumos.mejorDia === '2026-01-05'
    && near(d.concentracion.insumos.pnlNeto, 150),
    'concentración = mejor día $300 ÷ PnL neto $150 = 2 (definición de la tile)', d.concentracion.valor);
  ok(near(d.totalR.valor, 0) && d.totalR.insumos.conR === 3 && d.totalR.insumos.sinR === 1,
    'R acumulada = 2 + 0.5 − 2.5 = 0 · la sin R se cuenta aparte, no se inventa');
  ok(d.diasExtremos.mejor.fecha === '2026-01-05' && d.diasExtremos.mejor.monto === 300
    && d.diasExtremos.peor.fecha === '2026-01-08' && d.diasExtremos.peor.monto === -200,
    'mejor/peor día salen de porFecha, al centavo');
  const dd = Z.drawdown(comp);
  /* Curva acumulada: 300 → 400 → 350 → 150. Pico 400 (06 ene), valle 150
   * (08 ene): caída 250. */
  ok(near(dd.valor, -250) && dd.fechaPico === '2026-01-06' && dd.fechaValle === '2026-01-08',
    'máx. drawdown = −$250 del pico del 6 ene al valle del 8 ene', dd.valor);
  const sinCaida = Z.drawdown(Z.composicion([trades[0], trades[1]], {}));
  ok(sinCaida.valor === 0, 'curva que nunca cae: drawdown 0, no negativo inventado');
  ok(Z.drawdown(Z.composicion([], {})) === null, 'sin operaciones no hay drawdown que abrir');
  const sinGanancia = Z.derivadas(Z.composicion([trades[2]], {}));
  ok(sinGanancia.concentracion.valor === null && /no está definida/.test(sinGanancia.concentracion.nota),
    'sin días en positivo la concentración dice que no está definida');
}

console.log('\n═══ M1/M2/M3/M10 (UI) · cableado en el panel Herramientas ═══');
ok(/id="it_dd"/.test(html) && /for="it_dd"/.test(html), 'campo de caída con su label en el formulario');
ok(/caidaPct: n\("it_dd"\)/.test(app), 'la caída entra en los insumos del panel');
ok(/T\.recuperacion\(x\)/.test(app) && /"Recuperación tras la caída"/.test(app), 'tarjeta de recuperación pintada desde el módulo');
ok(/T\.ritmo\(x\)/.test(app) && /"Ritmo al objetivo"/.test(app), 'tarjeta de ritmo pintada desde el módulo');
ok(/"Medio Kelly en \$"/.test(app) && /riesgoMedioKellyUSD/.test(app), 'tarjeta Medio Kelly en $ sobre el colchón');
ok(/filasGanadoras/.test(app) && /Racha ganadora/.test(app), 'segunda tabla: racha ganadora junto a la perdedora');
ok((app.match(/data-traza/g) || []).length >= 23, 'sin regresión: los botones de traza previos siguen (base medida: 23)');

console.log('\n═══ M4/M5 (UI) · tiles Win rate y Concentración trazables ═══');
ok(/data-traza="winrate"/.test(app) && /tipo === "winrate" && d\.winRate\) trazaAbrir\("Win rate/.test(app),
  'la tile Win rate abre su derivada (ganadoras ÷ cerradas)');
ok(/data-traza="concentracion"/.test(app) && /tipo === "concentracion"\) trazaAbrir\("Concentración/.test(app),
  'la tile Concentración abre su derivada con la definición de la tile');

console.log('\n═══ M6/M7/M8 (UI) · R acumulada, máx. drawdown y mejor/peor día ═══');
ok(/data-traza="r"/.test(app) && /tipo === "r"\) trazaAbrir\("R acumulada/.test(app),
  'la tile R acumulada abre la suma de R con sus sin-R contados');
ok(/data-traza="maxdd"/.test(app) && /CabinaTraza\.drawdown\(comp\)/.test(app) && /fechaPico/.test(app),
  'la tile Máx. drawdown abre la hoja con pico y valle fechados');
ok(/data-traza="dias"/.test(app) && /diasExtremos/.test(app),
  'la tile Mejor/peor día abre la composición por fecha');

console.log('\n═══ M9 · hoja de traza: foco atrapado y restaurado (aria-modal de verdad) ═══');
ok(/aria-modal", "true"/.test(app) && /function trazaCerrar\(\)/.test(app),
  'la hoja modal tiene cierre único que restaura el foco');
ok(/el\.addEventListener\("keydown", ev => \{ if \(ev\.key === "Tab"\) trapDialogFocus\(ev, el\); \}\)/.test(app),
  'Tab queda atrapado con el mismo helper del editor y el lightbox');
ok(/trazaReturnFocus = document\.activeElement/.test(app) && /returnDialogFocus\(back, null\)/.test(app),
  'al abrir se guarda la cifra invocante y al cerrar el foco vuelve a ella');
ok((app.match(/^\s+trazaMostrar\(el\);$/gm) || []).length === 2, 'las dos hojas (cifra y balance) abren por el mismo camino');

console.log('\n═══ M9 · pruebas de interacción reales, desktop y móvil ═══');
const server = sirvePublicado();
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch();
const base = `http://127.0.0.1:${server.address().port}/`;
try {
  for (const width of [320,390,430,1440]) {
    const ctx = await browser.newContext({viewport:{width,height:900}, reducedMotion:'reduce'});
    await ctx.addInitScript(() => { localStorage.setItem('cabina:bienvenida:v1','1'); });
    const page = await ctx.newPage(), errors=[];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base,{waitUntil:'load'});
    await page.waitForFunction(()=>typeof window.FUT!=='undefined');
    await page.evaluate(()=>document.querySelector('#tabnav .tabbtn[data-tab="ajustes"]').click());
    await page.locator('#settingsTabPrefs').click();
    await page.locator('#demoToggle').click();
    await page.locator('#settingsDemoEnter').click();
    await page.waitForFunction(()=>document.body.classList.contains('demo'));
    const mixedFixture = await page.evaluate(()=>{
      const sample=FUT.trades()[0], id='qa-r-only-unknown';
      FUT.createTrade({id,type:'futuros',date:sample.date,time:'11:55',instrument:'QAUNKNOWN',direction:'long',qty:1,entry:100,stop:99,exit:98,accountId:sample.accountId});
      const item=FUT.trades().find(t=>t.id===id);
      return {pnl:item?.pnlEff,r:item?.rReal};
    });
    ok(mixedFixture.pnl===null && mixedFixture.r===-2,`${width}px · cierre de prueba con R y sin dólares`,JSON.stringify(mixedFixture));

    await page.evaluate(()=>document.querySelector('#tabnav .tabbtn[data-tab="futuros"]').click());
    await page.locator('#ftSeg [data-v="resumen"]').click();

    ok((await page.locator('#ftSampleNote').innerText()).includes('cifras en $ provisionales'),`${width}px · resumen advierte P&L provisional`);
    const btn=page.locator('#ftTiles [data-traza="winrate"]');
    if (!await btn.isVisible()) {
      await page.evaluate(()=>{ const el=document.querySelector('#ftTiles [data-traza="winrate"]'); const d=el?.closest('details'); if(d)d.open=true; });
    }
    await btn.waitFor({state:'visible'});
    const tile=(await btn.innerText()).trim();
    await btn.click();
    const sheet=page.locator('#trazaSheet');
    await sheet.waitFor();
    const derived=(await sheet.locator('[data-traza-resultado]').innerText()).trim();
    ok(derived.startsWith(tile),`${width}px · la hoja muestra el mismo porcentaje de la tile`,JSON.stringify({tile,derived}));
    ok(await sheet.locator('h4').filter({hasText:'Cierres sólo en R'}).count()===1 &&
       await sheet.locator('[data-traza-trade="qa-r-only-unknown"]').count()===1,
       `${width}px · cierre R-only visible sin inventar monto y con enlace`);

    ok(await sheet.getAttribute('aria-modal')==='true',`${width}px · semántica modal`);
    for(let i=0;i<4;i++) {
      await page.keyboard.press('Shift+Tab');
      ok(await sheet.evaluate(el=>el.contains(document.activeElement)),`${width}px · foco dentro del diálogo ${i+1}`);
    }
    await page.keyboard.press('Escape');
    await sheet.waitFor({state:'hidden'});
    ok(await btn.evaluate(el=>el===document.activeElement),`${width}px · Escape devuelve el foco a la cifra`);
    ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${width}px · sin desborde`);
    if(width===390){
      await page.evaluate(()=>document.querySelector('#tabnav .tabbtn[data-tab="calc"]').click());
      await page.locator('#calcSeg [data-v="tools"]').click();
      await page.evaluate(()=>{
        for(const [id,value] of [["it_wr","50.00000000000001"],["it_payoff","1"],["it_risk","1"],["it_target","100000"]])document.getElementById(id).value=value;
        document.getElementById("it_target").dispatchEvent(new Event("input",{bubbles:true}));
      });
      const pace=page.locator('#itOut .qec').filter({hasText:'Ritmo al objetivo'});
      ok((await pace.innerText()).includes("Fuera de precisión")&&!/Infinity|∞|4503599627370496/.test(await pace.innerText()),'390px · ritmo fuera de rango no dibuja una cifra falsa');
    }
    ok(!errors.length,`${width}px · sin errores de página`,errors.join(' | '));
    await ctx.close();
  }
} finally {await browser.close();await new Promise(r=>server.close(r));}
console.log(fallos.length ? `\n❌ ${fallos.length} fallos: ${fallos.join(' | ')}` : '\n✅ mejoras-10');
process.exit(fallos.length ? 1 : 0);
