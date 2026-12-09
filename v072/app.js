const tg=window.Telegram?.WebApp;
if(tg){try{tg.ready();tg.expand()}catch{}}
const hashParams=new URLSearchParams(location.hash.replace(/^#/,''));
const initData=tg?.initData||hashParams.get('tgWebAppData')||'';
const $=id=>document.getElementById(id);
let currentSuggestionSet=null;
let lastRenderedState=null;
let actionBusy=false;
let actionQueue=Promise.resolve();
const stableUi=location.hostname==='nezam-primer.github.io';
const TARGET_RAW='https://gist.githubusercontent.com/nezam-primer/d69a62e6102246fcdb5dd9675468051e/raw/primer-planner-target.json';
let transportTargets=[];
let preferredTarget='';
let targetsFetchedAt=0;
const LOCAL_TARGET='http://127.0.0.1:19984';
let localEnabled=false;
let localPermissionState='unknown';

function validTarget(u){
 const s=String(u||'');
 return /^https:\/\/[a-z0-9]+\.app\.lhr\.life\/?$/i.test(s)||
  /^https:\/\/[a-z0-9-]+\.(?:run\.pinggy-free\.link|free\.pinggy\.net|a\.pinggy\.link)\/?$/i.test(s);
}
function normalizeTarget(u){return String(u||'').replace(/\/$/,'')}
const bootParams=new URLSearchParams(location.search);
const bootTargets=[bootParams.get('a'),bootParams.get('b')].map(normalizeTarget).filter(validTarget);
try{
 const cached=JSON.parse(localStorage.getItem('primer_transport_targets_v1')||'null');
 const cachedUrls=Array.isArray(cached?.urls)?cached.urls.map(normalizeTarget).filter(validTarget):[];
 transportTargets=[...new Set([...bootTargets,...cachedUrls])];
 preferredTarget=normalizeTarget(bootTargets[0]||cached?.preferred||transportTargets[0]||'');
 if(transportTargets.length)targetsFetchedAt=Number(cached?.savedAt)||0;
}catch{transportTargets=[...new Set(bootTargets)];preferredTarget=transportTargets[0]||'';if(bootTargets.length)targetsFetchedAt=Date.now()}
async function refreshTargets(force=false){
 if(!stableUi)return [];
 if(!force&&transportTargets.length&&Date.now()-targetsFetchedAt<60000)return transportTargets;
 const r=await fetch(TARGET_RAW+'?t='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(3500)});
 if(!r.ok)throw new Error('REGISTRY_HTTP_'+r.status);
 const x=await r.json();
 const urls=[...(Array.isArray(x.urls)?x.urls:[]),x.url].map(normalizeTarget).filter(validTarget);
 transportTargets=[...new Set(urls)];targetsFetchedAt=Date.now();
 if(!preferredTarget||(preferredTarget!==LOCAL_TARGET&&!transportTargets.includes(preferredTarget)))preferredTarget=transportTargets[0]||'';
 try{localStorage.setItem('primer_transport_targets_v1',JSON.stringify({urls:transportTargets,preferred:preferredTarget,savedAt:Date.now()}))}catch{}
 return transportTargets;
}
async function transportFetch(path,opt={},requestId=''){
 if(!stableUi)return fetch(path,{...opt,cache:'no-store'});
 const attempt=async(base)=>{
  const ctrl=new AbortController();
  let host='';try{host=new URL(base).hostname}catch{}
  const isLocal=base===LOCAL_TARGET;
  const timeoutMs=isLocal?2200:(/pinggy/i.test(host)?12000:4500);
  const timer=setTimeout(()=>ctrl.abort(),timeoutMs);
  try{
   const headers={...(opt.headers||{})};
   if(requestId)headers['x-primer-request-id']=requestId;
   try{if(/pinggy/i.test(new URL(base).hostname))headers['x-pinggy-no-screen']='true'}catch{}
   const fetchOpt={...opt,headers,signal:ctrl.signal,cache:'no-store'};
   if(isLocal)fetchOpt.targetAddressSpace='loopback';
   const r=await fetch(base+path,fetchOpt);
   if([502,503,504].includes(r.status))throw new Error('HTTP_'+r.status);
   if(String(opt.method||'GET').toUpperCase()==='GET'&&!r.ok)throw new Error('HTTP_'+r.status);
   if(String(opt.method||'GET').toUpperCase()==='GET'&&path.startsWith('/api/')){const v=await r.clone().json().catch(()=>null);if(!v||v.ok!==true)throw Error('INVALID_BACKEND_RESPONSE')}
   return {r,base};
  }finally{clearTimeout(timer)}
 };
 const trySet=async(force=false)=>{
  const urls=await refreshTargets(force).catch(()=>transportTargets);
  const ordered=[preferredTarget,...(localEnabled?[LOCAL_TARGET]:[]),...urls].filter(u=>u===LOCAL_TARGET?localEnabled:validTarget(u)).filter((u,i,a)=>a.indexOf(u)===i);
  if(!ordered.length)throw new Error('BACKEND_UNAVAILABLE');
  const method=String(opt.method||'GET').toUpperCase();
  if(method==='GET'&&ordered.length>1){
   const winner=await Promise.any(ordered.map(async base=>{const x=await attempt(base);if(!x.r.ok||!String(x.r.headers.get('content-type')||'').includes('application/json'))throw Error('INVALID_BACKEND_RESPONSE');const body=await x.r.clone().json();if(body.ok!==true)throw Error('BACKEND_NOT_OK');if(path==='/api/state'&&Number(body.state?.last_event_seq)<Number(lastRenderedState?.last_event_seq||0))throw Error('STALE_BACKEND_STATE');return x}));
   preferredTarget=winner.base;
   try{localStorage.setItem('primer_transport_targets_v1',JSON.stringify({urls:transportTargets,preferred:preferredTarget,savedAt:Date.now()}))}catch{}
   return winner.r;
  }
  if(method!=='GET'){const chosen=ordered[0];return (await attempt(chosen)).r;}
  let last=null;
  for(const base of ordered){
   try{const x=await attempt(base);preferredTarget=x.base;return x.r}catch(e){last=e}
  }
  throw last||new Error('BACKEND_UNAVAILABLE');
 };
 if(String(opt.method||'GET').toUpperCase()!=='GET')return trySet(false);try{return await trySet(false)}catch{return await trySet(true)}
}

function setFeedback(state,text){
 const el=$('actionStatus');
 if(!el)return;
 el.dataset.state=state||'';
 el.textContent=text;
}
async function queryLoopbackPermission(){
 if(!navigator.permissions?.query)return 'prompt';
 try{return (await navigator.permissions.query({name:'loopback-network'})).state}catch{return 'prompt'}
}
function removeLocalConnectButton(){document.getElementById('localConnect')?.remove()}
function ensureLocalConnectButton(){
 if(document.getElementById('localConnect'))return;
 const btn=document.createElement('button');
 btn.id='localConnect';btn.type='button';btn.textContent='اتصال مستقیم به این لپ‌تاپ';
 btn.style.marginTop='10px';btn.style.width='100%';
 btn.onclick=async()=>{
  btn.disabled=true;setFeedback('pending','در حال درخواست دسترسی مستقیم…');
  try{
   const headers={'content-type':'application/json'};
   if(initData)headers['x-telegram-init-data']=initData;
   const r=await fetch(LOCAL_TARGET+'/api/state',{headers,cache:'no-store',targetAddressSpace:'loopback'});
   const x=await r.json().catch(()=>({}));
   if(!r.ok||!x.ok)throw new Error(x.error||('HTTP_'+r.status));
   localEnabled=true;localPermissionState='granted';preferredTarget=LOCAL_TARGET;
   try{localStorage.setItem('primer_local_direct_v1','granted')}catch{}
   render(x.state);removeLocalConnectButton();
   setFeedback('success','اتصال مستقیم برقرار شد · event '+(x.state?.last_event_seq??'—'));
   
  }catch(e){
   localPermissionState='denied';
   setFeedback('error','اتصال مستقیم مجاز نشد · اگر پیام دسترسی دیدی Allow را بزن');
   btn.disabled=false;
  }
 };
 const anchor=$('actionStatus');
 (anchor?.parentElement||document.body).insertBefore(btn,anchor?.nextSibling||null);
}
function safeError(e){return String(e?.message||e||'UNKNOWN_ERROR').slice(0,120)}
function probe(ui_action='',ui_phase='',ui_error=''){
 transportFetch('/probe',{
  method:'POST',
  headers:{'content-type':'application/json'},
  body:JSON.stringify({
   has_init_data:Boolean(initData),
   telegram_platform:tg?.platform||'',
   telegram_version:tg?.version||'',
   ui_action,ui_phase,ui_error,
   last_event_seq:lastRenderedState?.last_event_seq??null
  })
 }).catch(()=>{});
}
probe('PAGE','LOADED','');

async function api(path,opt={}){
 const headers={'content-type':'application/json',...(opt.headers||{})};
 if(initData)headers['x-telegram-init-data']=initData;
 const requestId=(String(opt.method||'GET').toUpperCase()==='POST')?(crypto.randomUUID?.()||('REQ-'+Date.now()+'-'+Math.random().toString(16).slice(2))):'';
 let r;
 try{r=await transportFetch(path,{...opt,headers},requestId)}catch{throw new Error('BACKEND_RECOVERING')}
 let x={};
 try{x=await r.json()}catch{}
 if(!r.ok)throw new Error(x.error||('HTTP_'+r.status));
 return x;
}
async function verifyState(minSeq=null){
 const x=await api('/api/state');
 const floor=Math.max(Number(minSeq||0),Number(lastRenderedState?.last_event_seq||0));if(!x.state||!Number.isInteger(x.state.last_event_seq)||x.state.last_event_seq<floor)throw new Error('STATE_NOT_COMMITTED');
 return x.state;
}
function backgroundVerify(minSeq){
 if(minSeq==null)return;
 setTimeout(()=>verifyState(minSeq).then(s=>{
  if(Number(s.last_event_seq)>Number(lastRenderedState?.last_event_seq||0))render(s);
  probe('BACKGROUND_VERIFY','SUCCESS','');
 }).catch(e=>probe('BACKGROUND_VERIFY','ERROR',safeError(e))),250);
}
function recoverSuggestionConflict(err){
 if(!['SUGGESTION_SOURCE_STALE','SUGGESTION_SOURCE_CHANGED','SUGGESTION_SET_NOT_FOUND','SUGGESTION_CANDIDATE_NOT_FOUND'].includes(err))return false;
 currentSuggestionSet=null;
 const message='\u067e\u06cc\u0634\u0646\u0647\u0627\u062f \u062f\u06cc\u06af\u0631 \u0645\u0639\u062a\u0628\u0631 \u0646\u06cc\u0633\u062a. \u062f\u06a9\u0645\u0647\u0654 \u0628\u0647\u200c\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06cc \u067e\u06cc\u0634\u0646\u0647\u0627\u062f\u0647\u0627 \u0631\u0627 \u0628\u0632\u0646\u06cc\u062f. \u0647\u06cc\u0686 \u06a9\u0627\u0631\u06cc \u062b\u0628\u062a \u0646\u0634\u062f.';
 const box=$('suggestions');if(box)box.textContent=message;
 setFeedback('error',message);
 if(typeof notify==='function')notify(message,'error');
 return true;
}
function runAction(label,fn){
 if(actionBusy||lifeBusy)return Promise.resolve(null);
 actionBusy=true;syncControls(lastRenderedState);
 const job=async()=>{
  actionBusy=true;
  setFeedback('pending',label+'…');
  probe(label,'TAP','');
  syncControls(lastRenderedState);
  try{
   const result=await fn();
   if(result?.state)render(result.state);
   const seq=result?.state?.last_event_seq??lastRenderedState?.last_event_seq??null;
   backgroundVerify(seq);
   let detail='';
   if(result?.routed_to)detail=' → '+result.routed_to;
   else if(label==='Done')detail=' · بسته شد: '+(result?.completed_title||'task')+(result?.next_title?' → بعدی: '+result.next_title:' → NOW خالی');
   if(typeof notify==='function')notify('عملیات تأیید شد.','success');
   setFeedback('success',label+' انجام شد'+detail+(lastRenderedState?.last_event_seq?' · event '+lastRenderedState.last_event_seq:''));
   probe(label,'SUCCESS','');
   try{tg?.HapticFeedback?.notificationOccurred?.('success')}catch{}
   return result;
  }catch(e){
   const err=safeError(e);
   if(recoverSuggestionConflict(err)){probe(label,'ERROR',err);return null;}
   if(typeof notify==='function')notify(err==='BACKEND_RECOVERING'?'ارتباط قطع شد؛ نتیجه عملیات تأیید نشد. بازخوانی کن.':(['STALE_TASK_REFRESH_REQUIRED','STATE_CHANGED_REFRESH_REQUIRED'].includes(err)?'وضعیت تغییر کرده؛ دوباره کار را انتخاب کن.':'عملیات انجام نشد: '+err),'error');
   if(['STALE_TASK_REFRESH_REQUIRED','STATE_CHANGED_REFRESH_REQUIRED'].includes(err))verifyState().then(render).catch(()=>{});
   if(err==='BACKEND_RECOVERING'){
    setFeedback('pending','اتصال در حال بازیابی است…');
    probe(label,'RECOVERING','502');
   }else{
    setFeedback('error',label+' خطا: '+err);
    probe(label,'ERROR',err);
    try{tg?.HapticFeedback?.notificationOccurred?.('error')}catch{}
   }
   return null;
  }finally{
   actionBusy=false;
   syncControls(lastRenderedState);if(!rowBusy){renderTaskShelf(lastRenderedState);if(activeTab==='today')void residencyRead();if(activeTab==='calendar')void tlLoad();if(activeTab==='week')void weekLoad()}
  }
 };
 const pending=actionQueue.then(job,job);
 actionQueue=pending.catch(()=>{});
 return pending;
}
const task=(s,id)=>id?s.tasks?.[id]:null;

function syncControls(s){
 if(!s)return;
 const current=task(s,s.active_task_id||s.focus?.now);
 const hasTask=Boolean(current);
 const active=Boolean(s.active_task_id);
 $('start').disabled=actionBusy||!hasTask||active;
 $('start').textContent=active?'در حال انجام':'شروع کار';
 $('done').disabled=actionBusy||!hasTask;
 $('stuck').disabled=actionBusy||!hasTask;
 $('checkpoint').disabled=actionBusy||!hasTask;
 $('stop').disabled=actionBusy||!active;
 $('return').disabled=actionBusy;
 $('refreshSuggestions').disabled=actionBusy;
}
function candidateHiddenByState(c,s){
 if(!c||!s)return false;
 const now=Date.now();
 return Object.values(s.tasks||{}).some(t=>{
  if(t?.metadata?.suggestion_candidate_id!==c.candidate_id)return false;
  if(['READY','ACTIVE','PAUSED'].includes(t.status))return true;
  if(t.status==='DONE'&&t.completed_at){
   const age=now-new Date(t.completed_at).getTime();
   return Number.isFinite(age)&&age>=0&&age<6*60*60*1000;
  }
  return false;
 });
}
function renderSuggestions(set){
 const box=$('suggestions');
 box.textContent='';
 const cs=(set?.candidates||[]).filter(c=>!candidateHiddenByState(c,lastRenderedState));
 if(!cs.length){box.textContent='فعلاً پیشنهاد تازه‌ای نداریم.';return}
 for(const c of cs){
  const card=document.createElement('div');card.className='suggestion';
  const h=document.createElement('b');h.textContent=c.title;
  const p=document.createElement('p');p.textContent=c.next_action;
  const meta=document.createElement('small');meta.textContent=[c.owner,c.time_cap_min+' min',...(c.reason_codes||[])].join(' · ');
  const row=document.createElement('div');row.className='suggestion-actions';
  for(const [label,action,reason] of [['انتخاب','accept',''],['بعداً','reject','LATER'],['مناسب نیست','reject','NOT_FIT']]){
   const b=document.createElement('button');b.type='button';b.textContent=label;
   b.onclick=()=>runAction('پیشنهاد: '+label,()=>suggestionDecision(action,c.candidate_id,reason));
   row.appendChild(b);
  }
  card.append(h,p,meta,row);box.appendChild(card);
 }
}
async function refreshSuggestionsRaw(){
 const x=await api('/api/suggestions',{method:'POST',body:'{}'});
 currentSuggestionSet=x.set;renderSuggestions(x.set);return x;
}
async function suggestionDecision(action,candidate_id,reason=''){
 if(!currentSuggestionSet)throw new Error('NO_SUGGESTION_SET');
 const x=await api('/api/suggestions/'+action,{
  method:'POST',
  body:JSON.stringify({set_id:currentSuggestionSet.set_id,candidate_id,reason})
 });
 if(x.state)render(x.state);
 currentSuggestionSet={...currentSuggestionSet,candidates:(currentSuggestionSet.candidates||[]).filter(c=>c.candidate_id!==candidate_id)};
 renderSuggestions(currentSuggestionSet);
 return x;
}
function metric(label,value){return '<div class="metric"><b>'+String(value??'—')+'</b><span>'+label+'</span></div>'}
function render(s){
 if(!s||Number(s.last_event_seq)<Number(lastRenderedState?.last_event_seq||0))return;
 lastRenderedState=s;
 $('mode').textContent=s.mode;
 const n=task(s,s.active_task_id||s.focus?.now),nx=task(s,s.focus?.next);
 $('nowTitle').textContent=n?.title||'NOW خالی است';
 $('nowAction').textContent=n?.next_action||'یک task را در Engine به NOW route کن.';
 $('nowMeta').textContent=n?(n.lane+' · '+n.time_cap_min+' min · '+n.status):'';
 $('next').textContent=nx?(nx.title+' → '+nx.next_action):'—';
 $('later').replaceChildren(); for(const id of s.focus?.later||[]){const t=task(s,id);if(t){const e=document.createElement('div');e.textContent=t.title;$('later').append(e)}}
 const m=s.metrics||{};
 const visible=new Set([s.focus?.now,s.focus?.next,...(s.focus?.later||[])].filter(Boolean));
 const parking=Object.values(s.tasks||{}).filter(t=>!['DONE','SUPERSEDED'].includes(t.status)&&!visible.has(t.id)).length;
 $('metrics').innerHTML=metric('Activation',m.activations)+metric('Completion',m.completions)+metric('Return',m.returns)+metric('Parking',parking);
 if(!$('capacityCard').open){$('energy').value=s.daily_state?.energy??5;$('stress').value=s.daily_state?.stress??5;$('resistance').value=s.daily_state?.resistance??5;$('sleep').value=s.daily_state?.sleep??'OK';}
 $('status').textContent=s.status+' · event '+s.last_event_seq;
 if(currentSuggestionSet)renderSuggestions(currentSuggestionSet);
 syncControls(s);
 if(typeof window.__personalShelfReady==='boolean'&&window.__personalShelfReady)renderTaskShelf(s);
}
async function command(command,payload={}){
 if(['START','DONE','STUCK','CHECKPOINT','STOP'].includes(command)){
  const s=lastRenderedState,id=s?.active_task_id||s?.focus?.now;
  if(!id)throw Error('NO_CURRENT_TASK');
  payload={...payload,task_id:id,expected_seq:s.last_event_seq};
 }
 const x=await api('/api/command',{method:'POST',body:JSON.stringify({command,payload})});
 render(x.state);
 return x;
}
$('stateForm').addEventListener('submit',e=>{
 e.preventDefault();
 runAction('ثبت State',()=>command('STATE',{energy:+$('energy').value,stress:+$('stress').value,resistance:+$('resistance').value,sleep:$('sleep').value}));
});
$('addForm').addEventListener('submit',async e=>{
 e.preventDefault();
 const form=e.target;
 const result=await runAction('Add Task',()=>command('ADD',{
  title:$('taskTitle').value,next_action:$('taskAction').value,lane:$('taskLane').value,time_cap_min:+$('taskMinutes').value,
  metadata:{requires_anchor:$('requiresAnchor').checked}
 }));
 if(result){form.reset();$('taskMinutes').value=10}
});
$('start').onclick=()=>runAction('Start',()=>command('START'));
$('done').onclick=()=>runAction('Done',()=>command('DONE'));
$('stuck').onclick=()=>runAction('Stuck',()=>command('STUCK'));
$('return').onclick=()=>runAction('Return',()=>command('RETURN'));
$('checkpoint').onclick=()=>runAction('Checkpoint',()=>command('CHECKPOINT',{note:'MINIAPP_CHECKPOINT'}));
$('stop').onclick=()=>runAction('Stop',()=>command('STOP',{reason:'MINIAPP_STOP'}));
$('refreshSuggestions').onclick=()=>runAction('تازه‌سازی پیشنهادها',()=>refreshSuggestionsRaw());

try{
 localPermissionState=await queryLoopbackPermission();
 if(localPermissionState==='granted'){
  localEnabled=true;preferredTarget=LOCAL_TARGET;
 }
 let x=await api('/api/state');render(x.state);
 try{window.parent?.postMessage?.({type:'PRIMER_APP_READY',version:'0.6.5-fast-recovery',last_event_seq:lastRenderedState?.last_event_seq??null},'*')}catch{}
 setFeedback('success','آماده · event '+(lastRenderedState?.last_event_seq??'—'));

}catch(e){
 const err=safeError(e);
 $('status').textContent='Error: '+err;
 setFeedback('error','اتصال عمومی در دسترس نیست؛ اتصال مستقیم را امتحان کن');
 if(!localEnabled)ensureLocalConnectButton();
 probe('PAGE','ERROR',err);
}

// Life Timeline uses the existing authenticated api/transport. No public seed.
const tlLabels={CONFIRMED:'قطعی',PROPOSED:'پیشنهاد',PREFERENCE:'روتین',COMPLETED:'انجام‌شده'};
let tlPending=null,tlSequence=0;
function tlToday(){const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).reduce((a,p)=>(a[p.type]=p.value,a),{});return p.year+'-'+p.month+'-'+p.day}
// Source-backed, read-only session instructions. No automatic task completion.
function studyPlanBox(e){
 const wrap=document.createElement('div');wrap.className='study-plan';
 const p=e.study_plan;
 if(!p){const small=document.createElement('small');small.textContent='موضوع و منبع این جلسه هنوز تعیین نشده؛ مطالعه به معنی انجام‌شدن نیست.';wrap.append(small);return wrap}
 const h=document.createElement('b');h.textContent=p.topic;wrap.append(h);
 const m=document.createElement('p');m.textContent=p.method;wrap.append(m);
 const list=document.createElement('ol');
 for(const s of p.steps||[]){const li=document.createElement('li');li.textContent=s.minutes+' دقیقه — '+s.topic;for(const source of s.sources||[]){const f=document.createElement('small');f.className='study-source';f.textContent=source;li.append(f)}list.append(li)}
 const out=document.createElement('p');out.textContent='خروجی: '+p.outcome;wrap.append(list,out);
 const hint=document.createElement('small');hint.textContent='مسیرها نسبت به پوشه DENTAL RESIDENCY 1406 روی دسکتاپ هستند. صفحه 00 - ORTHO LECTURE START.html لینک مستقیم منابع جلسه را دارد؛ فایل‌ها از اینترنت ارسال نمی‌شوند.';wrap.append(hint);
 return wrap;
}
// Explicit owner actions on the selected row, never on a hidden NOW task.
var rowBusy=false;
var rowLabels={UNSTARTED:'شروع نشده',READY:'آماده',ACTIVE:'در حال انجام',PAUSED:'متوقف',DONE:'انجام‌شده',SUPERSEDED:'جایگزین شده'};
async function executeRow(target,action,label){
 if(rowBusy||actionBusy||lifeBusy)return;
 rowBusy=true;document.querySelectorAll('.row-action').forEach(b=>b.disabled=true);
 try{
  const result=await runAction(label,async()=>{
   const x=await api('/api/personal/task-action',{method:'POST',body:JSON.stringify({...target,action})});
   if(!x.ok||!x.receipt||x.action!==action||!x.state)throw Error('ROW_ACTION_UNVERIFIED');
   const expected=x.receipt.seq;const s=await verifyState(expected);return {...x,state:s};
  });
  // Reconcile on success or ambiguous failure; never retry a write automatically.
  if(!result){try{render(await verifyState())}catch{}}
   }finally{rowBusy=false;renderTaskShelf(lastRenderedState);await residencyRead();if(activeTab==='calendar')await tlLoad();if(activeTab==='week')await weekLoad()}
}
function rowControls(target,status,active,blocked,nextAction){
 const wrap=document.createElement('div');wrap.className='row-controls';
 const state=document.createElement('small');state.className='row-state';state.textContent='وضعیت واقعی: '+(rowLabels?.[status]||status);wrap.append(state);
 if(nextAction){const cue=document.createElement('small');cue.textContent=nextAction;wrap.append(cue)}
 if(['DONE','SUPERSEDED'].includes(status))return wrap;
 const actions=document.createElement('div');actions.className='day-actions row-buttons';
 for(const [cmd,label] of [['START',status==='PAUSED'?'ادامه می‌دهم':'شروع کردم'],['DONE','انجام دادم'],['STUCK','گیر کردم'],['CHECKPOINT','نقطه ادامه'],['STOP','متوقف کردم']]){
  const b=document.createElement('button');b.type='button';b.className='row-action';b.dataset.action=cmd;b.textContent=label;
  b.disabled=rowBusy||(cmd==='START'&&active)||(['CHECKPOINT','STOP'].includes(cmd)&&!active)||(blocked&&cmd!=='DONE');
  b.onclick=()=>executeRow(target,cmd,label);actions.append(b);
 }
 wrap.append(actions);if(blocked){const n=document.createElement('small');n.textContent='برای شروع یا ادامه، ابتدا کار فعال را متوقف کن.';wrap.append(n)}return wrap;
}
// Separate schedule decisions from execution evidence; always preview, then owner confirmation.
var scheduleBusy=false;
function scheduleDecisionBox(target,title,actions){
 const box=document.createElement('div');box.className='schedule-controls';
 const opts=document.createElement('div');opts.className='row-buttons';
 const panel=document.createElement('div');panel.hidden=true;panel.className='schedule-panel';
 const msg=document.createElement('small');msg.setAttribute('role','status');
 for(const [action,label] of actions){
  const b=document.createElement('button');b.type='button';b.textContent=label;b.dataset.scheduleAction=action;
  b.onclick=()=>{
   panel.replaceChildren();panel.hidden=false;msg.textContent='';
   const info=document.createElement('p');info.textContent=title+' — '+label+'؛ هیچ عملکردی به عنوان انجام‌شده ثبت نمی‌شود.';
   panel.append(info);
   let date,time;
   if(['MOVE','RECOVER'].includes(action)){
    date=document.createElement('input');date.type='date';date.min=tlToday();date.value=action==='RECOVER'?new Date(Date.parse(tlToday()+'T12:00:00Z')+86400000).toISOString().slice(0,10):tlToday();date.setAttribute('aria-label','تاریخ جدید');
    time=document.createElement('input');time.type='time';time.value='16:00';time.setAttribute('aria-label','ساعت جدید');panel.append(date,time);
   }
   const preview=document.createElement('button');preview.type='button';preview.textContent='بررسی و پیش‌نمایش';preview.dataset.schedulePreview='1';
   const confirm=document.createElement('button');confirm.type='button';confirm.textContent='تأیید تغییر';confirm.dataset.scheduleConfirm='1';confirm.disabled=true;
   const cancel=document.createElement('button');cancel.type='button';cancel.textContent='انصراف';cancel.onclick=()=>{panel.hidden=true};
   let pending=null;
   const clear=()=>{pending=null;confirm.disabled=true;msg.textContent='زمان تغییر کرد؛ دوباره پیش‌نمایش بگیر.'};if(date){date.onchange=clear;time.onchange=clear}
   preview.onclick=async()=>{
    if(scheduleBusy||rowBusy||actionBusy||lifeBusy)return;preview.disabled=true;confirm.disabled=true;pending=null;msg.textContent='در حال بررسی تعارض...';
    try{
     const {original_day,...wire}=target;const req={...wire,action,request_id:lifeKey(),...(date?{target_date:date.value,target_time:time.value}:{})};
     const x=await api('/api/personal/schedule-decision',{method:'POST',body:JSON.stringify(req)});
     if(x.ok!==true||x.committed!==false||typeof x.preview_hash!=='string')throw Error('PREVIEW_UNVERIFIED');
     pending={...req,confirm:true,preview_hash:x.preview_hash};msg.textContent=x.replacement?'زمان جدید: '+x.replacement.date+' | '+x.replacement.time+' | '+x.replacement.duration_min+' دقیقه. تأیید کن.':'فقط همین نوبت تغییر می‌کند؛ تأیید کن.';confirm.disabled=false;
    }catch(e){const er=safeError(e);msg.textContent=er==='SCHEDULE_CONFLICT'?'این بازه با برنامه دیگری تداخل دارد؛ زمان دیگری انتخاب کن.':'پیش‌نمایش ممکن نشد: '+er+'؛ بازخوانی کن.'}finally{preview.disabled=false}
   };
   confirm.onclick=async()=>{
    if(!pending||scheduleBusy||rowBusy||actionBusy||lifeBusy)return;
    scheduleBusy=true;confirm.disabled=true;preview.disabled=true;const req=pending;
    try{
     const x=await api('/api/personal/schedule-decision',{method:'POST',body:JSON.stringify(req)});
     if(!x.ok||!x.committed||!x.receipt?.id)throw Error('DECISION_UNVERIFIED');
     const day=target.occurrence||target.original_day;
     const v=await api('/api/timeline?date='+encodeURIComponent(day)+'&days=1');
     if(v.calendar_seq<x.receipt.seq||!v.decisions?.some(y=>y.id===x.receipt.id))throw Error('DECISION_READBACK_FAILED');
     pending=null;notify('تغییر همین نوبت ثبت و بازخوانی شد.','success');
     await residencyRead();await tlLoad();if(activeTab==='week')await weekLoad();await lifeRead();
    }catch(e){msg.textContent='نتیجه قطعی نیست؛ بازخوانی کن. ثبت تکراری خودکار انجام نمی‌شود.';notify(msg.textContent,'error');await residencyRead();await tlLoad();if(activeTab==='week')await weekLoad()}
    finally{scheduleBusy=false;preview.disabled=false}
   };
   panel.append(preview,confirm,cancel,msg);
  };
  opts.append(b);
 }
 box.append(opts,panel);return box;
}
function decisionHistory(rows,stateSeq,calendarSeq){
 const box=document.createElement('div');box.className='decision-history';
 if(!rows?.length)return box;
 const h=document.createElement('b');h.textContent='تغییرات برنامه (نه عملکرد واقعی)';box.append(h);
 for(const d of rows){
  const el=document.createElement('section'),t=document.createElement('small');
  t.textContent=d.original.occurrence+' | '+d.original.time+' | '+d.original.title+' — '+({SKIP:'رد شده',MOVE:'منتقل شده',RECOVER:'جبران برنامه‌ریزی شده',RESTORE:'بازگردانده شد'}[d.action]||d.action)+(d.replacement?' → '+d.replacement.date+' '+d.replacement.time:'');el.append(t);
  if(d.active)el.append(scheduleDecisionBox({target_decision:d.id,original_day:d.original.occurrence,expected_seq:stateSeq,expected_calendar_seq:calendarSeq},d.original.title,[['RESTORE','بازگردانی']]));
  box.append(el);
 }
 return box;
}

function calendarControls(e,stateSeq,calendarSeq){
 const wrap=document.createElement('div');
 if(e.status==='COMPLETED'||!e.execution||!Number.isInteger(stateSeq)||!Number.isInteger(calendarSeq))return wrap;
 const x=e.execution,target={calendar_id:e.id,occurrence:e.occurrence,expected_seq:stateSeq,expected_calendar_seq:calendarSeq};
 if(e.occurrence===tlToday())wrap.append(rowControls(target,x.status,x.active,x.blocked_by_other,x.next_action));
 if(['PROPOSED','PREFERENCE'].includes(e.status)&&x.status==='UNSTARTED'){
  if(e.end<=Date.now()){const h=document.createElement('small');h.textContent='زمان گذشته؛ انجام واقعی هنوز تأیید نشده.';wrap.append(h)}
  const actions=[['SKIP','رد همین نوبت'],['MOVE','جابه‌جایی']];if(e.end<=Date.now())actions.push(['RECOVER','جبران در آینده']);
  wrap.append(scheduleDecisionBox(target,e.title,actions));
 }
 return wrap;
}

let residencySequence=0,latestCalendarSeq=0;
function acceptCalendar(x){if(x.ok!==true||!Array.isArray(x.events))throw Error('CALENDAR_READ_FAILED');if(Number.isInteger(x.calendar_seq)){if(x.calendar_seq<latestCalendarSeq)throw Error('STALE_CALENDAR');latestCalendarSeq=x.calendar_seq}}
function activityRow(e,stateSeq,calendarSeq){
 const row=document.createElement('section');row.className='activity-row';row.dataset.calendarId=e.id;
 const h=document.createElement('b');h.textContent=e.title;const m=document.createElement('small');m.className='activity-meta';
 const end=Number.isFinite(e.end)?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tehran',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(e.end)):'';
 m.textContent=e.time+(end?' – '+end:'')+' | '+e.duration_min+' دقیقه | '+(tlLabels[e.status]||e.status)+(e.conflicts?.length?' | تداخل زمانی':'');
 row.append(h,m);if(['مطالعه دستیاری','آمادگی ارتو'].includes(e.title))row.append(studyPlanBox(e));row.append(calendarControls(e,stateSeq,calendarSeq));return row;
}
function renderTodayAgenda(x){
 const box=$('residencyRows'),status=$('residencyStatus');if(!box||!status)return;
 if(x.projection_schema!=='primer.planner.day.v2'||!x.agenda||x.agenda.state_seq!==x.state_seq||x.agenda.calendar_seq!==x.calendar_seq)throw Error('UNIFIED_DAY_REQUIRED');
 acceptCalendar({...x.agenda,ok:true});const rows=x.agenda.events.filter(e=>e.occurrence===x.today&&e.status!=='CANCELLED');
 box.replaceChildren();for(const e of rows)box.append(activityRow(e,x.state_seq,x.calendar_seq));box.append(decisionHistory(x.agenda.decisions,x.state_seq,x.calendar_seq));
 status.textContent=rows.length?'برنامه و ثبت‌های واقعی از یک نمای مشترک؛ انجام هر فعالیت فقط با ثبت معتبر.':'امروز فعالیتی برنامه‌ریزی نشده است.';
}
async function residencyRead(){return Boolean(await lifeRead(false))}

async function tlLoad(){
 const seq=++tlSequence;$('tlRows').replaceChildren();$('tlFeedback').textContent='در حال خواندن…';try{
 const x=await api('/api/timeline?date='+encodeURIComponent($('tlDate').value)+'&days='+$('tlRange').value);if(seq!==tlSequence)return;acceptCalendar(x);
 const box=$('tlRows');box.replaceChildren();let date=null;
 for(const e of x.events){if(e.occurrence!==date){date=e.occurrence;const h=document.createElement('h3');h.className='calendar-day';h.textContent=date;box.append(h)}
 box.append(activityRow(e,x.state_seq,x.calendar_seq))}
 box.append(decisionHistory(x.decisions,x.state_seq,x.calendar_seq));
 $('tlFeedback').textContent=x.events.length?'':'برای این بازه برنامه ثبت نشده.';
 }catch(e){if(seq===tlSequence){$('tlRows').replaceChildren();$('tlFeedback').textContent='خواندن تقویم ممکن نشد. بازخوانی کن.'}}
}
$('tlDate').value=tlToday();$('tlRange').value='1';$('tlDate').onchange=tlLoad;$('tlRange').onchange=tlLoad;$('tlRefresh').onclick=tlLoad;
$('tlForm').onsubmit=async e=>{e.preventDefault();if($('tlAdd').disabled)return;$('tlAdd').disabled=true;try{const event={title:$('tlTitle').value,date:$('tlDate').value,time:$('tlTime').value,status:$('tlStatus').value,repeat:$('tlRepeat').value,duration_min:Number($('tlDuration').value)};const key=JSON.stringify(event);if(!tlPending||tlPending.key!==key)tlPending={key,id:'owner-'+(crypto.randomUUID?.()||Date.now()+'-'+Math.random().toString(16).slice(2))};await api('/api/timeline',{method:'POST',body:JSON.stringify({...event,id:tlPending.id})});tlPending=null;$('tlTitle').value='';await tlLoad()}catch(e){$('tlFeedback').textContent='ثبت تأیید نشد: '+safeError(e)}finally{$('tlAdd').disabled=false}};
tlLoad();


let launchCurrent=null;
async function launchRead(){
 const b=$('launchApply');b.disabled=true;launchCurrent=null;
 try{
  const x=await api('/api/launch-sync'),p=x.preview;launchCurrent=p;
  $('launchInfo').textContent='وظایف جدید: '+p.new_tasks+' | موجود: '+p.existing_tasks+' | تقویم جدید: '+p.new_events+' | مطالعه: '+p.study_minutes/60+' ساعت';
  $('launchList').replaceChildren();for(const t of p.tasks){const li=document.createElement('li');li.textContent=t.title+' — '+({NEW:'جدید',EXISTING_LINKED:'موجود؛ بدون تغییر',AMBIGUOUS:'نیازمند تطبیق'}[t.status]||t.status);$('launchList').append(li)}
  $('launchEvents').replaceChildren();for(const e of p.events||[]){const el=document.createElement('p');el.textContent=e.date+' | '+e.time+' | '+e.title+' | '+e.duration_min+' دقیقه';$('launchEvents').append(el)}
  b.disabled=!!(p.overlaps.length||p.conflicts.length||(!p.new_tasks&&!p.new_events));
  if(p.overlaps.length||p.conflicts.length)$('launchInfo').textContent+=' | تعارض؛ ثبت متوقف شد';
  else if(!p.new_tasks&&!p.new_events)$('launchInfo').textContent+=' | بازخوانی کامل؛ مورد جدید ندارد';
 }catch(e){$('launchInfo').textContent='خطای سینک: '+safeError(e)}
}
$('launchPreview').onclick=launchRead;
$('launchApply').onclick=async()=>{if(!launchCurrent||$('launchApply').disabled)return;$('launchApply').disabled=true;try{const p=launchCurrent;await api('/api/launch-sync',{method:'POST',body:JSON.stringify({approve:true,revision:p.revision,preview_hash:p.preview_hash})});await launchRead();await tlLoad();const s=await api('/api/state');render(s.state)}catch(e){$('launchInfo').textContent='ثبت تأیید نشد: '+safeError(e)+'؛ پیش‌نمایش تازه بگیر.'}};



const lifeKey=()=>crypto.randomUUID?.()||('REQ-'+Date.now()+'-'+Math.random().toString(16).slice(2));
const lifeFa=v=>v==null?'ثبت نشده':String(v);
const lifeClock=v=>v?new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(v)):'ثبت نشده';
let personalView=null,lifeBusy=false,lifeReadSeq=0;

// A correction explicitly identifies one observation and preserves the append-only original.
$('sleepRecordsRead').onclick=async()=>{
 const out=$('sleepRecordsRows'),status=$('sleepRecordsStatus');out.replaceChildren();
 try{const x=await api('/api/personal/sleep-records');if(x.ok!==true)throw Error('READ_FAILED');
 for(const item of x.rows.slice().reverse()){
  const row=document.createElement('section');row.className='activity-row';const h=document.createElement('b');
  h.textContent=({wake:'بیداری قدیمی',bedtime:'آماده خواب',sleep_onset:'شروع خواب',wake_temporary:'بیداری موقت',wake_final:'بیداری نهایی'}[item.kind]||item.kind)+' | '+item.date+' '+item.time;
  const t=document.createElement('input');t.type='time';t.value=item.time;t.setAttribute('aria-label','ساعت اصلاح‌شده');
  const btn=document.createElement('button');btn.type='button';btn.textContent='تأیید اصلاح همین ثبت';btn.onclick=async()=>{
   if(lifeBusy||scheduleBusy||actionBusy||rowBusy)return;btn.disabled=true;const key=lifeKey();scheduleBusy=true;
   try{const v=await api('/api/personal/sleep-records',{method:'POST',body:JSON.stringify({target:item.id,expected_at:item.at,expected_observation_seq:x.observation_seq,date:item.date,time:t.value,request_id:key,confirm:true})});
    if(v.ok!==true||!v.rows.some(y=>y.id===item.id&&y.time===t.value))throw Error('CORRECTION_READBACK_FAILED');
    status.textContent='اصلاح ثبت بازخوانی شد.';await lifeRead(false);await $('sleepRecordsRead').onclick();
   }catch(e){status.textContent='اصلاح تأیید نشد؛ بازخوانی کن: '+safeError(e)}finally{scheduleBusy=false;btn.disabled=false}
  };row.append(h,t,btn);out.append(row)
 }if(!x.rows.length)status.textContent='ثبت قابل اصلاح وجود ندارد.';
 }catch(e){status.textContent='بازخوانی ممکن نشد: '+safeError(e)}
};
let recoveryRevision=null;
function renderRecovery(x){
 const box=$('recoverySources');if(!box)return;
 const rev=[x.state_seq,x.calendar_seq,x.observation_seq].join('|');
 if(rev===recoveryRevision)return;
 recoveryRevision=rev;box.replaceChildren();$('recoveryResults').replaceChildren();
 const eligible=x.agenda.events.filter(e=>e.occurrence===x.today&&e.end<=Date.now()&&['PROPOSED','PREFERENCE'].includes(e.status)&&e.execution?.status==='UNSTARTED'&&e.duration_min>0);
 for(const e of eligible){const l=document.createElement('label'),c=document.createElement('input');c.type='checkbox';c.dataset.recoverId=e.id;c.dataset.occurrence=e.occurrence;l.append(c,document.createTextNode(e.time+' | '+e.title+' ('+e.duration_min+' دقیقه)'));box.append(l)}
 if(!eligible.length)box.textContent='فعالیت گذشتهٔ قابل جبران یک‌جا پیدا نشد.';
 $('recoveryDate').min=x.today;if(!$('recoveryDate').value)$('recoveryDate').value=x.today;
}
$('recoveryPreview').onclick=async()=>{
 const p=personalView,out=$('recoveryResults'),status=$('recoveryStatus');if(!p||scheduleBusy||lifeBusy||rowBusy||actionBusy)return;
 const evidence=[...document.querySelectorAll('#recoverySources input:checked')].map(e=>({id:e.dataset.recoverId,occurrence:e.dataset.occurrence,kind:'NOT_STARTED'}));
 if(!evidence.length||!$('recoveryStart').value||!$('recoveryEnd').value){status.textContent='کار و بازهٔ آزاد را انتخاب کن.';return}
 out.replaceChildren();scheduleBusy=true;
 try{const x=await api('/api/personal/recovery-preview',{method:'POST',body:JSON.stringify({expected_seq:p.state_seq,expected_calendar_seq:p.calendar_seq,expected_observation_seq:p.observation_seq,ownerEvidence:evidence,availability:[{date:$('recoveryDate').value,start:$('recoveryStart').value,end:$('recoveryEnd').value}],maxRecoveryMinutes:180})});
 if(x.ok!==true||x.committed!==false)throw Error('RECOVERY_PREVIEW_FAILED');
 status.textContent=x.proposed_minutes+' دقیقه پیشنهاد؛ انجام واقعی صفر. هر پیشنهاد جداگانه تأیید می‌شود.';
 for(const item of x.proposals){const row=document.createElement('section');row.className='activity-row';const h=document.createElement('b');h.textContent=(x.rows.find(y=>y.id===item.source.calendar_id&&y.occurrence===item.source.occurrence)?.title||'فعالیت')+' | '+item.confirmation?.target_date+' '+item.confirmation?.target_time+' | '+item.minutes+' دقیقه';
 const btn=document.createElement('button');btn.textContent=item.confirmation?'تأیید همین جبران':'نیازمند بررسی';btn.disabled=!item.confirmation;
 btn.onclick=async()=>{if(scheduleBusy||lifeBusy||rowBusy||actionBusy)return;scheduleBusy=true;btn.disabled=true;try{const y=await api('/api/personal/schedule-decision',{method:'POST',body:JSON.stringify(item.confirmation)});if(!y.ok||!y.committed||!y.receipt?.id)throw Error('DECISION_UNVERIFIED');const v=await api('/api/timeline?date='+encodeURIComponent(item.source.occurrence)+'&days=1');if(!v.decisions?.some(z=>z.id===y.receipt.id))throw Error('DECISION_READBACK_FAILED');status.textContent='جبران ثبت و بازخوانی شد؛ برای مورد بعدی پیش‌نمایش تازه بگیر.';out.replaceChildren();await lifeRead(false);await tlLoad();if(activeTab==='week')await weekLoad()}catch(e){status.textContent='نتیجه تأیید نشد؛ قبل از تکرار بازخوانی کن: '+safeError(e);await lifeRead(false)}finally{scheduleBusy=false}};
 row.append(h,btn);out.append(row)}
 if(!x.proposals.length)status.textContent='در بازهٔ انتخابی پیشنهاد بدون تداخل پیدا نشد.';
 }catch(e){status.textContent='پیش‌نمایش تأیید نشد: '+safeError(e)}finally{scheduleBusy=false}
};

function lifeRender(x){
 personalView=x;const d=x.day;if(x.agenda){renderTodayAgenda(x);renderRecovery(x)}const pb=$('privateActivityButton');pb.hidden=typeof x.private_activity_label!=='string';if(!pb.hidden)pb.textContent=x.private_activity_label+' · '+(d.private_activity==null?'ثبت نشده':d.private_activity+' بار');
 $('dayDate').textContent='امروز '+x.today+' | تقویم '+x.calendar_revision+(d.day!==x.today?' | روز ثبت '+d.day:'');
 const v=$('daySummary');v.replaceChildren();
 for(const [k,val] of [['بیداری نخست',lifeClock(d.sleep_detail?.first_wake)],['آخرین بیداری',lifeClock(d.wake)],['خواب گزارش‌شده',d.sleep_detail?.total_minutes==null?'مدت کل نامعلوم':Math.round(d.sleep_detail.total_minutes)+' دقیقه (تقریبی)'],['آماده خواب',lifeClock(d.bedtime)],['مطالعه',d.study==null?'ثبت نشده':d.study+' دقیقه'],['ورزش',d.exercise==null?'ثبت نشده':d.exercise+' دقیقه'],['قهوه',lifeFa(d.coffee)],['سیگار (کل)',lifeFa(d.cigarettes)],['آب (لیتر)',d.water_liters==null?'ثبت نشده':d.water_liters.toLocaleString('fa-IR',{maximumFractionDigits:3})],['آب قدیمی (دفعات، حجم نامعلوم)',lifeFa(d.water)],['غذا',lifeFa(d.meal)],['گل',lifeFa(d.cannabis)]]){
  const el=document.createElement('span');el.textContent=k+': '+val;v.append(el);
 }
 const due=$('dueReminders');due.replaceChildren();
 for(const r of (x.reminders||[]).filter(r=>r.due)){const el=document.createElement('div');el.textContent='یادآور: '+r.title+' — موعد رسیده';due.append(el)}
 if(!(x.reminders||[]).some(r=>r.due))due.textContent='یادآور سررسیدشده‌ای در برنامه نیست.';
 renderTaskShelf(lastRenderedState);
}
async function lifeRead(choosePlan=false){
 const seq=++lifeReadSeq;try{const x=await api('/api/personal/day');if(seq!==lifeReadSeq)return null;if(!x.day||x.today!==tlToday()||Number(x.state_seq)<Number(lastRenderedState?.last_event_seq||0))throw Error('STALE_DAY');if(!x.agenda)throw Error('UNIFIED_DAY_REQUIRED');lifeRender(x);if(choosePlan&&x.nearest_planned_date)$('dayFeedback').textContent='امروز برنامه زمان‌بندی‌شده ندارد؛ نزدیک‌ترین برنامه '+x.nearest_planned_date+'.';return x}
 catch(e){if(seq===lifeReadSeq){$('dayFeedback').textContent='داده تازه تأیید نشد؛ نمایش قبلی ممکن است قدیمی باشد: '+safeError(e);$('residencyRows').replaceChildren();$('residencyStatus').textContent='برنامه تازه تأیید نشد؛ بازخوانی کن.'}return null}
}
function toggleLifeButtons(v){lifeBusy=v;document.querySelectorAll('[data-day]').forEach(b=>b.disabled=v)}
async function lifeAction(kind){
 if(lifeBusy||actionBusy)return;let amount;
 if(kind==='water_ml'){const n=await numericValue('مقدار آب به لیتر','مثلاً ۰٫۲۵ یا ۰٫۵ لیتر؛ مقدار واقعی، نه هدف روزانه.','0.25',0.001,10,true);if(n===null)return;amount=Math.round(n*1000)}
 else if(['study','exercise','cigarettes'].includes(kind)){
  const s=await numericValue(kind==='cigarettes'?'تعداد کل سیگار':'مدت فعالیت',kind==='cigarettes'?'مجموع تقریبی امروز؛ صفر هم معتبر است.':'دقیقه واقعی انجام‌شده',kind==='cigarettes'?'':'25',kind==='cigarettes'?0:1,kind==='cigarettes'?200:720);
  if(s===null)return;const t=String(s).replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).trim();
  if(!/^\d{1,3}$/.test(t)){ $('dayFeedback').textContent='یک عدد معتبر وارد کن.';return}amount=Number(t)
 }
 toggleLifeButtons(true);++lifeReadSeq;const key=lifeKey();
 try{const x=await api('/api/personal/day',{method:'POST',body:JSON.stringify({kind,amount,request_id:key})});await lifeRead(false);
 $('dayFeedback').textContent=x.recorded?'ثبت محلی تأیید شد.':x.replayed?'این درخواست قبلاً پردازش شده.':'رکورد جدید لازم نبود.';
 if(['wake','wake_final','wake_temporary'].includes(kind)){$('tlDate').value=x.today;$('tlRange').value='1';await tlLoad();await residencyRead();if(activeTab==='week')await weekLoad();$('dayFeedback').textContent+=' | بیداری گزارش‌شده؛ مدت خواب از این ثبت به تنهایی معلوم نیست.'}
 if(kind==='bedtime'&&x.next_day){$('tlDate').value=x.next_day;$('tlRange').value='1';await tlLoad();$('dayFeedback').textContent+=' | پیش‌نمایش فردا. خواب واقعی هنوز اندازه‌گیری نشده.'}
 }catch(e){$('dayFeedback').textContent='ثبت تأیید نشد؛ بازخوانی کن و فقط در صورت نیاز دوباره ثبت کن.';await lifeRead()}
 finally{toggleLifeButtons(false)}
}
document.querySelectorAll('[data-day]').forEach(b=>b.onclick=()=>lifeAction(b.dataset.day));
$('dayRefresh').onclick=()=>lifeRead(true);
function renderTaskShelf(s){
 const el=$('openTasks');if(!el||!s)return;el.replaceChildren();
 const r=new Map((personalView?.reminders||[]).map(x=>[x.task_id,x]));
 const list=Object.values(s.tasks||{}).filter(t=>!['DONE','SUPERSEDED'].includes(t.status)).sort((a,b)=>Number(b.id===s.focus.now)-Number(a.id===s.focus.now)||Number(b.metadata?.priority==='FORCE')-Number(a.metadata?.priority==='FORCE')||Number(Boolean(b.metadata?.source_id))-Number(Boolean(a.metadata?.source_id)));
 $('openCount').textContent=list.length+' کار باز';
 for(const t of list){
  const row=document.createElement('div');row.className='life-task';row.dataset.taskId=t.id;
  const name=document.createElement('b');name.textContent=t.title;row.append(name);
  const a=document.createElement('small');a.textContent=t.next_action||'';row.append(a);
  const controls=document.createElement('div');controls.className='day-actions';
  const choose=document.createElement('button');choose.textContent=t.id===s.focus.now?'اقدام فعلی':'انتخاب';choose.disabled=Boolean(s.active_task_id&&s.active_task_id!==t.id)||t.id===s.focus.now;
  choose.onclick=()=>runAction('انتخاب کار',async()=>{const x=await api('/api/personal/focus',{method:'POST',body:JSON.stringify({task_id:t.id,expected_seq:lastRenderedState.last_event_seq})});render(x.state);return x});
  const remind=document.createElement('button');remind.textContent=r.has(t.id)?'لغو یادآور':'یادآور';
  remind.onclick=async()=>{if(lifeBusy||actionBusy)return;let at;
   if(!r.has(t.id)){const input=await numericValue('یادآور','چند دقیقه دیگر؟ یادآور فقط در خود برنامه نمایش داده می‌شود.','15',1,129600);if(input===null)return;const n=Number(input);if(!Number.isInteger(n)||n<1||n>129600)return;at=new Date(Date.now()+n*60000).toISOString()}
   try{await api('/api/personal/reminders',{method:'POST',body:JSON.stringify({task_id:t.id,enabled:!r.has(t.id),at,request_id:lifeKey()})});await lifeRead();$('dayFeedback').textContent='یادآور داخل برنامه به‌روزرسانی شد؛ اعلان تلگرام هنوز فعال نیست.'}
   catch(e){$('dayFeedback').textContent='تنظیم یادآور تأیید نشد؛ بازخوانی کن.'}
  };
  controls.append(choose,remind);row.append(rowControls({task_id:t.id,expected_seq:s.last_event_seq},t.status,s.active_task_id===t.id,Boolean(s.active_task_id&&s.active_task_id!==t.id),null),controls);el.append(row);
 }
}
$('nikaStart').value=tlToday();
$('nikaRead').onclick=async()=>{try{const x=await api('/api/personal/report?start='+encodeURIComponent($('nikaStart').value)+'&days='+$('nikaDays').value),r=x.report;
 $('nikaOutput').textContent=['دوره '+r.start+' تا پیش از '+r.end_exclusive,'مطالعه برنامه‌ریزی‌شده: '+r.planned_study_minutes+' دقیقه','مطالعه ثبت‌شده: '+lifeFa(r.study_self_report.total)+' دقیقه | '+r.study_self_report.days_recorded+' روز داده','ورزش ثبت‌شده: '+lifeFa(r.exercise_self_report.total)+' دقیقه | '+r.exercise_self_report.days_recorded+' روز داده','روزهای ثبت بیداری: '+r.wake_days_recorded,'روزهای ثبت آمادگی خواب: '+r.bedtime_days_recorded,'رویدادهای شروع وظیفه: '+r.recorded_task_starts,'رویدادهای تکمیل وظیفه: '+r.recorded_task_completions,'ثبت وضعیت: '+r.state_checkins,'منبع: event '+r.source_seq+' | '+r.calendar_revision,'گزارش مشاهده‌ای، نه تشخیص. داده مفقود نامعلوم است. ارسال خارجی انجام نشده.'].join('\n')}
 catch(e){$('nikaOutput').textContent='گزارش معتبر دریافت نشد: '+safeError(e)}};
if(lastRenderedState)renderTaskShelf(lastRenderedState);
lifeRead(true);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!actionBusy&&!lifeBusy)refreshAll()});
const reminderTimer=setInterval(()=>{if(!document.hidden&&!actionBusy&&!lifeBusy)refreshAll()},60000);
window.addEventListener('pagehide',()=>clearInterval(reminderTimer),{once:true});

window.__personalShelfReady=true;


let activeTab='today',numberResolve=null,refreshBusy=false;
const tabs={today:['dayHome','residencyToday','nowCard','capacityCard'],calendar:['lifeTimeline'],week:['weekOverview'],tasks:['taskShelf','addCard','suggestionsCard','queueCard'],reports:['nikaReport','metricsCard','launchSync']};
function showTab(name){
 if(!Object.hasOwn(tabs,name))return;activeTab=name;document.querySelector('main').dataset.activeView=name;
 for(const [k,ids] of Object.entries(tabs))for(const id of ids){const el=$(id);if(el)el.hidden=k!==name}
 document.querySelectorAll('[data-tab]').forEach(b=>{if(b.dataset.tab===name)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
 if(name==='calendar')tlLoad();if(name==='week')weekLoad();if(name==='today')residencyRead();if(name==='tasks'||name==='reports')void lifeRead(false);
 window.scrollTo(0,0);
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>showTab(b.dataset.tab));
function conn(text,ok=false){$('connectionText').textContent=text;$('connectionStatus').dataset.online=String(ok)}
function notify(text,kind='info'){$('globalFeedback').textContent=text;$('globalFeedback').dataset.kind=kind}
function numericValue(title,help,initial,min,max,decimal=false){
 if(numberResolve)return Promise.resolve(null);
 const d=$('numberDialog');$('numberTitle').textContent=title;$('numberHelp').textContent=help;$('numberError').textContent='';$('numberValue').value=initial;$('numberValue').inputMode=decimal?'decimal':'numeric';
 if(typeof d.showModal==='function')d.showModal();else d.setAttribute('open','');
 $('numberValue').focus();
 return new Promise(resolve=>{numberResolve={resolve,min,max,decimal}});
}
function finishNumber(n){const p=numberResolve;numberResolve=null;const d=$('numberDialog');if(d.open&&typeof d.close==='function')d.close();else d.removeAttribute('open');p?.resolve(n)}
$('numberCancel').onclick=()=>finishNumber(null);
$('numberDialog').addEventListener('cancel',e=>{e.preventDefault();finishNumber(null)});
$('numberForm').onsubmit=e=>{
 e.preventDefault();if(!numberResolve)return;
 const t=$('numberValue').value.replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/\u066b/g,'.').trim(),n=Number(t);
 if(!(numberResolve.decimal?/^\d+(?:\.\d{1,3})?$/.test(t):/^\d+$/.test(t))||!Number.isFinite(n)||n<numberResolve.min||n>numberResolve.max){$('numberError').textContent='عدد معتبر بین '+numberResolve.min+' و '+numberResolve.max+' وارد کن.';return}
 finishNumber(n);
};
async function refreshAll(){
 if(refreshBusy||actionBusy||lifeBusy)return;refreshBusy=true;conn('در حال بررسی اتصال...');
 try{const s=await verifyState();render(s);const v=await lifeRead(false);if(!v)throw Error('DAY_UNAVAILABLE');if(Number(v.state_seq)>Number(lastRenderedState?.last_event_seq||0))render(await verifyState(v.state_seq));if(activeTab==='today'&&!v.agenda)throw Error('TODAY_UNAVAILABLE');if(activeTab==='calendar')await tlLoad();if(activeTab==='week')await weekLoad();conn('متصل • اطلاعات بازخوانی شد',true);notify('اطلاعات بازخوانی شد.')}
 catch(e){conn('اتصال یا احراز هویت برقرار نیست');notify('اطلاعات جدید تأیید نشد. اگر نشست منقضی شده، پلنر را از داخل تلگرام دوباره باز کن.','error')}
 finally{refreshBusy=false}
}
$('reconnect').onclick=refreshAll;
$('dayRefresh').onclick=refreshAll;
$('tlTodayButton').onclick=()=>{$('tlDate').value=tlToday();$('tlRange').value='1';tlLoad()};
$('tlWeekButton').onclick=()=>{$('tlRange').value='7';tlLoad()};
$('tlPrev').onclick=()=>shiftDate(-1);
$('tlNext').onclick=()=>shiftDate(1);
function shiftDate(dir){const d=new Date($('tlDate').value+'T12:00:00Z');if(!Number.isFinite(d.getTime()))return;d.setUTCDate(d.getUTCDate()+dir*Number($('tlRange').value));$('tlDate').value=d.toISOString().slice(0,10);tlLoad()}
showTab('today');
if(lastRenderedState)conn('متصل • اطلاعات پلنر خوانده شد',true);else conn('اتصال برقرار نیست؛ بازخوانی کن');


let timeLoaded=null,timeLoadSeq=0,timeSaving=false;
const timeEl=$('timeDialog');
const tehranParts=at=>{const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(at));const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return {day:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute}};
function closeTime(){if(timeSaving)return;++timeLoadSeq;timeLoaded=null;if(timeEl.open&&typeof timeEl.close==='function')timeEl.close();else timeEl.removeAttribute('open')}
$('timeCancel').onclick=closeTime;timeEl.addEventListener('cancel',e=>{e.preventDefault();closeTime()});
async function loadTime(){
 const seq=++timeLoadSeq;timeLoaded=null;$('timeSave').disabled=true;$('timeError').textContent='در حال خواندن ثبت قبلی…';$('timeExisting').textContent='';
 const kind=$('timeKind').value,day=$('timeDay').value;$('timeNextWrap').hidden=kind!=='bedtime';$('timeNextDay').checked=false;
 try{const x=await api('/api/personal/time?day='+encodeURIComponent(day)+'&kind='+kind);if(seq!==timeLoadSeq)return;
  timeLoaded=x.record;$('timeDay').min=x.record.oldest;$('timeDay').max=x.record.today;
  if(x.record.at){const q=tehranParts(x.record.at);$('timeClock').value=q.time;$('timeNextDay').checked=kind==='bedtime'&&q.day!==day;$('timeExisting').textContent='ساعت قبلی: '+q.day+' | '+q.time}
  else{$('timeClock').value='';$('timeExisting').textContent='هنوز ثبت نشده.'}
  $('timeError').textContent='';$('timeSave').disabled=false;
 }catch(e){if(seq===timeLoadSeq)$('timeError').textContent='خواندن ثبت قبلی ممکن نشد؛ تاریخ را دوباره انتخاب کن.'}
}
$('timeKind').onchange=loadTime;$('timeDay').onchange=loadTime;
$('editTimes').onclick=()=>{if(actionBusy||lifeBusy||timeSaving)return;$('timeKind').value='wake';$('timeDay').value=personalView?.day?.day||tlToday();if(typeof timeEl.showModal==='function')timeEl.showModal();else timeEl.setAttribute('open','');loadTime()};
$('timeForm').onsubmit=async e=>{
 e.preventDefault();if(!timeLoaded||timeSaving)return;timeSaving=true;$('timeSave').disabled=true;$('timeCancel').disabled=true;
 const b={kind:$('timeKind').value,day:$('timeDay').value,time:$('timeClock').value,after_midnight:$('timeNextDay').checked,expected_at:timeLoaded.at,request_id:lifeKey()};
 try{const x=await api('/api/personal/time',{method:'POST',body:JSON.stringify(b)});await lifeRead(false);notify('ساعت '+(b.kind==='wake'?'بیداری':'آماده خواب')+' برای '+b.day+' بازخوانی و تأیید شد.','success');timeSaving=false;closeTime()}
 catch(e){const er=safeError(e);$('timeError').textContent=er==='TIME_IN_FUTURE_OR_INVALID'?'زمان آینده یا نامعتبر است.':er==='WAKE_BEDTIME_ORDER'?'ساعت خواب نمی‌تواند پیش از بیداری همان روز باشد.':er==='INVALID_NEXT_DAY'?'بعد از نیمه‌شب فقط برای خواب تا ساعت ۰۵:۵۹ است.':'ثبت تأیید نشد؛ برای بررسی نتیجه، تاریخ را دوباره انتخاب کن.';if(er==='TIME_CHANGED_REFRESH_REQUIRED'||er==='BACKEND_RECOVERING')timeLoaded=null}
 finally{timeSaving=false;$('timeCancel').disabled=false;$('timeSave').disabled=!timeLoaded}
};


/* presentation-only theme; no server or private journal write */
const brandTheme=document.getElementById('themeSelect');
const brandMedia=window.matchMedia('(prefers-color-scheme: dark)');
function applyBrandTheme(choice){if(!['auto','light','dark'].includes(choice))choice='auto';document.documentElement.dataset.theme=choice==='auto'?(brandMedia.matches?'dark':'light'):choice;brandTheme.value=choice;try{localStorage.setItem('primer.brand.theme',choice)}catch{}}
let brandChoice='auto';try{brandChoice=localStorage.getItem('primer.brand.theme')||'auto'}catch{}
applyBrandTheme(brandChoice);brandTheme.addEventListener('change',()=>applyBrandTheme(brandTheme.value));brandMedia.addEventListener?.('change',()=>{if(brandTheme.value==='auto')applyBrandTheme('auto')});


let offlineBatch=null,offlineApproved=false,offlineBusy=false,offlineAck=null;
const offInfo=s=>$('offlineInfo').textContent=s;
const offControls=()=>{$('offlinePreview').disabled=offlineBusy||!offlineBatch;$('offlineCommit').disabled=offlineBusy||!offlineApproved;$('offlineReceipt').disabled=offlineBusy||!offlineAck;$('offlineFile').disabled=offlineBusy;$('offlinePlanExport').disabled=offlineBusy};
function offDownload(name,obj){const b=new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}),u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
$('offlineFile').onchange=async()=>{offlineBatch=null;offlineApproved=false;offlineAck=null;offControls();try{const f=$('offlineFile').files?.[0];if(!f)return;if(f.size>65536)throw Error('FILE_TOO_LARGE');const b=JSON.parse(await f.text());if(b.schema!=='primer.planner.offline.v1'||!Array.isArray(b.rows)||!b.rows.length||b.rows.length>50)throw Error('INVALID_FILE');offlineBatch={schema:b.schema,rows:b.rows};offInfo(b.rows.length+' ثبت انتخاب شد؛ ابتدا پیش‌نمایش بگیر.')}catch{offInfo('فایل ثبت‌های آفلاین معتبر نیست.')}finally{offControls()}};
$('offlinePreview').onclick=async()=>{if(!offlineBatch||offlineBusy)return;offlineBusy=true;offlineApproved=false;offControls();try{const p=await api('/api/personal/offline-preview',{method:'POST',body:JSON.stringify(offlineBatch)});if(!p.ok||!Array.isArray(p.receipt))throw Error('INVALID_PREVIEW');offlineApproved=true;offInfo(p.added+' ثبت جدید آماده انتقال؛ '+(p.receipt.length-p.added)+' ثبت از قبل موجود. فقط با تأیید تو وارد می‌شوند.')}catch(e){offInfo('پیش‌نمایش تأیید نشد: '+safeError(e))}finally{offlineBusy=false;offControls()}};
$('offlineCommit').onclick=async()=>{if(!offlineBatch||!offlineApproved||offlineBusy)return;offlineBusy=true;offlineApproved=false;offControls();try{const p=await api('/api/personal/offline-import',{method:'POST',body:JSON.stringify({...offlineBatch,confirm:true})});if(!p.ok||p.committed!==true||!Array.isArray(p.receipt)||p.receipt.length!==offlineBatch.rows.length||!offlineBatch.rows.every(x=>p.receipt.some(y=>y.id===x.id&&['IMPORTED','ALREADY_IMPORTED','ALREADY_RECORDED'].includes(y.status))))throw Error('UNVERIFIED_RECEIPT');offlineAck={schema:'primer.planner.offline.receipt.v1',rows:offlineBatch.rows,received_at:new Date().toISOString()};offInfo(p.added+' ثبت جدید منتقل شد؛ رسید را در حالت آفلاین وارد کن تا همان موارد با حفظ پشتیبان به بایگانی منتقل شوند.');await lifeRead(false);notify('انتقال آفلاین تأیید شد.','success')}catch(e){offInfo('نتیجه انتقال تأیید نشد؛ دوباره پیش‌نمایش بگیر. ثبت تکراری وارد نمی‌شود.')}finally{offlineBusy=false;offControls()}};
$('offlineReceipt').onclick=()=>{if(offlineAck)offDownload('primer-offline-receipt.json',offlineAck)};
$('offlinePlanExport').onclick=async()=>{if(offlineBusy)return;offlineBusy=true;offControls();try{const start=tlToday(),p=await api('/api/timeline?date='+encodeURIComponent(start)+'&days=7');if(!p.ok||!Array.isArray(p.events))throw Error('PLAN_UNAVAILABLE');const rows=p.events.slice(0,200).map(e=>({day:e.occurrence,time:e.time,title:e.title,duration:e.duration_min,status:e.status,...(e.study_plan?{study_plan:e.study_plan}:{})}));offDownload('primer-offline-plan.json',{schema:'primer.planner.offline.plan.v1',start,generated_at:new Date().toISOString(),rows});offInfo('نسخه برنامه تهیه شد؛ فایل را در حالت تمرکز وارد کن. این فایل ممکن است اطلاعات شخصی تقویم داشته باشد.')}catch{offInfo('دریافت برنامه تأیید نشد.')}finally{offlineBusy=false;offControls()}};
offControls();


let notePending=null,noteBusy=false;
const noteStatus=s=>$('noteStatus').textContent=s;
async function noteRead(){try{const p=await api('/api/personal/notes');if(p.ok!==true||!Number.isInteger(p.count))throw Error('NOTE_READ_FAILED');$('noteCount').textContent=p.count+' نوشته ثبت‌شده | پاسخ AI خاموش است.'+(p.chat_status==='DEGRADED'?' | اتصال چت تلگرام برقرار نیست.':'')}catch{noteStatus('خواندن وضعیت دفترچه ممکن نشد.')}}
$('privateNotes').addEventListener('toggle',()=>{if($('privateNotes').open)noteRead()});
$('noteRefresh').onclick=noteRead;
$('noteSave').onclick=async()=>{if(noteBusy)return;
 const text=$('noteText').value;if(!text.trim()){noteStatus('ابتدا چیزی بنویس.');return}
 if(notePending&&notePending.text!==text){noteStatus('نتیجه نوشته قبلی هنوز مشخص نیست؛ برای جلوگیری از تکرار، ابتدا همان متن را دوباره ثبت کن.');return}
 if(!notePending)notePending={key:'web:'+crypto.randomUUID(),text,at:new Date().toISOString()};
 noteBusy=true;$('noteSave').disabled=true;$('noteText').readOnly=true;noteStatus('در حال ثبت...');
 try{const p=await api('/api/personal/notes',{method:'POST',body:JSON.stringify(notePending)});if(p.ok!==true||typeof p.recorded!=='boolean'||!Number.isInteger(p.count))throw Error('NOTE_READBACK_FAILED');$('noteText').value='';notePending=null;noteStatus('ثبت نوشته تأیید شد. هیچ تحلیل خودکاری انجام نشد.');$('noteCount').textContent=p.count+' نوشته ثبت‌شده';}
 catch{noteStatus('ثبت تأیید نشد. متن را نگه دار و همان نوشته را دوباره ثبت کن.')}
 finally{noteBusy=false;$('noteSave').disabled=false;$('noteText').readOnly=false}
};


const OFF_QUEUE='primer.offline.study.v1',OFF_PLAN='primer.offline.plan.v1',OFF_ARCH='primer.offline.archive.v1',OFF_CACHE='primer-offline-study-v153';
const eqOffline=(a,b)=>a.id===b.id&&a.kind===b.kind&&a.day===b.day&&a.at===b.at&&a.amount===b.amount;
const easyStatus=s=>$('offlineEasyStatus').textContent=s;
let easyBusy=false;
function localRows(k){const a=JSON.parse(localStorage.getItem(k)||'[]');if(!Array.isArray(a))throw Error('INVALID_LOCAL_STORAGE');return a}
function showEasy(){try{const n=localRows(OFF_QUEUE).length;$('offlineLocalSync').disabled=easyBusy||offlineBusy||!n;$('offlineLocalSync').textContent=n?'انتقال '+n+' ثبت همین مرورگر':'ثبت محلی در انتظار انتقال نیست'}catch{$('offlineLocalSync').disabled=true}}
window.addEventListener('storage',e=>{if(e.key===OFF_QUEUE)showEasy()});
window.addEventListener('focus',showEasy);
$('offlineTransfer').addEventListener('toggle',showEasy);showEasy();
async function prepareOfflinePage(){
 if(!('serviceWorker'in navigator)||!('caches'in window))throw Error('OFFLINE_UNSUPPORTED');
 const scope=new URL('./offline/',location.href),reg=await navigator.serviceWorker.register(new URL('sw.js',scope),{scope:scope.pathname});
 const deadline=Date.now()+15000;while(Date.now()<deadline){
  const c=await caches.open(OFF_CACHE),a=await c.match(new URL('index.html',scope)),b=await c.match(new URL('manifest.webmanifest',scope));
  if(reg.active&&a&&b&&a.ok&&b.ok)return true;
  await new Promise(r=>setTimeout(r,150));
 }
 throw Error('OFFLINE_CACHE_NOT_READY');
}
$('offlinePrepare').onclick=async()=>{if(easyBusy||offlineBusy)return;easyBusy=true;$('offlinePrepare').disabled=true;showEasy();easyStatus('در حال آماده‌سازی...');
 try{
  await prepareOfflinePage();
  const start=tlToday(),p=await api('/api/timeline?date='+encodeURIComponent(start)+'&days=7');
  if(!p.ok||!Array.isArray(p.events)||p.events.length>200)throw Error('PLAN_UNAVAILABLE');
  const rows=p.events.map(e=>({day:e.occurrence,time:e.time,title:e.title,duration:e.duration_min,status:e.status,...(e.study_plan?{study_plan:e.study_plan}:{})}));
  const plan={schema:'primer.planner.offline.plan.v1',start,generated_at:new Date().toISOString(),rows};
  localStorage.setItem(OFF_PLAN,JSON.stringify(plan));
  if(localStorage.getItem(OFF_PLAN)!==JSON.stringify(plan))throw Error('PLAN_STORAGE_FAILED');
  easyStatus('آماده است: برنامه ۷ روزه روی همین مرورگر ذخیره شد. حالت تمرکز را باز کن؛ اگر مرورگر دیگری باز شد، برنامه را با فایل منتقل کن.');
 }catch(e){easyStatus('آماده‌سازی کامل تأیید نشد؛ حالت تمرکز را در مرورگر عادی یک‌بار آنلاین باز کن. در صورت جدا بودن حافظه، از انتقال فایل استفاده کن.')}
 finally{easyBusy=false;$('offlinePrepare').disabled=false;showEasy()}
};
$('offlineLocalSync').onclick=async()=>{if(easyBusy||offlineBusy)return;easyBusy=true;showEasy();$('offlinePrepare').disabled=true;
 try{
  const rows=localRows(OFF_QUEUE);if(!rows.length||rows.length>50)throw Error('INVALID_QUEUE');
  const batch={schema:'primer.planner.offline.v1',rows};
  const preview=await api('/api/personal/offline-preview',{method:'POST',body:JSON.stringify(batch)});
  if(!preview.ok||!Array.isArray(preview.receipt)||preview.receipt.length!==rows.length)throw Error('PREVIEW_FAILED');
  const result=await api('/api/personal/offline-import',{method:'POST',body:JSON.stringify({...batch,confirm:true})});
  if(!result.ok||result.committed!==true||!Array.isArray(result.receipt)||result.receipt.length!==rows.length||!rows.every(r=>result.receipt.some(x=>x.id===r.id&&['IMPORTED','ALREADY_IMPORTED','ALREADY_RECORDED'].includes(x.status))))throw Error('SYNC_NOT_VERIFIED');
  const archive=localRows(OFF_ARCH);for(const r of rows)if(!archive.some(x=>eqOffline(x,r)))archive.push(r);
  localStorage.setItem(OFF_ARCH,JSON.stringify(archive));
  if(!rows.every(r=>localRows(OFF_ARCH).some(x=>eqOffline(r,x))))throw Error('ARCHIVE_NOT_VERIFIED');
  const current=localRows(OFF_QUEUE);localStorage.setItem(OFF_QUEUE,JSON.stringify(current.filter(x=>!rows.some(r=>eqOffline(r,x)))));
  easyStatus(result.added+' ثبت جدید منتقل شد؛ نسخه محلی در بایگانی محفوظ است.');await lifeRead(false);
 }catch(e){easyStatus('انتقال کامل تأیید نشد. ثبت‌ها محفوظ‌اند؛ دوباره امتحان کن. در صورت اختلاف ساعت، ابتدا آن را در پلنر بررسی کن.')}
 finally{easyBusy=false;$('offlinePrepare').disabled=false;showEasy()}
};


let evidenceOn=null,evidenceBusy=false;
function renderEvidence(p){if(!p.ok||typeof p.enabled!=='boolean')throw Error('EVIDENCE_UNAVAILABLE');evidenceOn=p.enabled;$('evidenceToggle').textContent=p.enabled?'توقف جمع‌آوری':'فعال‌کردن جمع‌آوری';$('evidenceInfo').textContent=(p.enabled?(p.state==='VERIFIED'?'جمع‌آوری محلی تأییدشده':'در انتظار بازخوانی معتبر'):'متوقف')+(p.source_seq!==null?' | رویداد منبع '+p.source_seq:'')+' | بدون ارسال خارجی؛ مصرف مستقیم انجین‌ها هنوز تأیید نشده.';$('evidenceToggle').disabled=false}
async function readEvidence(){if(evidenceBusy)return;try{renderEvidence(await api('/api/personal/evidence'))}catch{$('evidenceInfo').textContent='خواندن وضعیت ممکن نشد.'}}
$('evidenceSettings').addEventListener('toggle',()=>{if($('evidenceSettings').open)readEvidence()});
$('evidenceRefresh').onclick=readEvidence;
$('evidenceToggle').onclick=async()=>{if(evidenceBusy||evidenceOn===null)return;evidenceBusy=true;$('evidenceToggle').disabled=true;try{renderEvidence(await api('/api/personal/evidence',{method:'POST',body:JSON.stringify({enabled:!evidenceOn})}))}catch{$('evidenceInfo').textContent='تغییر وضعیت تأیید نشد؛ بازخوانی کن.';evidenceOn=null}finally{evidenceBusy=false;$('evidenceToggle').disabled=evidenceOn===null}};

const weekControl=(function weekController(){
let weekStartDate=null,weekEvents=[],weekDecisions=[],weekLoadSeq=0,weekStateSeq=null,weekCalendarSeq=null;
const dayAdd=(d,n)=>{const a=new Date(d+'T12:00:00Z');if(!Number.isFinite(a.getTime()))throw Error('INVALID_WEEK_DATE');a.setUTCDate(a.getUTCDate()+n);return a.toISOString().slice(0,10)};
const saturday=d=>dayAdd(d,-((new Date(d+'T12:00:00Z').getUTCDay()+1)%7));
const mid=d=>Date.parse(d+'T00:00:00+03:30');
const clock=ms=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tehran',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(ms));
const dateLabel=d=>new Intl.DateTimeFormat('fa-IR',{weekday:'long',month:'short',day:'numeric',timeZone:'Asia/Tehran'}).format(new Date(d+'T12:00:00Z'));
const isStudy=e=>e.title==='مطالعه دستیاری';
function openDay(day){$('tlDate').value=day;$('tlRange').value='1';showTab('calendar')}
function details(e,day,btn){document.querySelectorAll('.week-card').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));const d=$('weekDetail');d.replaceChildren();const h=document.createElement('b');h.textContent=e.title;const m=document.createElement('p');m.textContent=e.occurrence+' | '+e.time+' | '+(e.duration_min===0?'مدت نامشخص':e.duration_min+' دقیقه')+' | '+(tlLabels[e.status]||e.status)+(e.conflicts?.length?' | تداخل زمانی':'');const b=document.createElement('button');b.type='button';b.textContent='بازکردن تقویم این روز';b.onclick=()=>openDay(day);d.append(activityRow(e,weekStateSeq,weekCalendarSeq),b)}
function renderWeek(){const grid=$('weekGrid');grid.replaceChildren();$('weekDetail').replaceChildren();if(!weekStartDate)return;const days=Array.from({length:7},(_,i)=>dayAdd(weekStartDate,i));const mode=$('weekFilter').value,events=weekEvents.filter(e=>mode==='all'||mode==='study'&&isStudy(e)||mode==='confirmed'&&e.status==='CONFIRMED');let study=0;for(const e of weekEvents){if(isStudy(e)&&e.status!=='COMPLETED'){study+=Math.max(0,Math.min(e.end,mid(dayAdd(weekStartDate,7)))-Math.max(e.at,mid(weekStartDate)))/60000}}
$('weekSummary').textContent=dateLabel(days[0])+' تا '+dateLabel(days[6])+' | مطالعه برنامه‌ریزی‌شده: '+(study/60).toLocaleString('fa-IR',{maximumFractionDigits:2})+' ساعت | '+events.length+' رویداد در نمایش';
for(const day of days){const col=document.createElement('section');col.className='week-day';col.dataset.day=day;col.dataset.today=String(day===tlToday());const head=document.createElement('button');head.type='button';head.className='week-head';head.textContent=dateLabel(day);head.onclick=()=>openDay(day);col.append(head);const a=mid(day),b=mid(dayAdd(day,1));const rows=events.filter(e=>e.end>e.at?e.at<b&&e.end>a:e.at>=a&&e.at<b);
for(const e of rows){const btn=document.createElement('button');btn.type='button';btn.className='week-card';btn.dataset.status=e.status;btn.dataset.study=String(isStudy(e));btn.setAttribute('aria-pressed','false');const t=document.createElement('span');t.className='week-clock';t.textContent=e.end>e.at?clock(Math.max(a,e.at))+' – '+(e.end>=b?'24:00':clock(e.end)):clock(e.at);const title=document.createElement('b');title.textContent=e.title;const meta=document.createElement('small');meta.textContent=(tlLabels[e.status]||e.status)+(e.at<a?' · ادامه از قبل':'')+(e.duration_min===0?' · مدت نامشخص':'')+(e.conflicts?.length?' · تداخل':'');btn.append(t,title,meta);btn.onclick=()=>details(e,day,btn);col.append(btn)}
if(!rows.length){const empty=document.createElement('small');empty.className='week-empty';empty.textContent='برنامه‌ای در این نمایش نیست';col.append(empty)}grid.append(col)}}
async function load(day=weekStartDate||tlToday()){let start;try{start=saturday(day)}catch{return}const seq=++weekLoadSeq;weekStartDate=start;$('weekDate').value=start;$('weekSummary').textContent='در حال خواندن برنامه هفته…';$('weekGrid').replaceChildren();$('weekDetail').replaceChildren();$('weekDecisions').replaceChildren();weekEvents=[];try{const x=await api('/api/timeline?date='+encodeURIComponent(start)+'&days=7');if(seq!==weekLoadSeq)return;acceptCalendar(x);weekStateSeq=x.state_seq;weekCalendarSeq=x.calendar_seq;weekDecisions=x.decisions||[];$('weekDecisions').replaceChildren(decisionHistory(weekDecisions,weekStateSeq,weekCalendarSeq));weekEvents=x.events.filter(e=>e.status!=='CANCELLED'&&Number.isFinite(e.at)&&Number.isFinite(e.end)&&typeof e.title==='string');renderWeek()}catch{if(seq===weekLoadSeq){$('weekSummary').textContent='برنامه هفته خوانده نشد؛ بازخوانی کن.';$('weekGrid').replaceChildren();$('weekDetail').replaceChildren()}}}
$('weekPrev').onclick=()=>load(dayAdd(weekStartDate||tlToday(),-7));$('weekNext').onclick=()=>load(dayAdd(weekStartDate||tlToday(),7));$('weekCurrent').onclick=()=>load(tlToday());$('weekRefresh').onclick=()=>load();$('weekDate').onchange=()=>load($('weekDate').value);$('weekFilter').onchange=()=>{if($('weekGrid').children.length)renderWeek()};return {load};
})();
function weekLoad(day){return weekControl.load(day)}

$('residencyRefresh').onclick=residencyRead;residencyRead();
