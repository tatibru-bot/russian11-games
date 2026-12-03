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

/* Simulated Google Sheets integration: 23 issued tasks, stable same-day ID, no duplicates. */
function mockSheet(){
 const rows=[];
 return {
   rows,
   getLastRow:()=>rows.length+1,
   getMaxRows:()=>15000,
   getRange:(r,c,h,w)=>({
     getDisplayValues:()=>rows.slice(r-2,r-2+h).map(x=>x.slice(0,w).map(String)),
     setValues:(data)=>{assert.equal(r,rows.length+2);data.forEach(x=>rows.push(x));}
   })
 };
}
const issueSheet=mockSheet(),answerSheet=mockSheet();
const workbook={
 getSheetByName:(name)=>name==='Персональные — выдачи'?issueSheet:
                     name==='Персональные — ответы'?answerSheet:null
};
context.dailyBook_=()=>workbook;
context.dailyBank_=()=>bank;
context.dailyErrorWeights_=()=>({'личные местоимения':2,'безударные окончания глаголов':4});
context.dailyTime_=()=>('03.12.2026 20:00:00');
context.dailyStudent_=(id)=>({id:String(id),name:'QA Student'});
context.LockService={getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>true})};
context.SpreadsheetApp={flush:()=>true};
const student={id:'123456789',name:'QA Student'};
const first=context.dailyIssue_(student,'2026-12-03');
assert.equal(first.items.length,23);
assert.equal(issueSheet.rows.length,23);
const repeat=context.dailyIssue_(student,'2026-12-03');
assert.equal(repeat.items.map(x=>x.task.id).join('|'),first.items.map(x=>x.task.id).join('|'));
assert.equal(issueSheet.rows.length,23,'no same-day duplicate issue');
const a=first.items.map(x=>({id:x.task.id,value:String(x.task.answer)}));
const sent={type:'daily_result',testId:first.testId,attemptId:'mock-attempt-123456',answers:a};
const msg={from:{id:student.id},chat:{id:student.id}};
const saved=context.dailySubmit_(msg,sent);
assert.equal(saved.total,23);assert.equal(saved.correct,23);
assert.equal(answerSheet.rows.length,23);
const savedAgain=context.dailySubmit_(msg,sent);
assert.equal(savedAgain.repeat,true);
assert.equal(answerSheet.rows.length,23,'no duplicate result rows');
const next=context.dailyIssue_(student,'2026-12-04');
assert.equal(next.items.length,23);
assert.notEqual(next.items.map(x=>x.task.id).join('|'),first.items.map(x=>x.task.id).join('|'));
assert.equal(issueSheet.rows.length,46);

console.log('DAILY QA PASS '+JSON.stringify(Object.fromEntries(Object.entries(limit).map(([k])=>[k,bank.sections[k].length]))));
