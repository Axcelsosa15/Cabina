/* VISTA · que ninguna de las NUEVE pestanas se salga de la pantalla.

   `diseno.mjs` mide una sola pestana a 1600x1200: espaciado, tipos, contraste. Esto
   mide algo mas tonto y mas facil de romper -- si la pagina desborda en horizontal --
   en las NUEVE pestanas y en siete anchos, desde 320px hasta escritorio.

   Dos cosas que NO cuentan como desborde, y por que:

     · un elemento dentro de un contenedor que ya scrollea a proposito (la barra de
       pestanas es `overflow-x: auto`): se sale de la pantalla sin que la pagina
       desborde, y contarlo daba 5 falsos en el telefono;
     · las fuentes de Google, que en este contenedor no cargan porque el proxy usa su
       propia CA. Eso es del entorno y se cuenta aparte, para no taparlo ni
       confundirlo con un error de la pagina.

   Su modo de fallo: una rejilla con una pista minima mayor que el contenedor -- ya
   paso una vez con `.accts` y `minmax(620px, 1fr)` en un telefono de 430px, que
   cortaba cifras por la derecha. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
/* SERVIA index.html PARA CUALQUIER RUTA, y eso dejo de ser inocuo el dia que la
   pagina pidio `./sw.js`: el navegador recibia HTML donde esperaba un script y
   lo rechazaba por MIME, en los seis viewports a la vez. Ahora sirve lo que
   publica Pages —leido del workflow, ver publicado.mjs— y 404 para lo demas. */
const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();
const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };
/* LAS ONCE, y la lista se escribe a mano a proposito: cada vez que se anade una
   pestana hay que venir aqui, y eso es la unica razon por la que se nota.
   `estudio` falto desde que se creo, asi que el comportamiento responsive de la
   pestana de la que sale el lenguaje visual de toda la cabina no se medía en
   ningun ancho -- y la compuerta anunciaba la fila como «ninguna de las siete
   pestanas se sale de la pantalla» cuando median seis.
   Son diez botones en #tabnav: cabina, futuros, cuentas, edge, invest,
   historial, playbook, ideas, estudio, calc.
   `cuentas` se mide VACIA como las demas -- este archivo no siembra datos --, y
   vacia tiene tres tablas que en 430px son justo lo que se desborda si alguien
   les quita el `.twrap`. `historial` tambien: su barra lleva siete controles y
   su tabla diez columnas, que es lo que se sale si pierde el suyo. */
const TABS = ['cabina', 'futuros', 'cuentas', 'edge', 'invest', 'historial', 'playbook', 'ideas', 'estudio', 'calc', 'ajustes', 'calendario', 'diario', 'estadisticas', 'correlaciones', 'insights'];
const ANCHOS = [[1440, 900, 'escritorio'], [834, 1000, 'tableta'], [430, 900, 'telefono'], [390, 844, 'iPhone 390'], [375, 812, 'iPhone 375'], [360, 780, 'telefono 360'], [320, 700, 'telefono 320']];

const mide = p => p.evaluate(() => {
  const de = document.documentElement;
  const s = document.getElementById('saveState');
  const r = s ? s.getBoundingClientRect() : null;
  const cs = s ? getComputedStyle(s) : null;
  /* cualquier elemento que se salga por la derecha */
  /* Un elemento dentro de un contenedor que YA scrollea en horizontal -- la barra
     de pestanas es `overflow-x: auto` a proposito -- se sale de la pantalla sin que
     la pagina desborde. Contarlo daba 5 falsos en el telefono: eran las pestanas,
     que se desplazan con el dedo como estan disenadas. */
  const contenido = el => {
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const o = getComputedStyle(a);
      if (/auto|scroll|hidden/.test(o.overflowX) || /auto|scroll|hidden/.test(o.overflow)) return true;
    }
    return false;
  };
  let peor = null;
  for (const el of document.querySelectorAll('body *')) {
    // offsetParent también existe para descendientes de <details> cerrado.
    // Esos rectángulos no son contenido visible ni desbordan el documento.
    if (!el.checkVisibility()) continue;
    const q = el.getBoundingClientRect();
    if (q.width === 0 || q.height === 0) continue;
    const exceso = Math.round(q.right - de.clientWidth);
    if (exceso > 2 && !contenido(el) && (!peor || exceso > peor.exceso)) {
      peor = { exceso, tag: el.tagName.toLowerCase(), cls: (el.className || '').toString().slice(0, 44), id: el.id };
    }
  }
  return {
    scrollX: de.scrollWidth - de.clientWidth,
    rotulo: (s || {}).textContent || '',
    rotVis: !!(r && (r.width || r.height)),
    rotColor: cs ? cs.color : '', rotPeso: cs ? cs.fontWeight : '',
    rotClip: r ? Math.round(r.right - de.clientWidth) : null,
    peor,
    vacios: document.querySelectorAll('.empty').length,
  };
});

for (const [w, h, nombre] of ANCHOS) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  // La geometría usa el payload publicado; una fuente externa bloqueada no
  // debe dejar cada navegación esperando al proxy durante un minuto.
  await ctx.route('**/*', route => {
    const u = route.request().url();
    return u.startsWith(BASE) || /^(data:|blob:)/.test(u) ? route.continue() : route.abort();
  });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  /* Las fuentes de Google no cargan en este contenedor (el proxy con su propia CA):
     eso es del entorno, no de la app, y se cuenta aparte para no taparlo ni
     confundirlo con un error de la pagina. */
  const red = [];
  p.on('console', m => {
    if (m.type() !== 'error') return;
    const t = m.text().slice(0, 140);
    (/Failed to load resource|ERR_CERT|net::/.test(t) ? red : errs).push('CONSOLE ' + t);
  });
  await p.goto(BASE, { waitUntil: 'load' });
  await p.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
  await p.waitForTimeout(1500);
  if (w <= 430) {
    const mobile = await p.evaluate(() => {
      const nav = document.getElementById('tabnav');
      const quick = document.getElementById('quickBtn');
      const nr = nav?.getBoundingClientRect();
      const qr = quick?.getBoundingClientRect();
      return {
        navPosition: nav ? getComputedStyle(nav).position : '',
        navAtBottom: !!nr && Math.abs(window.innerHeight - nr.bottom) <= 2,
        navVisible: !!nr && nr.width >= window.innerWidth - 2 && nr.height >= 60,
        quickPosition: quick ? getComputedStyle(quick).position : '',
        quickInHeader: !!quick && !!quick.closest('.topbar .clock'),
        quickAboveNav: !!qr && !!nr && qr.bottom <= nr.top + 2,
        quickTouchHeight: qr?.height || 0,
        quickInViewport: !!qr && qr.left >= 0 && qr.right <= window.innerWidth,
        navBackground: nav ? getComputedStyle(nav).backgroundColor : '',
        labelBackground: nav ? getComputedStyle(nav.querySelector('[data-tab="futuros"]'), '::after').backgroundColor : '',
        headerInViewport: document.querySelector('.topbar')?.getBoundingClientRect().right <= window.innerWidth,
        overlayAboveNav: Number.parseInt(getComputedStyle(document.getElementById('quickOv')).zIndex, 10) > Number.parseInt(getComputedStyle(nav).zIndex, 10),
        visibleNavItems: nav ? [...nav.querySelectorAll('.tabbtn, #mobileMoreBtn')].filter(x => getComputedStyle(x).display !== 'none').length : 0,
        moreVisible: !!document.getElementById('mobileMoreBtn') && getComputedStyle(document.getElementById('mobileMoreBtn')).display !== 'none',
        minTouchHeight: nav ? Math.min(...[...nav.querySelectorAll('.tabbtn, #mobileMoreBtn')].filter(x => getComputedStyle(x).display !== 'none').map(x => x.getBoundingClientRect().height)) : 0,
        pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        cameraCapture: document.getElementById('tradeCameraFile')?.getAttribute('capture') || '',
        cameraAccept: document.getElementById('tradeCameraFile')?.getAttribute('accept') || '',
        galleryInput: !!document.getElementById('tradeFile')
      };
    });
    ok(mobile.navPosition === 'fixed' && mobile.navAtBottom && mobile.navVisible,
       'navegación inferior fija y visible', JSON.stringify({position:mobile.navPosition,bottom:mobile.navAtBottom,visible:mobile.navVisible}));
    ok(mobile.quickPosition === 'static' && mobile.quickInHeader && mobile.quickAboveNav &&
       mobile.quickTouchHeight >= 44 && mobile.quickInViewport,
       'registro rápido integrado en cabecera sin cubrir tarjetas',
       JSON.stringify({position:mobile.quickPosition,inHeader:mobile.quickInHeader,above:mobile.quickAboveNav,height:mobile.quickTouchHeight,inViewport:mobile.quickInViewport}));
    ok(mobile.labelBackground === 'rgba(0, 0, 0, 0)' || mobile.labelBackground === 'transparent',
       'las etiquetas del dock no tienen bandas de color tras las letras',
       mobile.labelBackground);
    ok(mobile.navBackground !== 'rgba(0, 0, 0, 0)' && mobile.headerInViewport,
       'dock opaco y cabecera contenida en el viewport',
       JSON.stringify({background:mobile.navBackground,header:mobile.headerInViewport}));
    ok(mobile.overlayAboveNav, 'diálogo de registro por encima de la navegación', String(mobile.overlayAboveNav));
    ok(mobile.cameraCapture === 'environment' && mobile.cameraAccept === 'image/*' && mobile.galleryInput,
       'capturas móviles ofrecen cámara trasera y mantienen galería',
       JSON.stringify({capture:mobile.cameraCapture,accept:mobile.cameraAccept,gallery:mobile.galleryInput}));
    ok(mobile.visibleNavItems === 5 && mobile.moreVisible, 'barra inferior compacta con cuatro destinos y Más', JSON.stringify({items:mobile.visibleNavItems,more:mobile.moreVisible}));
    await p.click('#mobileMoreBtn');
    await p.waitForFunction(() => !document.getElementById('mobileMoreOv')?.hidden, null, { timeout: 5000 });
    /* EL NÚMERO SALÍA DE LA ASERCIÓN, Y CADUCÓ A LA PRIMERA PESTAÑA NUEVA.
       Decía `=== 5` y con el historial son seis: una cuenta dentro de una
       aserción se pone roja por CRECER, no por romperse, y este archivo ya
       lleva dos rótulos caducados documentados por la misma razón.
       La propiedad que de verdad importa no es «son cinco»: es que TODA
       pestaña que la barra inferior esconde se pueda alcanzar desde «Más».
       Una pestaña nueva que nadie meta en ninguna de las dos listas queda
       invisible en un teléfono, y eso es lo que se mide. El suelo de uno
       queda porque un selector roto devolvería dos conjuntos vacíos y la
       igualdad se cumpliría sin haber mirado nada. */
    const menu = await p.evaluate(() => {
      const nav = document.getElementById('tabnav');
      const ocultas = [...nav.querySelectorAll('.tabbtn')]
        .filter(b => getComputedStyle(b).display === 'none' && !b.classList.contains('tabbtn-child'))
        .map(b => b.dataset.tab).sort();
      const enMas = [...document.querySelectorAll('#mobileMoreOv [data-mobile-more-tab]')]
        .map(b => b.dataset.mobileMoreTab).sort();
      return { ocultas, enMas };
    });
    ok(menu.enMas.length > 0 && menu.ocultas.join('|') === menu.enMas.join('|'),
       'toda pestaña que la barra esconde se alcanza desde «Más»',
       `escondidas [${menu.ocultas}] · en Más [${menu.enMas}]`);
    /* EL ÚLTIMO SE PREGUNTA, NO SE RECUERDA. Decía `=== 'calc'`, y nombraba a
       `calc` sólo porque era el último del menú: al añadir Ajustes detrás, la
       trampa de foco seguía funcionando y el aserto se puso rojo por un rótulo
       caducado — y es justo lo que el comentario de arriba advierte. Lo que se
       afirma es que Shift+Tab desde el primer control lleva AL ÚLTIMO, sea cual
       sea. */
    /* Y EL ÚLTIMO DEJÓ DE SER UNA PESTAÑA. Esto preguntaba por el último
       [data-mobile-more-tab], y Dinámicas añadió al final de la rejilla su
       propio botón (#cdinMoreBtn, que abre su panel y no es pestaña): la
       trampa envolvía bien —al último control enfocable, ese botón— y el
       aserto esperaba 5 s a que el foco cayera en «ajustes». Se pregunta por
       el último control ENFOCABLE del menú, con el mismo criterio que usa la
       propia trampa en app.js, y se le identifica por id o por pestaña. */
    const ultimo = await p.evaluate(() => {
      const items = [...document.querySelectorAll('#mobileMoreOv button:not([disabled]), #mobileMoreOv [href], #mobileMoreOv input:not([disabled]), #mobileMoreOv select:not([disabled]), #mobileMoreOv textarea:not([disabled]), #mobileMoreOv [tabindex]:not([tabindex="-1"])')]
        .filter(el => el.tabIndex >= 0 && !el.hidden && el.getClientRects().length > 0);
      const u = items.pop();
      return u ? (u.id || u.dataset.mobileMoreTab || '') : '';
    });
    await p.keyboard.press('Shift+Tab');
    await p.waitForFunction(t => { const a = document.activeElement; return !!a && (a.id || a.dataset?.mobileMoreTab || '') === t; }, ultimo, { timeout: 5000 });
    ok(true, 'el foco queda dentro del menú al retroceder desde el primer control', 'último: ' + ultimo);
    await p.keyboard.press('Tab');
    await p.waitForFunction(() => document.activeElement?.id === 'mobileMoreClose', null, { timeout: 5000 });
    ok(true, 'el foco vuelve al primer control al avanzar desde el último');
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => document.getElementById('mobileMoreOv')?.hidden && document.activeElement?.id === 'mobileMoreBtn' && document.getElementById('mobileMoreBtn')?.getAttribute('aria-expanded') === 'false', null, { timeout: 5000 });
    ok(true, 'Escape cierra Más y devuelve el foco al botón');
    await p.click('#mobileMoreBtn');
    await p.waitForFunction(() => !document.getElementById('mobileMoreOv')?.hidden, null, { timeout: 5000 });
    await p.click('#mobileMoreOv [data-mobile-more-tab="estudio"]');
    await p.waitForFunction(() => document.getElementById('mobileMoreOv')?.hidden && document.querySelector('#tabnav .tabbtn[data-tab="estudio"]')?.classList.contains('active'), null, { timeout: 5000 });
    ok(await p.locator('#mobileMoreOv').evaluate(el => getComputedStyle(el).display === 'none'),
       'el menú Más deja de interceptar toques al cerrarse', 'display:none');
    ok(await p.locator('#mobileMoreBtn').evaluate(el => el.classList.contains('active')), 'Más indica cuando una sección secundaria está activa');
    ok(await p.locator('#mobileMoreOv [data-mobile-more-tab="estudio"]').getAttribute('aria-current') === 'page', 'el menú anuncia accesiblemente la sección actual');
    ok(mobile.minTouchHeight >= 44, 'objetivos táctiles de navegación ≥44px', String(mobile.minTouchHeight) + 'px');
    ok(mobile.pageOverflow <= 2, 'documento sin desborde horizontal', String(mobile.pageOverflow) + 'px');
    await p.click('#quickBtn');
    await p.waitForFunction(() => document.getElementById('quickOv')?.classList.contains('open'), null, { timeout: 5000 });
    ok(await p.locator('#qkText').evaluate(el => document.activeElement === el), 'registro rápido enfoca el campo principal');
    ok(await p.locator('#quickBtn').getAttribute('aria-expanded') === 'true', 'el botón anuncia que el diálogo está abierto');
    await p.locator('#qkClose').focus();
    await p.keyboard.press('Shift+Tab');
    ok(await p.locator('#quickOv').evaluate(el => el.contains(document.activeElement) && document.activeElement.id !== 'qkClose'), 'el foco retrocede en ciclo dentro de Registro rápido');
    await p.keyboard.press('Tab');
    ok(await p.locator('#qkClose').evaluate(el => document.activeElement === el), 'el foco avanza en ciclo dentro de Registro rápido');
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => !document.getElementById('quickOv')?.classList.contains('open'), null, { timeout: 5000 });
    ok(await p.locator('#quickBtn').evaluate(el => document.activeElement === el && el.getAttribute('aria-expanded') === 'false'), 'Escape cierra Registro rápido y devuelve el foco');
    await p.click('#quickBtn');
    await p.waitForFunction(() => document.getElementById('quickOv')?.classList.contains('open'), null, { timeout: 5000 });
    await p.fill('#qkText', 'MNQ +12');
    await p.waitForFunction(() => !document.getElementById('qkSave')?.disabled, null, { timeout: 5000 });
    const quickPreview = await p.locator('#qkPrev').innerText();
    ok(/MNQ/.test(quickPreview) && /12/.test(quickPreview), 'registro rápido funciona en móvil', quickPreview.replace(/\\s+/g, ' ').slice(0, 80));
    await p.click('#qkClose');
    await p.waitForFunction(() => !document.getElementById('quickOv')?.classList.contains('open'), null, { timeout: 5000 });
    await p.click('#quickBtn');
    await p.waitForFunction(() => document.getElementById('quickOv')?.classList.contains('open'), null, { timeout: 5000 });
    await p.click('#qkModoNota');
    await p.click('#qkClose');
    await p.waitForFunction(() => !document.getElementById('quickOv')?.classList.contains('open'), null, { timeout: 5000 });
    await p.click('#quickBtn');
    await p.waitForFunction(() => document.getElementById('quickOv')?.classList.contains('open'), null, { timeout: 5000 });
    ok(await p.locator('#qkNota').evaluate(el => document.activeElement === el), 'el modo Nota enfoca su campo al reabrir');
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => !document.getElementById('quickOv')?.classList.contains('open'), null, { timeout: 5000 });
  }
  console.log(`\n  ── ${nombre} ${w}×${h} ──────────────────────────────`);
  /* QUÉ PESTAÑAS HAY QUE ABRIR DESDE «MÁS», PREGUNTADO A LA PÁGINA.
     Esto era una lista escrita a mano —la cuarta cuenta de pestañas de este
     archivo— y caducó con el historial: escondido de la barra y fuera de la
     lista, el bucle intentaba pulsar un botón invisible y la suite moría por
     TIMEOUT. No con una fila roja: con una excepción, que es peor, porque se
     lleva por delante el resto del informe y la compuerta sólo dice «vista»
     sin decir qué.
     La página ya sabe cuáles esconde; preguntárselo no puede caducar. */
  const porMas = w <= 430
    ? await p.evaluate(() => [...document.querySelectorAll('#tabnav .tabbtn')]
        .filter(b => getComputedStyle(b).display === 'none' && !b.classList.contains('tabbtn-child')).map(b => b.dataset.tab))
    : [];
  for (const t of TABS) {
    if (porMas.includes(t)) {
      await p.click('#mobileMoreBtn');
      await p.click('#mobileMoreOv [data-mobile-more-tab="' + t + '"]');
      await p.waitForFunction(() => document.getElementById('mobileMoreOv')?.hidden, null, { timeout: 5000 });
    } else if (await p.locator('#tabnav > .tabbtn[data-tab="' + t + '"]').isVisible()) {
      await p.click('#tabnav > .tabbtn[data-tab="' + t + '"]');
    } else {
      await p.evaluate(tab => document.querySelector('#tabnav > .tabbtn[data-tab="' + tab + '"]').click(), t);
    }
    await p.waitForTimeout(320);
    if (t === 'historial') {
      await p.locator('.ui-filter-details > summary').click();
    }
    if (t === 'playbook') {
      await p.locator('#pbMoreActions > summary').click();
      const fits = await p.locator('#pbMoreActions button').evaluateAll(nodes => nodes.every(el => {
        const r = el.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1;
      }));
      ok(fits, t + ' acciones secundarias abiertas caben en pantalla');
    }
    const m = await mide(p);
    ok(m.scrollX <= 2 && !m.peor, `${t.padEnd(9)} sin desborde horizontal`,
       m.peor ? `${m.peor.tag}${m.peor.id ? '#' + m.peor.id : ''}.${m.peor.cls} se sale ${m.peor.exceso}px` : `scrollX ${m.scrollX}`);
  }
  /* ESTUDIO CON CONTENIDO, no sólo vacía. El resto de este archivo mide las diez
     pestañas sin sembrar, así que la rejilla de ESTUDIO se medía siempre con su
     estado vacío -- y el estado vacío es justo el que NO puede desbordar, porque
     `.study-empty` ocupa la fila entera. El riesgo vive en `.study-card`.

     Se crea el documento por el EDITOR DE VERDAD (#studyNew → #studyTitle →
     submit de #studyForm), no inyectando DOM: así se mide la tarjeta que pinta la
     app con lo que una persona puede escribir, y no una maqueta nuestra.

     El título es una sola palabra de 66 caracteres -- una URL pegada, un término
     concatenado. Sin `overflow-wrap` en el h3 eso ensancha la celda de la rejilla
     por encima de la ventana y desplaza la PÁGINA ENTERA en horizontal.

     SABOTAJE CORRIDO (15/10/2026), poniendo el h3 en `overflow-wrap:normal` y
     dejando el resto igual. Lo que midió esta misma fila, ancho por ancho:

       escritorio 1440px   scrollX 0     ← la columna mide 554px: ese título cabe
       tableta     834px   scrollX 0     ← columna de 384px: aún cabe
       telefono    430px   scrollX 166   ← ROJA

     Con el remedio puesto, 0 en los tres. Así que es el teléfono el que lo
     atrapa, y por eso el ancho de 430px de este archivo no es decorativo: a
     1440px y a 834px este defecto es invisible. Un título más largo rompería
     también los anchos grandes; no se persigue el peor caso posible, se fija el
     que una persona puede escribir y que hoy desborda. */
  /* Estudio ya no va en el dock Bitácora: en móvil está en Más. El click al
     tabbtn oculto cuelga Playwright (visible/enabled/stable) y tumbaba CI. */
  if (porMas.includes('estudio')) {
    await p.click('#mobileMoreBtn');
    await p.click('#mobileMoreOv [data-mobile-more-tab="estudio"]');
    await p.waitForFunction(() => document.getElementById('mobileMoreOv')?.hidden, null, { timeout: 5000 });
  } else {
    await p.click('[data-tab="estudio"]');
  }
  await p.click('#studyNew');
  await p.fill('#studyTitle', 'ElPrecioDeUnContratoDeMicroNasdaqEnLaRejillaDeTicksDeCuartoDePunto');
  await p.fill('#studyQuestion', 'Una palabra larga en el titulo no puede desplazar la pagina.');
  await p.evaluate(() => document.getElementById('studyForm').requestSubmit());
  /* Al dato, no al reloj: la tarjeta existe o la aserción no tiene qué medir. */
  await p.waitForFunction(() => document.querySelectorAll('#studyGrid .study-card').length > 0,
                          null, { timeout: 20000 });
  const me = await mide(p);
  ok(me.scrollX <= 2 && !me.peor, `estudio    con una tarjeta de titulo largo, sin desborde`,
     me.peor ? `${me.peor.tag}.${me.peor.cls} se sale ${me.peor.exceso}px` : `scrollX ${me.scrollX}`);

  ok(errs.length === 0, `ningun error de pagina en ${nombre}`, errs.slice(0, 2).join(' | ') || 'ninguno');
  console.log(`     · del entorno, no de la app: ${red.length} recurso(s) bloqueado(s) por el proxy${red.length ? ' (fuentes de Google)' : ''}`);
  await ctx.close();
}
await b.close(); srv.close();
console.log(fallos.length ? `\n  ${fallos.length} fallos` : '\n  todo en verde');
process.exit(fallos.length ? 1 : 0);
