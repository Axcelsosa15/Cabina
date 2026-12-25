import assert from 'node:assert';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
await import('../playbook-ema.js');
const E = globalThis.CabinaPlaybookEma;
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

ok(E.REGLAS.length === 9, '9 reglas');
ok(E.CONDICIONES.length === 9 && E.PLANTILLA.conditions.split('\n').length === 9, 'checklist = condiciones plantilla');
ok(E.REGLAS.every(r => r.spec), 'toda regla cita spec');
ok(E.REGLAS.filter(r => r.aviso).length >= 3, '⚠️ marcados');
ok(/200/.test(E.PLANTILLA.edge) && /⚠️/.test(E.PLANTILLA.edge), 'validación pendiente honesta');
const full = Object.fromEntries(E.CONDICIONES.map((_, i) => [i, true]));
const trades = [
  { pnlEff: 300, rReal: 2, setupChecks: full }, { pnlEff: 300, rReal: 2, setupChecks: full },
  { pnlEff: -150, rReal: -1, setupChecks: full },
  { pnlEff: -150, rReal: -1, setupChecks: { 0: true } }, { pnlEff: -150, rReal: -1, setupChecks: { 0: true, 1: true } },
  { pnlEff: 100, rReal: 0.5 }, { pnlEff: null, setupChecks: full },
];
const c = E.cumplimiento(trades);
ok(c.completo.n === 3 && c.completo.expectancy === 150 && c.completo.avgR === 1, 'completo exp 150');
ok(c.parcial.n === 2 && c.parcial.expectancy === -150, 'parcial exp -150');
ok(c.sinRegistro.n === 1, 'sin registro no se asume');
ok(c.porRegla[0].con.n === 5 && c.porRegla[8].sin.n === 2, 'por regla con/sin');
ok(E.cumplimiento([]).completo.expectancy === null, 'vacío honesto');
const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
ok(app.includes('atEmaHtml') && app.includes('CabinaPlaybookEma.PLANTILLA'), 'panel+plantilla cableados');
const idx = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
ok(idx.includes('./playbook-ema.js'), 'script en casco');
console.log(`playbook-ema ✅ ${n}/${n}`);
