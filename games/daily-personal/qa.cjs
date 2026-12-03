const fs=require('node:fs'), assert=require('node:assert/strict'),vm=require('node:vm');
const root=__dirname;
const bank=JSON.parse(fs.readFileSync(root+'/bank.json','utf8'));
const page=fs.readFileSync(root+'/index.html','utf8');
const gs=fs.readFileSync(root+'/../../integration/DailyPersonal.gs','utf8');
assert.equal(bank.schema,1);
const limit={text:30,norm:12,orth:100,punct:30,vocab:25};
const all=[];
for(const [k,count] of Object.entries(limit)){
 assert(bank.sections[k].length>=count,k+' size');
 for(const q of bank.sections[k]){
   assert(q.id,'missing id in '+k);all.push(q.id);
   assert(q.answer!==undefined&&q.answer!=='',k+' missing answer '+q.id);
   if(k==='orth'||k==='vocab'){
     assert.equal((q.masked.match(/\.\./g)||[]).length,1,'one-letter blank '+q.id);
     assert(/^[а-яёъь]$/.test(q.answer),q.id+' unexpected answer');
     assert(q.full,'missing full form: '+q.id);
   }else if(k==='text'||k==='punct'){
     assert(q.lines.length>=2,'missing sentences: '+q.id);
     assert(q.lines.every(r=>Array.isArray(r)&&r.length===2),'bad lines '+q.id);
   }else if(k==='norm'){
     assert.equal(q.choices.length,5,'norm needs 5 choices: '+q.id);
   }
 }
}
assert.equal(new Set(all).size,all.length,'all task ids must be unique');
assert(!page.includes('Почему выбрано')&&!page.includes('Запасная подборка'),'no teacher notes in student page');
assert(page.includes("ticket")&&!page.includes('initData='+encodeURIComponent('auth')),'session token based access');
assert(page.includes("sendData(message)"),'submit to Telegram via keyboard');
assert(page.includes("r11:daily:personal:"),'local draft and report storage');
assert(gs.includes('Персональные — выдачи')&&gs.includes('Персональные — ответы'),'two private sheets');
assert(gs.includes('dailyStudent_')&&gs.includes('DAILY_TICKET_'),'private ticket validation');
assert(gs.includes('LockService.getScriptLock()'),'race protection');
assert(gs.includes('dailyChannelPost_'),'daily channel publishing');
assert(!gs.includes('function doPost(')&&!gs.includes('function doGet('),'must not override existing bot routes');
const script=page.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
assert(script,'main application script missing');
new Function(script[1]);
new Function(gs);
const context={};vm.createContext(context);vm.runInContext(gs,context);
assert.equal(context.dailyDigits_('6,1,1'),'16');
assert.equal(context.dailyEqual_({number:21,answer:'13'},'3 1'),true);
assert.equal(context.dailyEqual_({number:7,answer:'звучный'},'ЗВУЧНЫЙ'),true);
assert.equal(context.dailyEqual_({number:12,answer:'ю'},'я'),false);
assert.equal(context.dailyEqual_({number:26,answer:'16',answerLists:[[16]]},'16'),true);
assert.equal(context.dailyEqual_({number:26,answer:'16',answerLists:[[16]]},'1,6'),false,'16 is not 1 and 6');
assert.equal(context.dailyEqual_({number:21,answer:'13',answerLists:[[1,3]]},'3,1'),true);
assert.equal(context.dailyEqual_({number:21,answer:'13',answerLists:[[1,3]]},'31'),true);
assert.equal(context.dailyEqual_({number:21,answer:'13',answerLists:[[1,3]]},'13'),true);

const fake=[{id:'A',tags:['rule']},{id:'B',tags:['rule']},{id:'C',tags:['rule']}];
const ranked=context.dailyChoose_(fake,1,{A:'2026-11-11'},{},'x');
assert.notEqual(ranked[0].id,'A','must prefer unseen tasks');
const chosen=context.dailyChoose_(bank.sections.orth,10,{},{},'demo',{});
assert.equal(chosen.length,10,'10 spelling words');
assert.equal(new Set(chosen.map(q=>q.tags?.[1]||q.rule)).size,10,'10 different spelling rules');
console.log('DAILY QA PASS '+JSON.stringify(Object.fromEntries(Object.entries(limit).map(([k])=>[k,bank.sections[k].length]))));
