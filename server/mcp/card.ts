/**
 * In-chat card (MCP Apps) shown after log_food / log_meal: the day's kcal ring, what was just logged
 * and protein / fat / carbs against the goals. Hosts without MCP Apps ignore it and keep the text answer.
 *
 * Protocol (MCP Apps, 2026-01-26): the tool's _meta.ui.resourceUri points at this ui:// resource; the host
 * renders it in a sandboxed iframe and talks JSON-RPC over postMessage: we send ui/initialize, then
 * ui/notifications/initialized; the host sends ui/notifications/tool-result with the CallToolResult.
 * The card reads the result's _meta[CARD_META] (macro goals, not sent to the model) and falls back to the
 * JSON text the model sees. Height goes back via ui/notifications/size-changed.
 *
 * Self-contained on purpose: no external scripts, fonts or images (hosts block them by default CSP).
 */

export const CARD_URI = 'ui://food-tracker/day-card.html'
export const CARD_MIME = 'text/html;profile=mcp-app'
export const CARD_META = 'food-tracker/card'

type Totals = { kcal: number, p: number, f: number, c: number }
export type CardData = {
  date: string
  totals: Totals
  goal: { kcal: number, p: number | null, f: number | null, c: number | null }
  created: { name: string, g: number, kcal: number | null }[]
  for_name?: string
}

/** Card payload for a log result (goes into the result's _meta, so it costs the model no tokens). */
export function cardData(day: { date: string, totals: Totals, goal: CardData['goal'] }, created: { name: string, grams: number, kcal: number | null }[], forName?: string | null): CardData {
  return {
    date: day.date, totals: day.totals, goal: day.goal,
    created: created.map(e => ({ name: e.name, g: e.grams, kcal: e.kcal })),
    ...(forName ? { for_name: forName } : {}),
  }
}

export const CARD_HTML = /* html */ `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{--bg:#f6f3ec;--card:#fffdf8;--ink:#1d1b17;--ink-2:#5c574d;--line:#e4ded2;--accent:#2e6a4e;--track:#ebe6db;--over:#b5552f;
--p:#2e6a4e;--f:#c08a2d;--c:#5a7bb0;color-scheme:light}
[data-theme=dark]{--bg:#121110;--card:#1a1917;--ink:#eeeae2;--ink-2:#aea79a;--line:#2c2a26;--accent:#86c9a4;--track:#2a2825;--over:#e28a63;
--p:#86c9a4;--f:#e0b35e;--c:#8fb0e3;color-scheme:dark}
*{box-sizing:border-box}html,body{margin:0;background:transparent}
body{font:14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink)}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px 16px}
.top{display:flex;gap:16px;align-items:center}
.ring{flex:none;width:96px;height:96px;position:relative}
.ring svg{display:block;transform:rotate(-90deg)}
.ring .n{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
.ring b{font-size:22px;font-weight:650;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.ring small{font-size:11px;color:var(--ink-2)}
.side{flex:1;min-width:0}
.ttl{font-size:12px;color:var(--ink-2);margin-bottom:4px}
.items{margin:0;padding:0;list-style:none}
.items li{display:flex;justify-content:space-between;gap:8px;padding:2px 0}
.items .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.items .v{flex:none;color:var(--ink-2);font-variant-numeric:tabular-nums}
.macros{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:12px}
.m{min-width:0}
.m .l{font-size:12px;color:var(--ink-2)}
.m .l b{display:block;font-size:14px;color:var(--ink);font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
.bar{height:6px;border-radius:3px;background:var(--track);margin-top:4px;overflow:hidden}
.bar i{display:block;height:100%;border-radius:3px}
.muted{color:var(--ink-2);font-size:13px}
</style></head>
<body><div id="root"><div class="card muted">…</div></div>
<script>
(function(){
var L={ru:{left:'осталось',over:'перебор',day:'за день',added:'Записано',for:'Записано для ',p:'Белки',f:'Жиры',c:'Углеводы',kcal:'ккал',g:'г',none:'Нет данных'},
uk:{left:'залишилось',over:'перебір',day:'за день',added:'Записано',for:'Записано для ',p:'Білки',f:'Жири',c:'Вуглеводи',kcal:'ккал',g:'г',none:'Немає даних'},
en:{left:'left',over:'over',day:'today',added:'Logged',for:'Logged for ',p:'Protein',f:'Fat',c:'Carbs',kcal:'kcal',g:'g',none:'No data'}};
var lang='ru';
function pickLang(l){l=String(l||'').toLowerCase();if(l.indexOf('uk')===0)lang='uk';else if(l.indexOf('ru')===0)lang='ru';else if(l)lang='en'}
try{pickLang(navigator.language)}catch(e){}
function T(k){return (L[lang]||L.ru)[k]}
function theme(t){if(t==='dark'||t==='light')document.documentElement.setAttribute('data-theme',t)}
try{if(matchMedia('(prefers-color-scheme: dark)').matches)theme('dark')}catch(e){}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function r(n){return Math.round(Number(n)||0)}

// CallToolResult -> card data: _meta first (has macro goals), else the JSON text the model got
function coerce(res){
  if(!res||typeof res!=='object')return null;
  var m=res._meta&&res._meta['${CARD_META}'];
  if(m&&m.totals)return m;
  var t=res.content&&res.content[0]&&res.content[0].text, j=null;
  try{j=JSON.parse(t)}catch(e){}
  if(!j||!j.day||!j.day.totals)return null;
  return {date:j.day.date,totals:j.day.totals,goal:{kcal:j.day.goal_kcal,p:null,f:null,c:null},
    created:(j.created||[]).map(function(e){return{name:e.name,g:e.g,kcal:e.kcal}}),for_name:j.for_name};
}

function ring(eaten,goal){
  var R=42,C=2*Math.PI*R,share=goal>0?Math.min(eaten/goal,1):0,over=goal>0&&eaten>goal;
  var left=r(goal-eaten);
  return '<div class="ring"><svg width="96" height="96" viewBox="0 0 96 96">'+
    '<circle cx="48" cy="48" r="'+R+'" fill="none" stroke="var(--track)" stroke-width="8"/>'+
    '<circle cx="48" cy="48" r="'+R+'" fill="none" stroke="'+(over?'var(--over)':'var(--accent)')+'" stroke-width="8" stroke-linecap="round" stroke-dasharray="'+(C*share).toFixed(1)+' '+C.toFixed(1)+'"/>'+
    '</svg><div class="n"><b>'+Math.abs(left)+'</b><small>'+(over?T('over'):T('left'))+'</small></div></div>';
}
function macro(key,val,goal){
  var w=goal>0?Math.min(100,val/goal*100):0;
  return '<div class="m"><div class="l"><span>'+T(key)+'</span><b>'+r(val)+(goal>0?' / '+r(goal):'')+' '+T('g')+'</b></div>'+
    '<div class="bar"><i style="width:'+(goal>0?w:0)+'%;background:var(--'+key+')"></i></div></div>';
}
function render(d){
  var t=d.totals,g=d.goal||{},added=(d.created||[]).reduce(function(a,e){return a+(Number(e.kcal)||0)},0);
  var items=(d.created||[]).slice(0,6).map(function(e){
    return '<li><span class="nm">'+esc(e.name)+'</span><span class="v">'+r(e.g)+' '+T('g')+(e.kcal!=null?' · '+r(e.kcal)+' '+T('kcal'):'')+'</span></li>'}).join('');
  var more=(d.created||[]).length>6?'<li class="muted">+'+((d.created.length)-6)+'</li>':'';
  document.getElementById('root').innerHTML='<div class="card"><div class="top">'+ring(t.kcal,g.kcal)+
    '<div class="side"><div class="ttl">'+(d.for_name?T('for')+esc(d.for_name):T('added'))+' +'+r(added)+' '+T('kcal')+' · '+T('day')+' '+r(t.kcal)+' / '+r(g.kcal)+'</div>'+
    '<ul class="items">'+items+more+'</ul></div></div>'+
    '<div class="macros">'+macro('p',t.p,g.p)+macro('f',t.f,g.f)+macro('c',t.c,g.c)+'</div></div>';
  size();
}

var host=window.parent!==window?window.parent:null,seq=0,pending={};
function post(m){try{host&&host.postMessage(m,'*')}catch(e){}}
function size(){var h=Math.ceil(document.documentElement.getBoundingClientRect().height);
  post({jsonrpc:'2.0',method:'ui/notifications/size-changed',params:{width:Math.ceil(window.innerWidth),height:h}})}
function ctx(c){if(!c)return;theme(c.theme);if(c.locale)pickLang(c.locale)}
window.addEventListener('message',function(ev){
  if(host&&ev.source!==host)return;
  var d=ev.data;if(!d||typeof d!=='object')return;
  if(d.id!=null&&d.method===undefined){var p=pending[d.id];if(p){delete pending[d.id];p(d.result||{})}return}
  if(typeof d.method==='string'){
    var pr=d.params||{};
    if(d.method==='ui/notifications/host-context-changed')ctx(pr);
    if(d.method==='ui/notifications/tool-result'){var c=coerce(pr);if(c)render(c);else document.getElementById('root').innerHTML='<div class="card muted">'+T('none')+'</div>'}
    if(d.id!=null)post({jsonrpc:'2.0',id:d.id,result:{}});
  }
});
if(host){
  var id='ft-'+(++seq);
  pending[id]=function(res){ctx(res.hostContext);post({jsonrpc:'2.0',method:'ui/notifications/initialized'})};
  post({jsonrpc:'2.0',id:id,method:'ui/initialize',params:{protocolVersion:'2026-01-26',appInfo:{name:'food-tracker-day-card',version:'1.0.0'},appCapabilities:{}}});
}
if(typeof ResizeObserver!=='undefined')new ResizeObserver(size).observe(document.body);
})();
</script></body></html>`
