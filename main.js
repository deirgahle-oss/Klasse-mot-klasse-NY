import { VIDEO_PART_SIZE, VIDEO_MAX_SIZE, VIDEO_TYPES } from './lib/video.mjs';
import './style.css';
import { getUser, handleAuthCallback, login, logout, requestPasswordRecovery, signup, updateUser } from '@netlify/identity';
import QRCode from 'qrcode';
import { CLASSES, format, phase } from './lib/rules.mjs';
const $=s=>document.querySelector(s), app=$('#app');
const params=new URLSearchParams(location.search);
const mode=location.pathname.includes('admin')?'admin':location.pathname.includes('storskjerm')?'screen':'student';
document.body.classList.add(`view-${mode}`);
let id=params.get('game')||'', data=null, lastSignature='', offset=0, connected=false, pollTimer, busy=false, editingId=null, draftTimer, answerTimer, pending=null, sending=false, answerSeq=Date.now(), soundEnabled=false, audio=new Audio();
audio.loop=true;
let session=readSession(), organizer=null;
const gameUpdates=typeof BroadcastChannel==='function'?new BroadcastChannel('kmk-game-updates'):null;
gameUpdates?.addEventListener('message',event=>{if(id&&event.data===id)poll();});
function loginPage(message=''){
 title('Arrangørinnlogging');
 app.innerHTML=header()+`<main class="layout"><section class="card login-card"><h1>Arrangørinnlogging</h1>
 <form id="organizerLogin">
 <label>E-post<input name="email" type="email" autocomplete="username" required></label>
 <label>Passord<input name="password" type="password" autocomplete="current-password" required></label>
 <p id="loginStatus" role="status">${E(message)}</p>
 <div class="row"><button class="accent" value="login">Logg inn</button><button class="secondary" value="signup">Opprett konto</button></div>
 </form>
 <p><button type="button" class="secondary" id="forgotPassword">Glemt passord?</button></p>
 </section></main>`;
 $('#forgotPassword').onclick=()=>forgotPasswordPage($('#organizerLogin').elements.email.value);
 $('#organizerLogin').onsubmit=async e=>{
  e.preventDefault();
  const form=e.currentTarget, fields=new FormData(form);
  const status=$('#loginStatus'), buttons=[...form.querySelectorAll('button')];
  buttons.forEach(button=>button.disabled=true);
  try{
   if(e.submitter.value==='signup'){
    await signup(fields.get('email'),fields.get('password'));
    status.textContent='Sjekk innboksen og åpne lenken for å bekrefte e-postadressen. Logg deretter inn her.';
    form.elements.password.value='';
   }else{
    await login(fields.get('email'),fields.get('password'));
    location.reload();
   }
  }catch(error){status.textContent=error.message;}
  finally{buttons.forEach(button=>button.disabled=false);}
 };
}
function forgotPasswordPage(email=''){
 title('Glemt passord');
 app.innerHTML=header()+`<main class="layout"><section class="card login-card">
 <h1>Glemt passord?</h1>
 <form id="passwordRecovery">
 <label>E-post<input name="email" type="email" autocomplete="email" value="${E(email)}" required></label>
 <p role="status"></p>
 <button class="accent">Send tilbakestillingslenke</button>
 </form>
 <p><a href="/admin.html">Tilbake til innlogging</a></p>
 </section></main>`;
 $('#passwordRecovery').onsubmit=async event=>{
  event.preventDefault();
  const form=event.currentTarget, button=event.submitter, status=form.querySelector('[role="status"]');
  const sent='Hvis e-postadressen er registrert, får du en lenke for å velge nytt passord.';
  button.disabled=true;
  try{
   await requestPasswordRecovery(form.elements.email.value.trim());
   status.textContent=sent;
  }catch(error){
   status.textContent=[400, 404, 422, 429].includes(error.status)?sent:'Kunne ikke sende lenken. Prøv igjen om litt.';
  }finally{button.disabled=false;}
 };
}
function resetPasswordPage(){
 title('Velg nytt passord');
 app.innerHTML=header()+`<main class="layout"><section class="card login-card">
 <h1>Velg nytt passord</h1>
 <form id="passwordReset">
 <label>Nytt passord<input name="password" type="password" autocomplete="new-password" required></label>
 <label>Gjenta nytt passord<input name="repeatPassword" type="password" autocomplete="new-password" required></label>
 <p role="status"></p>
 <button class="accent">Lagre nytt passord</button>
 </form></section></main>`;
 $('#passwordReset').onsubmit=async event=>{
  event.preventDefault();
  const form=event.currentTarget, button=event.submitter, status=form.querySelector('[role="status"]');
  const password=form.elements.password.value;
  if(password!==form.elements.repeatPassword.value){
   status.textContent='Passordene er ulike.';
   form.elements.repeatPassword.focus();
   return;
  }
  button.disabled=true;
  try{
   await updateUser({password});
   location.replace('/admin.html');
  }catch(error){
   status.textContent=error.status===401?'Økten er utløpt. Gå tilbake til innloggingen og be om en ny lenke.':error.message;
   button.disabled=false;
  }
 };
}
app.addEventListener('click',async event=>{
 const button=event.target.closest('#organizerLogout');
 if(!button||button.disabled)return;
 button.disabled=true;
 button.textContent='Logger ut …';
 try{
  await logout();
  organizer=null;
  clearTimeout(pollTimer);
  location.replace('/admin.html');
 }catch{
  button.disabled=false;
  button.textContent='Logg ut';
  notify('Kunne ikke logge ut. Prøv igjen.',true);
 }
});
function readSession(){try{return JSON.parse(localStorage.getItem(`kmk:${id}`)||'null');}catch{return null;}}
function escape(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
const E=escape;
function notify(text,error=false){const n=$('#notice');n.textContent=text;n.className='visible'+(error?' error':'');clearTimeout(n.timer);n.timer=setTimeout(()=>n.className='',5000);}
async function api(op,extra={}){const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);try{if(mode==='admin')await getUser();const r=await fetch('/api/game',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,id,...(mode==='student'?session||{}:{}),...extra,view:mode}),signal:controller.signal});let d;try{d=await r.json();}catch{throw Error('Serveren svarer ikke. Prøv igjen.');}if(!r.ok){const e=Error(d.error||'Noe gikk galt.');e.status=r.status;throw e;}if(mode==='admin'&&!['state','list','draft'].includes(op))gameUpdates?.postMessage(extra.id||id);return d;}finally{clearTimeout(timeout);}}
function header(name='Klasse mot klasse'){return `<header class="topbar"><a class="brand" href="${mode==='admin'?'/admin.html':'/'}"><span class="brand-mark">K×K</span><span class="brand-name">${E(name)}</span></a><nav class="nav">${mode==='student'?'':'<span class="desktop">Arrangør</span><a href="/">Elevvisning →</a>'}${mode==='admin'&&organizer?'<button class="secondary small" id="organizerLogout">Logg ut</button>':''}<span class="connection ${connected?'':'offline'}"><span class="dot"></span><span id="connection">${connected?'Tilkoblet':'Kobler til'}</span></span></nav></header>`;}
function title(text){document.title=`${text} · Klasse mot klasse`;}
function options(items,selected){return items.map(x=>`<option value="${E(x)}" ${x===selected?'selected':''}>${E(x)}</option>`).join('');}
function unit(q){return q.unit==='tid'?'min:sek':q.unit==='egendefinert'?q.customUnit:q.unit;}
function value(q,v){return `${format(v,q.unit)}${q.unit==='tid'?'':` ${unit(q)}`}`;}
function stagePhase(){return data?.game.state?phase(data.game.state,Date.now()+offset):'waiting';}
const labels={waiting:'Venter på deltakere',ready:'Klar til start',active:'Spørsmål aktivt',countdown:'Fem sekunder igjen',locked:'Svar låst',revealed:'Viser fasit',results:'Resultater / topp 3',finished:'Fullført'};
async function upload(file){if(!file)return '';if(file.size>4*1024*1024)throw Error('Filen må være mindre enn 4 MB.');await getUser();const r=await fetch('/api/media',{method:'POST',headers:{'Content-Type':file.type==='audio/mp3'?'audio/mpeg':file.type},body:file});if(!r.ok)throw Error(await r.text());return (await r.json()).url;}
function rankingsHtml(r,limit=3,fullClasses=false){if(!r)return '<p>Ingen resultater ennå.</p>';const list=(items,classes)=>items.length?items.map((p,i)=>`<div class="rank-row"><span class="eyebrow">${String(i+1).padStart(2,'0')}</span><span>${E(p.name)}<br><small>${classes?`${p.count} deltakere`:E(p.className)}</small></span><strong>${format(p.points)} <small>p</small></strong></div>`).join(''):'<p class="muted">Ingen deltakere ennå.</p>';return `<div class="grid"><section><div class="rank-title"><h2>Klasser</h2><span class="eyebrow">Snittpoeng</span></div>${list(fullClasses?r.classes:r.classes.slice(0,limit),true)}</section><section><div class="rank-title"><h2>Enkeltelever</h2><span class="eyebrow">Snittpoeng</span></div>${list(r.people.slice(0,limit),false)}</section></div>`;}
function modal(content){$('#modal')?.remove();const el=document.createElement('dialog');el.id='modal';el.innerHTML=`<div class="row between"><span class="eyebrow">Klasse mot klasse</span><button class="secondary small" id="closeModal">Lukk ×</button></div>${content}`;document.body.append(el);el.showModal();$('#closeModal').onclick=()=>el.close();el.addEventListener('click',e=>{if(e.target===el)el.close();});return el;}
async function initializeAdmin(){if(mode==='screen'){if(!id){app.innerHTML=header()+'<main class="layout"><h1>Velg en konkurranse</h1><p>Åpne storskjerm fra arrangørpanelet.</p><a href="/admin.html">Gå til arrangørpanelet</a></main>';return;}document.body.classList.add('screen');await poll();return;}if(params.get('share')){const share=params.get('share');modal('<h2 style="margin-top:25px">Hent delt konkurranse</h2><p>Dette lager en egen kopi med spørsmål og klasser. Deltakere og resultater følger ikke med.</p><button id="import">Lag min kopi</button>');$('#import').onclick=async()=>{try{const d=await api('import',{share});location.href=`/admin.html?game=${d.id}`;}catch(e){notify(e.message,true);}};}
 if(id)await poll();else await dashboard();}
async function dashboard(){const d=await api('list');connected=true;title('Mine konkurranser');app.innerHTML=header()+`<main class="layout"><div class="page-heading"><div><span class="eyebrow">Arrangør / Oversikt</span><h1>Mine konkurranser</h1><p class="muted">Samle klassene. Still spørsmålet. Se hvem som treffer.</p></div><span class="badge">Opptil 200 deltakere</span></div><div class="grid"><section class="card"><span class="eyebrow">01 / Lag noe nytt</span><h2 style="margin:15px 0">Opprett konkurranse</h2><form id="createGame"><label>Konkurransens navn<input name="title" value="Klasse mot klasse" maxlength="120" required></label><p style="margin:22px 0 0;font-size:13px">Velg klassene som skal delta</p><div class="checks" id="classChecks">${CLASSES.map(c=>`<label><input type="checkbox" name="class" value="${E(c)}" checked>${E(c)}</label>`).join('')}</div><div class="row"><input id="newClass" placeholder="Navn på ny klasse" maxlength="60" style="flex:1;margin:0"><button type="button" class="secondary" id="addClass">Legg til</button></div><p class="error-text" id="createError"></p><button class="accent" type="submit">Opprett konkurranse →</button></form></section><section class="card"><div class="row between"><span class="eyebrow">02 / Klare til en ny runde</span><span class="badge">${d.games.length} konkurranser</span></div><h2 style="margin:18px 0">Tidligere konkurranser</h2><p class="muted" style="font-size:13px">«Åpne» starter en ny gjennomføring med de samme oppgavene, uten tidligere deltakere og poeng. «Fortsett» henter en pågående konkurranse akkurat der du slapp.</p><div id="gameList">${d.games.length?d.games.reverse().map(g=>`<article class="item"><small>${new Date(g.createdAt).toLocaleDateString('nb-NO')} · ${g.classes.length} klasser</small><h3>${E(g.title)}</h3><div class="row"><button class="small" data-open="${g.id}">Åpne</button><button class="small secondary" data-continue="${g.id}">Fortsett</button><button class="small secondary" data-share="${g.id}">Del</button><button class="small danger" data-delete="${g.id}">Slett</button></div></article>`).join(''):'<div class="empty">Her kommer konkurransene dine.<br>Opprett den første til venstre.</div>'}</div></section></div><p class="footer-note">SVAR OG KONKURRANSESTATUS LAGRES PÅ SERVEREN</p></main>`;$('#addClass').onclick=()=>{const input=$('#newClass'),name=input.value.trim();if(!name)return;if([...document.querySelectorAll('[name=class]')].some(c=>c.value===name))return notify('Klassen finnes allerede.',true);$('#classChecks').insertAdjacentHTML('beforeend',`<label><input type="checkbox" name="class" value="${E(name)}" checked>${E(name)}</label>`);input.value='';};$('#createGame').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);e.submitter.disabled=true;try{const d=await api('create',{title:f.get('title'),classes:f.getAll('class')});location.href=`/admin.html?game=${d.id}`;}catch(err){$('#createError').textContent=err.message;e.submitter.disabled=false;}};document.querySelectorAll('[data-continue]').forEach(btn=>btn.onclick=()=>location.href=`/admin.html?game=${btn.dataset.continue}`);document.querySelectorAll('[data-open]').forEach(btn=>btn.onclick=async()=>{if(!confirm('Åpne en ny gjennomføring? Tidligere deltakere og poeng slettes. Oppgavene beholdes. Velg Fortsett dersom du vil fortsette en pågående konkurranse.'))return;if(await act('reuse',{id:btn.dataset.open},false))location.href=`/admin.html?game=${btn.dataset.open}`;});document.querySelectorAll('[data-delete]').forEach(btn=>btn.onclick=async()=>{if(!confirm('Slett konkurransen med alle spørsmål, deltakere og svar?'))return;await act('delete',{id:btn.dataset.delete},false);await dashboard();});document.querySelectorAll('[data-share]').forEach(btn=>btn.onclick=async()=>{try{const d=await api('state',{id:btn.dataset.share});showShare(d.game.share);}catch(e){notify(e.message,true);}});}
function showShare(share){const url=`${location.origin}/admin.html?share=${share}`;modal(`<h2 style="margin-top:24px">Del oppgavene</h2><p>Lenken lager en kopi av oppgavene og klassene.</p><label>Delingslenke<input id="shareLink" readonly value="${E(url)}"></label><button id="copyShare" style="margin-top:18px">Kopier lenke</button>`);$('#copyShare').onclick=async()=>{try{await navigator.clipboard.writeText(url);notify('Lenken er kopiert.');}catch{$('#shareLink').select();}};}
async function act(op,extra={},refresh=true){if(busy)return;busy=true;try{await api(op,extra);if(refresh)await poll(true);return true;}catch(e){notify(e.message,true);return false;}finally{busy=false;}}
const videoFields = [
 ['introVideo','Introvideo','Vises før nedtellingen på storskjerm.'],
 ['taskVideo','Gjennomføringsvideo','Vises på storskjerm når svarene er låst, før fasiten.'],
];

function videoFieldsHtml(draft) {
 return videoFields.map(([name,label,help])=>`<div class="wide video-field" data-video-field="${name}">
  <label>${label}<input type="file" accept="video/mp4,video/webm"><small>Valgfri MP4 eller WebM, maks 500 MB. ${help}</small></label>
  <input type="hidden" name="${name}" value="${E(draft[name]||'')}">
  <p class="save-state" role="status"></p>
  <button type="button" class="small danger" hidden>Fjern video</button>
 </div>`).join('');
}

async function videoRequest(path, options) {
 const response=await fetch('/api/video'+path,options);
 if(!response.ok) throw Object.assign(new Error((await response.text())||'Videoopplastingen mislyktes.'),{status:response.status});
 return response;
}

async function uploadVideo(file, progress) {
 if(!VIDEO_TYPES.includes(file.type)||!file.size||file.size>VIDEO_MAX_SIZE) {
  throw Error('Velg en MP4- eller WebM-fil på maks 500 MB.');
 }
 await getUser();
 const session=await videoRequest('',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({size:file.size,type:file.type})});
 const {id}=await session.json();
 for(let start=0;start<file.size;start+=VIDEO_PART_SIZE) {
  const end=Math.min(file.size,start+VIDEO_PART_SIZE);
  const options={method:'PUT',body:file.slice(start,end)};
  const path=`?id=${id}&part=${start/VIDEO_PART_SIZE}`;
  try {await videoRequest(path,options);}
  catch(error) {
   if(error.status&&error.status<500&&error.status!==429) throw error;
   await videoRequest(path,options);
  }
  progress(Math.floor(100*end/file.size));
 }
 const completed=await videoRequest(`?id=${id}`,{method:'POST'});
 return (await completed.json()).url;
}

function syncVideoFields(form) {
 for(const [name] of videoFields) {
  const field=form.querySelector(`[data-video-field="${name}"]`);
  const saved=Boolean(form.elements[name].value);
  field.querySelector('[role=status]').textContent=saved?'Video lagt til.':'';
  field.querySelector('button').hidden=!saved;
 }
}

function bindVideoFields(form) {
 syncVideoFields(form);
 for(const [name] of videoFields) {
  const field=form.querySelector(`[data-video-field="${name}"]`);
  const input=field.querySelector('input[type=file]');
  const status=field.querySelector('[role=status]');
  field.querySelector('button').onclick=()=>{
   form.elements[name].value='';
   syncVideoFields(form);
   form.dispatchEvent(new Event('input'));
  };
  input.onchange=async ()=>{
   const file=input.files[0];
   if(!file||form.dataset.uploading||$('#saveQuestion').disabled) return;
   form.dataset.uploading='video';
   const locked=[...form.querySelectorAll('input[type=file],button')].filter(el=>!el.disabled);
   locked.forEach(el=>{el.disabled=true;});
   try {
    status.textContent='Starter opplasting …';
    const url=await uploadVideo(file,pct=>{status.textContent=`Laster opp … ${pct} %`;});
    if(input.files[0]!==file) return;
    form.elements[name].value=url;
    syncVideoFields(form);
    form.dispatchEvent(new Event('input'));
   } catch(error) {
    status.textContent=error.message;
   } finally {
    delete form.dataset.uploading;
    locked.forEach(el=>{el.disabled=false;});
    input.value='';
   }
  };
 }
}

function editorHtml(g){const draft=g.state.draft||{};return `<details class="card question-editor" id="editor" ${g.questions.length?'':'open'}><summary>Legg til oppgave</summary><form id="questionForm"><input type="hidden" name="id" value="${E(draft.id||'')}"><div class="fields"><label class="wide">Oppgavetekst<textarea name="text" required maxlength="2000">${E(draft.text||'')}</textarea></label><label class="wide">Hvem har laget oppgaven?<select name="author">${options(['arrangør',...g.classes],draft.author||'arrangør')}</select></label><label>Minimum<input name="min" type="${draft.unit==='tid'?'text':'number'}" step="any" value="${E(draft.min??0)}" required></label><label>Maksimum<input name="max" type="${draft.unit==='tid'?'text':'number'}" step="any" value="${E(draft.max??100)}" required></label><label>Enhet<select name="unit">${options(['antall','tid','cm','meter','liter','egendefinert'],draft.unit||'antall')}</select></label><label>Steg<input name="step" type="number" step="any" min="0.000001" value="${E(draft.step??1)}" required></label><label id="customUnitLabel" ${draft.unit==='egendefinert'?'':'hidden'}>Egendefinert enhet<input name="customUnit" maxlength="30" value="${E(draft.customUnit||'')}"></label><label>Fasit (valgfritt)<input name="correct" type="${draft.unit==='tid'?'text':'number'}" step="any" value="${E(draft.correct??'')}" placeholder="Kan registreres senere"></label><label class="wide">Last opp oppgavebilde her<input id="questionImage" type="file" accept="image/jpeg,image/png,image/webp"><small>JPG, PNG eller WebP. Maks 4 MB.</small></label><div class="wide row" id="imagePreview" hidden><img class="question-thumbnail" alt="Oppgavebilde"><button type="button" class="small danger" id="removeImage">Slett bilde</button></div><input type="hidden" name="image" value="${E(draft.image||'')}">${videoFieldsHtml(draft)}</div><p class="muted" style="font-size:12px" id="timeHelp">Tid skrives som min:sek (f.eks. 5:12). Steg oppgis i hele sekunder. Databasen lagrer antall sekunder.</p><p id="draftState" class="save-state"></p><div class="row"><button class="accent" type="submit" id="saveQuestion">Legg til oppgave</button><button class="secondary" type="button" id="clearQuestion">Tøm skjema</button></div></form></details>`;}
function controlHtml(g){const s=g.state,ph=stagePhase(),q=g.questions[s.index];const canCorrect=q?.revealed&&q.correctable&&['revealed','results'].includes(ph);const disabled=(ok)=>ok?'':'disabled';return `<section class="card live-panel"><div class="row between"><span class="eyebrow">Gjennomføring</span><span class="badge">${labels[ph]}</span></div><h2>${q?E(q.text):'Scenen er deres.'}</h2><div class="row between" style="margin-bottom:24px"><span class="muted">${q?`Oppgave ${s.index+1} av ${g.questions.length}`:'Gjør oppgavene klare før start.'}</span><span class="stat">${g.count}<small style="font:12px 'DM Sans',sans-serif"> elever</small></span></div><div class="countdown" id="adminCountdown" ${ph==='countdown'?'':'hidden'}></div><div class="controls"><button class="accent" data-act="start" ${disabled(s.index===-1&&g.questions.length)}>Start ${E(g.title)}</button><button class="secondary" data-act="ready" ${disabled(s.index===-1)}>Klar til start</button><button class="accent" data-act="countdown" ${disabled(ph==='active')}>Lås svar – 5 sekunder igjen</button><button class="secondary" data-act="reopen" ${disabled(['countdown','locked'].includes(ph))}>Åpne svar</button><button class="secondary" data-act="next" ${disabled(['revealed','results'].includes(ph)&&q?.revealed&&s.index+1<g.questions.length)}>Neste oppgave →</button><button class="secondary" data-act="results" ${disabled(['locked','revealed','results'].includes(ph))}>Vis topp 3</button><button class="secondary" data-act="registration">${s.registrationOpen?'Lukk pålogging':'Åpne pålogging'}</button><button class="secondary" data-act="finish" ${disabled(['revealed','results'].includes(ph))}>Fullfør ${E(g.title)}</button></div><form id="revealForm" style="margin-top:22px"><label>Fasit for gjeldende oppgave ${q?.unit==='tid'?'(min:sek eller sekunder)':''}<input name="correct" value="${q?.correct!=null?E(format(q.correct,q.unit)):''}" placeholder="Fasit" ${disabled(canCorrect||ph==='locked'||ph==='results'&&!q?.revealed)}></label><button class="accent" style="margin-top:10px;width:100%" ${disabled(canCorrect||ph==='locked'||ph==='results'&&!q?.revealed)}>${canCorrect?'Oppdater fasit':'Registrer fasit'}</button></form><div class="divider" style="background:#52665a"></div><div class="row"><button class="secondary small" data-act="restart">Restart konkurranse</button><button class="secondary small" data-act="reuse">Ny gjennomføring</button></div><p class="muted" style="font-size:11px;margin:12px 0 0">Restart beholder deltakere. Ny gjennomføring fjerner deltakere. Begge nullstiller poeng og beholder oppgavene.</p></section>`;}
function questionList(g){return g.questions.length?g.questions.map((q,i)=>`<article class="item"><div class="row between"><span class="eyebrow">Oppgave ${String(i+1).padStart(2,'0')}</span><small>${E(q.author)}</small></div><h3>${E(q.text)}</h3>${q.image?`<img class="question-thumbnail" src="${E(q.image)}" alt="Oppgavebilde">`:''}<p class="muted" style="font-size:12px">${E(value(q,q.min))} – ${E(value(q,q.max))} · Steg ${format(q.step,q.unit)} · Fasit ${q.correct===null?'ikke satt':E(value(q,q.correct))}</p><div class="row"><button class="small secondary" data-editq="${q.id}" ${g.state.index>=0?'disabled':''}>Rediger</button><button class="small danger" data-delq="${q.id}" ${g.state.index>=0?'disabled':''}>Slett</button><button class="small secondary" data-move="${q.id}" data-direction="-1" aria-label="Flytt opp" ${i===0||g.state.index>=0?'disabled':''}>↑</button><button class="small secondary" data-move="${q.id}" data-direction="1" aria-label="Flytt ned" ${i===g.questions.length-1||g.state.index>=0?'disabled':''}>↓</button></div></article>`).join(''):'<div class="empty">Ingen oppgaver ennå.<br>Legg til den første i skjemaet over.</div>';}
function playersHtml(){const people=[...(data.players||[])].sort((a,b)=>a.className.localeCompare(b.className,'nb')||a.name.localeCompare(b.name,'nb'));return `<div class="table-wrap"><table><thead><tr><th>Deltaker</th><th>Klasse</th><th>Handling</th></tr></thead><tbody>${people.map(p=>`<tr><td>${E(p.name)}</td><td>${E(p.className)}</td><td><button class="small secondary" data-editp="${p.id}">Rediger</button> <button class="small danger" data-delp="${p.id}" aria-label="Slett ${E(p.name)}">Slett</button></td></tr>`).join('')}</tbody></table>${people.length?'':'<p class="empty">Elevene dukker opp her når de registrerer seg.</p>'}</div>`;}
function adminPage(){const g=data.game;title(g.title);app.innerHTML=header(g.title)+`<main class="layout"><div class="page-heading"><div><a class="eyebrow" href="/admin.html" style="text-decoration:none">← Mine konkurranser</a><h1 id="gameTitle">${E(g.title)}</h1><span class="muted" style="font-size:13px">${g.classes.length} klasser · <span id="questionCount">${g.questions.length}</span> oppgaver · Automatisk lagring</span></div><a href="/storskjerm.html?game=${g.id}" target="_blank" rel="noopener"><button class="accent">Åpne storskjerm ↗</button></a></div><div class="grid" style="align-items:start"><div class="stack">${editorHtml(g)}<section class="card"><div class="row between"><h2 style="margin:0">Oppgavene</h2><span class="eyebrow">Kjøreplan</span></div><p class="muted" style="font-size:12px;margin-top:12px">Oppgaverekkefølge og innhold kan endres før start.</p><div id="questionList">${questionList(g)}</div></section><section class="card"><div class="row between"><h2>Deltakere</h2><span class="badge" id="playerCount">${g.count} / 200</span></div><div id="players">${playersHtml()}</div></section></div><div class="stack"><div id="controls">${controlHtml(g)}</div><section class="card"><span class="eyebrow">Inviter klassene</span><h2 style="margin:14px 0">Alle med på mobilen</h2><div class="row" style="align-items:start"><canvas id="adminQR" style="max-width:160px"></canvas><div style="flex:1;min-width:150px"><p style="font-size:13px">Del elevlenken eller vis QR-koden på storskjermen.</p><input id="studentLink" value="${E(location.origin+'/?game='+g.id)}" readonly><button class="small secondary" id="copyStudent" style="margin-top:10px">Kopier elevlenke</button></div></div></section><section class="card"><h2>Innstillinger</h2><label>Konkurransens navn<input id="rename" value="${E(g.title)}" maxlength="120"></label><p id="settingsState" class="save-state"></p><label>Bakgrunnsmusikk på storskjerm<input type="file" id="music" accept="audio/mpeg,.mp3"><small>Valgfri MP3-fil. Maks 4 MB. Aktiver lyd på storskjermen først.</small></label><p id="musicState" class="save-state">${g.state.music?'En lydfil er lagret.':''}</p><button class="secondary small" id="shareGame">Del konkurransen</button></section><section class="card"><div class="row between"><h2>Resultater</h2><button class="secondary small" id="allResults">Se alle</button></div><div id="adminRanks">${rankingsHtml(data.rankings,3)}</div></section></div></div><p class="footer-note">Serveren avgjør svarfristen. Ikke avslutt nettleseren før svaret er bekreftet lagret.</p></main>`;QRCode.toCanvas($('#adminQR'),`${location.origin}/?game=${g.id}`,{width:160,margin:1});$('#copyStudent').onclick=async()=>{try{await navigator.clipboard.writeText($('#studentLink').value);notify('Elevlenken er kopiert.');}catch{$('#studentLink').select();}};$('#shareGame').onclick=()=>showShare(g.share);$('#allResults').onclick=()=>showResults();$('#rename').oninput=e=>{clearTimeout(e.target.timer);$('#settingsState').textContent='Lagrer …';e.target.timer=setTimeout(async()=>{try{await api('settings',{title:e.target.value});$('#settingsState').textContent='Lagret';data.game.title=e.target.value;$('#gameTitle').textContent=e.target.value;}catch(err){$('#settingsState').textContent=err.message;}},700);};$('#music').onchange=async e=>{try{$('#musicState').textContent='Laster opp …';const url=await upload(e.target.files[0]);if(!url)return;await api('settings',{title:$('#rename').value,music:url});$('#musicState').textContent='Lydfilen er lagret.';}catch(err){$('#musicState').textContent=err.message;}};bindControls();bindEditor();bindLists();}
function showResults(){modal(`<h2 style="margin:24px 0">Resultater så langt</h2><p class="muted">Gjennomsnitt per tellende oppgave. Egen klasseoppgave og oppgaver før registrering holdes utenfor.</p>${rankingsHtml(data.rankings,10000,true)}`);}
function parseCorrect(input,q){if(q?.unit==='tid'&&input.includes(':')){const m=input.match(/^(\d+):([0-5]\d)$/);if(!m)throw Error('Skriv tid som min:sek, for eksempel 5:12.');return Number(m[1])*60+Number(m[2]);}const n=Number(input.replace(',','.').replace(/\s/g,''));if(!Number.isFinite(n))throw Error('Skriv en gyldig fasit.');return input.trim()===''?'':n;}
function bindControls(){document.querySelectorAll('[data-act]').forEach(btn=>btn.onclick=async()=>{const op=btn.dataset.act;if(['restart','reuse','finish'].includes(op)&&!confirm(op==='reuse'?'Start ny gjennomføring? Alle deltakere og poeng slettes.':op==='restart'?'Restart og nullstill poeng? Deltakere og oppgaver beholdes.':'Fullfør konkurransen og vis sluttresultatet?'))return;if(await act(op)){if(op==='results')showResults();}});$('#revealForm').onsubmit=async e=>{e.preventDefault();try{const correct=parseCorrect(new FormData(e.target).get('correct'),data.game.questions[data.game.state.index]);await act('reveal',{correct});}catch(err){notify(err.message,true);}};}
function rawQuestion(){return Object.fromEntries(new FormData($('#questionForm')));}
function formQuestion(){const q=rawQuestion();if(q.unit==='tid'){for(const key of ['min','max','correct'])q[key]=parseCorrect(String(q[key]),q);}return q;}
function setTimeFields(){const form=$('#questionForm'),timed=form.elements.unit.value==='tid';for(const key of ['min','max','correct']){const el=form.elements[key],previous=el.dataset.timed==='yes';if(timed&&!previous){el.type='text';if(el.value!==''&&!el.value.includes(':'))el.value=format(Number(el.value),'tid');}else if(!timed&&previous){try{el.value=parseCorrect(el.value,{unit:'tid'});}catch{}el.type='number';}el.dataset.timed=timed?'yes':'no';el.placeholder=timed?'5:12':'';}$('#customUnitLabel').hidden=form.elements.unit.value!=='egendefinert';}
function updateImagePreview(){
 const preview=$('#imagePreview'), url=$('#questionForm').elements.image.value;
 preview.hidden=!url;
 if(url)preview.querySelector('img').src=url;
 else preview.querySelector('img').removeAttribute('src');
}
function bindEditor(){const form=$('#questionForm');setTimeFields();updateImagePreview();bindVideoFields(form);form.oninput=()=>{updateImagePreview();clearTimeout(draftTimer);$('#draftState').textContent='Lagrer utkast …';draftTimer=setTimeout(async()=>{try{await api('draft',{draft:rawQuestion()});$('#draftState').textContent='Utkast lagret';}catch(err){$('#draftState').textContent='Utkast ikke lagret. Kontroller forbindelsen.';}},600);};form.onchange=e=>{if(e.target.name==='unit'){setTimeFields();form.dispatchEvent(new Event('input'));}};$('#removeImage').onclick=()=>{
 $('#questionImage').value='';
 form.elements.image.value='';
 form.dispatchEvent(new Event('input'));
};
$('#questionImage').onchange=async e=>{
 const file=e.target.files[0], questionId=form.elements.id.value;
 if(!file||form.dataset.uploading)return;
 form.dataset.uploading='image';
 $('#saveQuestion').disabled=true;
 try{
  $('#draftState').textContent='Laster opp bilde …';
  const url=await upload(file);
  if(e.target.files[0]!==file||form.elements.id.value!==questionId)return;
  form.elements.image.value=url;
  form.dispatchEvent(new Event('input'));
 }catch(err){notify(err.message,true);$('#draftState').textContent='Bildet ble ikke lastet opp.';}
 finally{delete form.dataset.uploading;$('#saveQuestion').disabled=false;e.target.value='';}
};form.onsubmit=async e=>{e.preventDefault();if(form.dataset.uploading)return;clearTimeout(draftTimer);e.submitter.disabled=true;try{await api('question',{question:formQuestion()});await api('draft',{draft:null});resetEditor();await poll(true);notify('Oppgaven er lagret.');}catch(err){notify(err.message,true);}finally{e.submitter.disabled=false;}};$('#clearQuestion').onclick=async()=>{clearTimeout(draftTimer);await api('draft',{draft:null});resetEditor();};}
function resetEditor(){const f=$('#questionForm');f.reset();f.elements.id.value='';f.elements.text.value='';f.elements.min.value=0;f.elements.max.value=100;f.elements.step.value=1;f.elements.correct.value='';f.elements.image.value='';for(const [name] of videoFields)f.elements[name].value='';syncVideoFields(f);f.elements.unit.value='antall';for(const key of ['min','max','correct']){f.elements[key].dataset.timed='no';f.elements[key].type='number';}setTimeFields();$('#saveQuestion').textContent='Legg til oppgave';$('#draftState').textContent='';editingId=null;updateImagePreview();}
function bindLists(){document.querySelectorAll('[data-editq]').forEach(btn=>btn.onclick=()=>{const q=data.game.questions.find(q=>q.id===btn.dataset.editq);const f=$('#questionForm');if(f.dataset.uploading)return;for(const [name] of videoFields)f.elements[name].value='';Object.entries(q).forEach(([key,v])=>{if(f.elements[key]){if(['min','max','correct'].includes(key)){f.elements[key].type='text';f.elements[key].dataset.timed=q.unit==='tid'?'yes':'no';}f.elements[key].value=q.unit==='tid'&&['min','max','correct'].includes(key)&&v!==null?format(v,'tid'):v??'';}});setTimeFields();editingId=q.id;$('#questionImage').value='';$('#editor').open=true;$('#customUnitLabel').hidden=q.unit!=='egendefinert';$('#saveQuestion').textContent='Lagre endringer';syncVideoFields(f);$('#editor').scrollIntoView({behavior:'smooth'});f.dispatchEvent(new Event('input'));});document.querySelectorAll('[data-delq]').forEach(btn=>btn.onclick=async()=>{if(confirm('Slett denne oppgaven?'))await act('removeQuestion',{questionId:btn.dataset.delq});});document.querySelectorAll('[data-move]').forEach(btn=>btn.onclick=()=>act('move',{questionId:btn.dataset.move,direction:Number(btn.dataset.direction)}));document.querySelectorAll('[data-delp]').forEach(btn=>btn.onclick=()=>{if(confirm('Slett deltakeren og alle svarene deres?'))act('deletePlayer',{targetId:btn.dataset.delp});});document.querySelectorAll('[data-editp]').forEach(btn=>btn.onclick=()=>{const p=data.players.find(p=>p.id===btn.dataset.editp);modal(`<h2 style="margin-top:24px">Rediger deltaker</h2><form id="editPlayer"><label>Navn<input name="name" value="${E(p.name)}" required maxlength="80"></label><label style="margin:16px 0">Klasse<select name="className">${options(data.game.classes,p.className)}</select></label><button>Lagre deltaker</button></form>`);$('#editPlayer').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);if(await act('editPlayer',{targetId:p.id,name:f.get('name'),className:f.get('className')}))$('#modal').close();};});}
function updateAdmin(old){const g=data.game;const controlsChanged=JSON.stringify({...old.game.state,draft:undefined})!==JSON.stringify({...g.state,draft:undefined})||JSON.stringify(old.game.questions)!==JSON.stringify(g.questions)||old.game.count!==g.count;if(controlsChanged){const focused=$('#revealForm input')===document.activeElement,typed=$('#revealForm input')?.value;if(!focused){$('#controls').innerHTML=controlHtml(g);bindControls();}else if(stagePhase()!==phase(old.game.state,Date.now()+offset)){document.activeElement.blur();$('#controls').innerHTML=controlHtml(g);bindControls();if(typed)$('#revealForm input').value=typed;}}if(JSON.stringify(old.game.questions)!==JSON.stringify(g.questions)){$('#questionList').innerHTML=questionList(g);$('#questionCount').textContent=g.questions.length;bindLists();}if(JSON.stringify(old.players)!==JSON.stringify(data.players)){$('#players').innerHTML=playersHtml();$('#playerCount').textContent=`${g.count} / 200`;bindLists();}if(JSON.stringify(old.rankings)!==JSON.stringify(data.rankings))$('#adminRanks').innerHTML=rankingsHtml(data.rankings,3);}
let localLocked='', lastRenderedPhase='', answerQuestion='', lastServerValue=null;
async function studentHome(){title('Bli med');if(!id){connected=true;app.innerHTML=header()+`<main class="login-layout"><section class="lead-panel"><span class="eyebrow">Hele skolen. Samme utfordring.</span><h1>Hvor godt<br>treffer du?</h1><p>Konkurrer på egen hånd. Løft klassen din.<br>Velkommen til Klasse mot klasse.</p></section><section class="card login-card"><span class="eyebrow">Bli med i konkurransen</span><h2>Finn din klasse</h2><p class="muted">Skann QR-koden på storskjermen, eller åpne elevlenken du har fått fra arrangøren.</p><form id="joinLink"><label>Elevlenke eller konkurranse-ID<input name="link" required placeholder="Lim inn elevlenken her"></label><button class="accent">Gå til konkurransen →</button></form><div class="divider"></div><small>Du trenger ingen konto. Bare navnet ditt og klassen din.</small></section></main>`;$('#joinLink').onsubmit=e=>{e.preventDefault();let input=new FormData(e.target).get('link').trim();try{input=new URL(input).searchParams.get('game')||input;}catch{}if(!/^[a-f0-9-]{36}$/.test(input)){notify('Bruk elevlenken fra arrangøren.',true);return;}location.href=`/?game=${input}`;};return;}await poll();}
function joinPage(){const g=data.game;title(g.title);app.innerHTML=header(g.title)+`<main class="game-shell"><div class="participant-tag"><span class="eyebrow">Elevinngang</span><span>${g.count} deltakere er med</span></div><section class="stage"><span class="eyebrow">Din klasse trenger deg</span><h1>Hei!<br>Er du klar?</h1><p class="muted">Velg klassen din og skriv navnet ditt.<br>Så er du med i ${E(g.title)}.</p><form id="joinForm"><label>Navnet ditt<input name="name" autocomplete="name" required maxlength="80" placeholder="Fornavn og etternavn" ${g.registrationOpen?'':'disabled'}></label><label style="margin:18px 0 25px">Klassen din<select name="className" required ${g.registrationOpen?'':'disabled'}><option value="" disabled selected>Velg klasse</option>${options(g.classes)}</select></label><button class="accent" style="width:100%" ${g.registrationOpen?'':'disabled'}>${g.registrationOpen?'Bli med →':'Påloggingen er stengt'}</button><p class="error-text" id="joinError"></p></form><p class="footer-note">Denne nettleseren husker deltakeren din ved oppdatering.</p></section></main>`;$('#joinForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);e.submitter.disabled=true;try{session=await api('join',{name:f.get('name'),className:f.get('className')});localStorage.setItem(`kmk:${id}`,JSON.stringify(session));lastSignature='';await poll(true);}catch(err){$('#joinError').textContent=err.message;e.submitter.disabled=false;}};}
function waitHtml(screen){const g=data.game;return `<div class="wait">${screen?`<div><span class="eyebrow">${g.count} deltakere er klare</span><h1>Er du klar for<br>${E(g.title)}?</h1><p>Logg deg inn og bli med!</p></div><div class="qr"><canvas id="screenQR"></canvas><p>${E(location.origin)}/?game=${E(g.id)}</p></div>`:`<div class="orbit">×</div><span class="eyebrow">Du er med!</span><h1>Velkommen til<br>${E(g.title)}!</h1><p class="muted">Gjør deg klar – første spørsmål kommer snart.</p>`}</div>`;}
function stageVideo(q, ph) {
 const url=ph==='active'?q.introVideo:ph==='locked'?q.taskVideo:'';
 if(!url)return '';
 const label=ph==='active'?'Introvideo':'Gjennomføringsvideo';
 return `<figure class="stage-video"><figcaption>${label}</figcaption><video controls playsinline preload="none" src="${E(url)}" aria-label="${label}"></video></figure>`;
}

function stageHtml(screen=false){const g=data.game,ph=stagePhase(),q=g.questions[g.state.index];if(['waiting','ready'].includes(ph))return waitHtml(screen);if(['results','finished'].includes(ph))return `<span class="eyebrow">${ph==='finished'?'Konkurransen er fullført':'Resultater så langt'}</span><h1>${ph==='finished'?'Takk for kampen!':'Hvem treffer best?'}</h1>${rankingsHtml(data.rankings,ph==='finished'?(screen?10:10000):3,ph==='finished')}<p class="footer-note">Gjennomsnittspoeng per tellende oppgave · Maks 100 poeng</p>`;if(!q)return '<h1>Venter på neste oppgave …</h1>';const excluded=!screen&&q.author===data.player.className;return `<span class="eyebrow">Oppgave ${String(g.state.index+1).padStart(2,'0')} / ${g.questions.length}</span>${q.image?`<img class="stage-image" src="${E(q.image)}" alt="Bilde til oppgaven">`:''}<h1>${E(q.text)}</h1>${screen?stageVideo(q,ph):''}<p class="muted">Svaret ligger et sted mellom <strong>${E(value(q,q.min))}</strong> og <strong>${E(value(q,q.max))}</strong>.</p><div id="countdown" class="countdown" ${ph==='countdown'?'':'hidden'}></div>${excluded?'<div class="success"><p>Denne oppgaven er laget av din klasse, og du har ikke anledning til å svare. Vent på neste oppgave.</p><small>Oppgaven teller ikke med i dine eller klassens snittpoeng.</small></div>':''}${ph==='revealed'?`<div class="success"><span class="eyebrow">Fasit</span><div class="score-big">${E(value(q,q.correct))}</div>${!screen&&!excluded?`<p>Ditt svar: ${data.answer?E(value(q,data.answer.value)):'Ikke besvart'} · <strong>${format(data.answer?.points??0)} poeng</strong></p>`:''}</div><div class="question-ranking"><h2 style="margin-top:32px">De tre beste på oppgaven</h2>${data.topQuestion.map((p,i)=>`<div class="rank-row"><span>${i+1}</span><span>${E(p.name)}</span><strong>${format(p.points)} <small>p</small></strong></div>`).join('')||'<p>Ingen svar på denne oppgaven.</p>'}</div>`:ph==='locked'?'<div class="success"><h2>Tiden er ute!</h2><p>Det er ikke lenger mulig å svare. Neste oppgave kommer snart.</p></div>':!screen&&!excluded?answerHtml(q):''}`;}
function answerHtml(q){const a=data.answer;const selected=a?.value??q.min+Math.floor((q.max-q.min)/q.step/2)*q.step;const locked=a?.locked||localLocked===q.id;return `<div class="answer-box">${locked?`<span class="eyebrow">Ditt svar</span><div class="answer-value">${format(a?.value??lastServerValue??selected,q.unit)}</div><p>${a?.locked?'Takk for ditt svar!':'Lagrer svaret ditt …'}</p><small id="answerSave" aria-live="polite"></small>`:`<label for="slider" class="eyebrow">Ditt estimat</label><div class="answer-value" id="answerValue">${format(selected,q.unit)}</div><div class="answer-unit">${E(unit(q))}</div><div class="ruler"><input id="slider" type="range" min="${q.min}" max="${q.max}" step="${q.step}" value="${selected}" aria-label="Ditt svar"></div><div class="bounds"><span>${E(format(q.min,q.unit))}</span><span>${E(format(q.max,q.unit))}</span></div><p id="answerSave" style="font-size:12px;margin:18px 0 0" aria-live="polite">${a?'Svaret er lagret':'Lagrer startverdien …'}</p><button class="accent" id="lockAnswer">Lås svar</button>`}</div>`;}
function studentPage(){const g=data.game;title(g.title);lastRenderedPhase=stagePhase();app.innerHTML=header(g.title)+`<main class="game-shell"><div class="participant-tag"><span>${E(data.player.name)}</span><span>${E(data.player.className)}</span></div><section class="stage" id="stage">${stageHtml()}</section><p class="footer-note">${E(g.title)} · Svar lagres fortløpende</p></main>`;bindSlider();}
function screenPage(){const g=data.game;title(g.title+' – storskjerm');lastRenderedPhase=stagePhase();app.innerHTML=header(g.title)+`<main class="screen-stage"><section class="stage">${stageHtml(true)}</section></main><div class="screen-tools"><button id="enableSound">${soundEnabled?'Lyd aktivert':'Aktiver lyd'}</button><button id="fullscreen">Fullskjerm</button></div>`;if($('#screenQR'))QRCode.toCanvas($('#screenQR'),`${location.origin}/?game=${g.id}`,{width:300,margin:1});$('#fullscreen').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen().catch(()=>notify('Fullskjerm støttes ikke i denne nettleseren.',true));$('#enableSound').onclick=()=>{
 soundEnabled=!soundEnabled;
 if(soundEnabled&&!data.game.state.music)notify('Last opp en MP3-fil i arrangørpanelet først.');
 syncAudio(true);
 $('#enableSound').textContent=soundEnabled?'Lyd aktivert':'Aktiver lyd';
};
 const video=$('.stage-video video');
 if(video){
  video.onplay=video.onpause=video.onended=()=>syncAudio();
  video.onerror=()=>notify('Kunne ikke spille av videoen.',true);
 }
 syncAudio();
}
let audioPlaying=false, fadeFrame=0;
function syncAudio(userGesture=false){
 if(mode!=='screen')return;
 const music=data?.game.state?.music;
 const video=$('.stage-video video');
 const shouldPlay=Boolean((!video||video.paused||video.ended)&&soundEnabled&&music&&['active','countdown'].includes(stagePhase()));
 if(userGesture&&soundEnabled&&music&&!shouldPlay&&audio.paused){
  audio.src=music;
  audio.volume=0;
  audio.play().then(()=>{if(!audioPlaying){audio.pause();audio.currentTime=0;}}).catch(()=>{});
  return;
 }
 if(shouldPlay===audioPlaying&&(!shouldPlay||audio.getAttribute('src')===music))return;
 audioPlaying=shouldPlay;
 cancelAnimationFrame(fadeFrame);
 if(shouldPlay){
  if(audio.getAttribute('src')!==music)audio.src=music;
  if(audio.paused)audio.volume=0;
  audio.play().catch(()=>{
   if(!audioPlaying)return;
   audioPlaying=false;
   soundEnabled=false;
   if($('#enableSound'))$('#enableSound').textContent='Aktiver lyd';
   notify('Kunne ikke spille av musikken. Aktiver lyd når oppgaven er åpen.',true);
  });
 }
 const from=audio.volume, target=shouldPlay?1:0, start=performance.now();
 function fade(now){
  const progress=Math.min(1,(now-start)/1500);
  audio.volume=from+(target-from)*progress;
  if(progress<1)fadeFrame=requestAnimationFrame(fade);
  else if(!shouldPlay){audio.pause();audio.currentTime=0;}
 }
 fadeFrame=requestAnimationFrame(fade);
}
function bindSlider(){const slider=$('#slider');if(!slider)return;const q=data.game.questions[data.game.state.index];answerQuestion=q.id;slider.oninput=()=>{$('#answerValue').textContent=format(Number(slider.value),q.unit);$('#answerSave').textContent='Lagrer …';queueAnswer(q.id,Number(slider.value),false);};$('#lockAnswer').onclick=()=>{clearTimeout(answerTimer);localLocked=q.id;lastServerValue=Number(slider.value);queueAnswer(q.id,lastServerValue,true,true);studentPage();};if(!data.answer&&!pending)queueAnswer(q.id,Number(slider.value),false,true);}
function queueAnswer(questionId,v,locked,immediate=false){clearTimeout(answerTimer);const item={questionId,value:v,locked,sequence:++answerSeq};if(immediate){pending=item;flushAnswers();}else answerTimer=setTimeout(()=>{pending=item;flushAnswers();},100);}
async function flushAnswers(){if(sending||!pending)return;sending=true;const item=pending;try{const response=await api('answer',item);lastServerValue=item.value;if(pending?.sequence===item.sequence)pending=null;if($('#answerSave'))$('#answerSave').textContent='Svaret er lagret';if(response.locked){await poll(true);}}catch(err){if(err.status===409||err.status===403||err.status===401){if(pending?.sequence===item.sequence)pending=null;notify(err.message,true);if(item.locked)localLocked='';await poll(true);}else{if($('#answerSave'))$('#answerSave').textContent='Ikke lagret. Prøver igjen …';connected=false;}}finally{sending=false;if(pending)setTimeout(flushAnswers,800);}}
let polling=false,pollAgain=false, accessDenied=false;
async function poll(force=false){if(accessDenied||(mode==='admin'&&!organizer))return;if(polling){pollAgain=true;return;}polling=true;clearTimeout(pollTimer);const start=Date.now();try{
 const next=await api('state',{screen:mode==='screen'});offset=next.serverNow-(start+Date.now())/2;connected=true;const old=data;data=next;answerSeq=Math.max(answerSeq,data.answer?.sequence||0);
 if(mode==='admin'){if(!old||!$('#controls'))adminPage();else updateAdmin(old);}
 else if(mode==='screen'){const signature=JSON.stringify([data.game,data.rankings,data.topQuestion,stagePhase()]);const video=$('.stage-video video');
 const sameVideo=video&&stagePhase()===lastRenderedPhase&&
  data.game.questions[data.game.state.index]?.[stagePhase()==='active'?'introVideo':'taskVideo']===video.getAttribute('src');
 if(!sameVideo&&(force||signature!==lastSignature)){screenPage();lastSignature=signature;}}
 else if(!session||!data.player){const signature=JSON.stringify([data.game.id,data.game.registrationOpen]);if(!$('#joinForm')||signature!==lastSignature){joinPage();lastSignature=signature;}}
 else{const q=data.game.questions[data.game.state.index];const signature=JSON.stringify([data.game.state,data.game.title,q,data.player,data.answer?.locked,data.answer?.points,data.rankings,data.topQuestion]);if(force||signature!==lastSignature){studentPage();lastSignature=signature;}}
 const connection=$('#connection');if(connection){connection.textContent='Tilkoblet';connection.parentElement.classList.remove('offline');}
 }catch(e){connected=false;const c=$('#connection');if(c){c.textContent='Mistet kontakt – prøver igjen';c.parentElement.classList.add('offline');}if((e.status===401||e.status===404)&&mode==='admin'){
 accessDenied=true;
 if(e.status===401){organizer=null;loginPage(e.message);}
 else{app.innerHTML=header()+`<main class="layout"><h1>${E(e.message)}</h1><a href="/admin.html">Mine konkurranser</a></main>`;}
 }else if(e.status===401){if(mode==='student'){session=null;localStorage.removeItem(`kmk:${id}`);lastSignature='';}}else if(!data){app.innerHTML=header()+`<main class="layout"><h1>Kunne ikke hente konkurransen</h1><p>${E(e.message)}</p><button id="retry">Prøv igjen</button> <a href="${mode==='admin'?'/admin.html':'/'}">Til startsiden</a></main>`;$('#retry').onclick=()=>poll(true);}}
 polling=false;if(pollAgain){pollAgain=false;return poll(true);}
 const currentPhase=data?.game.state?stagePhase():data?.game.phase;
 const live=['active','countdown'].includes(currentPhase)||(mode==='screen'&&currentPhase==='locked');
 if(id&&!accessDenied){
  pollTimer=setTimeout(()=>poll(),live&&connected?1500:15000);
 }
}
setInterval(()=>{if(!data?.game.state)return;const ph=stagePhase(),s=data.game.state;const remaining=Math.max(0,Math.ceil((s.deadline-Date.now()-offset)/1000));for(const el of document.querySelectorAll('#countdown,#adminCountdown'))el.textContent=String(remaining);if(mode==='screen'&&ph==='locked')syncAudio();if((ph!==lastRenderedPhase&&mode!=='admin'&&data.player)||(mode==='screen'&&ph!==lastRenderedPhase)){if(mode==='screen')screenPage();else if(data.player)studentPage();}if(mode==='admin'&&s.phase==='countdown'&&ph==='locked'&&$('#adminCountdown')&&!$('#adminCountdown').hidden){$('#controls').innerHTML=controlHtml(data.game);bindControls();}},100);
window.addEventListener('online',()=>{if(id)poll(true);flushAnswers();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&id)poll(true);});
async function start(){try{
 const recovery=new URLSearchParams(location.hash.slice(1)).has('recovery_token');
 if(recovery&&mode!=='admin'){location.replace('/admin.html'+location.hash);return;}
 if(mode!=='screen'&&(mode==='admin'||location.hash.includes('confirmation_token='))){
 const confirmation=location.hash.includes('confirmation_token=');
 let callback;
 try{callback=await handleAuthCallback();}catch(error){
  if(confirmation&&mode==='student'){location.replace('/admin.html?confirmationFailed=1');return;}
  loginPage(recovery?'Tilbakestillingslenken kunne ikke brukes. Velg «Glemt passord?» for å få en ny.':error.message);return;
 }
 if(callback?.type==='recovery'){resetPasswordPage();return;}
 if(callback?.type==='confirmation'&&mode==='student'){location.replace('/admin.html');return;}
 if(mode==='admin'){
  organizer=await getUser();
  if(!organizer?.confirmedAt){organizer=null;loginPage(params.has('confirmationFailed')?'Bekreftelseslenken kunne ikke brukes. Kontroller at du åpner den nyeste lenken.':'');return;}
  accessDenied=false;
 }
 }
 if(mode==='student')await studentHome();else await initializeAdmin();}catch(e){
 if(mode==='admin'&&e.status===401){organizer=null;loginPage(e.message);return;}
 connected=false;app.innerHTML=header()+`<main class="layout"><h1>Kunne ikke åpne siden</h1><p>${E(e.message)}</p><button id="retry">Prøv igjen</button></main>`;$('#retry').onclick=()=>start();}}
start();
