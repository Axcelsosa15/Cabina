/* SIDEBAR UI · correcciones medidas (25 dic)
   §1 capa en el último <style>, sin hex, sin font-size <11px;
   §2 rail ≥1100 (1440x900 y 1100x800, Clásica/Redesign, claro/oscuro):
      pestañas y toggle ≥44px, Ajustes visible sin scroll, sin desborde;
   §3 franja 768 Clásica: 8 pestañas dentro, sin scroll horizontal;
   §4 390 Redesign: dock del flujo ≥44px, sin desborde;
   §5 rail contraído: toggle 44px, contador ≥11px, Ajustes visible. */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sirvePublicado } from './publicado.mjs';
import { SEMILLA } from './espera.mjs';
const fallos=[]; const ok=(c,t,d)=>{console.log(`  ${c?'✅':'❌'} ${t}${d!=null?'   '+d:''}`);if(!c)fallos.push(t);};
const raiz=join(dirname(fileURLToPath(import.meta.url)),'..');
const html=readFileSync(join(raiz,'index.html'),'utf8');
const ini=html.indexOf('SIDEBAR UI'); const fin=html.lastIndexOf('</style>');
ok(ini>0&&ini<fin,'la capa SIDEBAR UI existe en el último <style>');
const capa=html.slice(ini,fin).replace(/\/\*[\s\S]*?\*\//g,' ');
ok((capa.match(/#[0-9a-fA-F]{3,8}\b/g)||[]).length===0,'sin hex nuevo en la capa');
ok([...capa.matchAll(/font-size:\s*([\d.]+)px/g)].every(m=>+m[1]>=11),'ningún font-size <11px en la capa');
const srv=sirvePublicado(html); await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const BASE=`http://127.0.0.1:${srv.address().port}/`;
const b=await chromium.launch();
async function caso(w,h,view,theme,colapsar){
  const ctx=await b.newContext({viewport:{width:w,height:h},hasTouch:w<800,isMobile:w<800});
  const pag=await ctx.newPage(); await pag.goto(BASE);
  await pag.evaluate(([s,v,t])=>{localStorage.setItem('cabina-mnq:v1',s);
    localStorage.setItem('cabina-appearance:v1',JSON.stringify({view:v,theme:t,mode:t}));},[SEMILLA,view,theme]);
  await pag.reload(); await pag.waitForTimeout(650);
  if(colapsar){await pag.click('#sidebarToggle'); await pag.waitForTimeout(450);}
  const m=await pag.evaluate(()=>{
    const nav=document.getElementById('tabnav');
    const vis=el=>el&&getComputedStyle(el).display!=='none'&&el.getBoundingClientRect().height>0;
    const tabs=[...nav.querySelectorAll('.tabbtn[data-tab]')].filter(vis);
    const aj=tabs.find(t=>t.dataset.tab==='ajustes');
    const tog=document.getElementById('sidebarToggle');
    const n=nav.querySelector('.tabbtn .n:not(:empty)');
    return {overflow:document.documentElement.scrollWidth-innerWidth,
      tabs:tabs.length,
      minH:Math.min(...tabs.map(t=>t.getBoundingClientRect().height)),
      fuera:tabs.filter(t=>{const r=t.getBoundingClientRect();return r.right>innerWidth+1||r.left<-1;}).length,
      ajBottom:aj?Math.round(aj.getBoundingClientRect().bottom):null,vh:innerHeight,
      navSW:nav.scrollWidth,navCW:nav.clientWidth,
      tog:vis(tog)?[Math.round(tog.getBoundingClientRect().width),Math.round(tog.getBoundingClientRect().height)]:null,
      nFont:n?parseFloat(getComputedStyle(n).fontSize):null};
  });
  await ctx.close(); return m;
}
for(const [w,h] of [[1440,900],[1100,800]]) for(const view of ['clasica','redesign']) for(const theme of ['light','dark']){
  const m=await caso(w,h,view,theme);
  ok(m.overflow<=0&&m.minH>=44&&m.tog&&m.tog[0]>=44&&m.tog[1]>=44&&m.ajBottom<=m.vh,
    `rail ${w}x${h} ${view} ${theme}: ≥44px y Ajustes visible`,
    `minH=${m.minH} toggle=${m.tog} ajustesBottom=${m.ajBottom}/${m.vh} overflow=${m.overflow}`);
}
const mid=await caso(768,1024,'clasica','light');
ok(mid.tabs===8&&mid.fuera===0&&mid.navSW<=mid.navCW+1,'768 Clásica: 8 pestañas sin scroll horizontal',
  `fuera=${mid.fuera} scrollW=${mid.navSW}/${mid.navCW}`);
const mob=await caso(390,844,'redesign','dark');
ok(mob.overflow<=0&&mob.minH>=44,'390 Redesign oscuro: dock ≥44px sin desborde',`minH=${mob.minH} overflow=${mob.overflow}`);
const col=await caso(1440,900,'redesign','light',true);
ok(col.tog[0]>=44&&col.ajBottom<=col.vh&&(col.nFont==null||col.nFont>=11),
  'rail contraído: toggle 44px, contador ≥11px, Ajustes visible',
  `toggle=${col.tog} nFont=${col.nFont} ajustesBottom=${col.ajBottom}/${col.vh}`);
await b.close(); srv.close();
console.log(fallos.length?`\n❌ ${fallos.length} fallos`:'\n✅ sidebar-ui todo verde');
process.exit(fallos.length?1:0);
