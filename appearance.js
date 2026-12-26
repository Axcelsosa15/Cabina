/* Cabina · appearance bootstrap.
   Runs synchronously in <head>, before CSS and before the first paint.
   No trading state, network requests, auth, or backend migrations. */
(() => {
  'use strict';
  const STORAGE_KEY = 'cabina-appearance:v1';
  const MODES = new Set(['light', 'dark', 'system']);
  const ACCENTS = new Set(['default', 'blue', 'teal', 'violet', 'custom']);
  const COLOR = /^#[0-9a-fA-F]{6}$/;
  const DEFAULT = { mode: 'light', accent: 'default', custom: '#1d4ed8', view: 'clasica',
    rdAccent: 'lima', rdGlass: 'normal', rdDensity: 'comoda', rdMotion: 'completo', rdBackground: 'aurora' };
  const root = document.documentElement;
  try {
    if (localStorage.getItem('cabina-sidebar-collapsed:v1') === 'true') root.dataset.sidebarCollapsed = 'true';
  } catch (_) {}
  // Navigation must remain usable even if the main application cannot initialize.
  function syncSidebar() {
    const button = document.getElementById('sidebarToggle');
    if (!button) return;
    const collapsed = root.dataset.sidebarCollapsed === 'true';
    const label = collapsed ? 'Abrir menú lateral' : 'Cerrar menú lateral';
    button.setAttribute('aria-expanded', String(!collapsed));
    button.setAttribute('aria-label', label);
    button.title = label;
  }
  document.addEventListener('click', event => {
    const button = event.target.closest && event.target.closest('#sidebarToggle');
    if (!button) return;
    // Capture also protects against a previous cached app binding the old handler.
    event.preventDefault();
    event.stopImmediatePropagation();
    const collapsed = root.dataset.sidebarCollapsed !== 'true';
    root.dataset.sidebarCollapsed = String(collapsed);
    try { localStorage.setItem('cabina-sidebar-collapsed:v1', String(collapsed)); } catch (_) {}
    syncSidebar();
  }, true);
  document.addEventListener('DOMContentLoaded', syncSidebar, { once: true });
  function syncNavTooltips() {
    document.querySelectorAll('#tabnav .tabbtn[data-tab]').forEach(btn => {
      const label = (btn.textContent || '').replace(/\s+/g, ' ').trim();
      if (!label) return;
      if (!btn.title) btn.title = label;
    });
  }
  document.addEventListener('DOMContentLoaded', syncNavTooltips, { once: true });

  addEventListener('storage', event => {
    if (event.key !== 'cabina-sidebar-collapsed:v1' && event.key !== null) return;
    root.dataset.sidebarCollapsed = String(event.newValue === 'true');
    syncSidebar();
  });
  // Compact toolbar: «Más» wraps the same secondary actions on small screens.
  function syncToolbarMore() {
    const btn = document.getElementById('tbMoreBtn');
    const panel = document.getElementById('tbSecondary');
    if (!btn || !panel) return;
    const mobile = typeof matchMedia === 'function' && matchMedia('(max-width: 700px)').matches;
    btn.hidden = !mobile;
    if (!mobile) {
      panel.classList.remove('is-open');
      btn.setAttribute('aria-expanded', 'false');
    }
  }
  document.addEventListener('click', event => {
    const btn = document.getElementById('tbMoreBtn');
    const panel = document.getElementById('tbSecondary');
    if (!btn || !panel) return;
    const mobile = typeof matchMedia === 'function' && matchMedia('(max-width: 700px)').matches;
    if (btn.contains(event.target)) {
      event.preventDefault();
      const open = !panel.classList.contains('is-open');
      panel.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', String(open));
      return;
    }
    if (!mobile) return;
    if (panel.contains(event.target)) return;
    panel.classList.remove('is-open');
    btn.setAttribute('aria-expanded', 'false');
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const btn = document.getElementById('tbMoreBtn');
    const panel = document.getElementById('tbSecondary');
    if (!panel || !panel.classList.contains('is-open')) return;
    panel.classList.remove('is-open');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  });
  document.addEventListener('DOMContentLoaded', syncToolbarMore, { once: true });
  if (typeof matchMedia === 'function') {
    const mq = matchMedia('(max-width: 700px)');
    const onChange = () => syncToolbarMore();
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }
  const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  const ATMOSPHERES = new Set(['calma','estudio','precision','noche','midnight','navy','forest','arena','menta','contraste']);
  // Visual themes only. All financial data and view preferences remain untouched.
  const VISUAL_THEMES = Object.freeze({
    midnight: {bg:'#0b0b0c',surface:'#191b1d',surface2:'#25282b',line:'#393d42',text:'#ffffff',muted:'#bfc5cc',accent:'#c6f432',ink:'#0b0b0c'},
    navy: {bg:'#14213d',surface:'#1d2c49',surface2:'#283955',line:'#44526b',text:'#f4ede0',muted:'#d2d4db',accent:'#ff6b5b',ink:'#14213d'},
    forest: {bg:'#1f3d2b',surface:'#294b37',surface2:'#345942',line:'#55725e',text:'#f5efdf',muted:'#d0d9ca',accent:'#a78bfa',ink:'#151126'},
    arena: {scheme:'light',bg:'#f6efe3',surface:'#fffaf0',surface2:'#efe4d0',line:'#d8c9ae',text:'#2b2118',muted:'#5c4f3d',accent:'#9a3412',ink:'#fff7ed'},
    menta: {scheme:'light',bg:'#e8f4ee',surface:'#f7fcfa',surface2:'#d9ece2',line:'#b7d3c4',text:'#17352a',muted:'#3f5c4f',accent:'#0f766e',ink:'#ecfdf5'}
  });
  /* ══ MOTOR DE TEMAS LCH (Fase 1 · #63 · capa C5) ══════════════════════
     Los temas ya no son paletas escritas a mano: son SALIDAS de este
     motor. Entradas por tema: (base, acento, suelo de contraste). El
     motor convierte a OKLCH y, si texto/muted no llegan al suelo contra
     surface2 (la superficie mas clara bajo el texto), mueve SOLO la
     luminosidad L en pasos de .01 hasta llegar. Si ya llegan, la salida
     es identica a la semilla: paridad visual con las paletas de antes,
     con AA garantizado por construccion y medido en
     test/fase1-temas-lch.mjs. */
  function hexAOklch(hexColor) {
    const lin = rgb(hexColor).map(v => { const n = v / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; });
    const l = Math.cbrt(.4122214708 * lin[0] + .5363325363 * lin[1] + .0514459929 * lin[2]);
    const m = Math.cbrt(.2119034982 * lin[0] + .6806995451 * lin[1] + .1073969566 * lin[2]);
    const s = Math.cbrt(.0883024619 * lin[0] + .2817188376 * lin[1] + .6299787005 * lin[2]);
    const A = 1.9779984951 * l - 2.4285922050 * m + .4505937099 * s;
    const B = .0259040371 * l + .7827717662 * m - .8086757660 * s;
    return { l: .2104542553 * l + .7936177850 * m - .0040720468 * s, c: Math.hypot(A, B), h: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360 };
  }
  function oklchAHex(L, C, H) {
    const hr = H * Math.PI / 180, A = C * Math.cos(hr), B = C * Math.sin(hr);
    const l = L + .3963377774 * A + .2158037573 * B, m = L - .1055613458 * A - .0638541728 * B, s = L - .0894841775 * A - 1.2914855480 * B;
    const cubos = [l ** 3, m ** 3, s ** 3];
    const lin = [4.0767416621 * cubos[0] - 3.3077115913 * cubos[1] + .2309699292 * cubos[2],
      -1.2684380046 * cubos[0] + 2.6097574011 * cubos[1] - .3413193965 * cubos[2],
      -.0041960863 * cubos[0] - .7034186147 * cubos[1] + 1.7076147010 * cubos[2]];
    return hex(lin.map(n => { const g = n <= .0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - .055; return Math.min(255, Math.max(0, g * 255)); }));
  }
  function conSueloLCH(hexColor, fondo, suelo, oscuro) {
    if (contrast(rgb(hexColor), rgb(fondo)) >= suelo) return hexColor;
    const o = hexAOklch(hexColor);
    for (let i = 1; i <= 100; i++) {
      const cand = oklchAHex(Math.min(.99, Math.max(.01, o.l + (oscuro ? i : -i) * .01)), o.c, o.h);
      if (contrast(rgb(cand), rgb(fondo)) >= suelo) return cand;
    }
    return oscuro ? '#ffffff' : '#000000';
  }
  function generarTema(semilla, suelo) {
    const t = { ...semilla }, oscuro = t.scheme !== 'light';
    t.text = conSueloLCH(t.text, t.surface2, suelo, oscuro);
    t.muted = conSueloLCH(t.muted, t.surface2, suelo, oscuro);
    /* El acento es UI, no texto: suelo 3:1 (en runtime effectiveAccent
       lo sigue corrigiendo a 5.2 como hasta ahora). */
    t.accent = conSueloLCH(t.accent, t.surface2, 3, oscuro);
    return Object.freeze(t);
  }
  /* Tema «Contraste» (#85): generado con suelo 7:1 en texto. */
  const SEMILLA_CONTRASTE = Object.freeze({ scheme: 'dark', bg: '#000000', surface: '#0d0d0d', surface2: '#1a1a1a', line: '#6b6b6b', text: '#ffffff', muted: '#e8e8e8', accent: '#ffd700', ink: '#000000' });
  const TEMAS_GENERADOS = Object.freeze({ ...Object.fromEntries(Object.entries(VISUAL_THEMES).map(([k, t]) => [k, generarTema(t, 4.5)])), contraste: generarTema(SEMILLA_CONTRASTE, 7) });
  /* Generar un tema nuevo desde las 3 entradas (base, acento, suelo):
     las superficies derivan de la base por saltos de L en OKLCH. */
  function generarDesdeEntradas(base, acento, suelo) {
    const b = hexAOklch(base), oscuro = b.l < .5, d = oscuro ? 1 : -1;
    const sup = dl => oklchAHex(Math.min(.99, Math.max(.01, b.l + dl * d)), b.c, b.h);
    return generarTema({ scheme: oscuro ? 'dark' : 'light', bg: base, surface: sup(.035), surface2: sup(.07), line: sup(.16),
      text: oscuro ? '#ffffff' : '#111111', muted: oscuro ? '#d7dce3' : '#3f4750', accent: acento, ink: oscuro ? '#0b0b0c' : '#ffffff' }, suelo || 4.5);
  }
  window.CabinaTemas = Object.freeze({ generar: generarDesdeEntradas, temas: TEMAS_GENERADOS, oklch: hexAOklch });

  /* Los cinco colores semanticos tal y como los define :root en index.html.
     Estan aqui porque una paleta visual tiene que corregirlos contra SU fondo,
     y leerlos del documento no sirve: una vez que apply() los sobreescribe con
     !important, getComputedStyle devuelve el valor corregido y la correccion se
     compondria sobre si misma en cada recarga.
     Que esten duplicados es una divergencia a la espera, asi que NO se confia
     en que alguien se acuerde: test/visual-themes-v2.mjs comprueba que estos
     cinco valores son EXACTAMENTE los de :root. Si alguien cambia --dim alli y
     no aqui, sale en rojo. */
  const SEMANTICOS = Object.freeze({'--dim':'#848EA1','--info':'#6E9BD8','--positive':'#5BC489','--negative':'#E26959','--warning':'#E0A458'});
  /* F1-T5 · C4 eliminada: ninguna familia antepone otra; manda IBM Plex. */
  const FONTS = { system: '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', humanist: '"IBM Plex Sans", "Avenir Next", "Trebuchet MS", sans-serif', serif: 'Georgia, "Times New Roman", serif' };
  // PR10: la preferencia de texto vive en la escala PR2 (11/12.5/14/16):
  // normal ya no es la segunda tipografía de 15px que midió la auditoría.
  const TEXT = { small: [12.5,11,11], normal: [14,12.5,12.5], large: [16,14,14] };
  const DENSITIES = new Set(['compact','balanced','comfortable']);
  const VIEWS = new Set(['clasica','redesign']);
  /* Diseño nuevo editable (solo vista Redesign): acento, cristal, densidad
     y motion viven en la misma preferencia existente, sin migración. */
  const RD_ACCENTS = new Set(['lima','verde','dorado']);
  const RD_GLASS = new Set(['suave','normal','fuerte']);
  const RD_DENSITIES = new Set(['comoda','compacta']);
  const RD_MOTIONS = new Set(['completo','reducido']);
  const RD_BACKGROUNDS = new Set(['aurora','calor','carbon','ninguno']);
  const RD_DEFAULTS = Object.freeze({ rdAccent: 'lima', rdGlass: 'normal', rdDensity: 'comoda', rdMotion: 'completo', rdBackground: 'aurora' });
  const parse = value => {
    const obj = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return { mode: MODES.has(obj.mode) ? obj.mode : DEFAULT.mode,
      accent: ACCENTS.has(obj.accent) ? obj.accent : DEFAULT.accent,
      custom: COLOR.test(obj.custom || '') ? obj.custom.toLowerCase() : DEFAULT.custom,
      atmosphere: ATMOSPHERES.has(obj.atmosphere) ? obj.atmosphere : 'calma',
      font: Object.hasOwn(FONTS,obj.font) ? obj.font : 'system',
      text: Object.hasOwn(TEXT,obj.text) ? obj.text : 'normal',
      density: DENSITIES.has(obj.density) ? obj.density : 'balanced',
      view: VIEWS.has(obj.view) ? obj.view : 'clasica',
      rdAccent: RD_ACCENTS.has(obj.rdAccent) ? obj.rdAccent : RD_DEFAULTS.rdAccent,
      rdGlass: RD_GLASS.has(obj.rdGlass) ? obj.rdGlass : RD_DEFAULTS.rdGlass,
      rdDensity: RD_DENSITIES.has(obj.rdDensity) ? obj.rdDensity : RD_DEFAULTS.rdDensity,
      rdMotion: RD_MOTIONS.has(obj.rdMotion) ? obj.rdMotion : RD_DEFAULTS.rdMotion,
      rdBackground: RD_BACKGROUNDS.has(obj.rdBackground) ? obj.rdBackground : RD_DEFAULTS.rdBackground };
  };
  const read = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      // Older Vista preferences remain the starting density until the first explicit choice.
      if (raw && !raw.density) {
        const legacy = JSON.parse(localStorage.getItem('cabina-view-prefs:v1') || '{}');
        if (DENSITIES.has(legacy.density)) raw.density = legacy.density;
      }
      return parse(raw);
    } catch (_) { return parse(DEFAULT); }
  };
  let prefs = read(), draft = {...prefs}, conflict = false;
  const byId = id => document.getElementById(id);
  function rgb(hex) { return [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)); }
  function hex(c) { return '#' + c.map(v => Math.round(v).toString(16).padStart(2,'0')).join(''); }
  function luminance(channels) {
    const c=channels.map(v=>{const n=v/255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4;});
    return .2126*c[0]+.7152*c[1]+.0722*c[2];
  }
  function contrast(a,b) { const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); }
  /* El tercer argumento existe porque sin el el fondo era una SUPOSICION: se
     corregia contra '#0b0e13' fijo, y las paletas visuales cambian --bg a un
     oscuro MAS CLARO (forest #1f3d2b, su --surface-2 #345942). O sea que el
     color se ajustaba contra un fondo que no se pinta. Medido con
     test/contraste.mjs sobre el texto REAL de las once pestanas: 505 textos
     por debajo de AA en forest, 426 en navy, 27 en midnight. Omitirlo deja el
     comportamiento anterior intacto. */
  function accessibleColor(wanted,dark,fondo,minimo) {
    const suelo=minimo||4.5;
    const bg=rgb(fondo||(dark?'#0b0e13':'#ffffff')),towards=dark?255:0,original=rgb(wanted);
    if(contrast(original,bg)>=suelo)return wanted;
    for(let i=1;i<=100;i++){const c=original.map(v=>v*(1-i/100)+towards*i/100);if(contrast(c,bg)>=suelo)return hex(c);}
    return dark?'#ffffff':'#000000';
  }
  /* POR QUE 5.2 Y NO 4.5 EN LAS PALETAS VISUALES, que es lo que pide AA.
     Porque --surface-2 no es el fondo mas claro que hay debajo del texto: los
     chips y las etiquetas (.sestag, .seschip, .ui-status) tienen fondo
     TRANSLUCIDO, asi que lo que se compone encima del verde de forest sale mas
     claro todavia. Medido con test/contraste.mjs: corrigiendo a 4,5 sobre
     --surface-2, esos mismos textos daban 4,18:1 sobre el compuesto real — un
     factor de 1,077. 5,2 absorbe ese margen con holgura y sigue siendo el
     minimo que deja los cinco temas a cero. No se oscurece la paleta que
     eligieron: se corrige solo lo que ya era derivado. */
  const SUELO_VISUAL = 5.2;
  /* Calor oscuro y Carbón Oro SON diseños oscuros: solo en Redesign fuerzan
     el esquema oscuro (sin tocar tu modo guardado); aurora/ninguno o
     Clásica lo restauran. Así el texto sobre las manchas nace AA del tema
     oscuro. Carbón se mide igual que calor en test/diseno-nuevo-editable:
     su peor compuesto (mancha dorada al máximo, sin contar el blur) deja
     --dim en 5.26:1 directo y 5.44:1 sobre el cristal. */
  const esCalor = choice => choice.view==='redesign' && choice.rdBackground==='calor';
  const esCarbon = choice => choice.view==='redesign' && choice.rdBackground==='carbon';
  const esFondoOscuro = choice => esCalor(choice) || esCarbon(choice);
  function effectiveMode(choice=prefs) { return esFondoOscuro(choice) ? 'dark' : TEMAS_GENERADOS[choice.atmosphere] ? (TEMAS_GENERADOS[choice.atmosphere].scheme||'dark') : choice.mode==='system'?(media&&media.matches?'dark':'light'):choice.mode; }
  function effectiveAccent(choice,dark) {
    /* Con una paleta visual el acento se corrige contra el fondo MAS CLARO que
       va a tener debajo, que es --surface-2: si llega a AA sobre ese, llega
       sobre --surface y sobre --bg, que son mas oscuros. Vale para el acento
       propio del tema y para el que elija el usuario. */
    const tema=esFondoOscuro(choice)?null:TEMAS_GENERADOS[choice.atmosphere],fondo=tema?tema.surface2:undefined;
    if (tema && choice.accent==='default') return accessibleColor(tema.accent,tema.scheme!=='light',fondo,SUELO_VISUAL);
    /* calma: verde cercano a Bitácora que ya llega a AA sobre chips soft
       (el #16915B de marca falla en soft y accessibleColor lo empeora al
       medirlo sólo contra blanco). La marca exacta vive en --bitacora-green. */
    if (choice.view==='redesign' && RD_ACCENTS.has(choice.rdAccent)) {
      const diseno={lima:dark?'#a3e635':'#4d7c0f',verde:dark?'#5eead4':'#176f65',dorado:dark?'#fbbf24':'#92400e'};
      return accessibleColor(diseno[choice.rdAccent],dark,fondo,fondo?SUELO_VISUAL:undefined);
    }
    const defaults={calma:'#176f65',estudio:'#80582e',precision:'#1d4ed8',noche:'#406da6'};
    const colors={default:dark?'#8dcabd':defaults[choice.atmosphere],blue:dark?'#8cb4ff':'#1d4ed8',teal:dark?'#70e0cf':'#176f65',violet:dark?'#c7a6ff':'#6d28d9',custom:choice.custom};
    return accessibleColor(colors[choice.accent],tema?tema.scheme!=='light':dark,fondo,fondo?SUELO_VISUAL:undefined);
  }
  function palette(choice) {
    if (!esFondoOscuro(choice) && TEMAS_GENERADOS[choice.atmosphere]) { const t=TEMAS_GENERADOS[choice.atmosphere];return t.scheme==='light'?{...t,good:'#157659',warn:'#92400e',warnBg:'#fff4e5'}:{...t,good:'#83d6ac',warn:'#f2bd75',warnBg:'#30261c'}; }
    const dark=effectiveMode(choice)==='dark',warm=choice.atmosphere==='estudio';
    return dark?{bg:'#0b0e13',surface:'#111720',line:'#344253',text:'#e8ecf2',muted:'#b2bdcc',good:'#83d6ac',warn:'#f2bd75',warnBg:'#30261c'}:
      {bg:warm?'#f5f2ec':'#faf8f4',surface:warm?'#fffdf8':'#ffffff',line:warm?'#ddd6ca':'#e7e4dc',text:'#16181C',muted:warm?'#4a5568':'#635f56',good:'#157659',warn:'#92400e',warnBg:'#fff4e5'};
  }
  function apply() {
    const dark=effectiveMode()==='dark',scheme=dark?'dark':'light',color=effectiveAccent(prefs,dark),channels=rgb(color),p=palette(prefs);
    root.dataset.cabinaView=prefs.view;
    root.dataset.rdAccent=prefs.rdAccent;root.dataset.rdGlass=prefs.rdGlass;
    root.dataset.rdDensity=prefs.rdDensity;root.dataset.rdMotion=prefs.rdMotion;
    root.dataset.rdBackground=prefs.rdBackground;
    root.dataset.cabinaTheme=scheme;root.dataset.cabinaAccent=prefs.accent;root.dataset.cabinaAtmosphere=prefs.atmosphere;
    if (!esFondoOscuro(prefs) && TEMAS_GENERADOS[prefs.atmosphere]) root.dataset.cabinaVisualTheme=prefs.atmosphere;
    else delete root.dataset.cabinaVisualTheme;
    const set=(k,v)=>root.style.setProperty(k,v,'important');
    set('--accent',color);set('--accent-ink',contrast(channels,[255,255,255])>=4.5?'#f8fafc':'#0b0e13');
    set('--accent-soft','rgba('+channels.join(',')+',.12)');set('--ui-focus','0 0 0 3px rgba('+channels.join(',')+',.18)');
    set('--font-ui',FONTS[prefs.font]);set('--font-display',FONTS[prefs.font]);
    ['body','meta','label'].forEach((name,i)=>set('--appearance-'+name,TEXT[prefs.text][i]+'px'));
    if (!esFondoOscuro(prefs) && TEMAS_GENERADOS[prefs.atmosphere]) {
      set('--bg',p.bg);set('--surface',p.surface);set('--surface-2',p.surface2);set('--surface-3',p.surface2);
      set('--line',p.line);set('--line-strong',p.line);set('--text',p.text);set('--muted',p.muted);
      set('--control-bg',p.surface2);set('--control-border',p.line);
      /* Los fondos ya son los del tema; los semanticos seguian siendo los de
         :root, calculados para #0b0e13. Sobre un oscuro mas claro perdian
         contraste: --dim daba 2,40:1 sobre el --surface-2 de forest. */
      Object.keys(SEMANTICOS).forEach(k=>set(k,accessibleColor(SEMANTICOS[k],p.scheme!=='light',p.surface2,SUELO_VISUAL)));
    } else if (!dark && prefs.atmosphere==='estudio') {
      [...Object.keys(SEMANTICOS),'--surface-2','--surface-3','--line-strong','--text','--muted','--control-bg','--control-border'].forEach(k=>root.style.removeProperty(k));
      set('--bg',p.bg);set('--surface',p.surface);set('--line',p.line);
    } else [...Object.keys(SEMANTICOS),'--bg','--surface','--surface-2','--surface-3','--line','--line-strong','--text','--muted','--control-bg','--control-border'].forEach(k=>root.style.removeProperty(k));
    /* F1-T4 · El diseño editable escribe TOKENS del motor, no reglas
       sueltas: motion y densidad de Redesign se vuelcan en --rd-motion-*
       y --rd-density-* (el acento ya fluye por effectiveAccent y el
       cristal por --rd-glass-* vía dataset). Valor por defecto = se
       retira el inline y manda la escala del bloque de tokens. */
    if (prefs.rdMotion === 'reducido') { set('--rd-motion-fast', '0ms'); set('--rd-motion-base', '0ms'); set('--rd-motion-slow', '0ms'); }
    else ['--rd-motion-fast', '--rd-motion-base', '--rd-motion-slow'].forEach(k => root.style.removeProperty(k));
    if (prefs.rdDensity === 'compacta') { set('--rd-density-panel', '12px'); set('--rd-density-row', '10px'); set('--rd-density-gap', '10px'); set('--rd-density-table', '8px'); }
    else ['--rd-density-panel', '--rd-density-row', '--rd-density-gap', '--rd-density-table'].forEach(k => root.style.removeProperty(k));
    if(document.body)document.body.dataset.density=prefs.density;
    const metaColor=document.querySelector('meta[name="theme-color"]'),metaScheme=document.querySelector('meta[name="color-scheme"]');
    if(metaColor)metaColor.setAttribute('content',p.bg);if(metaScheme)metaScheme.setAttribute('content',scheme);
    document.dispatchEvent(new CustomEvent('cabina:appearance',{detail:{density:prefs.density,view:prefs.view,rdAccent:prefs.rdAccent,rdGlass:prefs.rdGlass,rdDensity:prefs.rdDensity,rdMotion:prefs.rdMotion,rdBackground:prefs.rdBackground}}));
  }
  const dirty = () => JSON.stringify(draft)!==JSON.stringify(prefs);
  function render(message,error=false) {
    const status=byId('cabAppearanceStatus'),preview=byId('cabAppearancePreview'),pending=dirty();
    const fields={Mode:'mode',Accent:'accent',Custom:'custom',Font:'font',Text:'text',Density:'density',View:'view'};
    Object.entries(fields).forEach(([id,key])=>{const el=byId('cabAppearance'+id);if(el)el.value=draft[key];});
    document.querySelectorAll('[name="cabAtmosphere"]').forEach(el=>el.checked=el.value===draft.atmosphere);
    document.querySelectorAll('[name="cabAccent"]').forEach(el=>el.checked=el.value===draft.accent);
    [['cabDesignAccent','rdAccent'],['cabDesignGlass','rdGlass'],['cabDesignDensity','rdDensity'],['cabDesignMotion','rdMotion'],['cabDesignBackground','rdBackground']]
      .forEach(([id,key])=>{const el=byId(id);if(el)el.value=prefs[key];});
    document.querySelectorAll('[data-rd-view-option]').forEach(el=>{
      const on=el.dataset.rdViewOption===prefs.view;
      el.setAttribute('aria-pressed',String(on));el.classList.toggle('active',on);
    });
    if(byId('cabAppearanceCustomField'))byId('cabAppearanceCustomField').hidden=draft.accent!=='custom';
    if(byId('cabAppearanceCancel'))byId('cabAppearanceCancel').disabled=!pending&&!conflict;
    if(byId('cabAppearanceApply'))byId('cabAppearanceApply').disabled=!pending||conflict;
    if(status){status.textContent=message||(pending?'Vista previa · sin aplicar':'Sin cambios pendientes');status.dataset.error=String(error);}
    document.querySelectorAll('[name="cabAccent"]').forEach(el => el.closest('.accent-swatch').style.setProperty('--swatch',effectiveAccent({...draft,accent:el.value},effectiveMode(draft)==='dark')));
    if(preview){const p=palette(draft);Object.entries({bg:p.surface,line:p.line,text:p.text,muted:p.muted,good:p.good,warn:p.warn,'warn-bg':p.warnBg,font:FONTS[draft.font],size:TEXT[draft.text][0]+'px',row:({compact:8,balanced:14,comfortable:20})[draft.density]+'px'}).forEach(([k,v])=>preview.style.setProperty('--preview-'+k,v));}
  }
  function persist(next) {
    try { localStorage.setItem(STORAGE_KEY,JSON.stringify(next));return true; }catch(_){return false;}
  }
  function commit() {
    if(conflict)return;
    if(!persist(draft)){render('No se pudo guardar. Tu apariencia anterior sigue activa; vuelve a pulsar Aplicar para reintentar.',true);return;}
    prefs={...draft};apply();render('Guardado en este dispositivo');
  }
  function setDensity(density) {
    if(conflict||!DENSITIES.has(density))return false;
    const next=parse({...prefs,density});
    if(!persist(next))return false;
    const wasDirty=dirty();prefs=next;draft={...draft,density};apply();render(wasDirty?undefined:'Guardado en este dispositivo');return true;
  }
  /* REDESIGN PR3 · navegación por flujo. La vista se aplica al instante y
     se persiste en las preferencias existentes (cabina-appearance:v1):
     local de este navegador, sin backend ni sync. Los .tabbtn originales
     siguen siendo la única fuente de cambio de pestaña. */
  function setView(view) {
    if(conflict||!VIEWS.has(view))return false;
    const next=parse({...prefs,view});
    if(!persist(next))return false;
    const wasDirty=dirty();prefs=next;draft={...draft,view};apply();render(wasDirty?undefined:'Guardado en este dispositivo');return true;
  }
  /* Diseño nuevo editable: aplica en vivo y persiste al instante, igual
     que setView; cruzar Clásica↔Redesign no toca datos ni estado. */
  function setDesign(partial) {
    if(conflict||!partial||typeof partial!=='object')return false;
    const next=parse({...prefs,...partial});
    if(!persist(next))return false;
    const wasDirty=dirty();prefs=next;
    draft={...draft,rdAccent:next.rdAccent,rdGlass:next.rdGlass,rdDensity:next.rdDensity,rdMotion:next.rdMotion,rdBackground:next.rdBackground};
    apply();render(wasDirty?undefined:'Guardado en este dispositivo');return true;
  }
  function resetDesign() { return setDesign({...RD_DEFAULTS}); }
  const FLOWS = [
    ['sesion','Sesión',['cabina','futuros','calendario']],
    ['revision','Revisión',['diario','historial','estudio','ideas']],
    ['analisis','Análisis',['edge','estadisticas','correlaciones','insights','playbook']],
    ['sistema','Sistema',['cuentas','invest','calc','ajustes']]
  ];
  function mountFlowNav() {
    const nav=document.getElementById('tabnav');
    if(!nav||document.getElementById('flowNav'))return;
    const flowOf={};
    FLOWS.forEach(([flow,,tabs])=>tabs.forEach(tab=>{flowOf[tab]=flow;}));
    nav.querySelectorAll('.tabbtn[data-tab]').forEach(btn=>{
      if(flowOf[btn.dataset.tab])btn.dataset.flowGroup=flowOf[btn.dataset.tab];
    });
    // PR10 · rail desktop Redesign: cabecera por flujo dentro del rail y
    // orden de rail por flujo (la capa CSS solo lo aplica ≥1100px en
    // Redesign; en Clásica y móvil estas cabeceras no se muestran).
    let railOrder=0;
    FLOWS.forEach(([flow,label,tabs])=>{
      const head=document.createElement('h2');
      head.className='rd-flow-section';head.dataset.flow=flow;
      head.textContent=label;
      head.style.setProperty('--rd-rail-order',String(railOrder++));
      nav.append(head);
      tabs.forEach(tab=>{
        const btn=nav.querySelector(`.tabbtn[data-tab="${tab}"]`);
        if(btn)btn.style.setProperty('--rd-rail-order',String(railOrder++));
      });
    });
    const bar=document.createElement('nav');
    bar.id='flowNav';bar.className='cab-flow-nav';
    bar.setAttribute('aria-label','Flujo de trabajo');
    FLOWS.forEach(([flow,label])=>{
      const btn=document.createElement('button');
      btn.type='button';btn.className='cab-flow-btn';btn.dataset.flow=flow;
      btn.textContent=label;btn.setAttribute('aria-pressed','false');
      bar.append(btn);
    });
    const groups=document.getElementById('navGroupBar');
    (groups||nav).before(bar);
    const lastTab=new Map();
    function syncFromActive() {
      // La pestaña real es .tab.active: el dock marca al padre de sección
      // (futuros cuando estás en Diario), y eso mandaría al flujo Sesión.
      const actual=document.querySelector('.tab.active')?.dataset.tab
        ||nav.querySelector('.tabbtn.active')?.dataset.tab;
      const flow=actual&&flowOf[actual];
      if(!flow)return;
      lastTab.set(flow,actual);
      nav.dataset.activeFlow=flow;
      nav.dataset.activeTab=actual;
      nav.querySelectorAll('.tabbtn[data-tab]').forEach(btn=>{
        const on=btn.dataset.tab===actual;
        if(btn.classList.contains('flow-on')!==on)btn.classList.toggle('flow-on',on);
      });
      bar.querySelectorAll('button[data-flow]').forEach(btn=>{
        const selected=btn.dataset.flow===flow;
        btn.setAttribute('aria-pressed',String(selected));
        if(selected)btn.setAttribute('aria-current','true');
        else btn.removeAttribute('aria-current');
      });
    }
    bar.addEventListener('click',event=>{
      const btn=event.target.closest('button[data-flow]');
      if(!btn||!bar.contains(btn))return;
      if(nav.dataset.activeFlow===btn.dataset.flow)return;
      const tabs=FLOWS.find(([flow])=>flow===btn.dataset.flow)[2];
      const tab=lastTab.get(btn.dataset.flow)||tabs[0];
      const target=[...nav.querySelectorAll('.tabbtn[data-tab]')]
        .find(candidate=>candidate.dataset.tab===tab);
      if(target)target.click(); // showTab() sigue dueño de hash y render.
      syncFromActive();
    });
    const observer=new MutationObserver(mutations=>{
      if(mutations.some(m=>m.type==='attributes'&&m.attributeName==='class'&&m.target.classList.contains('tabbtn')))syncFromActive();
    });
    observer.observe(nav,{subtree:true,attributes:true,attributeFilter:['class']});
    addEventListener('hashchange',()=>requestAnimationFrame(syncFromActive));
    syncFromActive();
    // Selector Clásica/Redesign junto a Densidad en Ajustes → Apariencia.
    const density=byId('cabAppearanceDensity');
    if(density&&!byId('cabAppearanceView')){
      const row=document.createElement('div');row.className='setting-row';
      const label=document.createElement('label');
      label.htmlFor='cabAppearanceView';label.textContent='Vista';
      const select=document.createElement('select');select.id='cabAppearanceView';
      [['clasica','Clásica'],['redesign','Redesign']].forEach(([value,text])=>{
        const option=document.createElement('option');
        option.value=value;option.textContent=text;select.append(option);
      });
      select.value=prefs.view;
      select.addEventListener('change',()=>{if(!setView(select.value))select.value=prefs.view;});
      row.append(label,select);
      density.closest('.setting-row').after(row);
      // Diseño nuevo editable + cruce de diseños con la activa marcada.
      const wrap=document.createElement('div');wrap.id='cabDesignSettings';
      const head=document.createElement('div');head.className='setting-row';
      const headText=document.createElement('span');
      headText.innerHTML='<strong>Diseño</strong><br><span class="hint">Cruza de diseño al instante; el Redesign se edita aquí y se guarda en este dispositivo.</span>';
      const cross=document.createElement('div');cross.className='seg';cross.setAttribute('role','group');
      cross.setAttribute('aria-label','Diseño activo');
      [['clasica','Clásica'],['redesign','Redesign']].forEach(([value,text])=>{
        const btn=document.createElement('button');btn.type='button';btn.className='btn';
        btn.dataset.rdViewOption=value;btn.textContent=text;
        btn.setAttribute('aria-pressed',String(prefs.view===value));
        btn.addEventListener('click',()=>{setView(value);});
        cross.append(btn);
      });
      head.append(headText,cross);wrap.append(head);
      const controls=[
        ['cabDesignAccent','Acento del diseño','rdAccent',[['lima','Lima'],['verde','Verde'],['dorado','Dorado']]],
        ['cabDesignGlass','Intensidad de cristal','rdGlass',[['suave','Suave'],['normal','Normal'],['fuerte','Fuerte']]],
        ['cabDesignDensity','Densidad del diseño','rdDensity',[['comoda','Cómoda'],['compacta','Compacta']]],
        ['cabDesignMotion','Motion','rdMotion',[['completo','Completo'],['reducido','Reducido']]],
        ['cabDesignBackground','Fondo','rdBackground',[['aurora','Aurora'],['calor','Calor oscuro'],['carbon','Carbón Oro'],['ninguno','Ninguno']]]
      ];
      controls.forEach(([id,label,key,options])=>{
        const r=document.createElement('div');r.className='setting-row';
        const l=document.createElement('label');l.htmlFor=id;l.textContent=label;
        const sel=document.createElement('select');sel.id=id;
        options.forEach(([value,text])=>{
          const option=document.createElement('option');
          option.value=value;option.textContent=text;sel.append(option);
        });
        sel.value=prefs[key];
        sel.addEventListener('change',()=>{if(!setDesign({[key]:sel.value}))sel.value=prefs[key];});
        r.append(l,sel);wrap.append(r);
      });
      const resetRow=document.createElement('div');resetRow.className='setting-row';
      const resetText=document.createElement('span');
      resetText.textContent='Restablecer diseño';
      const reset=document.createElement('button');reset.type='button';
      reset.id='cabDesignReset';reset.className='btn ghost';
      reset.textContent='Restablecer diseño';
      reset.addEventListener('click',()=>{resetDesign();});
      resetRow.append(resetText,reset);wrap.append(resetRow);
      row.after(wrap);
    }
  }
  function mount() {
    if(!byId('cabAppearanceMode'))return;
    render();apply();
    const fields={Mode:'mode',Accent:'accent',Custom:'custom',Font:'font',Text:'text',Density:'density'};
    Object.entries(fields).forEach(([id,key])=>byId('cabAppearance'+id).addEventListener(key==='custom'?'input':'change',e=>{draft=parse({...draft,[key]:e.target.value,...(key==='custom'?{accent:'custom'}:{}),...(key==='mode'&&TEMAS_GENERADOS[draft.atmosphere]?{atmosphere:e.target.value==='dark'?'noche':'calma'}:{})});render();}));
    document.querySelectorAll('[name="cabAtmosphere"]').forEach(el=>el.addEventListener('change',()=>{if(!el.checked)return;draft=parse({...draft,atmosphere:el.value,mode:(el.value==='noche'||TEMAS_GENERADOS[el.value])?'dark':'light',accent:'default'});render();}));
    document.querySelectorAll('[name="cabAccent"]').forEach(el=>el.addEventListener('change',()=>{if(el.checked){draft.accent=el.value;render();}}));
    byId('cabAppearanceApply').addEventListener('click',commit);
    byId('cabAppearanceCancel').addEventListener('click',()=>{if(conflict)prefs=read();draft={...prefs};conflict=false;apply();render('Cambios descartados');});
    byId('cabAppearanceReset').addEventListener('click',()=>{draft=parse(DEFAULT);render();});
  }
  apply();
  const init=()=>{mountFlowNav();mount();};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
  if(media){const onSystemChange=()=>{if(prefs.mode==='system')apply();render();};if(media.addEventListener)media.addEventListener('change',onSystemChange);else if(media.addListener)media.addListener(onSystemChange);}
  addEventListener('storage',event=>{
    if(event.key!==STORAGE_KEY&&event.key!==null)return;
    if(dirty()){conflict=true;render('La apariencia cambió en otra pestaña. Pulsa Cancelar para cargarla antes de editar.',true);return;}
    prefs=read();draft={...prefs};apply();render();
  });
  Object.defineProperty(window,'CabinaAppearance',{value:Object.freeze({get:()=>({...prefs,effective:effectiveMode()}),setDensity,setView,setDesign,resetDesign}),configurable:false,writable:false});
})();
