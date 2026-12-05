/* RECORDATORIO DE COPIA · aviso suave cuando hay datos y no hay sello fresco.

   No es un muro: se silencia el día, desaparece tras exportar, y no aparece
   en demo ni en una cabina vacía. El sello sigue siendo sólo
   cabina:last-backup:v1:{uid|local} — aquí no se inventa otro reloj. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
import { CONFIG_PRUEBA, arrancada, quieto, siembra } from './espera.mjs';

const fallos = [], errores = [];
const ok = (c, t, d) => {
  console.log(`  ${c ? '✅' : '❌'} ${t}${d == null ? '' : ' · ' + d}`);
  if (!c) fallos.push(t);
};
const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const origen = `http://127.0.0.1:${srv.address().port}`;
const nav = await chromium.launch();
const STAMP = 'cabina:last-backup:v1:local';
const DISMISS = 'cabina:backup-remind-dismiss:v1:local';

const nuevo = async () => {
  const ctx = await nav.newContext({ viewport: { width: 1320, height: 900 } });
  await ctx.route('**/*', r =>
    r.request().url().startsWith(origen + '/') || /^(data:|blob:)/.test(r.request().url())
      ? r.continue() : r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', e => errores.push(e.message));
  return { ctx, p };
};

const conDatos = async (p) => {
  const settings = structuredClone(CONFIG_PRUEBA);
  await siembra(p, origen + '/', {
    settings,
    trades: {
      t1: {
        id: 't1', type: 'futuros', symbol: 'MNQ', side: 'long', qty: 1,
        entry: 21000, exit: 21010, pnl: 20, date: '2026-01-02',
      },
    },
    days: {},
  });
  await arrancada(p, null);
};

try {
  console.log('\n═══ cabina vacía: sin aviso ═══');
  {
    const { ctx, p } = await nuevo();
    await p.goto(origen + '/');
    await arrancada(p, null);
    ok(await p.locator('#bkRemindBar').isHidden(), 'sin datos no se muestra el recordatorio');
    await ctx.close();
  }

  console.log('\n═══ sólo sesiones guardadas: aviso ═══');
  {
    const { ctx, p } = await nuevo();
    await siembra(p, origen + '/', {
      settings: { accounts: [], meta: {}, rules: [], checks: [] },
      trades: {},
      days: {
        '2026-01-02': {
          date: '2026-01-02', closed: true, result: 40,
          note: 'sesión sin operaciones ni cuentas',
        },
      },
    });
    await arrancada(p, null);
    ok(await p.locator('#bkRemindBar').isVisible(),
      'con días en state.dias y sin colecciones, el aviso aparece');
    await ctx.close();
  }

  console.log('\n═══ con datos y sin sello: aviso ═══');
  {
    const { ctx, p } = await nuevo();
    await conDatos(p);
    ok(await p.locator('#bkRemindBar').isVisible(), 'con datos y sin respaldo aparece el aviso');
    ok((await p.locator('#bkRemindText').textContent()).includes('navegador'),
      'el texto local avisa de perder datos del navegador');
    await p.locator('#tabnav [data-tab="futuros"]').click();
    await quieto(p, 60, 1200);
    ok(await p.locator('#bkRemindBar').isHidden(), 'en Operaciones el aviso no empuja la tabla');
    await p.locator('#tabnav [data-tab="cabina"]').click();
    await quieto(p, 60, 1200);
    ok(await p.locator('#bkRemindBar').isVisible(), 'vuelve a Inicio y el aviso reaparece');
    await p.locator('#bkRemindExport').click();
    ok(await p.locator('#settingsExport').isVisible(), 'Exportar copia abre el diálogo de respaldo');
    await p.keyboard.press('Escape');
    await ctx.close();
  }

  console.log('\n═══ silenciar por hoy ═══');
  {
    const { ctx, p } = await nuevo();
    await conDatos(p);
    await p.locator('#bkRemindDismiss').click();
    await quieto(p, 60, 1200);
    ok(await p.locator('#bkRemindBar').isHidden(), 'Ahora no oculta el aviso');
    const hoy = await p.evaluate(k => localStorage.getItem(k), DISMISS);
    ok(!!hoy && /^\d{4}-\d{2}-\d{2}$/.test(hoy), 'guarda la fecha civil del silencio', hoy);
    await p.reload();
    await arrancada(p, null);
    ok(await p.locator('#bkRemindBar').isHidden(), 'el silencio sobrevive a recargar el mismo día');
    await ctx.close();
  }

  console.log('\n═══ sello fresco: sin aviso ═══');
  {
    const { ctx, p } = await nuevo();
    await conDatos(p);
    await p.evaluate(([s, d]) => {
      localStorage.setItem(s, new Date().toISOString());
      localStorage.removeItem(d);
    }, [STAMP, DISMISS]);
    await p.reload();
    await arrancada(p, null);
    ok(await p.locator('#bkRemindBar').isHidden(), 'un sello reciente no muestra el aviso');
    await ctx.close();
  }

  console.log('\n═══ sello viejo: aviso otra vez ═══');
  {
    const { ctx, p } = await nuevo();
    await conDatos(p);
    const viejo = new Date(Date.now() - 8 * 86400000).toISOString();
    await p.evaluate(([s, d, v]) => {
      localStorage.setItem(s, v);
      localStorage.removeItem(d);
    }, [STAMP, DISMISS, viejo]);
    await p.reload();
    await arrancada(p, null);
    ok(await p.locator('#bkRemindBar').isVisible(), 'un sello de más de 7 días vuelve a avisar');
    ok((await p.locator('#bkRemindText').textContent()).includes('semana'),
      'el texto distingue el caso de copia antigua');
    await ctx.close();
  }

  console.log('\n═══ exportar quita el aviso ═══');
  {
    const { ctx, p } = await nuevo();
    await conDatos(p);
    await p.evaluate(d => localStorage.removeItem(d), DISMISS);
    await p.reload();
    await arrancada(p, null);
    ok(await p.locator('#bkRemindBar').isVisible(), 'precondición: el aviso está visible');
    await p.locator('#bkRemindExport').click();
    const [dl] = await Promise.all([
      p.waitForEvent('download'),
      p.locator('#bkExport').click(),
    ]);
    ok(!!(await dl.path()), 'la descarga arranca');
    await p.waitForFunction(() => {
      const bar = document.getElementById('bkRemindBar');
      return bar && bar.hidden;
    }, null, { timeout: 5000 });
    ok(await p.locator('#bkRemindBar').isHidden(), 'tras exportar el aviso desaparece');
    const stamp = await p.evaluate(k => localStorage.getItem(k), STAMP);
    ok(!!stamp && Number.isFinite(Date.parse(stamp)), 'el sello de descarga se escribió');
    await ctx.close();
  }

  console.log('\n═══ demo: sin aviso ═══');
  {
    const { ctx, p } = await nuevo();
    await conDatos(p);
    await p.evaluate(d => localStorage.removeItem(d), DISMISS);
    await p.reload();
    await arrancada(p, null);
    await p.locator('#tabnav [data-tab="ajustes"]').click();
    await quieto(p, 60, 1200);
    await p.locator('#settingsTabPrefs').click();
    await p.locator('#demoToggle').click();
    await p.locator('#settingsDemo').waitFor({ state: 'visible' });
    await p.locator('#settingsDemoEnter').click();
    await p.locator('#demoBar').waitFor({ state: 'visible' });
    ok(await p.locator('#bkRemindBar').isHidden(), 'en demo el recordatorio no aparece');
    await ctx.close();
  }

  if (errores.length) {
    ok(false, 'sin errores de página', errores.slice(0, 3).join(' | '));
  }
} finally {
  await nav.close();
  await new Promise(r => srv.close(r));
}

if (fallos.length) {
  console.log('\n❌ backup-remind · ' + fallos.length + ' fallo(s)');
  process.exit(1);
}
console.log('\n✅ backup-remind');
