/* Cabina 2.0: remove redundant visible copy without losing route, data or guidance. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
const fail = [], errors = [];
const check = (ok, name, extra='') => {
  console.log('  ' + (ok ? '✅' : '❌') + ' ' + name + (extra ? ' · '+extra : ''));
  if (!ok) fail.push(name);
};
const tabs=['cabina','futuros','cuentas','edge','invest','historial','playbook','ideas','estudio','calc','ajustes','calendario','diario','estadisticas','correlaciones','insights'];
const server=sirvePublicado();
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const browser=await chromium.launch();
try {
  for (const width of [1440,390]) {
    const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
    const page=await ctx.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:'+server.address().port+'/');
    await page.waitForFunction(()=>typeof window.FUT !== 'undefined',{},{timeout:20000});
    const init=await page.evaluate(()=>{
      const decks=[...document.querySelectorAll('.tab .deck')];
      const details=[...document.querySelectorAll('details.cab-why')];
      return {
        num:document.querySelectorAll('.tab h1').length, numbers:decks.filter(d=>d.querySelector('.deck-n')).length,
        stages:decks.filter(d=>d.querySelector('.deck-stage')).length,
        captions:decks.filter(d=>d.closest('.tab')?.dataset.tab!=='estudio' && d.querySelector('.deck-parts')).length,
        study:document.getElementById('studyTotal')!==null,
        guidance: ['nueva york','máximo anterior','últimas 20 operaciones','saldo previo','stops','ganancia acumulada','con el mismo p&l neto','sin precio'].every(fragment => details.some(d => d.textContent.toLowerCase().includes(fragment))),
        settingsHelp: !!document.getElementById('settingsHelpOpen') && !!document.querySelector('#appearanceAdvanced:not([open])'),
        closed:details.every(d=>!d.open),
        /* Solo bloques estáticos: #cdinStyle lo inyecta dinamicas-ui.js
           en runtime (módulo de main), no es una capa CSS estática. */
        styleCount:[...document.querySelectorAll('style')].filter(s => s.id !== 'cdinStyle').length
      };
    });
    check(init.num===16&&init.numbers===0&&init.stages===0&&init.captions===0&&init.study,
      width+'px · sixteen clean page headings and real Study counters',JSON.stringify(init));
    check(init.guidance&&init.settingsHelp&&init.closed&&init.styleCount===1,
      width+'px · original calculation guidance and Settings help remain available, no extra CSS layer');
    if(width===1440){
      for(const tab of tabs){
        await page.evaluate(tab => document.querySelector('#tabnav > .tabbtn[data-tab="' + tab + '"]').click(), tab);
        const value=await page.evaluate(tab=>{
          const area=document.querySelector('.tab[data-tab="'+tab+'"]');
          const head=area?.querySelector('h1');
          return {active:area?.classList.contains('active'),
            title:head?.textContent.trim(),visible:head?getComputedStyle(head).display!=='none':false};
        },tab);
        check(!!value.active&&!!value.title&&value.visible,width+'px · '+tab+' heading retained');
      }
    } else {
      await page.locator('#tabnav .tabbtn[data-tab="cabina"]').click();
      const info=await page.evaluate(()=>({
        overflow:document.documentElement.scrollWidth>innerWidth+1,
        deck:document.querySelector('.tab[data-tab="cabina"] .deck').getBoundingClientRect().width,
        viewport:innerWidth
      }));
      check(!info.overflow&&info.deck<=info.viewport,width+'px · compact header without horizontal overflow');
      /* Analítica vive en el dock primario Bitácora, no en Más. */
      await page.locator('#tabnav .tabbtn[data-tab="edge"]').click();
    }
    // First-use education is opt-in; the user can hide it permanently afterward.
    if (width===1440) await page.locator('#tabnav .tabbtn[data-tab="edge"]').click();
    check(await page.evaluate(() => document.body.dataset.help === 'off'),
      width+'px · helpful descriptions start hidden');
    await page.locator('#mxLearnToggle').click();
    check(await page.evaluate(() => document.body.dataset.help === 'on'),
      width+'px · one-click education is available');
    await page.locator('#tabnav .tabbtn[data-tab="futuros"]').click();
    await page.locator('#ftSeg [data-v="resumen"]').click();
    const why=page.locator('.tab[data-tab="futuros"] details.cab-why').first();
    const ancestors=why.locator('xpath=ancestor::details');
    for(let i=0;i<await ancestors.count();i++){const detail=ancestors.nth(i);if(!(await detail.evaluate(el=>el.open)))await detail.locator(':scope > summary').click();}
    check(await why.count()===1&&await why.getAttribute('open')===null,
      width+'px · help text collapsed by default');
    await why.locator('summary').click();
    check(await why.evaluate(el=>el.open&&!!el.querySelector('p')&&el.querySelector('p').textContent.length>20),
      width+'px · original teaching content readable on demand');
    await page.locator('#viewPrefsOpen').click();
    const checked = await page.locator('#viewPrefsHelp').isChecked();
    check(checked, width+'px · view preferences reflect enabled help');
    await page.locator('#viewPrefsHelp').uncheck();
    await page.locator('#viewPrefsDone').click();
    check(await page.evaluate(() => document.body.dataset.help === 'off'),
      width+'px · explanations can be turned off for future sessions');
    await ctx.close();
  }
  check(errors.length===0,'no browser JS errors',errors.join(' | '));
} finally {
  await browser.close();
  await new Promise(done=>server.close(done));
}
console.log('fallos: '+fail.length);
if(fail.length)process.exit(1);
console.log('PASS ui-sin-ruido');
