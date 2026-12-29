/* La tabla del journal partía los nombres a media palabra y la fila medía
   casi 100px. La curva de analítica repetía la misma etiqueta de eje cuando
   el recorrido era de unos cientos de dólares sobre un saldo de cinco cifras.
   Esto mide esas dos lecturas, el tono de la curva y que el aviso de demo
   no se coma el primer pantallazo del teléfono. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
import { nubeDoble } from './nube-doble.mjs';
import { mkdirSync } from 'node:fs';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

const server = sirvePublicado();
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();

async function demo(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => {
    localStorage.setItem('cabina-appearance:v1', JSON.stringify({ mode: 'light', accent: 'default' }));
    localStorage.setItem('cabina:bienvenida:v1', '1');
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.FUT !== 'undefined');
  await page.evaluate(() => document.querySelector('#tabnav .tabbtn[data-tab="ajustes"]').click());
  await page.locator('#settingsTabPrefs').click();
  await page.locator('#demoToggle').click();
  await page.locator('#settingsDemoEnter').click();
  await page.waitForFunction(() => document.body.classList.contains('demo'));
  return { ctx, page, errors };
}

try {
  // A real mock conflict reveals the extra resolver button in the toolbar;
  // the newly integrated risk button must never cover the account action.
  {
    const ctx=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:"reduce"});
    await ctx.route("**/*",r=>r.request().url().startsWith(base)?r.fallback():r.abort());
    await ctx.addInitScript(()=>Object.defineProperty(document,"visibilityState",{configurable:true,get:()=>"hidden"}));
    const d=nubeDoble(),uid=await d.conSesion(ctx,"otro@ejemplo.com");
    const op={id:"t_header",type:"futuros",instrument:"MNQ",direction:"long",entry:20000,stop:19990,exit:20010,qty:1,date:"2026-09-01",time:"10:00",notes:"Inicial QA"};
    d.siembra(uid,"trades/t_header",op);
    const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
    await page.goto(base,{waitUntil:"load"});
    await page.waitForFunction(()=>window.FUT?.trades().some(t=>t.id==="t_header"&&t.notes==="Inicial QA"));
    d.escribeOtro(uid,"trades/t_header",{...op,notes:"Cambio remoto QA"});
    await page.evaluate(()=>FUT.updateTrade("t_header",{notes:"Cambio local QA"}));
    await page.waitForFunction(()=>document.getElementById("saveState").textContent==="CONFLICTO · 1");
    await page.keyboard.press("Escape");
    const cuenta=page.locator("#cuentaBtn");
    const testHit=await cuenta.evaluate(el=>{
      const r=el.getBoundingClientRect(),target=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2),fab=document.getElementById("cdinFab"),fr=fab.getBoundingClientRect();
      return {hit:target?.closest("button")?.id,rect:[r.x,r.y,r.width,r.height],risk:[fr.x,fr.y,fr.width,fr.height],riskClient:fab.clientWidth,riskScroll:fab.scrollWidth,overflow:document.documentElement.scrollWidth-innerWidth};
    });
    mkdirSync("qa-screenshots",{recursive:true});
    await page.screenshot({path:"qa-screenshots/header-conflict-account-1280.png"});
    ok(testHit.hit==="cuentaBtn"&&testHit.riskScroll<=testHit.riskClient+1&&testHit.overflow<=1,"1280px · conflicto activo, Dinámicas no invade el acceso a cuenta",JSON.stringify(testHit));
    if(testHit.hit==="cuentaBtn"){
      await cuenta.click();ok(await page.locator("#auSalir").isVisible()&&await page.locator("#cdinPanel").isHidden(),"1280px · el clic abre cuenta, nunca Dinámicas");
    }
    ok(errors.length===0,"1280px · sin errores al preparar conflicto sintético",errors.join(" | "));
    await ctx.close();
  }

  const desk = await demo(1440, 900);
  await desk.page.evaluate(() => document.querySelector('#tabnav .tabbtn[data-tab="futuros"]').click());
  await desk.page.locator('#ftSeg [data-v="diario"]').click();
  await desk.page.locator('#jrTable tbody tr[data-id]').first().waitFor();
  const accesoRiesgo = desk.page.locator('#tbSecondary #cdinFab');
  ok(await accesoRiesgo.count() === 1 && await accesoRiesgo.isVisible() &&
    await accesoRiesgo.evaluate(el => getComputedStyle(el).position === 'static'),
    '1440px · Dinámicas está integrado al encabezado, no flotando sobre el journal');
  await accesoRiesgo.click();
  ok(await desk.page.locator('#cdinPanel').isVisible(), '1440px · se conserva el acceso al veredicto');
  await desk.page.locator('#cdinRiesgo').press('Escape');
  ok(await desk.page.locator('#cdinPanel').isHidden() && await accesoRiesgo.evaluate(el => el === document.activeElement),
    '1440px · Escape cierra el veredicto y devuelve el foco');
  const fila = await desk.page.locator('#jrTable tbody tr[data-id]').first().evaluate(tr => {
    const cuenta = [...tr.children].find(td => (td.textContent || '').includes('Evaluación') || (td.textContent || '').includes('Fondeada'));
    const cs = cuenta ? getComputedStyle(cuenta) : null;
    const rect = tr.getBoundingClientRect();
    return {
      alto: rect.height,
      cuenta: cuenta ? cuenta.textContent.replace(/\s+/g, ' ').trim() : '',
      wrap: cs ? cs.overflowWrap : '',
      white: cs ? cs.whiteSpace : '',
      lineasCuenta: cuenta ? cuenta.getClientRects().length : 0,
    };
  });
  ok(fila.alto > 0 && fila.alto <= 72, '1440px · la fila del journal cabe en una línea de lectura', JSON.stringify(fila));
  ok(fila.wrap === 'normal' && fila.white === 'nowrap', '1440px · la cuenta no parte palabras', JSON.stringify(fila));
  ok(!await desk.page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    '1440px · el documento no se desplaza en horizontal');
  await desk.page.locator('#ftSeg [data-v="resumen"]').click();
  await desk.page.locator('#eqChart .s1').waitFor();
  const eq = await desk.page.locator('#eqChart .s1').evaluate(el => ({
    up: el.classList.contains('up'),
    down: el.classList.contains('down'),
    stroke: getComputedStyle(el).stroke,
    positive: getComputedStyle(document.documentElement).getPropertyValue('--positive').trim(),
  }));
  ok(eq.up !== eq.down && (eq.up || eq.down), 'la curva de equity del resumen lleva el tono del resultado', JSON.stringify(eq));
  const strokeEs = await desk.page.evaluate(([up, pos]) => {
    const probe = document.createElement('span');
    probe.style.color = up ? pos : getComputedStyle(document.documentElement).getPropertyValue('--negative').trim();
    document.body.appendChild(probe);
    const rgb = getComputedStyle(probe).color;
    probe.remove();
    return rgb;
  }, [eq.up, eq.positive]);
  ok(eq.stroke === strokeEs, `la curva se pinta con el token de su signo (${eq.up ? '--positive' : '--negative'})`, eq.stroke + ' vs ' + strokeEs);

  await desk.page.evaluate(() => document.querySelector('#tabnav .tabbtn[data-tab="edge"]').click());
  await desk.page.locator('#mxChart .s1').waitFor();
  const eje = await desk.page.locator('#mxChart .grid text').evaluateAll(ns => ns.map(n => n.textContent.trim()).filter(Boolean));
  const unicos = new Set(eje);
  ok(eje.length >= 3 && unicos.size === eje.length, 'el eje de analítica no repite etiquetas', eje.join(' | '));
  ok(desk.errors.length === 0, 'cero errores de aplicación en escritorio', desk.errors.join(' | '));
  await desk.ctx.close();

  const movil = await demo(390, 844);
  const demoH = await movil.page.locator('#demoBar').evaluate(el => el.getBoundingClientRect().height);
  const texto = await movil.page.locator('#demoBar span').textContent();
  ok(demoH > 0 && demoH <= 64, '390px · el aviso de demo cabe en una fila', String(Math.round(demoH)));
  ok((texto || '').includes('no se guardan'), '390px · el aviso de demo conserva el texto completo', texto);
  ok(!await movil.page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    '390px · el documento no se desplaza en horizontal');
  await movil.page.evaluate(() => document.querySelector('#tabnav .tabbtn[data-tab="futuros"]').click());
  await movil.page.locator('#ftSeg [data-v="diario"]').click();
  await movil.page.locator('#jrTable tbody tr[data-id]').first().waitFor();
  const fabMovil = movil.page.locator('#cdinFab');
  ok(await fabMovil.isHidden(), '390px · el acceso cerrado no tapa ninguna fila del journal');
  await movil.page.locator('#tbMoreBtn').click();
  await fabMovil.click();
  ok(await movil.page.locator('#cdinPanel').isVisible(), '390px · Más acciones conserva el acceso a Dinámicas');
  await movil.page.locator('#cdinRiesgo').press('Escape');
  ok(await movil.page.locator('#cdinPanel').isHidden() &&
    await movil.page.locator('#tbMoreBtn').evaluate(el => el === document.activeElement) && await fabMovil.isHidden(),
    '390px · Escape devuelve el foco a Más sin reactivar el flotante');
  await movil.page.locator('#mobileMoreBtn').click();
  await movil.page.locator('#cdinMoreBtn').click();
  ok(await movil.page.locator('#cdinPanel').isVisible(), '390px · el acceso de Más secciones sigue funcionando');
  await movil.page.locator('#cdinRiesgo').press('Escape');
  ok(await movil.page.locator('#mobileMoreBtn').evaluate(el => el === document.activeElement),
    '390px · cerrar Dinámicas del dock devuelve el foco a Más secciones');
  /* El journal del teléfono: por día, una fila por operación, el resto al tocar.
     Los totales se comparan con las operaciones guardadas, no con otro texto
     pintado por la misma función. */
  const leer = () => movil.page.evaluate(() => {
    const num = s => Number(String(s).replace(/−/g, '-').replace(/[^0-9.-]/g, ''));
    const ve = el => !!el && el.getClientRects().length > 0;
    const filas = [...document.querySelectorAll('#jrTable tbody tr[data-id]')].map(tr => ({
      alto: tr.querySelector('.jr-fila').getBoundingClientRect().height, abierta: tr.classList.contains('jr-abierta'),
      pnl: num(tr.querySelector('.jr-res b').textContent), texto: tr.querySelector('.jr-res b').textContent,
      dia: tr.querySelector('.jr-dia') ? { txt: tr.querySelector('.jr-dia').innerText.replace(/\s+/g, ' ').trim(), ve: ve(tr.querySelector('.jr-dia')),
        total: tr.querySelector('.jr-dia .jr-sum b') ? num(tr.querySelector('.jr-dia .jr-sum b').textContent) : null } : null,
    }));
    return { filas, tabla: document.querySelector('#jrTable').getBoundingClientRect().height,
      total: num(document.querySelector('.jr-total .jr-sum b').textContent),
      desborda: document.documentElement.scrollWidth > innerWidth + 1 };
  });
  const j = await leer();
  ok(j.filas.length > 20 && j.tabla / j.filas.length < 110, '390px · cada operación ocupa una fila, no una pantalla', `${j.filas.length} en ${Math.round(j.tabla)}px`);
  ok(j.filas.every(f => f.alto >= 44), '390px · toda la fila se puede tocar (44px o más)');
  ok(j.filas.every(f => !(f.pnl > 0) || f.texto.startsWith('+')), '390px · una ganancia lleva el signo escrito');
  const grupos = []; j.filas.forEach(f => { if (f.dia) grupos.push({ ...f.dia, ops: [] }); grupos.at(-1).ops.push(f.pnl); });
  const suma = a => a.reduce((x, y) => x + y, 0);
  const varios = grupos.filter(g => g.ops.length > 1);
  ok(j.filas[0].dia && varios.length > 0 && varios.every(g => g.txt.includes(`${g.ops.length} trades`) && Math.abs(g.total - suma(g.ops)) < 0.02 * g.ops.length),
    '390px · el día con varias operaciones dice cuántas y su total cuadra con sus filas', JSON.stringify(varios));
  ok(grupos.filter(g => g.ops.length === 1).every(g => g.total === null), '390px · un día de una operación no repite su resultado');
  ok(Math.abs(j.total - suma(j.filas.map(f => f.pnl))) < 0.01 * j.filas.length, '390px · el total de arriba cuadra con las filas', String(j.total));
  ok(!/[-−]0\.00/.test(await movil.page.locator('#jrTable').innerText()), '390px · un cero no se escribe como pérdida');
  ok(!j.desborda, '390px · el journal no se desplaza en horizontal');

  const una = movil.page.locator('#jrTable tbody tr[data-id]').first();
  const detalle = () => una.evaluate(tr => [...tr.children].filter(td => td.dataset.label && td.getClientRects().length && td !== tr.firstElementChild).map(td => td.dataset.label));
  ok((await detalle()).length === 0 && await una.locator('.jr-fila').getAttribute('aria-expanded') === 'false', '390px · la fila nace cerrada');
  await una.locator('.jr-fila').focus(); await movil.page.keyboard.press('Enter');
  const abierto = await detalle();
  ok(['Entrada', 'Stop', 'Salida', 'Cuenta', 'Prot.'].every(x => abierto.includes(x)) && !abierto.includes('P&L'),
    '390px · al abrirla, con teclado, sale lo que la fila no decía', abierto.join(' | '));
  ok(await una.locator('.jr-fila').getAttribute('aria-expanded') === 'true', '390px · la fila abierta se anuncia como abierta');
  ok(await una.locator('td.act button').evaluateAll(bs => bs.length === 3 && bs.every(b => b.getBoundingClientRect().height >= 44)), '390px · Editar, Diario y Estudio se ven y se tocan');
  await una.locator('[data-act="edit"]').click();
  ok(await movil.page.locator('#edCancel').isVisible(), '390px · Editar abre la operación');
  await movil.page.locator('#edCancel').click();

  await movil.page.evaluate(() => document.querySelector('#jrTable thead [data-sort="pnlEff"]').click());
  const p = await leer();
  ok(p.filas.every(f => !f.dia) && p.filas.every((f, i) => !i || p.filas[i - 1].pnl >= f.pnl), '390px · ordenado por P&L no hay grupos de día partidos');
  ok(p.filas.filter(f => f.abierta).length === 1, '390px · reordenar no cierra la que estabas leyendo');
  await movil.page.locator('#selbtn-jrTable').click();
  await una.evaluate(tr => tr.scrollIntoView({ block: 'center' }));
  await una.click({ position: { x: 60, y: 20 } });
  ok(await una.evaluate(tr => tr.classList.contains('sel') && getComputedStyle(tr.querySelector('.jr-fila')).opacity === '1'
    && getComputedStyle(tr).backgroundColor !== getComputedStyle(tr.nextElementSibling).backgroundColor),
    '390px · seleccionando, la fila se marca y se sigue leyendo');
  await movil.page.locator('#selbtn-jrTable').click();
  ok(movil.errors.length === 0, 'cero errores de aplicación en el teléfono', movil.errors.join(' | '));
  await movil.ctx.close();
} finally {
  await browser.close();
  await new Promise(r => server.close(r));
}
if (fallos.length) { console.error('fallos: ' + fallos.length); process.exitCode = 1; }
