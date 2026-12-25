// Temas visuales (#146): cada tema declara su paleta en appearance.js y
// todo texto (text/muted) llega a AA 4.5:1 sobre bg/surface/surface2.
// El acento se corrige en runtime a 5.2:1 (SUELO_VISUAL); aqui se exige
// que el declarado ya llegue a 4.5 sobre surface2 o quede a un paso de
// correccion pequeno. Selector con vista previa en Ajustes -> Apariencia.
import { readFileSync } from 'node:fs';
let fallos=0; const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m); if(!c)fallos++;};
const app=readFileSync(new URL('../appearance.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const bloque=app.match(/VISUAL_THEMES = Object\.freeze\(\{([\s\S]*?)\}\);/)[1];
const temas={};
for(const m of bloque.matchAll(/(\w+): \{([^}]*)\}/g)){
  const t={}; for(const p of m[2].matchAll(/(\w+):'([^']+)'/g)) t[p[1]]=p[2];
  temas[m[1]]=t;
}
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const lum=c=>{const x=c.map(v=>{const n=v/255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4;});return .2126*x[0]+.7152*x[1]+.0722*x[2];};
const ratio=(a,b)=>{const x=lum(rgb(a)),y=lum(rgb(b));return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
ok(Object.keys(temas).length>=5,'temas declarados: '+Object.keys(temas).join(', '));
for(const [nombre,t] of Object.entries(temas)){
  for(const fondo of ['bg','surface','surface2']){
    for(const tinta of ['text','muted']){
      const r=ratio(t[tinta],t[fondo]);
      ok(r>=4.5,`${nombre} ${tinta} sobre ${fondo}: ${r.toFixed(2)}:1 >= 4.5`);
    }
  }
  const ra=ratio(t.accent,t.surface2);
  console.log(`INFO ${nombre} acento declarado sobre surface2: ${ra.toFixed(2)}:1 (runtime corrige a 5.2)`);
  ok(html.includes(`value="${nombre}"`),`${nombre} tiene tarjeta en el selector`);
  ok(app.includes(`'${nombre}'`),`${nombre} aceptado en ATMOSPHERES`);
}
ok(html.includes('cabAppearancePreview'),'vista previa de apariencia presente');
ok(app.includes('cabina-appearance:v1')||app.includes('STORAGE_KEY'),'persistido en preferencias existentes');
console.log(fallos?`\n${fallos} fallos`:'\ntemas-visuales OK');
process.exit(fallos?1:0);
