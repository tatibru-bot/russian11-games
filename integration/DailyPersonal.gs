/**
 * 11К — личный ежедневный тест. НЕТ собственного doPost/doGet:
 * подключение к существующему QuizBot.gs описано в README-daily-personal.md.
 * Публичный репозиторий содержит только банк заданий, НЕ содержит личных ответов.
 */
var DAILY_BANK_URL_='https://raw.githubusercontent.com/tatibru-bot/russian11-games/main/games/daily-personal/bank.json';
var DAILY_ISSUES_='Персональные — выдачи', DAILY_ANSWERS_='Персональные — ответы';
var DAILY_APP_='https://tatibru-bot.github.io/russian11-games/games/daily-personal/';

function dailyProp_(key) { return PropertiesService.getScriptProperties().getProperty(key)||''; }
function dailyBook_() {
 var id=dailyProp_('DAILY_SHEET_ID')||(typeof E4_MAIN!=='undefined'?E4_MAIN:'');
 if(!id)throw Error('Не определена основная таблица бота (E4_MAIN)');
 return SpreadsheetApp.openById(id);
}
function dailyNow_() { return Utilities.formatDate(new Date(),'Europe/Moscow','yyyy-MM-dd'); }
function dailyTime_(){return Utilities.formatDate(new Date(),'Europe/Moscow','dd.MM.yyyy HH:mm:ss');}
function dailyToken_(){
 var token=dailyProp_('TELEGRAM_BOT_TOKEN')||dailyProp_('DAILY_BOT_TOKEN');
 if(!/^\d{7,}:[\w-]{25,}$/.test(token)) throw Error('Не задан Script Property TELEGRAM_BOT_TOKEN');
 return token;
}
function dailyBank_(){
 var r=UrlFetchApp.fetch(DAILY_BANK_URL_,{muteHttpExceptions:true});
 if(r.getResponseCode()!==200)throw Error('Банк недоступен: HTTP '+r.getResponseCode());
 var bank=JSON.parse(r.getContentText('UTF-8'));
 if(bank.schema!==1||!bank.sections||!bank.sections.orth)throw Error('Неверная версия банка');
 return bank;
}
function dailyIndex_(bank){
 var map={};
 Object.keys(bank.sections).forEach(function(section){
   bank.sections[section].forEach(function(q){if(map[q.id])throw Error('Повтор ID банка: '+q.id);map[q.id]=q;});
 });
 return map;
}
function dailySafeString_(s,n){
 s=String(s===undefined||s===null?'':s).trim();
 return s.length>(n||150)?s.substring(0,n||150):s;
}
function dailyFold_(s){
 return String(s||'').toLocaleLowerCase('ru-RU').replace(/ё/g,'е').replace(/[^a-zа-я0-9]+/g,' ').trim();
}
function dailyKey_(s){return String(s||'').toLowerCase().replace(/ё/g,'е').replace(/\s+/g,'').trim();}
function dailyDigits_(s){return Array.from(new Set((String(s||'').match(/\d+/g)||[]).join('').split(''))).sort().join('');}
function dailySentenceAnswer_(q,answer){
 var text=String(answer||'').trim();
 if(!/^\d+(?:[,;\s]+\d+)*$/.test(text))return false;
 var lists=q.answerLists||[];
 if(!lists.length)return dailyDigits_(text)===dailyDigits_(q.answer);
 return lists.some(function(nums){
   var correct=nums.map(Number);
   if(/[,;\s]/.test(text)){
     var provided=text.split(/[,;\s]+/).filter(Boolean).map(Number);
     return provided.length===correct.length&&
       provided.slice().sort(function(a,b){return a-b;}).join(',')===
       correct.slice().sort(function(a,b){return a-b;}).join(',');
   }
   // Слитная запись допускается, но № 16 не равен номерам № 1 и № 6.
   function recurse(rest,left){
     if(!left.length)return rest==='';
     return left.some(function(n,i){
       var token=String(n);
       return rest.indexOf(token)===0&&recurse(rest.slice(token.length),
         left.filter(function(_,j){return j!==i;}));
     });
   }
   return recurse(text,correct);
 });
}
function dailyEqual_(q,answer){
 if(q.number===26||q.number===21)return dailySentenceAnswer_(q,answer);
 var actual=q.number===4?dailyDigits_(answer):dailyKey_(answer);
 var expect=(q.answers||[q.answer]).map(function(x){return q.number===4?dailyDigits_(x):dailyKey_(x);});
 return expect.some(function(x){return x===actual;});
}
function dailyStudents_(){
 var s=dailyBook_().getSheetByName('Ученики');
 if(!s)throw Error('Не найден лист Ученики');
 return s.getRange(2,1,Math.max(1,s.getLastRow()-1),7).getDisplayValues();
}
function dailyStudent_(userId){
 var row=dailyStudents_().find(function(r){
   return String(r[3])===String(userId)&&r[5]==='Активен'&&Number(r[0])>=1&&Number(r[0])<=13;
 });
 if(!row)throw Error('Личный тест доступен зарегистрированным ученикам 11К');
 return {id:String(userId),name:row[1]};
}
/**
 * Кнопка Telegram Reply Keyboard поддерживает sendData, но НЕ предоставляет
 * подписанного initData. Поэтому выдаём личный случайный тикет только в
 * приватном чате бота и храним привязку в серверном CacheService (2 часа).
 * Пересылать ссылку другим нельзя: тикет является временным ключом доступа.
 */
function dailySession_(ticket){
 if(!/^[0-9a-f-]{36}$/i.test(String(ticket||'')))throw Error('Открой личную кнопку в боте');
 var id=CacheService.getScriptCache().get('DAILY_TICKET_'+ticket);
 if(!id)throw Error('Срок действия кнопки истёк — открой /daily в боте ещё раз');
 return dailyStudent_(id);
}
function dailyHistory_(issues,userId){
 var seen={};
 issues.forEach(function(r){
   if(String(r[1])!==String(userId))return;
   var id=String(r[6]||'');
   if(id&&(!seen[id]||String(r[0])>seen[id]))seen[id]=String(r[0]);
 });
 return seen;
}
function dailyErrorWeights_(book,student){
 var w={};
 function add(label,errors){
   if(!label||errors<=0)return;
   var norm=dailyFold_(label);
   w[norm]=(w[norm]||0)+Math.min(errors,5);
 }
 var sheet=book.getSheetByName('Тренажёры — навыки');
 if(sheet&&sheet.getLastRow()>1){
   var v=sheet.getRange(2,1,Math.min(sheet.getLastRow()-1,5000),13).getDisplayValues();
   v.forEach(function(r){if(String(r[2])===student.id)add(r[7],Number(r[9]));});
 }
 sheet=book.getSheetByName('Навыки — история');
 if(sheet&&sheet.getLastRow()>1){
   var rows=sheet.getRange(2,1,Math.min(sheet.getLastRow()-1,500),10).getDisplayValues();
   rows.forEach(function(r){if(String(r[1])===student.name)add(r[4],Number(r[5]));});
 }
 return w;
}
function dailyWeight_(q,weights){
 var score=0;
 (q.tags||[]).forEach(function(tag){
   var normalized=dailyFold_(tag);
   Object.keys(weights).forEach(function(k){
     if((k===normalized||(normalized.length>=7&&k.indexOf(normalized)>=0)||
       (k.length>=9&&normalized.indexOf(k)>=0)))score+=Math.min(weights[k],7);
   });
 });
 if(q.full){
   var form=dailyFold_(q.full);
   Object.keys(weights).forEach(function(k){
     if(k.indexOf('ошибочное слово')>=0&&k.indexOf(form)>=0)score+=18;
   });
 }
 return Math.min(score,90);
}
function dailyRandomKey_(seed,id){
 var s=seed+'|'+id,h=2166136261;
 for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}
 return (h>>>0)/4294967295;
}
function dailyChoose_(pool,count,seen,weights,seed,usedRules){
 var copy=pool.slice();
 copy.sort(function(a,b){
   // Сначала ошибки, затем ещё не выдававшееся, после исчерпания — давнее.
   var wa=dailyWeight_(a,weights),wb=dailyWeight_(b,weights);
   var sa=seen[a.id]||'',sb=seen[b.id]||'';
   // Не показывать вчерашний номер снова, пока существуют невыданные.
   if(!sa&&sb)return -1;if(sa&&!sb)return 1;
   if(wa!==wb)return wb-wa;
   if(sa!==sb)return sa.localeCompare(sb);
   return dailyRandomKey_(seed,a.id)-dailyRandomKey_(seed,b.id);
 });
 var found=[];
 copy.forEach(function(q){
   if(found.length>=count)return;
   var rule=q.tags&&q.tags.length>1?q.tags[1]:q.rule||q.id;
   if(usedRules&&usedRules[rule])return;
   found.push(q);
   if(usedRules)usedRules[rule]=true;
 });
 return found;
}
function dailySource_(section){
 return {text:'26',norm:'4/7',orth:'9–12',punct:'21',vocab:'словарь'}[section]||'';
}
function dailyRows_(){
 var sheet=dailyBook_().getSheetByName(DAILY_ISSUES_);
 if(!sheet)throw Error('Не найден лист '+DAILY_ISSUES_);
 return {sheet:sheet,rows:sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,14).getDisplayValues():[]};
}
function dailyIssue_(student,day){
 var lock=LockService.getScriptLock();
 if(!lock.tryLock(20000))throw Error('Система занята: повтори открытие через несколько секунд');
 try{
   var book=dailyBook_(),bank=dailyBank_(),idx=dailyIndex_(bank),previous=dailyRows_(),testId='D'+day.replace(/-/g,'')+'-'+student.id;
   var existing=previous.rows.filter(function(r){return String(r[1])===student.id&&String(r[3])===testId;});
   if(existing.length){
     var old=existing.map(function(r){return {section:r[4],task:idx[r[6]]};}).filter(function(x){return x.task;});
     if(old.length) return {testId:testId,date:day,items:old};
   }
   var seen=dailyHistory_(previous.rows,student.id),weights=dailyErrorWeights_(book,student);
   var seq=[],salt=testId;
   [['text',1],['norm',1],['orth',10],['punct',1],['vocab',10]].forEach(function(item){
     var section=item[0],cnt=item[1],pool=bank.sections[section],choice=dailyChoose_(pool,cnt,seen,weights,salt+'|'+section,section==='orth'?{}:null);
     if(choice.length!==cnt)throw Error('Не хватает заданий в разделе '+section);
     choice.forEach(function(q){seq.push({section:section,task:q});});
   });
   var now=dailyTime_(),rows=seq.map(function(x){
     var q=x.task;
     return [day,student.id,student.name,testId,x.section,dailySource_(x.section),q.id,
       (q.tags||[])[0]||q.rule||'',dailyWeight_(q,weights)>0?'По личным ошибкам':'Закрепление',
       now,'Выдано','bank-1','Да',''];
   });
   var start=previous.sheet.getLastRow()+1;
   if(start+rows.length-1>previous.sheet.getMaxRows())throw Error('Закончились строки листа выдач');
   previous.sheet.getRange(start,1,rows.length,14).setValues(rows);
   SpreadsheetApp.flush();
   return {testId:testId,date:day,items:seq};
 }finally{lock.releaseLock();}
}
function dailyBrowserItems_(seq){
 return seq.items.map(function(x){
   var q=x.task;
   // Убираем происхождение, причину выбора, имя ребёнка, историю ошибок.
   return {id:q.id,section:x.section,number:q.number,prompt:q.prompt||'Вставь пропущенную букву.',
      lines:q.lines||null,choices:q.choices||null,masked:q.masked||null,full:q.full||null,
      answer:q.answer,answers:q.answers||null,answerLists:q.answerLists||null,explanation:q.explanation||null};
 });
}
function dailyJsonp_(cb,data){
 var callback=/^[a-zA-Z_$][\w$]{0,60}$/.test(String(cb||''))?cb:'__dailyResult';
 var text=callback+'('+JSON.stringify(data).replace(/<\/script/gi,'<\\/script')+');';
 return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JAVASCRIPT);
}
/** Вызывать из существующего doGet(e): if(e.parameter.daily==='1')return dailyHttp_(e); */
function dailyHttp_(e){
 var p=e&&e.parameter||{};
 try{
   if(p.daily!=='1'||p.action!=='issue')throw Error('Неизвестное действие');
   var student=dailySession_(p.ticket);
   var issued=dailyIssue_(student,dailyNow_());
   return dailyJsonp_(p.callback,{ok:true,testId:issued.testId,date:issued.date,
     items:dailyBrowserItems_(issued)});
 }catch(err){
   console.error('DAILY_ISSUE '+String(err));
   return dailyJsonp_(p.callback,{ok:false,error:String(err.message||err)});
 }
}
function dailyApi_(method,args){
 var r=UrlFetchApp.fetch('https://api.telegram.org/bot'+dailyToken_()+'/'+method,{
   method:'post',contentType:'application/json',payload:JSON.stringify(args),muteHttpExceptions:true
 });
 if(r.getResponseCode()!==200)throw Error('Telegram '+method+' HTTP '+r.getResponseCode()+': '+r.getContentText().slice(0,150));
}
function dailyWebUrl_(){
 var endpoint=dailyProp_('DAILY_EXEC_URL')||dailyProp_('QUIZ_WEBAPP_URL');
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(endpoint))
   throw Error('Не найден QUIZ_WEBAPP_URL (или DAILY_EXEC_URL) для работающего Apps Script');
 return DAILY_APP_+'?api='+encodeURIComponent(endpoint);
}
function dailyShowButton_(chatId,userId){
 dailyStudent_(userId); // Не выдаём тест гостям и случайным подписчикам.
 var ticket=Utilities.getUuid();
 CacheService.getScriptCache().put('DAILY_TICKET_'+ticket,String(userId),7200);
 dailyApi_('sendMessage',{chat_id:chatId,text:'🧩 Твой личный тест дня: 5 разделов по результатам предыдущих работ. Открой кнопку ниже. Не пересылай личную ссылку другим.',
   reply_markup:{keyboard:[[{text:'🧩 Открыть тест дня',web_app:{url:dailyWebUrl_()+'&ticket='+ticket}}]],resize_keyboard:true,one_time_keyboard:true}});
}

/** Каждый раздел даёт до одного балла: максимальный результат за день 5. */
function dailyGrade5_(rows){
 var expected={text:1,norm:1,orth:10,punct:1,vocab:10},counts={},right={};
 Object.keys(expected).forEach(function(k){counts[k]=0;right[k]=0;});
 rows.forEach(function(r){
   var section=String(r[4]||''),ok=Number(r[8]);
   if(!(section in expected))return;
   counts[section]++;
   if(ok===1)right[section]++;
 });
 if(!Object.keys(expected).every(function(k){return counts[k]===expected[k];}))return null;
 var score=Object.keys(expected).reduce(function(sum,k){return sum+right[k]/expected[k];},0);
 return Math.round(score*10)/10;
}
function dailyScoreText_(score){
 return (Math.round(score*10)/10).toFixed(1).replace('.',',').replace(/,0$/,'');
}
/**
 * 23 ответа на каждый законченный вариант. Для одного календарного дня
 * учитываем лучший завершённый подход, но только один тест в счётчике.
 */
function dailyJournalAggregate_(rows){
 var attempts={};
 rows.forEach(function(r){
   var uid=String(r[1]||''),test=String(r[2]||''),attempt=String(r[3]||'');
   if(!/^\d{5,15}$/.test(uid)||!/^D\d{8}-\d{5,15}$/.test(test)||!attempt)return;
   if(test.split('-')[1]!==uid)return;
   var key=uid+'|'+test+'|'+attempt;
   (attempts[key]||(attempts[key]=[])).push(r);
 });
 var byDay={};
 Object.keys(attempts).forEach(function(key){
   var parts=key.split('|'),uid=parts[0],test=parts[1],records=attempts[key];
   var unique={};records.forEach(function(r){unique[String(r[5])]=true;});
   if(Object.keys(unique).length!==23||records.length!==23)return;
   var score=dailyGrade5_(records);
   if(score===null)return;
   var k=uid+'|'+test;
   if(!byDay[k]||score>byDay[k].score)byDay[k]={uid:uid,score:score};
 });
 var result={};
 Object.keys(byDay).forEach(function(k){
   var value=byDay[k],state=result[value.uid]||(result[value.uid]={sum:0,count:0});
   state.sum+=value.score;
   state.count++;
 });
 return result;
}
function dailyJournalId_(){return dailyProp_('DAILY_JOURNAL_ID');}
/**
 * Меняем исключительно V27:V39 листа 'Русский язык ' Журнала 11К.
 * Никаких изменений в остальных предметах, вкладках и оценках.
 */
function dailySyncJournal_(){
 var id=dailyJournalId_();
 if(!id)throw Error('Сначала добавь в Script Properties DAILY_JOURNAL_ID');
 var lock=LockService.getScriptLock();
 if(!lock.tryLock(1000))throw Error('Синхронизация журнала занята');
 try{
   var journal=SpreadsheetApp.openById(id).getSheetByName('Русский язык ');
   if(!journal)throw Error('Не найден лист «Русский язык » с пробелом в конце');
   if(String(journal.getRange('V26').getDisplayValue())!=='Ежедневные тесты на ошибки')
     throw Error('Неверный заголовок V26: журнал не изменён');
   var byName={};
   dailyStudents_().filter(function(r){
     return r[5]==='Активен'&&Number(r[0])>=1&&Number(r[0])<=13;
   }).forEach(function(r){byName[dailyFold_(r[1])]=String(r[3]);});
   var s=dailyBook_().getSheetByName(DAILY_ANSWERS_);
   if(!s)throw Error('Не найден лист персональных ответов');
   var rows=s.getLastRow()>1?s.getRange(2,1,s.getLastRow()-1,14).getDisplayValues():[];
   var summary=dailyJournalAggregate_(rows),names=journal.getRange('A27:A39').getDisplayValues();
   var vals=names.map(function(row){
     var uid=byName[dailyFold_(row[0])];
     if(!uid)throw Error('Неизвестный ученик в строке журнала: '+String(row[0]));
     var stats=summary[uid];
     return [stats?dailyScoreText_(stats.sum/stats.count)+' ('+stats.count+')':'—'];
   });
   var area=journal.getRange('V27:V39'),old=area.getDisplayValues();
   var changed=vals.some(function(row,i){return row[0]!==String(old[i][0]||'');});
   if(changed){area.setValues(vals);SpreadsheetApp.flush();}
   console.log('DAILY_JOURNAL synced changed='+changed);
   return {changed:changed,rows:vals};
 }finally{lock.releaseLock();}
}

function dailySubmit_(message,p){
 var student=dailyStudent_(message.from.id);
 if(!/^D\d{8}-\d{5,15}$/.test(String(p.testId||'')))throw Error('Неверный ID теста');
 if(!/^[\w-]{8,90}$/.test(String(p.attemptId||'')))throw Error('Неверный ID попытки');
 if(!Array.isArray(p.answers)||p.answers.length>40)throw Error('Некорректное число ответов');
 var lock=LockService.getScriptLock();
 if(!lock.tryLock(20000))throw Error('Отправка занята, повтори позже');
 try{
   var book=dailyBook_(),sheet=book.getSheetByName(DAILY_ANSWERS_),issues=dailyRows_().rows;
   if(!sheet)throw Error('Не найден лист '+DAILY_ANSWERS_);
   var rows=issues.filter(function(r){return String(r[1])===student.id&&String(r[3])===p.testId;});
   if(!rows.length)throw Error('Не найден выданный ученику тест');
   var seenAnswers={},anyFilled=false;
   p.answers.forEach(function(a){
     if(!a||typeof a.id!=='string'||typeof a.value!=='string'||a.value.length>120||seenAnswers[a.id])
       throw Error('Некорректный ответ');
     seenAnswers[a.id]=a.value;anyFilled=true;
   });
   if(!anyFilled)throw Error('Нет ответов');
   var bank=dailyBank_(),index=dailyIndex_(bank),sheetRows=sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,14).getDisplayValues():[];
   var dup=sheetRows.filter(function(r){return String(r[1])===student.id&&String(r[2])===p.testId&&String(r[3])===p.attemptId;});
   if(dup.length)return {repeat:true,correct:dup.reduce(function(s,r){return s+Number(r[8]||0)},0),total:dup.length,grade5:dailyGrade5_(dup)};
   var asked=rows.map(function(r){return {section:r[4],id:r[6],q:index[r[6]]};});
   if(asked.some(function(x){return !x.q}))throw Error('Задание отсутствует в актуальной базе');
   var now=dailyTime_(),correct=0;
   var writes=asked.map(function(x){
     var v=dailySafeString_(seenAnswers[x.id]||'',120),ok=dailyEqual_(x.q,v)?1:0;
     correct+=ok;
     return [now,student.id,p.testId,p.attemptId,x.section,x.id,v,String(x.q.answer),ok,ok,
       'Проверка ключом банка','Telegram Mini App','bank-1',now];
   });
   if(sheet.getLastRow()+writes.length>sheet.getMaxRows())throw Error('Закончились строки листа ответов');
   sheet.getRange(sheet.getLastRow()+1,1,writes.length,14).setValues(writes);
   SpreadsheetApp.flush();
   return {repeat:false,correct:correct,total:asked.length,grade5:dailyGrade5_(writes)};
 }finally{lock.releaseLock();}
}
/**
 * Вызов из QuizBot.gs внутри doPost после проверки webhook key:
 * if(dailyHandleUpdate_(incoming)) return ContentService.createTextOutput('OK');
 * Не перехватывает другие игровые результаты.
 */
function dailyHandleUpdate_(update){
 var m=update&&update.message;if(!m)return false;
 if(m.web_app_data&&m.web_app_data.data){
   var p;try{p=JSON.parse(m.web_app_data.data)}catch(_){return false;}
   if(!p||p.type!=='daily_result')return false;
   var summary=dailySubmit_(m,p),journalStatus='';
   try{dailySyncJournal_();journalStatus=' Журнал обновлён.';}
   catch(journalErr){
     console.error('DAILY_JOURNAL_PENDING '+String(journalErr));
     journalStatus=' Ответы сохранены в боте; журнал ожидает синхронизации.';
   }
   dailyApi_('sendMessage',{chat_id:m.chat.id,text:
     '🧩 Тест сохранён: '+summary.correct+' / '+summary.total+
     '. Балл из 5: '+dailyScoreText_(summary.grade5)+
     (summary.repeat?' (та же попытка)':'')+'.'+journalStatus});
   return true;
 }
 if(m.chat&&m.chat.type==='private'&&/^\/(?:daily(?:@\w+)?|start(?:@\w+)?\s+daily)\s*$/i.test(String(m.text||''))){
   dailyShowButton_(m.chat.id,m.from.id);return true;
 }
 return false;
}
function dailyChannelPost_(){
 var channel=dailyProp_('DAILY_CHANNEL_ID')||(typeof E4_CHANNEL!=='undefined'?E4_CHANNEL:'');
 if(!channel)throw Error('Установи DAILY_CHANNEL_ID в Script Properties');
 dailyApi_('sendMessage',{chat_id:channel,text:'🧩 Тест дня — 11 «К»\nСегодня у каждого свой вариант по прежним ошибкам: текст, нормы, орфография, пунктуация и 10 словарных слов.',
  reply_markup:{inline_keyboard:[[{text:'Открыть мой тест',url:'https://t.me/russian11_island_bot?start=daily'}]]}});
}
function dailyInstallSchedule_(){
 var name='dailyChannelPost_';
 if(ScriptApp.getProjectTriggers().some(function(t){return t.getHandlerFunction()===name;}))
   throw Error('Триггер уже существует');
 if(!dailyJournalId_())throw Error('Укажи DAILY_JOURNAL_ID до включения расписания');
 ScriptApp.newTrigger(name).timeBased().atHour(18).nearMinute(0).everyDays(1).inTimezone('Europe/Moscow').create();
 if(!ScriptApp.getProjectTriggers().some(function(t){return t.getHandlerFunction()==='dailySyncJournal_';}))
   ScriptApp.newTrigger('dailySyncJournal_').timeBased().everyHours(3).create();
 console.log('Приглашение ежедневно около 18:00 МСК, плюс повторная синхронизация журнала.');
}
function dailyRemoveSchedule_(){
 ScriptApp.getProjectTriggers().filter(function(t){return ['dailyChannelPost_','dailySyncJournal_'].indexOf(t.getHandlerFunction())>=0;})
 .forEach(function(t){ScriptApp.deleteTrigger(t);});
}
function dailyHealth_(){
 var book=dailyBook_();
 console.log('Лист выдач: '+Boolean(book.getSheetByName(DAILY_ISSUES_)));
 console.log('Лист ответов: '+Boolean(book.getSheetByName(DAILY_ANSWERS_)));
 console.log('Банк: '+dailyBank_().sections.orth.length+' орфографических словоформ');
 console.log('Настроен Telegram-токен: '+Boolean(dailyProp_('TELEGRAM_BOT_TOKEN')||dailyProp_('DAILY_BOT_TOKEN')));
 console.log('Настроен URL Web App: '+Boolean(dailyProp_('QUIZ_WEBAPP_URL')||dailyProp_('DAILY_EXEC_URL')));
 console.log('Настроен журнал: '+Boolean(dailyJournalId_()));
 console.log('Триггеры рассылки: '+ScriptApp.getProjectTriggers().filter(function(t){return t.getHandlerFunction()==='dailyChannelPost_';}).length);
 console.log('Триггеры синхронизации журнала: '+ScriptApp.getProjectTriggers().filter(function(t){return t.getHandlerFunction()==='dailySyncJournal_';}).length);
}

/* PUBLIC entry points for Apps Script editor. Functions ending '_' are hidden. */
function dailyHealthCheck(){ return dailyHealth_(); }
function dailyJournalSync(){ return dailySyncJournal_(); }
function dailyPostInvite(){ return dailyChannelPost_(); }
function dailyInstall(){ return dailyInstallSchedule_(); }
function dailyPause(){ return dailyRemoveSchedule_(); }
