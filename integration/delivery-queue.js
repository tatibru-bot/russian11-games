/* R11 durable Telegram delivery queue v1. Completed payloads survive Mini App closure.
   sendData acknowledges only handoff to Telegram, NOT acceptance by the bot. */
(function(){
'use strict';
const getApp=()=>window.Telegram&&window.Telegram.WebApp;
const storageKey=()=>{const app=getApp(),id=app&&app.initDataUnsafe&&app.initDataUnsafe.user&&app.initDataUnsafe.user.id;return 'r11:delivery:v1:'+String(id||'browser')};
const maxItems=400;
const read=()=>{try{const v=JSON.parse(localStorage.getItem(storageKey())||'[]');return Array.isArray(v)?v:[]}catch(_){return []}};
const save=x=>{try{localStorage.setItem(storageKey(),JSON.stringify(x));return true}catch(_){return false}};
const validate=payload=>{const p=typeof payload==='string'?JSON.parse(payload):payload;
if(!p||p.v!==1||!['game_result','skill_result'].includes(p.type)||!p.gameId||!p.attemptId)throw Error('Некорректный отчёт');
const data=JSON.stringify(p);if(new TextEncoder().encode(data).length>4096)throw Error('Отчёт превышает лимит Telegram (4096 байт)');
return {p,data}};
let open=false;
function enqueue(payload){
const {p,data}=validate(payload),list=read(),key=String(p.gameId)+':'+String(p.attemptId);
let item=list.find(x=>x.key===key);
if(!item){if(list.length>=maxItems)throw Error('Архив отчётов заполнен. Проверь сохранение прежних результатов с преподавателем, прежде чем удалять их.');item={key,gameId:p.gameId,attemptId:p.attemptId,type:p.type,data,createdAt:new Date().toISOString(),lastTriedAt:null,tries:0};list.push(item)}
else item.data=data;
if(!save(list))throw Error('Не удалось сохранить отчёт на этом устройстве');
render();return data;
}
function sendData(payload){
const data=enqueue(payload);
const app=getApp();
if(!app||typeof app.sendData!=='function'||app.platform==='unknown')throw Error('Открой тренажёр через кнопку Telegram-бота');
if(app.initDataUnsafe&&app.initDataUnsafe.query_id)throw Error('Этот способ открытия Telegram не поддерживает отправку отчёта. Открой игру из кнопки бота');
const p=JSON.parse(data),list=read(),item=list.find(x=>x.key===p.gameId+':'+p.attemptId);
if(item){item.lastTriedAt=new Date().toISOString();item.tries=(item.tries||0)+1;save(list)}
render();
app.sendData(data);
return true;
}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}

const menuSelectors={"ege10-pristavgrad":".homeRight","ege11-cauldron":"#screen .home","ege12-celuyu-milaya":"#screen .homeFoot","ege9-roots":"#start-exam","hospital":"#start:not(.hidden) .startContent","legopunkt":"#root .welcome","morphoscope":"#app .hero","paronimoskop":"#home.active","slovar11":"#screen-menu.active","tr21-colon":".menu-wrap","tr21-comma":".menu-wrap","tr21-dash":".menu-wrap","tr22-base":"#intro:not(.hidden) .introCard","tr26-links":"#main .menu","tr8-01":"#r11-start:not([hidden])","tr8-02":"#r11-start:not([hidden])"};
function menuHost(){
 const game=(location.pathname.match(/\/games\/([^/]+)/)||[])[1],selector=menuSelectors[game];
 if(!selector)return null;
 const el=document.querySelector(selector);
 if(!el||el.closest('[hidden],.hidden'))return null;
 if(game==='ege9-roots')return el.closest('.menu')?.parentElement||null;
 if(game==='ege12-celuyu-milaya')return el.parentElement;
 if(game==='legopunkt'||game==='morphoscope')return el.parentElement;
 return el;
}
let toggle=null,panel=null,observer=null;
function mount(){
 if(toggle)return;
 toggle=document.createElement('button');toggle.id='r11-delivery-toggle';toggle.type='button';toggle.setAttribute('aria-controls','r11-delivery-panel');toggle.setAttribute('aria-expanded','false');
 toggle.style.cssText='display:block;position:static;align-self:stretch;flex:0 0 auto;width:100%;max-width:100%;min-height:44px;margin:8px 0 4px;padding:8px 12px;background:#273b4a;color:white;border:1px solid #fff8;border-radius:12px;font:600 14px system-ui;box-sizing:border-box;cursor:pointer';
 panel=document.createElement('section');panel.id='r11-delivery-panel';panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Сохранённые отчёты');panel.hidden=true;
 panel.style.cssText='display:none;position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(420px,calc(100vw - 32px));max-height:70vh;max-height:min(70vh,calc(100dvh - 100px));overflow:auto;z-index:2147483000;background:#202437;color:#fff;border:1px solid #999;border-radius:12px;padding:16px;font:13px/1.5 system-ui;box-sizing:border-box;box-shadow:0 10px 30px #0009';
 toggle.addEventListener('click',()=>{if(!menuHost())return;open=!open;render();if(open)panel.querySelector('button[data-r11="close"]')?.focus()});
 panel.addEventListener('click',ev=>{const btn=ev.target.closest('button[data-r11]');if(!btn)return;
 const action=btn.dataset.r11,key=btn.dataset.key,item=read().find(x=>x.key===key);
 if(action==='close'){open=false;render();toggle.focus();return}
 if(action==='send'&&item){try{sendData(item.data)}catch(err){alert(err.message||String(err))}}
 if(action==='delete'&&item&&confirm('Удалить локальную копию отчёта? Сначала проверь запись в статистике бота.')){save(read().filter(x=>x.key!==key));render()}
 });
 document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&open){open=false;render();if(toggle.isConnected)toggle.focus()}});
 document.body.appendChild(panel);
 observer=new MutationObserver(()=>syncMenu());
 observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden']});
 syncMenu();
}
function syncMenu(){
 if(!toggle||!panel)return;
 const host=menuHost();
 if(!host){if(toggle.isConnected)toggle.remove();if(open){open=false;render()}return;}
 if(toggle.parentElement!==host){host.appendChild(toggle);open=false;render()}
}
function render(){
 if(!toggle||!panel)return;
 const items=read(),label='📨 Отчёты'+(items.length?' · '+items.length:'');
 if(toggle.textContent!==label)toggle.textContent=label;
 const visible=!!(open&&menuHost()&&toggle.isConnected);
 toggle.setAttribute('aria-expanded',String(visible));if(panel.hidden===visible)panel.hidden=!visible;panel.style.display=visible?'block':'none';
 if(!visible)return;
 panel.innerHTML='<strong>Сохранённые отчёты</strong> <button type="button" data-r11="close" style="float:right;min-height:40px">✕</button><p>«Отправлено» не означает «записано». Проверь результат в боте; повторная отправка того же ID не должна создавать дубль.</p>'+
 (items.length?items.slice().reverse().map(x=>'<div style="border-top:1px solid #8885;padding:8px 0"><b>'+esc(x.gameId)+'</b> · '+esc(x.type)+'<div>'+esc(new Date(x.createdAt).toLocaleString('ru-RU'))+' · '+(x.tries?'передавали '+x.tries+' р.':'ещё не передавали')+'</div><button type="button" data-r11="send" data-key="'+esc(x.key)+'">📩 Отправить повторно</button> <button type="button" data-r11="delete" data-key="'+esc(x.key)+'">Удалить копию</button></div>').join(''):'<p>Пока нет сохранённых отправок.</p>');
}
window.R11Delivery={sendData,enqueue,getPending:read};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();