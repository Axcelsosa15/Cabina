/* FASE 2: cuentas, días y disciplina relacionales — migración, mapeo y
   dry-run. Postgres real (RLS, idempotencia, paridad SQL) lo corre
   test/db.mjs con supabase/pruebas/cuentas-dias.sql. Aquí: la migración
   declara lo que promete, el mapeo documento→fila respeta la realidad
   (cuentas en settings/main, lecciones en journal/) y el backfill sin
   credenciales no toca la red. */
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mapeaCuenta, mapeaDia, mapeaLeccion, mapeaIdea, migraEstado, paridad } from '../supabase/backfill-fase2.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

console.log('\n═══ 1 · la migración declara las 4 tablas con RLS e índices ═══');
const migs = readdirSync(join(raiz, 'supabase', 'migrations')).filter(f => f.endsWith('.sql')).sort();
const mig = migs.find(f => f.endsWith('_cuentas_dias_disciplina.sql'));
ok(!!mig, 'existe la migración de Fase 2', mig);
ok(migs.indexOf(mig) + 1 === migs.findIndex(f => f.endsWith('_vistas_analitica.sql')), 'y va justo antes de la de Fase 3 (orden cronológico)', mig);
const sql = mig ? readFileSync(join(raiz, 'supabase', 'migrations', mig), 'utf8') : '';
for (const t of ['accounts', 'days', 'lessons', 'ideas']) {
  ok(sql.includes(`create table if not exists public.${t}`), `${t}: tabla reaplicable`);
  ok(sql.includes(`constraint ${t}_source_path_unico unique (user_id, source_path)`), `${t}: unicidad (user_id, source_path)`);
  ok(sql.includes(`alter table public.${t} enable row level security`) && sql.includes(`alter table public.${t} force row level security`), `${t}: RLS activada y forzada`);
  ok(sql.includes(`revoke all on public.${t} from anon, public`), `${t}: anónimo sin permisos`);
  for (const op of ['select', 'insert', 'update', 'delete']) {
    ok(new RegExp(`create policy ${t}_\\w+ on public\\.${t}\\s+for ${op} to authenticated`).test(sql), `${t}: política ${op}`);
  }
  ok(sql.includes(`create trigger ${t}_sello`), `${t}: trigger sello`);
}
for (const idx of ['accounts_user_status', 'accounts_user_cuenta', 'days_user_fecha', 'lessons_user_fecha', 'ideas_user_status']) {
  ok(sql.includes(`create index if not exists ${idx}`), `índice ${idx}`);
}
ok((sql.match(/auth\.uid\(\)\) = user_id/g) || []).length >= 16, '16 políticas atan auth.uid() = user_id');
ok(/settings\/main#accounts/.test(sql), 'accounts mapea desde settings/main, no de una colección inventada');
ok(/journal\//.test(sql), 'lessons mapea desde journal/ (no existe colección lessons)');
ok(!/service_role|SUPABASE_|eyJ/.test(sql), 'sin credenciales en la migración');
ok(/ROLLBACK/.test(sql), 'rollback documentado en la migración');

console.log('\n═══ 2 · mapeo documento → fila ═══');
const cta = mapeaCuenta({ id: 'prop-1', firm: 'Firma', name: '50K', kind: 'fondeada', status: 'activa', size: 50000, dd: 2500, target: 3000, ddKind: 'raro', ledger: [{ id: 'l1' }], burnedOn: '2026-01-02' });
ok(cta.source_path === 'settings/main#accounts/prop-1', 'cuenta: source_path dentro de settings/main');
ok(cta.status === 'fondeada', 'estado viejo «activa»+kind fondeada migra a fondeada', cta.status);
ok(migraEstado('activa', 'evaluación') === 'evaluacion', '«activa» sin pista no inventa fondeada');
ok(migraEstado('???', '') === 'evaluacion', 'estado desconocido cae a evaluación');
ok(cta.dd_kind === 'trailing_lock' && cta.size === 50000 && cta.burned_on === '2026-01-02', 'ddKind inválido a trailing_lock, size y burnedOn viajan');
ok(mapeaCuenta({ firm: 'x' }) === null, 'cuenta sin id no inventa fila');

const dia = mapeaDia('days/2026-12-22', { date: '2026-12-22', result: 125.5, trades: 2, broke: true, closed: true, note: 'bien', checksBy: { nyam: { a: true } } });
ok(dia.fecha === '2026-12-22' && dia.resultado === 125.5 && dia.regla_rota === true, 'día: fecha, resultado y regla rota');
ok(dia.resultado_manual === true, 'día viejo con cifra sin resultManual se lee manual (migrateDay)');
ok(mapeaDia('days/2026-12-22', { result: null }).resultado_manual === false, 'sin cifra, derivado');
ok(mapeaDia('days/basura', {}) === null, 'día sin fecha válida no inventa fila');

const lec = mapeaLeccion('journal/j1', { date: '2026-12-23', mood: 'Frustrado', title: 'Revenge', lesson: 'Pausa', tradeIds: ['t1', 7] });
ok(lec.source_path === 'journal/j1' && lec.lesson === 'Pausa' && lec.trade_ids.join() === 't1,7', 'lección: entrada journal con tradeIds como texto');

const idea = mapeaIdea('ideas/i1', { name: 'Vender puts', status: 'investigando', risk: 'medio', capital: 3000, time: 2.5, next: 'Abrir cuenta' });
ok(idea.status === 'investigando' && idea.capital === 3000 && idea.next_step === 'Abrir cuenta', 'idea: estado, capital y próximo paso');
ok(mapeaIdea('ideas/i2', { status: 'idea' }) === null, 'idea sin nombre no inventa fila');
ok(mapeaIdea('ideas/i3', { name: 'x', status: '???', risk: '???' }).status === 'idea', 'estado inválido cae a idea');

console.log('\n═══ 3 · paridad por tabla ═══');
const dias = [dia, mapeaDia('days/2026-12-23', { date: '2026-12-23', result: -50 })];
const p0 = paridad(dias, [], 'resultado');
ok(p0.cuadra === false && p0.faltan.length === 2 && p0.sumaDocs === 75.5, 'tabla vacía: faltan 2, suma 75.50', JSON.stringify(p0));
const p1 = paridad(dias, dias.map(f => ({ source_path: f.source_path, resultado: f.resultado })), 'resultado');
ok(p1.cuadra === true, 'espejo completo cuadra');
const p2 = paridad(dias, [{ source_path: 'days/2026-12-22', resultado: 125.51 }, { source_path: 'days/2026-12-23', resultado: -50 }], 'resultado');
ok(p2.cuadra === false, 'un centavo de diferencia rompe la paridad');

console.log('\n═══ 4 · dry-run sin credenciales: ni red ni escritura ═══');
const env = { ...process.env };
delete env.SUPABASE_URL; delete env.SUPABASE_ANON_KEY; delete env.SUPABASE_ACCESS_TOKEN;
const r = spawnSync(process.execPath, [join(raiz, 'supabase', 'backfill-fase2.mjs')], { encoding: 'utf8', env });
ok(r.status === 2, 'sin entorno sale con código 2', `status=${r.status}`);
ok(/Nada se leyó ni se escribió/.test(r.stderr + r.stdout), 'y lo dice sin imprimir secretos');
const script = readFileSync(join(raiz, 'supabase', 'backfill-fase2.mjs'), 'utf8');
ok(/process\.argv\.includes\('--apply'\)/.test(script) && /DRY-RUN/.test(script), 'dry-run por defecto, --apply explícito');
ok(!/SUPABASE_SERVICE_ROLE|eyJ[A-Za-z0-9_-]{20,}/.test(script), 'sin clave service_role ni tokens en el script');

console.log(`\n  fallos: ${fallos.length}${fallos.length ? ' → ' + fallos.join(' · ') : ''}`);
process.exit(fallos.length ? 1 : 0);
