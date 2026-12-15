// Nexe · interfaz. Se carga desde maqueta.html; sin scripts en línea (CSP 'self').
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Estado de la interfaz que debe sobrevivir a un redibujado: desplegables
// abiertos, texto que la persona está escribiendo y foco.
const DIRTY=new Set();
const uiKey=el=>el.id||el.dataset.commentInput&&('c:'+el.dataset.commentInput)||el.dataset.keep||'';
document.addEventListener('input',e=>{const el=e.target;if(el.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea')){const k=uiKey(el);if(k)DIRTY.add(k)}},true);
// Al pulsar una acción, el texto se envía: deja de ser «pendiente».
document.addEventListener('click',e=>{if(e.target.closest('[data-act],button[type=submit]'))DIRTY.clear()},true);
function detailsKey(d,seen){
  if(d.dataset.key)return d.dataset.key;
  const base='s:'+(d.querySelector('summary')?.textContent||'').replace(/\(\d+\)/g,'').trim();
  const n=seen.get(base)||0;seen.set(base,n+1);return base+'#'+n;
}
function snapshotUi(){
  const seen=new Map(),open=new Set();
  document.querySelectorAll('details').forEach(d=>{const k=detailsKey(d,seen);if(d.open)open.add(k)});
  const vals=new Map();
  document.querySelectorAll('input,textarea').forEach(el=>{const k=uiKey(el);if(k&&DIRTY.has(k))vals.set(k,el.value)});
  const a=document.activeElement,focus=a&&a!==document.body?uiKey(a):'';
  const sel=focus&&typeof a.selectionStart==='number'?[a.selectionStart,a.selectionEnd]:null;
  return {open,vals,focus,sel};
}
function restoreUi(st){
  const seen=new Map();
  document.querySelectorAll('details').forEach(d=>{if(st.open.has(detailsKey(d,seen)))d.open=true});
  if(st.vals.size)document.querySelectorAll('input,textarea').forEach(el=>{const k=uiKey(el);if(st.vals.has(k)&&el.value!==st.vals.get(k))el.value=st.vals.get(k)});
  if(st.focus){
    const el=[...document.querySelectorAll('input,textarea,select,button')].find(x=>uiKey(x)===st.focus);
    if(el&&document.activeElement!==el){el.focus({preventScroll:true});if(st.sel)try{el.setSelectionRange(...st.sel)}catch{}}
  }
}
let db,user,uid,isAdmin=false,view='conv',convSel=null,run=null,edit=null,selC=null,qSel='',ADM=null,MIC=null,isPres=false;
window.initGestor=function(db,user){

const $=s=>document.querySelector(s);
const S={orgs:[],projects:[],tasks:[],task_comments:[],incidents:[],categories:[],members:[],assignments:[],acceptances:[],settings:[]};
const R={};let gateOn=false;
let meId=null,isAdmin=false,admin=false,mode='admin',tab=null,selOrg=null,selProj=null,names={},taskQuery='',taskStatus='all',taskFormOpen=false,taskLayout=(()=>{try{return localStorage.getItem('nexe.taskLayout')||'list'}catch{return 'list'}})();
const ST={todo:'Disponible',doing:'En curso',review:'Pendiente de revisión',approved:'Aprobada',open:'Abierta',resolved:'Resuelta'};
const month=()=>new Date().toISOString().slice(0,7);
$('#mon').value=month();
function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('on');setTimeout(()=>t.classList.remove('on'),2400)}
const nm=id=>!id?'—':id===meId?'tú':(names[id]||'Miembro');
const proj=id=>S.projects.find(p=>p.id===id);
const org=id=>S.orgs.find(o=>o.id===id);
const label=t=>{const p=proj(t.projectId);return p?esc((org(p.orgId)?.name||'')+' / '+p.name):'Sin proyecto'};

async function w(fn,ok){try{await fn();if(ok)toast(ok)}catch(e){toast('No se pudo guardar: '+(e.message||e.code||'error'))}}

document.addEventListener('click',e=>{
  const tb=e.target.closest('[data-tab]');
  if(tb){tab=tb.dataset.tab;render();return}
  if(e.target.closest('#menuBtn')){const a=$('aside');a.classList.toggle('open');$('#menuBtn').setAttribute('aria-expanded',a.classList.contains('open'));return}
  const layoutBtn=e.target.closest('[data-task-layout]');
  if(layoutBtn){taskLayout=layoutBtn.dataset.taskLayout;try{localStorage.setItem('nexe.taskLayout',taskLayout)}catch{}render();return}
  const taskFilter=e.target.closest('[data-task-status]');
  if(taskFilter){taskStatus=taskFilter.dataset.taskStatus;render();return}
  const nd=e.target.closest('[data-org],[data-all],[data-org-all]');
  if(nd){selOrg=nd.dataset.org||null;selProj=nd.dataset.proj||null;$('aside').classList.remove('open');$('#menuBtn').setAttribute('aria-expanded','false');render();return}
  const agreementButton=e.target.closest('[data-agreement-pdf]');
  if(agreementButton){const agreement=S.acceptances.find(item=>item.id===agreementButton.dataset.agreementPdf);if(!agreement?.text)return toast('No se encontró el convenio aceptado');void window.downloadAgreement(agreement.text,agreement.signerDip||agreement.id,agreement.acceptedAt,true);return}
  const a=e.target.closest('[data-act]');if(!a||!db)return;
  const id=a.dataset.id,act=a.dataset.act;
  if(act==='mode'){mode=mode==='admin'?'worker':'admin';taskFormOpen=false;render();return}
  if(act==='toggleTaskForm'){taskFormOpen=!taskFormOpen;render();if(taskFormOpen)$('#tTitle').focus();return}
  const T=x=>w(()=>db.doc('tasks/'+id).update(x));
  if(act==='accept'){if(!$('#gateChk').checked||!meId)return;const h=convHash(meId),old=S.acceptances.find(x=>x.id===meId),text=convDoc(meId);
    (async()=>{let meta=null;try{const r=await fetch('/api/firma-convenio',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({texto:text,version:CONV_VERSION})});if(r.ok)meta=await r.json()}catch(e){}
      if(!meta?.receipt)return toast('No se pudo firmar el convenio. Revisa tu conexión e inténtalo de nuevo.');
      const signerDip=String(meId).toUpperCase();await w(()=>db.doc('acceptances/'+meId).set({name:names[meId]||S.members.find(m=>m.id===meId)?.name||'Miembro',signerDip,hash:h,acceptedAt:meta.signedAt,ip:meta.ip,signatureMethod:'DIP',text,version:CONV_VERSION,receipt:meta.receipt,history:[...(old?.history||[]),{hash:h,at:meta.signedAt,ip:meta.ip,signerDip}].slice(-50)}),'Convenio firmado y guardado')})()}
  else if(act==='saveCl'){const t=$('#clText').value.trim();if(!t)return toast('El texto no puede estar vacío');w(()=>db.doc('settings/convenio').set({text:t}),'Cláusulas guardadas · todos deberán aceptar de nuevo')}
  else if(act==='addOrg'){const n=$('#oName').value.trim();if(!n)return;w(()=>db.collection('orgs').add({name:n}),'Organización creada');$('#oName').value=''}
  else if(act==='addProj'){const n=$('#pName').value.trim(),o=$('#pOrg').value;if(!n||!o)return toast('Elige organización y nombre');w(()=>db.collection('projects').add({name:n,orgId:o}),'Proyecto creado');$('#pName').value=''}
  else if(act==='addTask'){const t=$('#tTitle').value.trim(),p=$('#tProj').value,c=S.categories.find(x=>x.id===$('#tCat').value);if(!t||!p||!c)return toast('Indica título, proyecto y categoría');
    w(()=>db.collection('tasks').add({title:t,projectId:p,categoryId:c.id,category:c.name,reward:c.reward||0,status:'todo',assignee:null,createdAt:new Date().toISOString()}),'Tarea añadida');$('#tTitle').value=''}
  else if(act==='addCat'){const n=$('#cName').value.trim(),r=Math.max(0,parseInt($('#cReward').value)||0);if(!n)return toast('Pon un nombre a la categoría');
    w(()=>db.collection('categories').add({name:n,reward:r}),'Categoría añadida · todos deberán aceptar de nuevo');$('#cName').value='';$('#cReward').value=''}
  else if(act==='delCat'){if(!confirm('¿Eliminar la categoría? Todas las personas tendrán que aceptar de nuevo el convenio.'))return;w(()=>db.doc('categories/'+id).delete(),'Categoría eliminada · todos deberán aceptar de nuevo');}
  else if(act==='take')T({status:'doing',assignee:meId});
  else if(act==='drop')T({status:'todo',assignee:null});
  else if(act==='done')T({status:'review'});
  else if(act==='approve')w(async()=>{await db.doc('tasks/'+id).update({status:'approved',approvedAt:new Date().toISOString()});await registrarComplemento(id,db)});
  else if(act==='p1reg')void registrarComplemento(id,db);
  else if(act==='devolver')T({status:'doing'});
  else if(act==='delTask'){if(!confirm('¿Eliminar la tarea? No se puede deshacer.'))return;w(()=>db.doc('tasks/'+id).delete(),'Tarea eliminada')}
  else if(act==='addComment'){const input=document.querySelector(`[data-comment-input="${id}"]`),body=input?.value.trim();if(!body)return toast('Escribe un comentario');w(()=>db.collection('task_comments').add({taskId:id,body,authorId:meId,createdAt:new Date().toISOString()}),'Comentario añadido');if(input)input.value=''}
  else if(act==='addInc'){const t=$('#iTitle').value.trim();if(!t)return toast('Describe la incidencia en el título');
    w(()=>db.collection('incidents').add({title:t,desc:$('#iDesc').value.trim(),type:$('#iType').value,projectId:$('#iProj').value||null,status:'open',by:meId,createdAt:new Date().toISOString()}),'Incidencia declarada');$('#iTitle').value='';$('#iDesc').value=''}
  else if(act==='resolve')w(()=>db.doc('incidents/'+id).update({status:'resolved',resolvedAt:new Date().toISOString()}));
  else if(act==='reopen')w(()=>db.doc('incidents/'+id).update({status:'open'}));
  else if(act==='delInc'){if(!confirm('¿Eliminar la incidencia? No se puede deshacer.'))return;w(()=>db.doc('incidents/'+id).delete(),'Incidencia eliminada')}
});
$('#mon').addEventListener('change',render);
document.addEventListener('change',e=>{const c=e.target.closest('[data-asg]');if(c&&db){const id=c.dataset.asg,cur=new Set(asg(id));c.checked?cur.add(c.value):cur.delete(c.value);w(()=>db.doc('assignments/'+id).set({projectIds:[...cur]}),'Asignación guardada · esa persona deberá aceptar de nuevo');return}
  const i=e.target.closest('[data-cat]');if(i&&db)w(()=>db.doc('categories/'+i.dataset.cat).update({reward:Math.max(0,parseInt(i.value)||0)}),'Importe actualizado · todos deberán aceptar de nuevo')});
document.addEventListener('input',e=>{if(e.target.id==='taskSearch'){taskQuery=e.target.value.trim().toLocaleLowerCase('es');applyTaskSearch()}});
// Atajos: Intro en el título crea la tarea; «/» lleva al buscador.
document.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&e.target.id==='tTitle'){e.preventDefault();document.querySelector('[data-act="addTask"]')?.click();return}
  if(e.key==='Enter'&&e.target.matches?.('[data-comment-input]')){e.preventDefault();document.querySelector(`[data-act="addComment"][data-id="${e.target.dataset.commentInput}"]`)?.click();return}
  if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||'')){const sr=$('#taskSearch');if(sr&&sr.offsetParent){e.preventDefault();sr.focus()}}
});

function opts(el,list,ph){const v=el.value;el.innerHTML=list.map(([id,t])=>`<option value="${esc(id)}">${esc(t)}</option>`).join('')||`<option value="">${ph}</option>`;if(list.some(x=>x[0]===v))el.value=v}

function applyTaskSearch(){
  const items=[...document.querySelectorAll('#tlist .task')];
  let count=0;
  items.forEach(item=>{const matches=!taskQuery||item.dataset.taskSearch.includes(taskQuery);item.hidden=!matches;if(matches)count++});
  const noResults=$('#taskNoResults');
  if(noResults)noResults.hidden=count>0||items.length===0;
  const total=$('#taskResults')?.dataset.total||'0';
  $('#taskResults').textContent=`${count} de ${total} ${total==='1'?'tarea':'tareas'}`;
}

function render(){const st=snapshotUi();try{return renderView()}finally{restoreUi(st)}}
function renderView(){
  if(!db||!document.getElementById('tree'))return;
  admin=isAdmin&&mode==='admin';
  updateGate();
  const tabs=admin?[['dash','Resumen'],['tasks','Tareas'],['team','Equipo'],['agreements','Convenios'],['cats','Baremos'],['inc','Incidencias'],['pay','Complemento'],['profile','Mi perfil']]:[['mine','Mis tareas'],['tasks','Disponibles'],['agreements','Convenio general'],['inc','Incidencias'],['pay','Mi complemento'],['profile','Mi perfil']];
  if(!tabs.some(t=>t[0]===tab))tab=tabs[0][0];
  $('#tabs').innerHTML=tabs.map(([k,l])=>`<button class="tab ${k===tab?'on':''}" data-tab="${k}">${l}</button>`).join('');
  const sec={dash:'dash',profile:'profile',cats:'cats',team:'team',agreements:'agreements',mine:'tasks',tasks:'tasks',inc:'inc',pay:'pay'}[tab];
  ['dash','profile','cats','team','agreements','tasks','inc','pay'].forEach(k=>$('#s-'+k).hidden=k!==sec);
  $('#who').textContent=(admin?'Vista administración':'Vista trabajador')+(names[meId]?' · '+names[meId]:'');
  if(sec==='agreements')loadConvenioGeneral();
  $('#mode').hidden=!isAdmin;$('#mode').textContent=admin?'Ver como trabajador':'Volver a vista admin';
  $('#adm').hidden=!admin;
  $('#taskCreateToggle').hidden=!admin||tab!=='tasks';
  $('#tform').hidden=!admin||tab!=='tasks'||!taskFormOpen;
  $('#taskCreateToggle').setAttribute('aria-expanded',String(taskFormOpen&&admin&&tab==='tasks'));
  $('#taskCreateToggle').textContent=taskFormOpen?'Cerrar':'Nueva tarea';
  $('#taskHeading').textContent=tab==='mine'?'Mis tareas':'Tareas disponibles';
  const currentScope=selProj?proj(selProj)?.name:selOrg?org(selOrg)?.name:'Todo el grupo';
  $('#taskScopeLabel').textContent=`${currentScope||'Todo el grupo'} · busca por título, proyecto o persona y filtra por estado.`;
  const orgs=vOrgs();
  $('#orgbar').innerHTML=`<button class="org-chip ${!selOrg?'on':''}" data-org-all="1" aria-pressed="${!selOrg}">Todo el grupo</button>`+
    (orgs.map(o=>`<button class="org-chip ${selOrg===o.id?'on':''}" data-org="${esc(o.id)}" aria-pressed="${selOrg===o.id}">${esc(o.name)}</button>`).join('')||
    '<span class="org-empty">Aún no hay organizaciones asignadas.</span>');
  const visibleProjects=vProjects().filter(p=>!selOrg||p.orgId===selOrg);
  $('#tree').innerHTML=visibleProjects.length?visibleProjects.map(p=>`<button class="node proj ${selProj===p.id?'on':''}" data-org="${esc(p.orgId)}" data-proj="${esc(p.id)}" aria-pressed="${selProj===p.id}"><span>${esc(p.name)}</span>${!selOrg?`<small>${esc(org(p.orgId)?.name||'')}</small>`:''}</button>`).join(''):'<span class="project-empty">No hay proyectos en esta selección.</span>';
  $('#menuBtn').textContent=`Proyectos · ${selProj?proj(selProj)?.name:selOrg?org(selOrg)?.name:'todos'} ▾`;
  const pl=vProjects().map(p=>[p.id,(org(p.orgId)?.name||'')+' / '+p.name]);
  opts($('#pOrg'),S.orgs.map(o=>[o.id,o.name]),'Crea una organización');
  opts($('#tProj'),pl,'Crea un proyecto');
  opts($('#tCat'),S.categories.map(c=>[c.id,c.name+' · '+(c.reward||0)+' P']),'Crea una categoría');
  opts($('#iProj'),[['','Sin proyecto concreto'],...pl],'');
  if(tab==='dash')rDash();else if(tab==='profile')rProfile();else if(tab==='inc')rInc();else if(tab==='pay')rPay();else if(tab==='cats')rCats();else if(tab==='team')rTeam();else if(tab==='agreements')rAgreements();else rTasks();
  resolveNames();
}
const asg=id=>S.assignments.find(a=>a.id===id)?.projectIds||[];
const myP=()=>new Set(asg(meId));
const vProjects=()=>admin?S.projects:S.projects.filter(p=>myP().has(p.id));
const vOrgs=()=>S.orgs.filter(o=>admin||vProjects().some(p=>p.orgId===o.id));
const inScope=pid=>{const p=proj(pid);return selProj?pid===selProj:selOrg?p?.orgId===selOrg:true};
async function rProfile(){const p=await user.profiles([meId]).catch(()=>({}));const v=p[meId]||{};$('#profile').innerHTML=`<div class="panel"><h2>Perfil del candidato</h2><p class="meta">Los datos personales se consultan desde PlacetaID v27 y no se editan ni duplican en Nexe.</p><div class="row"><b>Nombre</b><span>${esc(v.name||v.nombre||names[meId]||'No disponible')}</span></div><div class="row"><b>DIP</b><span>${esc(v.dip||'Verificado por PlacetaID v27')}</span></div><div class="row"><b>Identidad</b><span class="st approved">Sesión PlacetaID v27</span></div></div>`}

const ago=iso=>{const t=Date.parse(iso||'');if(!t)return '';const d=Math.floor((Date.now()-t)/86400000);return d<=0?'hoy':d===1?'ayer':d<30?`hace ${d} días`:new Date(t).toLocaleDateString('es-ES',{day:'numeric',month:'short'})};
function card(t){
  const mine=t.assignee===meId;let b='';
  const comments=S.task_comments.filter(c=>c.taskId===t.id).sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
  if(t.status==='todo')b+=`<button class="btn" data-act="take" data-id="${t.id}">Asignarme</button>`;
  if(t.status==='doing'&&(mine||admin))b+=`<button class="btn ok" data-act="done" data-id="${t.id}">Marcar hecha</button><button class="btn sec" data-act="drop" data-id="${t.id}">Soltar</button>`;
  if(t.status==='review'&&admin)b+=`<button class="btn ok" data-act="approve" data-id="${t.id}">Aprobar y abonar</button><button class="btn sec" data-act="devolver" data-id="${t.id}">Devolver</button>`;
  if(t.status==='approved'){
    const p1=t.placetaone||{};
    if(p1.tarea)b+=`<span class="chip c-ok" title="Referencia ${esc(p1.referencia||'')}">Complemento en PlacetaOne</span>`;
    else if(admin)b+=`<button class="btn sm sec" data-act="p1reg" data-id="${t.id}">${p1.error?'Reintentar registro en PlacetaOne':'Registrar complemento en PlacetaOne'}</button>${p1.error?'<span class="chip c-bad">No registrado</span>':''}`;
  }
  if(admin)b+=`<button class="btn sm ghost danger-text" data-act="delTask" data-id="${t.id}" aria-label="Eliminar tarea ${esc(t.title)}" title="Eliminar tarea">Eliminar</button>`;
  const searchText=[t.title,t.category,label(t),t.assignee?nm(t.assignee):'',ST[t.status]].join(' ').toLocaleLowerCase('es');
  return `<article class="task" data-task-search="${esc(searchText)}"><div class="coin" aria-label="${t.reward||0} Placetas"><span>${t.reward||0}<small>Placetas</small></span></div>
  <div><h3>${esc(t.title)}</h3><div class="meta"><span class="st ${t.status}">${ST[t.status]}</span>${t.category?esc(t.category)+' · ':''}${label(t)}${t.assignee?' · '+esc(nm(t.assignee)):''}${t.createdAt?` · <span title="${esc(t.createdAt)}">${esc(ago(t.createdAt))}</span>`:''}</div><details class="task-comments" data-key="tc:${esc(t.id)}"><summary>Comentarios (${comments.length})</summary>${comments.map(c=>`<div class="meta comment"><b>${esc(nm(c.authorId))}</b> · ${esc(String(c.createdAt||'').replace('T',' ').slice(0,16))}<br>${esc(c.body)}</div>`).join('')||'<div class="meta">Aún no hay comentarios.</div>'}<div class="comment-box"><input type="text" data-comment-input="${esc(t.id)}" placeholder="Escribe al equipo…" maxlength="2000" aria-label="Comentario de la tarea"><button class="btn sm" data-act="addComment" data-id="${esc(t.id)}">Comentar</button></div></details></div>
  <div class="act">${b}</div></article>`}
function rTasks(){
  let ts=S.tasks.filter(t=>inScope(t.projectId));
  let pre='';
  if(tab==='mine'){
    ts=ts.filter(t=>t.assignee===meId);const m=month();
    const ap=ts.filter(t=>t.status==='approved'&&String(t.approvedAt||'').slice(0,7)===m).reduce((a,t)=>a+(t.reward||0),0);
    const pe=ts.filter(t=>t.status==='review').reduce((a,t)=>a+(t.reward||0),0);
    pre=`<div class="kpis"><div class="kpi"><div class="big">${ap}</div><div class="meta">Placetas aprobadas este mes</div></div><div class="kpi"><div class="big">${pe}</div><div class="meta">en revisión</div></div></div>`;
  }else if(!admin)ts=ts.filter(t=>t.status==='todo'&&myP().has(t.projectId));
  ts.sort((a,b)=>(a.status==='approved')-(b.status==='approved')||(b.reward||0)-(a.reward||0));
  const statusFilters=admin||tab==='mine'
    ?[['all','Todas'],['todo','Disponibles'],['doing','En curso'],['review','En revisión'],['approved','Completadas']]
    :[['all','Disponibles']];
  if(!statusFilters.some(([key])=>key===taskStatus))taskStatus='all';
  const counts=Object.fromEntries(statusFilters.map(([key])=>[key,key==='all'?ts.length:ts.filter(t=>t.status===key).length]));
  const visible=taskStatus==='all'?ts:ts.filter(t=>t.status===taskStatus);
  const emptyMsg=tab==='mine'?'No tienes tareas. Cógelas en la pestaña Disponibles.':(!admin&&!myP().size)?'Administración aún no te ha asignado a ningún proyecto.':!S.projects.length?'Aún no hay proyectos. '+(admin?'Crea una organización y un proyecto en el panel izquierdo.':''):!admin?'No hay tareas disponibles ahora mismo.':'No hay tareas en esta selección.';
  $('#taskSearch').value=taskQuery;
  $('#taskFilters').innerHTML=statusFilters.map(([key,label])=>`<button class="task-filter ${taskStatus===key?'on':''}" data-task-status="${key}" aria-pressed="${taskStatus===key}">${label}<span>${counts[key]}</span></button>`).join('');
  $('#taskResults').dataset.total=String(visible.length);
  $('#taskResults').textContent=`${visible.length} ${visible.length===1?'tarea':'tareas'}`;
  const canBoard=admin||tab==='mine';
  const layoutHtml=canBoard?`<div class="seg" role="group" aria-label="Vista de tareas"><button type="button" data-task-layout="list" aria-pressed="${taskLayout!=='board'}" class="${taskLayout!=='board'?'on':''}">Lista</button><button type="button" data-task-layout="board" aria-pressed="${taskLayout==='board'}" class="${taskLayout==='board'?'on':''}">Tablero</button></div>`:'';
  const toolbar=$('.task-toolbar');let seg=$('#taskLayout');
  if(toolbar&&!seg){seg=document.createElement('div');seg.id='taskLayout';toolbar.appendChild(seg)}
  if(seg)seg.innerHTML=layoutHtml;
  const board=canBoard&&taskLayout==='board';
  $('#tlist').classList.toggle('board',board);
  document.getElementById('gestor')?.classList.toggle('board-wide',board);
  if(board){
    const cols=[['todo','Disponibles'],['doing','En curso'],['review','En revisión'],['approved','Completadas']];
    $('#tlist').innerHTML=pre+`<div class="board-cols">${cols.map(([k,l])=>{const items=ts.filter(t=>t.status===k);return `<section class="board-col" aria-label="${l}"><div class="board-head"><span class="st ${k}">${l}</span><span class="meta">${items.length}</span></div>${items.map(card).join('')||'<p class="meta board-empty">Nada por aquí.</p>'}</section>`}).join('')}</div><div id="taskNoResults" class="empty" hidden>No hay tareas que coincidan con la búsqueda.</div>`;
    $('#taskFilters').hidden=true;
  }else{
    $('#taskFilters').hidden=false;
    $('#tlist').innerHTML=pre+(visible.length?visible.map(card).join('')+'<div id="taskNoResults" class="empty" hidden>No hay tareas que coincidan con la búsqueda.</div>':`<div class="empty">${emptyMsg}</div>`);
  }
  applyTaskSearch();
}
function rCats(){
  if(document.activeElement!==$('#clText'))$('#clText').value=clauses();
  const cs=[...S.categories].sort((a,b)=>(b.reward||0)-(a.reward||0));
  $('#clist').innerHTML=cs.length?`<div class="panel"><table><thead><tr><th>Categoría</th><th>Placetas</th><th></th></tr></thead><tbody>${cs.map(c=>`<tr><td>${esc(c.name)}</td><td><input type="number" min="0" step="1" value="${c.reward||0}" data-cat="${c.id}" style="width:90px" aria-label="Placetas de ${esc(c.name)}"></td><td><button class="btn bad" data-act="delCat" data-id="${c.id}">Eliminar</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">Aún no hay categorías en el baremo. Añade la primera para poder crear tareas con recompensa.</div>';
}
function rTeam(){
  const ms=[...S.members].sort((a,b)=>String(a.name).localeCompare(b.name));
  if(!ms.length){$('#tmlist').innerHTML='<div class="empty">Nadie se ha registrado todavía. Comparte el enlace.</div>';return}
  if(!S.projects.length){$('#tmlist').innerHTML='<div class="empty">Crea primero organizaciones y proyectos para poder asignar personas.</div>';return}
  $('#tmlist').innerHTML=ms.map(m=>{const cur=new Set(asg(m.id));
    return `<div class="panel"><h2>${esc(m.name)}${m.id===meId?' (tú)':''} <span class="meta">· ${cur.size} proyecto${cur.size===1?'':'s'}</span></h2>${convStatus(m.id)}`+
    S.orgs.map(o=>{const ps=S.projects.filter(p=>p.orgId===o.id);return ps.length?`<div style="margin-bottom:6px"><b>${esc(o.name)}</b><div class="row" style="margin:4px 0 0">${ps.map(p=>`<label style="flex:0 1 auto;display:flex;gap:6px;align-items:center"><input type="checkbox" style="width:auto" data-asg="${m.id}" value="${p.id}" ${cur.has(p.id)?'checked':''}>${esc(p.name)}</label>`).join('')}</div></div>`:''}).join('')+`</div>`}).join('');
}
function rAgreements(){
  const accepted=[...S.acceptances].filter(a=>a.text&&a.acceptedAt).sort((a,b)=>String(b.acceptedAt).localeCompare(String(a.acceptedAt)));
  $('#agreement-list').innerHTML=accepted.length?`<article class="panel"><h2>Convenios aceptados</h2><p class="meta">Documentos guardados por Nexe al aceptar las condiciones. Si cambiaron las cláusulas, el baremo o los proyectos asignados, el último convenio aceptado seguirá disponible y aparecerá como desactualizado.</p><div class="tw"><table><thead><tr><th>Colaborador</th><th>Versión</th><th>Aceptación</th><th>Estado</th><th></th></tr></thead><tbody>${accepted.map(a=>{const current=a.hash===convHash(a.id);return `<tr><td><b>${esc(a.name||names[a.id]||'Miembro')}</b><div class="meta">DIP ${esc(a.signerDip||a.id)}</div></td><td>${esc(a.version||'—')}</td><td>${esc(String(a.acceptedAt||'').replace('T',' ').slice(0,16))}</td><td><span class="st ${current?'approved':'review'}">${current?'Vigente':'Requiere nueva aceptación'}</span></td><td><button class="btn sm sec" type="button" data-agreement-pdf="${esc(a.id)}">Descargar PDF</button></td></tr><tr><td colspan="5"><details><summary>Ver texto aceptado</summary><pre class="doc">${esc(a.text)}</pre></details></td></tr>`}).join('')}</tbody></table></div></article>`:'<div class="empty">Todavía no hay convenios aceptados registrados.</div>';
}
function rDash(){
  const m=month(),rev=S.tasks.filter(t=>t.status==='review');
  const oi=S.incidents.filter(i=>i.status==='open').length,dn=S.tasks.filter(t=>t.status==='doing').length;
  const sum=S.tasks.filter(t=>t.status==='approved'&&String(t.approvedAt||'').slice(0,7)===m).reduce((a,t)=>a+(t.reward||0),0);
  const k=(n,l,tb)=>`<button class="kpi" data-tab="${tb}"><div class="big">${n}</div><div class="meta">${l}</div></button>`;
  $('#dash').innerHTML=`<div class="kpis">${k(rev.length,'tareas por revisar','tasks')}${k(oi,'incidencias abiertas','inc')}${k(dn,'tareas en curso','tasks')}${k(sum,'Placetas aprobadas este mes','pay')}</div><h2>Por revisar</h2>`+(rev.length?rev.map(card).join(''):'<div class="empty">No hay tareas esperando revisión.</div>');
}
function rInc(){
  const is=S.incidents.filter(i=>admin||i.by===meId).filter(i=>!i.projectId||inScope(i.projectId)).sort((a,b)=>(a.status==='resolved')-(b.status==='resolved')||String(b.createdAt).localeCompare(a.createdAt));
  if(!is.length){$('#ilist').innerHTML='<div class="empty">'+(admin?'No hay incidencias.':'No has declarado incidencias. Si algo falla, decláralo arriba para que administración lo revise.')+'</div>';return}
  $('#ilist').innerHTML=is.map(i=>`<article class="task inc" style="grid-template-columns:1fr auto"><div><h3>${esc(i.title)}</h3>
    <div class="meta"><span class="st ${i.status}">${ST[i.status]}</span>${esc(i.type)} · ${i.projectId?label({projectId:i.projectId}):'General'} · ${esc(nm(i.by))} · ${esc(String(i.createdAt||'').slice(0,10))}</div>
    ${i.desc?`<p>${esc(i.desc)}</p>`:''}</div>
    <div class="act">${admin?(i.status==='open'?`<button class="btn ok" data-act="resolve" data-id="${i.id}">Marcar resuelta</button>`:`<button class="btn sec" data-act="reopen" data-id="${i.id}">Reabrir</button>`)+`<button class="btn bad" data-act="delInc" data-id="${i.id}">Eliminar</button>`:''}</div></article>`).join('');
}

function rPay(){
  const m=$('#mon').value||month();
  const ap=S.tasks.filter(t=>t.status==='approved'&&String(t.approvedAt||'').slice(0,7)===m&&inScope(t.projectId)&&t.assignee);
  const by={};ap.forEach(t=>{(by[t.assignee]??={n:0,sum:0});by[t.assignee].n++;by[t.assignee].sum+=t.reward||0});
  const mine=by[meId]||{n:0,sum:0};
  let h=`<div class="panel"><div class="meta">Tu complemento de actividad en ${esc(m)}</div><div class="big">${mine.sum} Placetas</div><div class="meta">${mine.n} tarea${mine.n===1?'':'s'} aprobada${mine.n===1?'':'s'}</div></div>`;
  if(admin){const rows=Object.entries(by).sort((a,b)=>b[1].sum-a[1].sum);
    h+=rows.length?`<div class="panel"><table><thead><tr><th>Persona</th><th>Tareas</th><th>Total a abonar</th></tr></thead><tbody>${rows.map(([id,v])=>`<tr><td>${esc(nm(id))}</td><td>${v.n}</td><td><b>${v.sum}</b></td></tr>`).join('')}<tr><td><b>Total del grupo</b></td><td>${rows.reduce((a,r)=>a+r[1].n,0)}</td><td><b>${rows.reduce((a,r)=>a+r[1].sum,0)}</b></td></tr></tbody></table></div>`:'<div class="empty">Ninguna tarea aprobada este mes en la selección actual.</div>'}
  $('#plist').innerHTML=h;
}

const DEF_CL="1. El colaborador percibirá un complemento mensual de actividad, en Placetas, por las tareas aprobadas por administración, según el baremo vigente.\n2. El colaborador trabajará únicamente en los equipos y proyectos que se le asignen.\n3. Cualquier cambio en el baremo, en los equipos asignados o en estas cláusulas requiere una nueva aceptación de este convenio.";
const clauses=()=>S.settings.find(x=>x.id==='convenio')?.text||DEF_CL;
const myProjs=uid=>asg(uid).filter(id=>proj(id)).sort();
function convHash(uid){const bar=[...S.categories].sort((a,b)=>a.name.localeCompare(b.name)).map(c=>c.name+':'+(c.reward||0)).join(';');const str=myProjs(uid).join(',')+'|'+bar+'|'+clauses();let h=5381;for(let i=0;i<str.length;i++)h=((h<<5)+h+str.charCodeAt(i))>>>0;return h.toString(36)}
function convDoc(uid){
  const eq=myProjs(uid).map(id=>'- '+(org(proj(id).orgId)?.name||'')+' / '+proj(id).name);
  const bar=[...S.categories].sort((a,b)=>a.name.localeCompare(b.name)).map(c=>'- '+c.name+': '+(c.reward||0)+' Placetas');
  const who=S.members.find(m=>m.id===uid)?.name||names[uid]||'Colaborador';
  return 'CONVENIO DE COLABORACIÓN EN PROYECTO Y COMPLEMENTOS DE ACTIVIDAD\nGrupo de La Placeta · Versión 2026.10\n\nPARTE COLABORADORA\nNombre: '+who+'\nDIP firmante: '+String(uid).toUpperCase()+'\n\nOBJETO Y PROYECTO\nLa colaboración se vincula a los proyectos y tareas asignados en Nexe. La naturaleza jurídica se determinará conforme a las circunstancias reales y a la legislación aplicable; este convenio no excluye derechos imperativos.\n\nACTIVIDADES Y COMPLEMENTOS\nLa asignación no genera por sí sola un complemento. Solo las actividades validadas generan el complemento establecido en el baremo. Los estados son pendiente, en curso, en revisión, validada, rechazada e invalidada.\n\nPLACETAS\nLas Pz son una unidad interna de reconocimiento y no moneda de curso legal. Los pagos monetarios, cuando procedan, se tramitan separadamente por el Banco de La Placeta con IBAN configurado y autorización.\n\nEQUIPOS ASIGNADOS\n'+(eq.join('\n')||'- (ninguno)')+'\n\nBAREMO DE RECOMPENSAS\n'+(bar.join('\n')||'- (sin categorías)')+'\n\nCLÁUSULAS\n'+clauses()+'\n\nPROTECCIÓN DE DATOS\nTratamiento conforme al Reglamento (UE) 2016/679 y Ley Orgánica 3/2018. El DIP, IP, fecha, hash y trazabilidad de firma se conservan para identidad, ejecución, auditoría y defensa de derechos, con acceso restringido y conservación limitada.';
}
const needs=uid=>myProjs(uid).length>0&&S.acceptances.find(a=>a.id===uid)?.hash!==convHash(uid);
function updateGate(){
  const ready=['projects','assignments','acceptances','categories','settings'].every(k=>R[k]);
  gateOn=!isAdmin&&ready&&!!meId&&needs(meId);
  $('#gate').hidden=!gateOn;
  if(!gateOn)return;
  const hs=convHash(meId);
  $('#gateDoc').textContent=convDoc(meId);
  if($('#gate').dataset.h!==hs){$('#gate').dataset.h=hs;$('#gateChk').checked=false;$('#gateBtn').disabled=true}
  $('#gateWhy').textContent=S.acceptances.find(a=>a.id===meId)?'Ha cambiado el baremo, tus equipos o las cláusulas desde tu última aceptación. Para continuar debes aceptar la versión vigente.':'Para empezar a trabajar debes leer y aceptar el convenio vigente.';
}
$('#gateChk').addEventListener('change',e=>{$('#gateBtn').disabled=!e.target.checked});
$('#gatePdfBtn').addEventListener('click',()=>void window.downloadAgreement($('#gateDoc').textContent,meId,'Pendiente de aceptación',false));
function convStatus(uid){
  const ps=myProjs(uid);if(!ps.length)return '';const a=S.acceptances.find(x=>x.id===uid),ok=a&&a.hash===convHash(uid);
  return `<div class="meta" style="margin-bottom:8px"><span class="st ${ok?'approved':'review'}">${ok?'Convenio aceptado':'Pendiente de aceptar'}</span>${a?'firmado por DIP '+esc(a.signerDip||uid)+' · '+esc(String(a.acceptedAt)):'aún no ha aceptado'}</div>${a?`<details style="margin-bottom:8px"><summary>Ver última versión aceptada</summary><pre class="doc">${esc(a.text)}</pre><button class="btn sm sec" type="button" data-agreement-pdf="${esc(uid)}">Descargar PDF</button></details>`:''}`;
}
window.downloadAgreement=async(text,dip,at,signed=true)=>{if(typeof window.generateAgreementPdf!=='function')return toast('No está disponible el generador de PDF. Recarga Nexe e inténtalo de nuevo.');try{await window.generateAgreementPdf({text,dip,acceptedAt:at,signed});toast(signed?'Convenio PDF descargado':'Borrador PDF descargado')}catch(error){console.error('No se pudo generar el PDF del convenio:',error);toast('No se pudo generar el PDF. Comprueba la conexión e inténtalo de nuevo.')}};
let resolving=false;
async function resolveNames(){
  if(resolving||!user)return;
  const ids=[...new Set([...S.tasks.map(t=>t.assignee),...S.incidents.map(i=>i.by),meId].filter(x=>x&&!names[x]))];
  if(!ids.length)return;resolving=true;
  try{const ps=await user.profiles(ids);ids.forEach(id=>names[id]=ps[id]?.name||'Miembro');resolving=false;render()}catch(e){ids.forEach(id=>names[id]='Miembro');resolving=false}
}

(async()=>{
  
  if(!db||!user){$('#banner').hidden=false;db=null;return}
  try{meId=await user.id();isAdmin=await user.canEdit()}catch(e){}
  try{const p=await user.profiles([meId]);await db.doc('members/'+meId).set({name:p[meId]?.name||'Miembro'})}catch(e){}
  ['orgs','projects','tasks','task_comments','incidents','categories','members','assignments','acceptances','settings'].forEach(k=>db.collection(k).onSnapshot(s=>{S[k]=s.docs.map(d=>({id:d.id,...d.data()}));R[k]=1;render()},e=>console.error(e)));
  render();
})();

window.__gestorRender=render;
};
let GNODE=null;
const CONV_VERSION='2026.10';
const GESTOR_URL='https://claude.ai/artifact/VSnvce7Tf5Wrwq4yE74Pan';
const S={conv:[],q:[],insc:[],int:[],notas:[],res:[]};
const slug=t=>norm(t).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'x';
const lines=t=>String(t||'').split('\n').map(x=>x.trim()).filter(Boolean);
const toast=m=>{const t=$('#toast');t.textContent=m;t.classList.add('on');setTimeout(()=>t.classList.remove('on'),2600)};
/* ---- PlacetaOne: complementos de tareas y conceptos de nómina ---- */
const P1_ERR={
  placetaone_not_configured:'PlacetaOne no está configurado en Nexe: el complemento no se ha registrado.',
  placetaone_unreachable:'No se pudo conectar con PlacetaOne. Inténtalo más tarde.',
  placetaone_rejected:'PlacetaOne ha rechazado la clave de Nexe (PLACETAONE_API_KEY).',
  placetaone_forbidden:'La clave de PlacetaOne no tiene permiso para esta operación (nominas:read o tareas:gestionar).',
  placetaone_not_found:'PlacetaOne no reconoce la empresa configurada.',
  placetaone_unprocessable:'PlacetaOne no ha aceptado la petición',
  placetaone_error:'PlacetaOne no ha podido completar la operación.',
  unidad_invalid:'La unidad de PlacetaOne configurada no es un UUID válido.',
  task_not_approved:'La tarea aún no está aprobada.',
  task_without_assignee:'La tarea no tiene una persona asignada con DIP válido.',
  task_without_amount:'La tarea no tiene importe.',
  invalid_period:'El periodo no es válido.',
  juridico_pendiente:'Falta el visto bueno jurídico (artículo 29): el complemento no se ha registrado en PlacetaOne.',
  juridico_not_configured:'Falta configurar PLACETAONE_DIP, el DIP de la persona responsable jurídica.',
  confirm_dip_mismatch:'El DIP escrito no coincide con el de tu sesión.',
  signing_not_configured:'Falta configurar NEXE_SIGNING_SECRET para firmar el visto bueno.',
  forbidden:'No tienes permiso para esta operación.'
};
const p1Msg=b=>(P1_ERR[b?.error]||'No se pudo completar la operación con PlacetaOne.')+(b?.mensaje?`: ${b.mensaje}`:'.').replace(/\.\.$/,'.');
async function registrarComplemento(taskId,source){
  try{
    const r=await fetch('/api/placetaone',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({action:'registrar-tarea',taskId})});
    const b=await r.json().catch(()=>({}));
    toast(r.ok?(b.yaRegistrada?'Tarea aprobada. El complemento ya estaba registrado en PlacetaOne.':'Tarea aprobada y complemento registrado en PlacetaOne.'):'Tarea aprobada. '+p1Msg(b));
  }catch{toast('Tarea aprobada. No se pudo conectar con Nexe para registrar el complemento.')}
  finally{source?.refresh?.('tasks')}
}
const p1Cache={periodo:'',data:null,error:null,loading:false};
const fmtImporte=v=>new Intl.NumberFormat('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(v)||0);
async function loadConceptos(periodo){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo))return;
  Object.assign(p1Cache,{periodo,loading:true,error:null});renderConceptos();
  try{
    const r=await fetch('/api/placetaone?periodo='+encodeURIComponent(periodo),{credentials:'same-origin',cache:'no-store'});
    const b=await r.json().catch(()=>({}));
    if(!r.ok)throw Object.assign(new Error(p1Msg(b)),{code:b.error});
    p1Cache.data=b;
  }catch(e){p1Cache.data=null;p1Cache.error=e.message}
  finally{p1Cache.loading=false;renderConceptos()}
}
function p1Hint(message){
  if(/cuenta de empresa|entidad institucional/i.test(message||''))return '<p class="meta">Qué hacer: en PlacetaOne, abre la empresa configurada en Nexe (PLACETAONE_EMPRESA_ID) y asóciale su cuenta del Banco como <b>cuenta de empresa</b>. Tener una cuenta en el Banco no basta: tiene que estar vinculada a esa empresa.</p>';
  if(/empresa no encontrada/i.test(message||''))return '<p class="meta">Qué hacer: revisa PLACETAONE_EMPRESA_ID en Vercel; debe ser el UUID de una empresa de tu entidad en PlacetaOne.</p>';
  return '';
}
function renderConceptos(){
  const el=$('#p1Conceptos');if(!el)return;
  const d=p1Cache.data,lineas=d?.conceptos||[];
  const head=`<div class="block-head"><h3>Conceptos en PlacetaOne</h3><span class="meta">${p1Cache.loading?'Consultando…':esc(payrollMonthLabel(p1Cache.periodo||payrollMonth()))}</span></div><p class="meta">Una línea por retribución y por complemento vigente. Solo lectura.${isAdmin?'':' Solo ves tus propias líneas.'}</p>`;
  let body='';
  if(p1Cache.error)body=`<div class="notice warn-soft" role="status"><div><b>PlacetaOne no ha devuelto los conceptos</b><p>${esc(p1Cache.error)}</p>${p1Hint(p1Cache.error)}</div><button class="btn sec sm" type="button" data-p1-load>Reintentar</button></div>`;
  else if(p1Cache.loading&&!d)body='<div class="skeleton" aria-busy="true"><span></span><span></span></div>';
  else if(d&&!lineas.length)body=`<div class="empty"><b>Sin conceptos</b>PlacetaOne no tiene líneas para ${esc(payrollMonthLabel(d.periodo))}.</div>`;
  else if(d){
    const filas=lineas.map(l=>`<tr>${isAdmin?`<td>••••${esc(l.persona.slice(-5))}</td>`:''}<td>${esc(l.concepto)}${l.codigo?` <span class="meta">${esc(l.codigo)}</span>`:''}</td><td><span class="chip ${l.tipo==='complemento'?'c-wait':'c-mut'}">${l.tipo==='complemento'?'Complemento':'Retribución'}</span></td><td class="num">${fmtImporte(l.importe)}</td></tr>`).join('');
    const totales=(d.totales||[]).map(t=>`<tr>${isAdmin?`<td>••••${esc(t.persona.slice(-5))}</td>`:''}<td class="num">${fmtImporte(t.retribuciones)}</td><td class="num">${fmtImporte(t.complementos)}</td><td class="num"><b>${fmtImporte(t.total)}</b></td></tr>`).join('');
    body=`<div class="tw"><table><thead><tr>${isAdmin?'<th>Persona</th>':''}<th>Concepto</th><th>Tipo</th><th class="num">Importe</th></tr></thead><tbody>${filas}</tbody></table></div>
      <h4>Totales${isAdmin?' por persona':''}</h4><div class="tw"><table><thead><tr>${isAdmin?'<th>Persona</th>':''}<th class="num">Retribuciones</th><th class="num">Complementos</th><th class="num">Total</th></tr></thead><tbody>${totales}</tbody></table></div>`;
  }
  el.innerHTML=head+body;
}
document.addEventListener('submit',e=>{
  if(e.target.id!=='periodForm')return;
  e.preventDefault();
  const v=$('#payroll-period')?.value;if(!v)return;
  void loadPayroll(v,true);void loadConceptos(v);
});
document.addEventListener('click',e=>{if(e.target.closest('[data-p1-load]')){const v=$('#payroll-period')?.value||p1Cache.periodo||payrollMonth();void loadConceptos(v)}});
// Visto bueno jurídico de los complementos (artículo 29). Lo ven administración y la
// persona responsable (PLACETAONE_DIP); solo esta puede darlo o retirarlo.
async function loadJuridico(){
  const box=document.getElementById('convenio-general');if(!box)return;
  let slot=document.getElementById('p1-juridico');
  if(!slot){slot=document.createElement('div');slot.id='p1-juridico';box.after(slot)}
  try{
    const r=await fetch('/api/placetaone?estado=juridico',{credentials:'same-origin',cache:'no-store'});
    if(!r.ok){slot.innerHTML='';return}
    renderJuridico(slot,await r.json());
  }catch{slot.innerHTML=''}
}
function renderJuridico(slot,e){
  const estado=e.aprobado?`<span class="chip c-ok">Visto bueno dado${e.at?' el '+esc(String(e.at).slice(0,10)):''}</span>`:'<span class="chip c-wait">Pendiente</span>';
  const decidir=e.puedeDecidir?`<div class="f" style="margin-top:10px"><label for="p1-jur-dip">Escribe tu DIP para confirmar</label><input id="p1-jur-dip" autocomplete="off" maxlength="12" placeholder="12345678Z"></div>
    ${e.aprobado?`<button class="btn bad" type="button" data-p1-jur="retirar">Retirar visto bueno</button>`:`<label class="check"><input type="checkbox" id="p1-jur-chk"> He revisado el artículo 29 del convenio y autorizo que Nexe registre en PlacetaOne los complementos de las tareas aprobadas.</label><button class="btn ok" type="button" data-p1-jur="aprobar">Dar visto bueno</button>`}`:'';
  slot.innerHTML=`<article class="card"><h3>Visto bueno jurídico · complementos en PlacetaOne</h3>
    <p class="meta">Mientras no haya visto bueno, aprobar una tarea no registra su complemento en PlacetaOne. ${e.configurado?`Responsable: ${esc(e.responsable)}.`:'Falta configurar PLACETAONE_DIP en el servidor.'}</p>
    <p>${estado}</p>${decidir}</article>`;
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-p1-jur]');if(!b)return;
  const aprobar=b.dataset.p1Jur==='aprobar';
  if(aprobar&&!$('#p1-jur-chk')?.checked)return toast('Marca la casilla de revisión del artículo 29');
  const confirmDip=($('#p1-jur-dip')?.value||'').trim();
  if(!confirmDip)return toast('Escribe tu DIP para confirmar');
  if(!aprobar&&!confirm('¿Retirar el visto bueno? Nexe dejará de registrar complementos en PlacetaOne.'))return;
  b.disabled=true;
  try{
    const r=await fetch('/api/placetaone',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({action:'visto-bueno',aprobar,confirmDip})});
    const body=await r.json().catch(()=>({}));
    if(!r.ok)return toast(p1Msg(body));
    toast(aprobar?'Visto bueno jurídico registrado':'Visto bueno retirado');
    await loadJuridico();
  }finally{b.disabled=false}
});
const callbackParams=new URLSearchParams(location.search);
if(callbackParams.get('placetaid_sync')==='warning'){
  callbackParams.delete('placetaid_sync');
  const query=callbackParams.toString();
  history.replaceState(null,'',location.pathname+(query?`?${query}`:'')+location.hash);
  setTimeout(()=>toast('Has iniciado sesión. No se pudieron sincronizar algunos datos del perfil.'),0);
}
const w=async(fn,ok)=>{try{await fn();if(ok)toast(ok)}catch(e){toast('No se pudo guardar: '+(e.message||e.code||'error'))}};
const conv=id=>S.conv.find(c=>c.id===id);
const norm=s=>String(s??'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const fdate=s=>String(s||'').slice(0,10);
const open_=c=>c.estado==='abierta'&&(!c.cierre||c.cierre>=new Date().toISOString().slice(0,10));

document.addEventListener('click',e=>{
  const v=e.target.closest('[data-v]');if(v&&!run){view=v.dataset.v;convSel=null;render();return}
  const accountButton=e.target.closest('[data-payroll-accounts]');
  if(accountButton){void loadPayrollAccounts(accountButton);return}
  const pdfButton=e.target.closest('[data-payroll-pdf]');
  if(pdfButton){void downloadPayrollPdf(Number(pdfButton.dataset.payrollPdf));return}
  const payrollPeriod=e.target.closest('[data-payroll-period]');
  if(payrollPeriod){const v=payrollPeriod.dataset.payrollPeriod;const input=$('#payroll-period');if(input)input.value=v;void loadPayroll(v,true);void loadConceptos(v);return}
  const a=e.target.closest('[data-act]');if(!a||!db)return;const act=a.dataset.act,id=a.dataset.id;
  if(act==='payroll-refresh'){void loadPayroll($('#payroll-period')?.value||'',true);return}
  if(act==='payroll-config-save'){void savePayrollConfig(a);return}
  if(act==='payroll-issue'){void issuePayroll(a);return}
  if(act==='insc'){if(!$('#chk-'+id)?.checked)return toast('Marca la declaración de requisitos');
    w(()=>db.doc(`aspirantes/${uid}/inscripciones/${id}`).set({convId:id,at:new Date().toISOString()}),'Inscripción registrada')}
  else if(act==='pruebas'){convSel=id;view='conv';render()}
  else if(act==='back'){convSel=null;render()}
  else if(act==='ready'){startRun(id,a.dataset.amb)}
  else if(act==='submit')submitRun();
  else if(act==='seed')seed();
  else if(isAdmin)adminAct(act,id,a);
});
document.addEventListener('submit',e=>{
  if(e.target?.id==='payrollConfigForm'){
    e.preventDefault();
    const button=e.target.querySelector('button[type="submit"]');
    if(button)void savePayrollConfig(button);
    return;
  }
  if(e.target?.matches('[data-payroll-account-form]')){
    e.preventDefault();
    void savePayrollAccount(e.target);
  }
});

function intentosDe(cid,aid){return S.int.filter(i=>i.convId===cid&&i.amb===aid)}
const pruebaVigente=i=>i&&i.estado==='enviado'&&new Date(i.at).getTime()+183*24*60*60*1000>Date.now();
function estadoAmb(cid,aid){
  const it=intentosDe(cid,aid),i=it.find(x=>x.estado==='enviado');
  if(i&&pruebaVigente(i)){const n=S.notas.find(x=>x.id===i.id);return n?{k:'nota',i,n}:{k:'pend',i}}
  const inv=it.filter(x=>x.estado==='invalidado').sort((x,y)=>String(y.at).localeCompare(x.at));
  return inv.length?{k:'inv',i:inv[0],n:inv.length}:{k:'libre'};
}
const RES={plaza:['¡Plaza adjudicada!','c-ok'],reserva:['Lista de reserva','c-wait'],excluida:['Excluido/a del proceso','c-bad']};
const gestor=cid=>S.res.find(x=>x.id===cid)?.estado==='plaza'?`<div class="card" style="background:rgba(47,125,91,.1);border-color:var(--ok)"><b>Tienes plaza.</b> Ya puedes acceder al gestor de tareas del Grupo de La Placeta.<div style="margin-top:8px"><button class="btn ok" data-v="tareas">Abrir gestor de tareas</button></div></div>`:'';
let payrollRendered=false;
const payrollCache={period:'',data:null,error:null,request:null};
const payrollMonth=()=>new Date().toISOString().slice(0,7);
const pz=value=>`${new Intl.NumberFormat('es-ES',{maximumFractionDigits:2}).format(Number(value)||0)} Pz`;
const payrollAccountKey=contract=>`payroll-account-${String(contract.employeeDip||'').replace(/[^a-zA-Z0-9_-]/g,'')}-${String(contract.id||'').replace(/[^a-zA-Z0-9_-]/g,'')}`;
const canSetPayrollIban=contract=>isAdmin||(contract.employeeDip===uid&&S.res.some(result=>result.estado==='plaza'));
const payrollErrors={
  bank_error:'El Banco ha devuelto un error al consultar las nóminas.',
  bank_invalid_response:'El Banco ha respondido con un formato que Nexe no entiende.',
  request_failed:'Nexe no ha podido completar la consulta de nóminas (el servidor no respondió con datos).',
  bank_not_configured:'Falta configurar la clave CRM del Banco en Vercel.',
  bank_url_invalid:'La URL del servicio de nóminas en Vercel no es válida.',
  bank_unreachable:'Nexe no puede conectar con la API del Banco. Revisa los logs de la función en Vercel.',
  bank_timeout:'El Banco tardó demasiado en responder. Revisa los logs de la API de nóminas del Banco.',
  invalid_crm_key:'El Banco rechazó la clave CRM configurada en Nexe.',
  session_unavailable:'No se pudo comprobar tu sesión en Supabase.',
  supabase_not_configured:'Falta configurar Supabase en las variables de entorno de Nexe.',
  missing_session:'Tu sesión ha caducado. Vuelve a entrar con PlacetaID.',
  invalid_session:'Tu sesión no es válida. Vuelve a entrar con PlacetaID.',
  forbidden:'Tu cuenta no tiene permiso para esta operación.',
  database_error:'El Banco no pudo consultar sus datos. Revisa la conexión con la base de datos.',
  account_not_owned:'El IBAN elegido no pertenece a la persona indicada.',
  no_contract:'No hay un contrato de nómina para esta persona.',
  invalid_period:'El periodo de nómina no es válido.',
  account_required:'Selecciona una cuenta destino.',
  unsupported_action:'La operación solicitada no está disponible.'
};
function payrollFail(response,result){return Object.assign(new Error(result?.error||'request_failed'),{status:result?.status||response?.status,mensaje:result?.mensaje})}
function payrollError(error){
  const known=payrollErrors[error?.message];
  const base=known||'El Banco no ha podido devolver las nóminas.';
  const detail=error?.mensaje?` ${error.mensaje}`:'';
  return base+(detail&&!base.includes(error.mensaje)?` Respuesta del Banco:${detail}`:'');
}
function payrollErrorCode(error){
  const parts=[];
  if(error?.message&&error.message!=='request_failed')parts.push(`código ${error.message}`);
  if(error?.status)parts.push(`HTTP ${error.status}`);
  return parts.join(' · ');
}
const PAY_ST={open:['Abierta','c-wait'],closed:['Cerrada','c-blue'],paid:['Pagada','c-ok'],active:['Activo','c-ok'],inactive:['Inactivo','c-mut'],draft:['Borrador','c-mut'],pending:['Pendiente','c-wait'],failed:['Fallida','c-bad'],cancelled:['Anulada','c-mut'],terminated:['Finalizado','c-mut']};
const payChip=value=>{const key=String(value||'').toLowerCase();const [txt,cls]=PAY_ST[key]||[value||'—','c-mut'];return `<span class="chip ${cls}">${esc(txt)}</span>`};
const payrollMonthLabel=period=>{const m=/^(\d{4})-(\d{2})$/.exec(String(period||''));if(!m)return String(period||'—');const t=new Date(Date.UTC(+m[1],+m[2]-1,1)).toLocaleDateString('es-ES',{month:'long',year:'numeric',timeZone:'UTC'});return t.charAt(0).toUpperCase()+t.slice(1)};
function payrollConfigForm(config={}){
  const ial=config.ial||{};
  return `<div class="config-form"><p class="meta">Estos parámetros se guardan en el Banco y afectan a los siguientes cálculos. Los cambios de pagos automáticos pueden iniciar transferencias al vencer el plazo.</p><form id="payrollConfigForm"><div class="payroll-config">
    <div class="f"><label for="payroll-cutoff">Día de cierre personalizado (1–28)</label><input id="payroll-cutoff" name="cutoffDay" type="number" min="1" max="28" required value="${esc(config.cutoffDay??25)}"></div>
    <div class="f"><label for="payroll-retention">Retención del trabajador (%)</label><input id="payroll-retention" name="retencionPct" type="number" min="0" max="35" step="0.01" required value="${esc(config.retencionPct??12)}"></div>
    <div class="f"><label for="payroll-smi">SMI mensual (Pz)</label><input id="payroll-smi" name="smiMensualPz" type="number" min="0" step="0.01" required value="${esc(config.smiMensualPz??150)}"></div>
    <label class="check"><input name="activo" type="checkbox"${config.activo!==false?' checked':''}> Nóminas activas</label>
    <label class="check"><input name="autoPago" type="checkbox"${config.autoPago!==false?' checked':''}> Pago automático al cierre</label>
    <label class="check"><input name="cierreFinDeMes" type="checkbox"${config.cierreFinDeMes!==false?' checked':''}> Cerrar al último día de cada mes</label>
  </div><h3>Desglose IAL (%)</h3><div class="payroll-config">
    <div class="f"><label>IAL empleador</label><input name="ial.empleadorPct" type="number" min="0" max="100" step="0.01" value="${esc(ial.empleadorPct??12)}"></div>
    <div class="f"><label>IAL trabajador</label><input name="ial.trabajadorPct" type="number" min="0" max="100" step="0.01" value="${esc(ial.trabajadorPct??12)}"></div>
    <div class="f"><label>Empleador · valorización</label><input name="ial.empleadorValorizacionPct" type="number" min="0" max="100" step="0.01" value="${esc(ial.empleadorValorizacionPct??6)}"></div>
    <div class="f"><label>Empleador · Banco</label><input name="ial.empleadorBancoPct" type="number" min="0" max="100" step="0.01" value="${esc(ial.empleadorBancoPct??6)}"></div>
    <div class="f"><label>Trabajador · antigüedad</label><input name="ial.trabajadorAntiguedadPct" type="number" min="0" max="100" step="0.01" value="${esc(ial.trabajadorAntiguedadPct??6)}"></div>
    <div class="f"><label>Trabajador · Banco</label><input name="ial.trabajadorBancoPct" type="number" min="0" max="100" step="0.01" value="${esc(ial.trabajadorBancoPct??6)}"></div>
  </div><div class="payroll-actions" style="margin-top:12px"><button class="btn ok" type="submit">Guardar configuración</button></div></form></div>`;
}
function payrollSummaries(data){
  return (data.resumenes||[]).map(item=>{const period=item.periodoDoc||item;return {item,contract:item.contrato||{},period,ial:period.ial||item.ial||{}}});
}
const pick=(period,item,key)=>period[key]??item[key];
function payrollDetails(data){
  const rows=payrollSummaries(data);
  if(!rows.length)return '<div class="empty"><b>Sin nóminas en este periodo</b>No hay contratos ni nóminas calculadas para el mes elegido.</div>';
  return rows.map(({item,contract,period,ial},index)=>{
    const lines=period.lineas||item.lineas||[];
    const employer=ial.empleador||{},employee=ial.trabajador||{};
    return `<details class="payslip"${rows.length===1?' open':''}><summary>
        <span class="payslip-who"><strong>${esc(contract.employeeName||contract.employeeDip||'Trabajador/a')}</strong><span class="meta">${esc(contract.roleTitle||'Contrato')} · jornada ${esc(contract.workloadPct??100)}%</span></span>
        ${payChip(period.estado||period.status||'Open')}
        <span class="payslip-net"><span class="meta">Neto</span><b>${pz(pick(period,item,'netoPz'))}</b></span>
      </summary>
      <div class="payslip-body">
        <div class="tw"><table class="payslip-lines"><thead><tr><th>Concepto</th><th>Tipo</th><th>Estado</th><th class="num">Importe</th></tr></thead><tbody>${lines.map(line=>`<tr><td>${esc(line.concepto||'—')}</td><td><span class="chip ${line.tipo==='actividad'?'c-wait':'c-mut'}">${esc(line.tipo==='actividad'?'Actividad':line.tipo==='fijo'?'Fijo':line.tipo==='base'?'Base':line.tipo||'—')}</span>${line.periodicidad?` <span class="meta">${esc(line.periodicidad)}</span>`:''}</td><td>${line.aplicado?'<span class="c-ok">Aplicado</span>':esc(line.estado||'No aplicado')}</td><td class="num">${pz(line.importePz)}</td></tr>`).join('')||'<tr><td colspan="4" class="meta">Sin desglose disponible para este periodo.</td></tr>'}</tbody></table></div>
        <dl class="payslip-sum">
          <div><dt>Salario base</dt><dd>${pz(pick(period,item,'basePz'))}</dd></div>
          <div><dt>Complementos fijos</dt><dd>${pz(pick(period,item,'complementosFijosPz'))}</dd></div>
          <div><dt>Complementos de actividad</dt><dd>${pz(pick(period,item,'complementosActividadPz'))}</dd></div>
          <div class="strong"><dt>Bruto</dt><dd>${pz(pick(period,item,'brutoPz'))}</dd></div>
          <div><dt>Retención (${esc(pick(period,item,'retencionPct')??'—')}%)</dt><dd>− ${pz(pick(period,item,'retencionesPz'))}</dd></div>
          <div class="total"><dt>Neto a percibir</dt><dd>${pz(pick(period,item,'netoPz'))}</dd></div>
        </dl>
        <p class="meta">IAL empleador ${pz(employer.totalPz)} (valorización ${pz(employer.valorizacionPz)} · Banco ${pz(employer.bancoPz)}) · IAL trabajador ${pz(employee.totalPz)} (antigüedad ${pz(employee.antiguedadPz)} · Banco ${pz(employee.bancoPz)})</p>
        <p class="meta">DIP ${esc(contract.employeeDip||'—')} · Cuenta de empresa ${esc(contract.companyAccountId||'—')}</p>
        <div class="payroll-actions"><button class="btn sm sec" type="button" data-payroll-pdf="${index}">Descargar PDF</button>${canSetPayrollIban(contract)?`<div id="${payrollAccountKey(contract)}"><button class="btn sm sec" type="button" data-payroll-accounts="${esc(contract.employeeDip||'')}" data-contract-id="${esc(contract.id||'')}" data-current-account="${esc(contract.employeeAccountId||'')}">Configurar IBAN destino</button></div>`:''}</div>
      </div>
    </details>`;
  }).join('');
}
function payrollTotals(data){
  const sum=key=>payrollSummaries(data).reduce((acc,{item,period})=>acc+(Number(pick(period,item,key))||0),0);
  return {bruto:sum('brutoPz'),neto:sum('netoPz'),retenciones:sum('retencionesPz'),actividad:sum('complementosActividadPz')};
}
function renderPayrollData(){
  const state=$('#payrollState');
  if(!state)return;
  if(payrollCache.error){
    const code=payrollErrorCode(payrollCache.error);
    const bankSays=payrollCache.error?.mensaje;
    state.innerHTML=`<div class="notice bad" role="alert"><div><b>El Banco no ha devuelto las nóminas de ${esc(payrollMonthLabel(payrollCache.period))}</b>${bankSays?`<p>El Banco dice: «${esc(bankSays)}»</p>${/bad auth|authentication failed|MongoServerError|ECONNREFUSED|querySrv/i.test(bankSays)?'<p class="meta">Qué significa: el Banco sí acepta la clave de Nexe (si no, diría invalid_crm_key), pero el propio servidor del Banco no consigue autenticarse contra un servicio que usa por detrás: su base de datos u otro servicio con usuario y contraseña. Hay que revisar las credenciales del proyecto del Banco en Vercel y sus registros (Logs) en el momento de la consulta.</p>':''}`:`<p>${esc(payrollError(payrollCache.error))}</p>`}${code?`<p class="meta">Detalle técnico: ${esc(code)}</p>`:''}</div><button class="btn sec" type="button" data-act="payroll-refresh">Reintentar</button></div>`;
    return;
  }
  const data=payrollCache.data;
  if(!data){state.innerHTML='<div class="skeleton" aria-busy="true"><span></span><span></span><span></span></div>';return}
  const periods=data.periodos||[];
  const contracts=data.contratos||[];
  const totals=payrollTotals(data);
  const selected=payrollCache.period||data.periodo||'';
  state.innerHTML=`<div class="stats">
      <div class="stat"><span>Bruto</span><b>${pz(totals.bruto)}</b></div>
      <div class="stat"><span>Complementos de actividad</span><b>${pz(totals.actividad)}</b></div>
      <div class="stat"><span>Retenciones</span><b>${pz(totals.retenciones)}</b></div>
      <div class="stat accent"><span>Neto</span><b>${pz(totals.neto)}</b></div>
    </div>
    <section class="block"><div class="block-head"><h3>${isAdmin?'Nóminas del periodo':'Tu nómina'}</h3><span class="meta">${esc(payrollMonthLabel(selected))}</span></div>${payrollDetails(data)}</section>
    <section class="block"><div class="block-head"><h3>Historial</h3><span class="meta">${periods.length} periodo${periods.length===1?'':'s'}</span></div>${periods.length?`<div class="tw"><table><thead><tr><th>Periodo</th><th>Trabajador/a</th><th>Estado</th><th class="num">Bruto</th><th class="num">Neto</th><th></th></tr></thead><tbody>${periods.map(period=>`<tr${period.periodo===selected?' class="current"':''}><td class="payroll-period">${esc(payrollMonthLabel(period.periodo))}</td><td>${esc(period.employeeName||period.employeeDip||period.contractId||'—')}</td><td>${payChip(period.status)}</td><td class="num">${pz(period.brutoPz)}</td><td class="num"><b>${pz(period.netoPz)}</b></td><td><button class="btn sm ghost" type="button" data-payroll-period="${esc(period.periodo||'')}">Ver</button></td></tr>`).join('')}</tbody></table></div>`:'<p class="meta">Aún no hay periodos de nómina generados.</p>'}</section>
    ${isAdmin?`<section class="block"><div class="block-head"><h3>Contratos</h3><span class="meta">${contracts.length}</span></div>${contracts.length?`<div class="tw"><table><thead><tr><th>Trabajador/a</th><th>Empresa</th><th>Estado</th><th class="num">Salario base</th><th class="num">Jornada</th><th>Complementos fijos</th></tr></thead><tbody>${contracts.map(c=>`<tr><td>${esc(c.employeeName||c.employeeDip||'—')}<br><span class="meta">${esc(c.employeeDip||'')}</span></td><td>${esc(c.companyAccountId||'—')}</td><td>${payChip(c.status)}</td><td class="num">${pz(c.grossSalaryPz)}</td><td class="num">${esc(c.workloadPct??100)}%</td><td>${(c.complementos||[]).map(x=>`${esc(x.concepto||'Complemento')}: ${pz(x.importePz)}${x.activo===false?' <span class="meta">(inactivo)</span>':''}`).join('<br>')||'—'}</td></tr>`).join('')}</tbody></table></div>`:'<p class="meta">No hay contratos configurados.</p>'}</section>`:''}
    ${isAdmin?`<details class="block collapsible"><summary><h3>Configuración global</h3><span class="meta">Retención, SMI, cierre e IAL</span></summary>${payrollConfigForm(data.config)}</details>`:''}
    ${isPres?`<section class="block danger-zone"><div class="block-head"><h3>Emisión de nóminas</h3></div><p class="meta">Cierra ${esc(payrollMonthLabel(selected))} y ordena el pago inmediato desde las cuentas de empresa. Comprueba antes los contratos y los IBAN de destino: esta acción mueve dinero.</p><button class="btn bad" type="button" data-act="payroll-issue">Cerrar y emitir con pago · ${esc(payrollMonthLabel(selected))}</button></section>`:''}`;
}
async function loadPayrollAccounts(button){
  const dip=button.dataset.payrollAccounts;
  const contractId=button.dataset.contractId;
  const currentAccount=button.dataset.currentAccount;
  const container=document.getElementById(payrollAccountKey({employeeDip:dip,id:contractId}));
  if(!container||!dip)return;
  button.disabled=true;
  try{
    const query=new URLSearchParams({action:'cuentas',employeeDip:dip});
    const response=await fetch(`/api/banco-nominas?${query}`,{credentials:'same-origin',cache:'no-store'});
    const result=await response.json().catch(()=>({error:'request_failed'}));
    if(!response.ok)throw payrollFail(response,result);
    const accounts=result.accounts||[];
    container.innerHTML=accounts.length?`<form data-payroll-account-form data-employee-dip="${esc(dip)}"><label class="meta">IBAN de destino<select name="employeeAccountId" required><option value="">Selecciona una cuenta propia</option>${accounts.map(account=>`<option value="${esc(account.id)}"${account.id===currentAccount?' selected':''}>${esc(account.iban)} · ${esc(account.label)}${account.primary?' · principal':''}</option>`).join('')}</select></label><div class="payroll-actions"><button class="btn sm ok" type="submit">Guardar IBAN</button><span class="meta">Solo cuentas verificadas como titular de este DIP.</span></div></form>`:'<p class="meta">El Banco no encuentra cuentas propias con IBAN para este DIP.</p>';
  }catch(error){container.innerHTML=`<p class="warn">${esc(payrollError(error))}</p>`}
  finally{button.disabled=false}
}
async function savePayrollAccount(form){
  const employeeDip=form.dataset.employeeDip;
  const employeeAccountId=new FormData(form).get('employeeAccountId');
  if(!employeeAccountId)return toast('Selecciona un IBAN de destino');
  const button=form.querySelector('button[type="submit"]');
  if(button)button.disabled=true;
  try{
    const response=await fetch('/api/banco-nominas',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({action:'cuenta-trabajador',employeeDip,employeeAccountId})});
    const result=await response.json().catch(()=>({error:'request_failed'}));
    if(!response.ok)throw payrollFail(response,result);
    toast(`IBAN guardado · ${result.contratosActualizados} contrato(s), ${result.periodosActualizados} nómina(s) pendiente(s) actualizados`);
    await loadPayroll(payrollCache.period,true);
  }catch(error){toast(payrollError(error))}
  finally{if(button)button.disabled=false}
}
async function downloadPayrollPdf(index){
  const summary=payrollCache.data?.resumenes?.[index];
  if(!summary)return toast('No hay desglose de nómina para descargar');
  if(typeof window.generatePayrollPdf!=='function')return toast('El generador PDF no está disponible. Recarga Nexe.');
  try{await window.generatePayrollPdf({contract:summary.contrato||{},summary,period:summary.periodo||payrollCache.period});toast('PDF de nómina descargado')}
  catch(error){console.error('No se pudo generar el PDF de nómina:',error);toast('No se pudo generar el PDF. Comprueba la conexión e inténtalo de nuevo.')}
}
async function issuePayroll(button){
  if(!isPres)return toast('Solo Presidencia puede emitir nóminas');
  const periodo=payrollCache.period||payrollCache.data?.periodo;
  if(!periodo)return toast('Selecciona un periodo de nómina');
  if(!confirm(`Se cerrará ${periodo} y el Banco ordenará el pago inmediato de las nóminas de todos los contratos activos. Asegúrate de que los IBAN destino estén configurados. ¿Continuar?`))return;
  button.disabled=true;
  try{
    const response=await fetch('/api/banco-nominas',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({action:'cerrar',periodo,pagar:true})});
    const result=await response.json().catch(()=>({error:response.status===504?'bank_timeout':'request_failed'}));
    if(!response.ok)throw payrollFail(response,result);
    const outcomes=result.resultados||[];
    const paid=outcomes.filter(item=>item.pagado).length;
    const failed=outcomes.length-paid;
    if(!outcomes.length)toast('No hay contratos activos que emitir en este periodo');
    else if(failed)toast(`Cierre completado: ${paid}/${outcomes.length} pagos; ${failed} requieren revisión`);
    else toast(`Periodo ${periodo} cerrado · ${paid} nómina(s) pagada(s)`);
    await loadPayroll(periodo,true);
  }catch(error){toast(payrollError(error))}
  finally{button.disabled=false}
}
async function loadPayroll(period='',force=false){
  const selected=period||payrollMonth();
  if(payrollCache.request&&payrollCache.period===selected)return payrollCache.request;
  if(!force&&payrollCache.data&&payrollCache.period===selected){renderPayrollData();return}
  payrollCache.period=selected;payrollCache.data=null;payrollCache.error=null;renderPayrollData();
  const query=new URLSearchParams({action:'estado',periodo:selected});
  let request;
  request=(async()=>{
    try{
      const response=await fetch(`/api/banco-nominas?${query}`,{credentials:'same-origin',cache:'no-store'});
      const result=await response.json().catch(()=>({error:response.status===504?'bank_timeout':'request_failed'}));
      if(!response.ok)throw payrollFail(response,result);
      if(payrollCache.request===request){payrollCache.data=result;payrollCache.error=null}
    }catch(error){if(payrollCache.request===request)payrollCache.error=error}
    finally{if(payrollCache.request===request){payrollCache.request=null;renderPayrollData()}}
  })();
  payrollCache.request=request;
  return request;
}
async function savePayrollConfig(button){
  const form=$('#payrollConfigForm');
  if(!form||!form.reportValidity())return;
  const values=new FormData(form),number=name=>Number(values.get(name));
  const config={
    cutoffDay:number('cutoffDay'),
    cierreFinDeMes:values.has('cierreFinDeMes'),
    retencionPct:number('retencionPct'),
    smiMensualPz:number('smiMensualPz'),
    activo:values.has('activo'),
    autoPago:values.has('autoPago'),
    ial:{
      empleadorPct:number('ial.empleadorPct'),
      trabajadorPct:number('ial.trabajadorPct'),
      empleadorValorizacionPct:number('ial.empleadorValorizacionPct'),
      empleadorBancoPct:number('ial.empleadorBancoPct'),
      trabajadorAntiguedadPct:number('ial.trabajadorAntiguedadPct'),
      trabajadorBancoPct:number('ial.trabajadorBancoPct')
    }
  };
  button.disabled=true;
  try{
    const response=await fetch('/api/banco-nominas',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({action:'config',guardar:true,...config})});
    const result=await response.json().catch(()=>({error:response.status===504?'bank_timeout':'request_failed'}));
    if(!response.ok)throw payrollFail(response,result);
    payrollCache.data=null;payrollCache.error=null;
    await loadPayroll(payrollCache.period||payrollMonth(),true);
    toast('Configuración de nóminas guardada en el Banco');
  }catch(error){toast(payrollError(error))}
  finally{button.disabled=false}
}
function rNominas(){
  const m=$('#m');
  const period=payrollCache.period||payrollMonth();
  m.innerHTML=`<div class="page-head"><div><h2>Nóminas y complementos</h2><p class="meta">${isAdmin?'Nóminas del Banco y conceptos de PlacetaOne del periodo. Consultar no emite ni paga nada.':'Tu nómina, su desglose y tus complementos de actividad. Consultar no emite ni paga nada.'}</p></div>
    <form class="period-picker" id="periodForm"><label for="payroll-period">Periodo</label><div><input id="payroll-period" type="month" required value="${esc(period)}"><button class="btn" type="submit">Consultar</button></div></form></div>
    <div id="payrollState"></div><section class="block" id="p1Conceptos"></section>`;
  renderPayrollData();
  renderConceptos();
  if(!p1Cache.data&&!p1Cache.loading&&!p1Cache.error)void loadConceptos(payrollMonth());
  if(!payrollCache.data&&!payrollCache.request&&!payrollCache.error)void loadPayroll(payrollMonth());
}
const resChip=cid=>{const r=S.res.find(x=>x.id===cid);return r&&RES[r.estado]?`<span class="chip ${RES[r.estado][1]}">${RES[r.estado][0]}</span>`:''};
function render(){const st=snapshotUi();try{return renderView()}finally{restoreUi(st)}}
function renderView(){
  if(!db)return;
  if(view!=='nominas')payrollRendered=false;
  const showT=isAdmin||S.res.some(r=>r.estado==='plaza');
  if(!isAdmin&&showT&&(view==='conv'||view==='exp'))view='tareas';
  if(!showT&&(view==='tareas'||view==='nominas'))view='conv';
  renderNav(showT);
  const m=$('#m');
  if(run)return;
  m.classList.toggle('wide',view==='tareas');
  if(view==='tareas'){
    if(!GNODE){GNODE=document.createElement('div');GNODE.id='gestor';GNODE.appendChild($('#gtpl').content.cloneNode(true));m.innerHTML='';m.appendChild(GNODE);initGestor(db,user)}
    else if(!m.contains(GNODE)){m.innerHTML='';m.appendChild(GNODE);window.__gestorRender&&window.__gestorRender()}
    return}
  if(view==='nominas'){if(payrollRendered)return;payrollRendered=true;return rNominas()}
  if(view==='gest'){if(m.contains(document.activeElement)&&/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))return;return m.innerHTML=rGest()}
  if(view==='sel')return selRender();
  if(view==='pres')return presRender();
  if(view==='archivo'){
    if(!document.getElementById('archivo-view'))m.innerHTML='<div id="archivo-view"></div>';
    if(!arcLoadedAt||Date.now()-arcLoadedAt>60000)void loadArchivo();
    return;
  }
  if(view==='auditoria'){
    if(!document.getElementById('auditoria-view'))m.innerHTML='<div id="auditoria-view"></div>';
    void loadAuditoria();
    return;
  }
  if(view==='calendario'){
    if(!document.getElementById('calendario-view'))m.innerHTML='<div id="calendario-view"></div>';
    void loadCalendario();
    return;
  }
  if(view==='convenio'){
    if(!document.getElementById('convenio-general'))m.innerHTML='<div id="convenio-general"></div>';
    loadConvenioGeneral();
    return;
  }
  if(view==='exp')return m.innerHTML=rExp();
  if(convSel&&conv(convSel))return m.innerHTML=rPruebas(conv(convSel));
  const cs=[...S.conv].sort((a,b)=>open_(b)-open_(a)||String(b.creada).localeCompare(a.creada));
  const abiertas=cs.filter(open_).length,inscritas=cs.filter(c=>S.insc.some(i=>i.id===c.id)).length;
  const filtros=[['abiertas','Abiertas',abiertas],['mias','Mis inscripciones',inscritas],['todas','Todas',cs.length]];
  if(!filtros.some(f=>f[0]===convFiltro))convFiltro='abiertas';
  if(convFiltro==='abiertas'&&!abiertas&&cs.length)convFiltro=inscritas?'mias':'todas';
  const q=convQuery.toLocaleLowerCase('es');
  const lista=cs.filter(c=>convFiltro==='todas'||(convFiltro==='abiertas'?open_(c):S.insc.some(i=>i.id===c.id)))
    .filter(c=>!q||[c.titulo,c.area,c.proyecto,...(c.requisitos||[])].join(' ').toLocaleLowerCase('es').includes(q));
  let h=`<div class="page-head"><div><h2>Convocatorias</h2><p class="meta">${cs.length?`${abiertas} abierta${abiertas===1?'':'s'} · ${inscritas} con tu inscripción. Inscríbete y haz las pruebas desde aquí.`:'Procesos de selección del Grupo de La Placeta.'}</p></div></div>`;
  if(cs.length)h+=`<div class="conv-toolbar"><div class="task-filters">${filtros.map(([k,l,n])=>`<button type="button" class="task-filter ${convFiltro===k?'on':''}" data-conv-filtro="${k}" aria-pressed="${convFiltro===k}">${l}<span>${n}</span></button>`).join('')}</div><label class="task-search"><span class="task-search-icon" aria-hidden="true">⌕</span><input id="convSearch" type="search" placeholder="Buscar convocatoria" aria-label="Buscar convocatoria" value="${esc(convQuery)}"></label></div>`;
  if(isAdmin&&!cs.length)h+=`<div class="card"><b>Administración</b><div class="meta" style="margin:4px 0 8px">Sin convocatorias aún, puedes cargar una de ejemplo para probar el flujo completo.</div><button class="btn sec" data-act="seed">Cargar convocatoria de ejemplo</button></div>`;
  h+=lista.length?`<div class="conv-grid">${lista.map(convCard).join('')}</div>`:`<div class="empty">${cs.length?'<b>Nada por aquí</b>No hay convocatorias con este filtro.':'<b>No hay convocatorias publicadas</b>Cuando se abra un proceso aparecerá aquí.'}</div>`;
  m.innerHTML=h;
}
let convFiltro='abiertas',convQuery='';
const diasHasta=iso=>{if(!iso)return null;const t=Date.parse(iso+'T23:59:59');return Math.ceil((t-Date.now())/86400000)};
const fechaCorta=iso=>{try{return new Date(iso+'T12:00:00Z').toLocaleDateString('es-ES',{day:'numeric',month:'long',year:'numeric'})}catch{return iso}};
function progresoPruebas(c){
  const ambs=c.ambitos||[];
  const hechas=ambs.filter(a=>['nota','pend'].includes(estadoAmb(c.id,a.id).k)).length;
  return {hechas,total:ambs.length};
}
function convCard(c){
  const ins=S.insc.some(i=>i.id===c.id),ab=open_(c),dias=diasHasta(c.cierre);
  const cierre=!c.cierre?'Sin fecha de cierre':ab&&dias!==null&&dias<=14?`Cierra ${dias<=0?'hoy':dias===1?'mañana':`en ${dias} días`}`:`${ab?'Cierra':'Cerró'} el ${fechaCorta(c.cierre)}`;
  const urg=ab&&dias!==null&&dias<=7;
  const pr=progresoPruebas(c);
  const rol=c.rolConcedido?ROL_TXT[c.rolConcedido]||c.rolConcedido:'';
  const pruebas=(c.ambitos||[]).map(a=>{
    const e=ins?estadoAmb(c.id,a.id):{k:'libre'};
    const st=!ins?'':e.k==='nota'?`<span class="chip c-ok">Nota ${e.n.nota}/${e.n.max}</span>`:e.k==='pend'?'<span class="chip c-wait">Enviada</span>':e.k==='inv'?'<span class="chip c-bad">Invalidada</span>':'<span class="chip c-mut">Pendiente</span>';
    return `<li><span>${esc(a.nombre)}</span>${st}</li>`}).join('')||'<li class="meta">Sin pruebas definidas</li>';
  let cta='';
  if(ins)cta=`<div class="conv-progress"><div class="bar"><span style="width:${pr.total?Math.round(pr.hechas/pr.total*100):0}%"></span></div><span class="meta">${pr.hechas} de ${pr.total} pruebas hechas</span></div><button class="btn${pr.hechas<pr.total&&ab?' ok':' sec'}" data-act="pruebas" data-id="${c.id}">${pr.hechas<pr.total&&ab?'Continuar con las pruebas':'Ver mis pruebas'}</button>`;
  else if(ab)cta=`<label class="check conv-check"><input type="checkbox" id="chk-${c.id}"><span>Declaro que cumplo los requisitos de esta convocatoria.</span></label><button class="btn ok" data-act="insc" data-id="${c.id}">Inscribirme</button>`;
  else cta='<p class="meta">El plazo de inscripción está cerrado.</p>';
  return `<article class="conv-card${ab?'':' closed'}">
    <div class="conv-head"><div><h3>${esc(c.titulo)}</h3><p class="meta">${[c.area,c.proyecto].filter(Boolean).map(esc).join(' · ')||'Grupo de La Placeta'}</p></div>
      <div class="chips">${ins?'<span class="chip c-blue">Inscrito/a</span>':''}${resChip(c.id)}<span class="chip ${ab?'c-ok':'c-mut'}">${ab?'Abierta':'Cerrada'}</span></div></div>
    <dl class="conv-facts">
      <div><dt>Plazas</dt><dd><span class="plazas">${c.plazas}</span>${c.adjudicadas&&c.adjudicadas<c.plazas?` <span class="meta">${c.plazas-c.adjudicadas} sin cubrir</span>`:''}</dd></div>
      <div><dt>Plazo</dt><dd class="${urg?'c-bad':''}">${esc(cierre)}</dd></div>
      ${rol?`<div><dt>Rol que concede</dt><dd>${esc(rol)}</dd></div>`:''}
    </dl>
    ${gestor(c.id)}
    <div class="conv-cols">
      <div><h4>Requisitos</h4><ul class="checklist">${(c.requisitos||[]).map(r=>`<li>${esc(r)}</li>`).join('')||'<li>Sin requisitos específicos</li>'}</ul></div>
      <div><h4>Pruebas</h4><ul class="tests">${pruebas}</ul></div>
    </div>
    <div class="conv-cta">${cta}</div>
  </article>`;
}
document.addEventListener('click',e=>{const f=e.target.closest('[data-conv-filtro]');if(f){convFiltro=f.dataset.convFiltro;render()}});
document.addEventListener('input',e=>{if(e.target.id==='convSearch'){convQuery=e.target.value;const pos=e.target.selectionStart;render();const i=$('#convSearch');if(i){i.focus();try{i.setSelectionRange(pos,pos)}catch{}}}});

function rPruebas(c){
  const ab=open_(c),pr=progresoPruebas(c);
  const rows=(c.ambitos||[]).map((a,ix)=>{const e=estadoAmb(c.id,a.id);let st,btn='',cls='';
    if(e.k==='libre'){st='<span class="chip c-mut">Sin realizar</span>';btn=ab?`<button class="btn ok" data-act="ready" data-id="${c.id}" data-amb="${a.id}">Empezar prueba</button>`:'';cls='todo'}
    else if(e.k==='inv'){st=`<span class="chip c-bad">Invalidada ${e.n}×</span>`;btn=ab?`<button class="btn" data-act="ready" data-id="${c.id}" data-amb="${a.id}">Repetir prueba</button>`:'';cls='bad'}
    else if(e.k==='pend'){st='<span class="chip c-wait">Enviada · pendiente de corrección</span>';cls='wait'}
    else{st=`<span class="chip c-ok">Nota ${e.n.nota}/${e.n.max}</span>`;cls='ok'}
    return `<li class="test-row ${cls}"><span class="test-n">${ix+1}</span><div><b>${esc(a.nombre)}</b><div>${st}</div>${e.k==='inv'?`<p class="meta">${esc(e.i.motivo||'')} · cada invalidación resta puntos en la selección</p>`:''}</div>${btn}</li>`}).join('');
  return `<button class="btn ghost" data-act="back">← Convocatorias</button>
  <div class="page-head" style="margin-top:8px"><div><h2>${esc(c.titulo)}</h2><p class="meta">${esc(c.proyecto||'')} · una sola oportunidad por prueba</p></div></div>
  <section class="block"><div class="conv-progress big-progress"><div class="bar"><span style="width:${pr.total?Math.round(pr.hechas/pr.total*100):0}%"></span></div><span class="meta">${pr.hechas} de ${pr.total} pruebas hechas</span></div>
    <div class="notice warn-soft" style="margin:14px 0"><div><b>Antes de empezar</b><p>Cada prueba se hace de una vez. Salir de la pantalla, cambiar de pestaña o copiar texto puede invalidarla. Busca un sitio tranquilo y con conexión estable.</p></div></div>
    <ol class="test-list">${rows}</ol></section>`;
}

function rExp(){
  const its=[...S.int].sort((a,b)=>String(b.at).localeCompare(a.at));
  let h=`<article class="card"><h2>Mi expediente</h2><div class="meta">Inscripciones: ${S.insc.length} · Pruebas realizadas: ${its.length}</div>${S.insc.map(i=>`<div class="row"><span>${esc(conv(i.id)?.titulo||i.id)}</span>${resChip(i.id)||'<span class="chip c-mut">En proceso</span>'}</div>`).join('')}</article>`;
  if(!its.length)return h+'<div class="empty">Aún no has realizado ninguna prueba.</div>';
  return h+`<article class="card"><h3 style="margin-top:0">Historial</h3>`+its.map(i=>{const c=conv(i.convId),a=(c?.ambitos||[]).find(x=>x.id===i.amb),n=S.notas.find(x=>x.id===i.id);
    const st=i.estado==='invalidado'?`<span class="chip c-bad">Invalidada</span> <span class="meta">${esc(i.motivo)}</span>`:n?`<span class="chip c-ok">Nota ${n.nota}/${n.max}</span>`:'<span class="chip c-wait">Pendiente de corrección</span>';
    return `<div class="row"><div><b>${esc(a?.nombre||'Prueba')}</b><div class="meta">${esc(c?.titulo||'')} · ${fdate(i.at)}</div></div><div>${st}</div></div>`}).join('')+'</article>';
}

/* ---- Prueba con control de integridad ---- */
const HANDLERS=[];
function on(t,fn,tg=document){tg.addEventListener(t,fn,true);HANDLERS.push([tg,t,fn])}
function startRun(cid,aid){
  const c=conv(cid),a=c.ambitos.find(x=>x.id===aid),qs=S.q.filter(q=>(q.convId===cid||q.convId==='global')&&q.amb===aid).sort((x,y)=>(x.orden||0)-(y.orden||0));
  if(!qs.length)return toast('Esta prueba aún no tiene preguntas');
  if(intentosDe(cid,aid).some(i=>pruebaVigente(i)))return toast('Esta prueba está vigente durante seis meses desde su realización');
  run={cid,aid,qs,done:false};
  $('#m').innerHTML=`<article class="card"><h2>${esc(a.nombre)}</h2><div class="meta">${esc(c.titulo)}</div>
  <div class="warn"><b>Antes de empezar</b><br>Tienes una sola oportunidad. La prueba se <b>invalida</b> y queda en tu historial si pegas, copias o arrastras texto, cambias de pestaña o ventana, o intentas capturar o imprimir la pantalla. Se te pedirá el <b>micrófono</b>: si se detecta voz durante la prueba, se <b>suspende</b>. Solo se mide si hay voz en tu dispositivo; no se graba ni se guarda audio. Si se invalida podrás repetirla, pero cada invalidación <b>resta puntos</b> en la selección.</div>
  <button class="btn ok" id="go">Empezar prueba</button> <button class="btn sec" id="no">Volver</button></article>`;
  $('#go').onclick=async()=>{if(await startMic())beginQs()};$('#no').onclick=()=>{run=null;render()};
}
function beginQs(){
  const c=conv(run.cid),a=c.ambitos.find(x=>x.id===run.aid);
  $('#m').innerHTML=`<article class="card"><h2>${esc(a.nombre)}</h2>`+run.qs.map((q,i)=>`<div class="q"><p>${i+1}. ${esc(q.texto)}</p>${q.opciones?.length?q.opciones.map((o,j)=>`<label><input type="radio" name="q_${q.id}" value="${j}"><span>${esc(o)}</span></label>`).join(''):`<input type="text" name="q_${q.id}" autocomplete="off" aria-label="Respuesta">`}</div>`).join('')+`<button class="btn ok" data-act="submit" style="margin-top:12px">Enviar prueba</button></article>`;
  ['paste','drop','copy','cut'].forEach(t=>on(t,e=>{e.preventDefault();invalidate(t==='paste'?'Pegado de contenido':t==='drop'?'Arrastre de contenido':'Copia de contenido')}));
  on('contextmenu',e=>e.preventDefault());
  on('visibilitychange',()=>{if(document.hidden)invalidate('Cambio de pestaña o ventana')});
  on('blur',()=>setTimeout(()=>{if(!document.hasFocus())invalidate('Salida de la ventana de la prueba')},150),window);
  on('beforeprint',()=>invalidate('Intento de impresión'),window);
  on('keydown',e=>{const k=(e.key||'').toLowerCase();
    if(k==='printscreen'||((e.ctrlKey||e.metaKey)&&k==='p')||(e.metaKey&&e.shiftKey)||(e.ctrlKey&&e.shiftKey&&k==='s'))invalidate('Intento de captura de pantalla')});
}
async function startMic(){
  try{
    const st=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
    const ctx=new (window.AudioContext||window.webkitAudioContext)(),an=ctx.createAnalyser();an.fftSize=1024;ctx.createMediaStreamSource(st).connect(an);
    const buf=new Float32Array(an.fftSize),rms=()=>{an.getFloatTimeDomainData(buf);let q=0;for(const x of buf)q+=x*x;return Math.sqrt(q/buf.length)};
    let base=0,voice=0;const t0=Date.now();
    const iv=setInterval(()=>{const r=rms();if(Date.now()-t0<1500){base=Math.max(base,r);return}
      voice=r>Math.max(.03,base*2.5)?voice+100:Math.max(0,voice-60);if(voice>=1500)invalidate('Voz detectada durante la prueba')},100);
    st.getAudioTracks()[0].onended=()=>invalidate('Micrófono desactivado durante la prueba');
    MIC={st,ctx,iv};return true;
  }catch(e){toast('Debes permitir el micrófono para hacer la prueba');return false}
}
function endRun(){if(MIC){clearInterval(MIC.iv);MIC.st.getAudioTracks()[0].onended=null;MIC.st.getTracks().forEach(t=>t.stop());MIC.ctx.close();MIC=null}
HANDLERS.splice(0).forEach(([t,n,f])=>t.removeEventListener(n,f,true))}
function invalidate(motivo){
  if(!run||run.done)return;run.done=true;endRun();const r=run;
  w(()=>db.collection(`aspirantes/${uid}/intentos`).add({convId:r.cid,amb:r.aid,estado:'invalidado',motivo,at:new Date().toISOString()}));
  $('#m').innerHTML=`<article class="card"><h2>Prueba invalidada</h2><div class="warn">${esc(motivo)}. La prueba queda invalidada y registrada en tu historial.</div><button class="btn" id="ok">Entendido</button></article>`;
  $('#ok').onclick=()=>{run=null;render()};
}
function submitRun(){
  if(!run||run.done)return;const resp={};
  run.qs.forEach(q=>{const el=document.querySelector(`[name="q_${q.id}"]`);
    resp[q.id]=q.opciones?.length?(document.querySelector(`[name="q_${q.id}"]:checked`)?.value??null):(el?.value||'')});
  if(Object.values(resp).some(v=>v===null||v===''))return toast('Responde todas las preguntas');
  run.done=true;endRun();const r=run;
  w(async()=>{const d={convId:r.cid,amb:r.aid,estado:'enviado',respuestas:resp,at:new Date().toISOString()},ref=await db.collection(`aspirantes/${uid}/intentos`).add(d);});
  $('#m').innerHTML=`<article class="card"><h2>Prueba enviada</h2><p>Prueba enviada: se corrige automáticamente y la nota aparece en tu expediente.</p><button class="btn" id="ok">Volver</button></article>`;
  $('#ok').onclick=()=>{run=null;render()};
}

/* ---- Convenio general 2027: texto, firmantes y firma con DIP validado ---- */
const CONV_ANO='2027';
const CONV_MSG={
  rsp_no_verificado:'Antes de firmar debes verificar tu DIP con el registro oficial.',
  legal_pendiente:'Antes de firmar debes aceptar los textos legales vigentes.',
  dip_invalido:'El DIP no es válido. Revisa la letra de control.',
  no_firmante:'Tu nombre no figura entre los firmantes de este convenio.',
  ya_firmado:'Ya has firmado esta versión del convenio.',
  convenio_aprobado:'Este convenio ya está aprobado.',
  convenio_sin_firmantes:'Todavía no se han designado firmantes.',
  confirmacion_dip_incorrecta:'Escribe tu DIP exactamente igual para confirmar la firma.',
  rsp_not_configured:'La verificación del DIP no está disponible en este momento.',
  rsp_unavailable:'No se pudo contactar con el registro oficial. Inténtalo más tarde.',
  dip_not_verified:'El DIP no consta en el registro oficial.',
  convenio_ya_aprobado:'No se puede cambiar un convenio ya aprobado.',
  invalid_firmantes:'Revisa los firmantes: cargo, nombre y DIP válido.',
  signing_not_configured:'La firma no está configurada en el servidor. Avisa a Administración.',
};
let convGen=null,convLoadedAt=0,convJson='';
const convMsg=code=>CONV_MSG[code]||'No se pudo completar la operación. Inténtalo de nuevo.';

async function loadConvenioGeneral(force=false){
  const box=document.getElementById('convenio-general');
  if(!box)return;
  if(!force&&Date.now()-convLoadedAt<60000&&convGen)return;
  convLoadedAt=Date.now();
  void loadJuridico();
  try{
    const r=await fetch(`/api/convenio?ano=${CONV_ANO}`,{credentials:'same-origin',cache:'no-store'});
    if(r.status===404){box.innerHTML='<div class="card"><h2>Convenio general '+CONV_ANO+'</h2><p class="meta">Todavía no se ha publicado el texto para la firma.</p></div>';renderConvPublish(box,null);return}
    if(!r.ok)throw new Error('convenio_'+r.status);
    const data=(await r.json()).data;
    const json=JSON.stringify(data);
    if(json===convJson&&!force)return;
    convJson=json;convGen=data;
    renderConvenio(box);
  }catch(error){
    console.error('Convenio general no disponible:',error);
    box.innerHTML='<div class="warn">No se pudo cargar el convenio general. Recarga la página para intentarlo de nuevo.</div>';
  }
}

function renderConvenio(box){
  const c=convGen;
  const status={
    pendiente_firma:`<span class="chip c-wait">Pendiente de firma · faltan ${c.pendientes} de ${c.total}</span>`,
    aprobado:`<span class="chip c-ok">Aprobado el ${esc(fdate(c.approvedAt))}</span>`,
    sin_firmantes:'<span class="chip c-mut">Sin firmantes designados</span>',
  }[c.estado]||'';
  const firmantes=c.firmantes.map(f=>`<tr><td>${esc(f.cargo)}</td><td>${esc(f.nombre)}</td><td class="meta">${esc(f.dip)}</td><td>${f.firmado?`<span class="chip c-ok">Firmado el ${esc(fdate(f.firmadoAt))}</span>`:'<span class="chip c-mut">Pendiente</span>'}</td></tr>`).join('');
  box.innerHTML=`<article class="card" aria-labelledby="conv-title">
    <h2 id="conv-title">${esc(c.titulo)}</h2>
    <div class="meta">Ejercicio ${esc(c.ano)}${c.acuerdoRef?` · Acuerdo ${esc(c.acuerdoRef)}`:''}</div>
    <div class="chips">${status}</div>
    ${csvLines(c)}
    <details><summary>Leer el texto del convenio</summary><pre class="doc">${esc(c.texto)}</pre></details>
    <h3>Firmantes</h3>
    <div class="tw"><table><thead><tr><th>Cargo</th><th>Nombre</th><th>DIP</th><th>Firma</th></tr></thead><tbody>${firmantes}</tbody></table></div>
    <div id="conv-sign-area">${renderSignArea(c)}</div>
  </article>
  <div id="conv-publish-area"></div>`;
  renderConvPublish(box,c);
}

function csvLines(c){
  const linea=(code,etiqueta)=>code?`<p class="meta csv-line">${esc(etiqueta)} <b class="csv-code">${esc(code)}</b> · <a href="/verificar?csv=${encodeURIComponent(code)}" target="_blank" rel="noopener">Verificar</a></p>`:'';
  return (c.csv?linea(c.csv,'Código de verificación del convenio:'):'')+(c.miFirma?.csv?linea(c.miFirma.csv,'Tu firma · código de verificación:'):'');
}

function renderSignArea(c){
  if(c.estado==='aprobado')return '<p class="meta">El convenio está aprobado. Las firmas quedan registradas con su recibo verificable.</p>';
  if(c.puedoFirmar)return `<div class="panel" style="margin:12px 0 0">
      <h3 style="margin-top:0">Firmar con mi DIP</h3>
      <p class="meta">Tu firma queda vinculada a tu DIP, a la versión exacta del texto, a la fecha y a la IP del dispositivo.</p>
      <div class="f"><label for="conv-dip">Escribe tu DIP para confirmar</label><input id="conv-dip" type="text" maxlength="9" autocomplete="off" spellcheck="false" placeholder="12345678Z"></div>
      <label class="check"><input id="conv-ok" type="checkbox"> <span>Confirmo que soy la persona firmante y que este es el texto vigente.</span></label>
      <div style="margin-top:10px"><button class="btn ok" type="button" data-conv-act="firmar">Firmar convenio</button></div>
    </div>`;
  if(c.motivoNoFirma==='rsp_no_verificado'||c.motivoNoFirma==='dip_invalido'){
    return `<div class="warn">${esc(convMsg(c.motivoNoFirma))}
      ${c.motivoNoFirma==='rsp_no_verificado'?`<div class="f" style="margin-top:10px"><label for="conv-dip-v">Tu DIP</label><input id="conv-dip-v" type="text" maxlength="9" autocomplete="off" spellcheck="false" placeholder="12345678Z"></div><button class="btn sec" type="button" data-conv-act="verificar">Verificar mi DIP</button>`:''}
    </div>`;
  }
  if(c.motivoNoFirma==='legal_pendiente')return `<div class="warn">${esc(convMsg('legal_pendiente'))} Acepta los textos desde tu perfil.</div>`;
  if(c.motivoNoFirma==='ya_firmado')return '<p class="meta">Has firmado esta versión. Faltan firmas de otras personas para la aprobación.</p>';
  return '<p class="meta">Pendiente de las firmas de los cargos designados.</p>';
}

function renderConvPublish(box,c){
  const area=document.getElementById('conv-publish-area');
  if(!area)return;
  if(!isAdmin||c&&c.estado==='aprobado'){area.innerHTML='';return}
  area.innerHTML=`<details class="panel" style="margin-top:14px"><summary><b>Publicar texto y firmantes</b></summary>
    <p class="meta" style="margin:8px 0">Cambiar el texto invalida las firmas anteriores. Los firmantes se escriben uno por línea: <i>cargo; nombre; DIP</i>.</p>
    <div class="f"><label for="conv-titulo">Título</label><input id="conv-titulo" type="text" maxlength="200" value="${esc(c?.titulo||'Convenio General de Colaboradores y Administradores')}"></div>
    <div class="f"><label for="conv-file">Cargar texto desde archivo (.txt o .md)</label><input id="conv-file" type="file" accept=".txt,.md,text/plain,text/markdown"></div>
    <div class="f"><label for="conv-texto">Texto del convenio</label><textarea id="conv-texto" rows="8"></textarea></div>
    <div class="f"><label for="conv-firmantes">Firmantes (cargo; nombre; DIP)</label><textarea id="conv-firmantes" rows="4" placeholder="Presidencia; Nombre Apellidos; 12345678Z">${esc((c?.firmantes||[]).map(f=>`${f.cargo}; ${f.nombre}; ${f.dip}`).join('\n'))}</textarea></div>
    <div class="f"><label for="conv-acuerdo">Referencia del acuerdo de aprobación (opcional)</label><input id="conv-acuerdo" type="text" maxlength="120" value="${esc(c?.acuerdoRef||'')}"></div>
    <button class="btn" type="button" data-conv-act="publicar">Publicar para firma</button>
  </details>`;
}

function parseFirmantes(text){
  return String(text||'').split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{const [cargo='',nombre='',dip='']=l.split(';').map(x=>x.trim());return {cargo,nombre,dip}});
}

document.addEventListener('change',e=>{
  if(e.target.id!=='conv-file')return;
  const file=e.target.files?.[0];
  if(!file)return;
  if(file.size>150*1024){toast('El archivo supera 150 KB');e.target.value='';return}
  file.text().then(t=>{document.getElementById('conv-texto').value=t});
});

document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-conv-act]');
  if(!b)return;
  const act=b.dataset.convAct;
  b.disabled=true;
  try{
    if(act==='verificar'){
      const dip=String(document.getElementById('conv-dip-v')?.value||'').trim();
      const r=await fetch('/api/rsp-verify',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({dip})});
      if(!r.ok){const j=await r.json().catch(()=>({}));toast(convMsg(j.error));return}
      toast('DIP verificado');await loadConvenioGeneral(true);
    }
    if(act==='firmar'){
      const dip=String(document.getElementById('conv-dip')?.value||'').trim();
      if(!document.getElementById('conv-ok')?.checked)return toast('Marca la confirmación antes de firmar');
      const r=await fetch('/api/convenio',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({action:'firmar',ano:CONV_ANO,confirmDip:dip})});
      const j=await r.json().catch(()=>({}));
      if(!r.ok){toast(convMsg(j.error));return}
      toast('Firma registrada. CSV '+(j.csv||''));
      await loadConvenioGeneral(true);
    }
    if(act==='publicar'){
      const body={action:'publicar',ano:CONV_ANO,titulo:document.getElementById('conv-titulo').value.trim(),texto:document.getElementById('conv-texto').value,firmantes:parseFirmantes(document.getElementById('conv-firmantes').value),acuerdoRef:document.getElementById('conv-acuerdo').value.trim()};
      const r=await fetch('/api/convenio',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
      const j=await r.json().catch(()=>({}));
      if(!r.ok){toast(convMsg(j.error));return}
      toast('Convenio publicado para firma');
      await loadConvenioGeneral(true);
    }
  }catch(error){
    console.error(error);
    toast('Sin conexión. Inténtalo de nuevo.');
  }finally{b.disabled=false}
});

/* ---- Navegación según capacidades del servidor (escritorio y móvil) ---- */
const NAV_ICON={
  conv:'<path d="M4 6h16M4 12h16M4 18h10"/>',
  calendario:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  convenio:'<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  tareas:'<path d="M5 12l4 4 10-10"/>',
  nominas:'<circle cx="12" cy="12" r="8"/><path d="M9 12h6M12 8v8"/>',
  exp:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  gest:'<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  sel:'<circle cx="10" cy="8" r="4"/><path d="M3 20c1-4 4-6 7-6s6 2 7 6M17 11l2 2 4-4"/>',
  pres:'<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
  auditoria:'<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  archivo:'<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10h14V9M10 13h4"/>',
  mas:'<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
};
const NAV_LABEL={conv:'Convocatorias',calendario:'Calendario',convenio:'Convenio 2027',tareas:'Tareas',nominas:'Nóminas',exp:'Mi expediente',gest:'Gestionar',sel:'Selección',pres:'Presidencia',auditoria:'Auditoría',archivo:'Archivo'};
const NAV_PRIMARY=['conv','calendario','convenio','tareas'];
const NAV_MAX_PRIMARY=4;
let CAPS={},SESSION_USER=null;

// Qué secciones ve cada persona. Lo decide el servidor (capacidadesFor); la
// interfaz solo las dibuja. Los endpoints vuelven a comprobar cada acción.
function navItems(showT){
  const items=['conv','calendario','convenio'];
  if(showT)items.push('tareas','nominas');
  items.push('exp');
  if(CAPS.convocatorias?.gestionar)items.push('gest');
  if(CAPS.seleccion?.gestionar)items.push('sel');
  if(CAPS.presidencia?.panel)items.push('pres');
  if(CAPS.presidencia?.auditoria)items.push('auditoria');
  if(CAPS.presidencia?.archivo)items.push('archivo');
  return items;
}

function renderNav(showT){
  const items=navItems(showT);
  const primary=NAV_PRIMARY.filter(v=>items.includes(v)).slice(0,NAV_MAX_PRIMARY);
  const more=items.filter(v=>!primary.includes(v));
  const ADMIN_VIEWS=['gest','sel','pres','auditoria','archivo'];
  const navButton=v=>`<button type="button" data-v="${v}" class="${view===v?'on':''}"${view===v?' aria-current="page"':''}><svg viewBox="0 0 24 24" aria-hidden="true">${NAV_ICON[v]}</svg><span>${NAV_LABEL[v]}</span></button>`;
  const own=items.filter(v=>!ADMIN_VIEWS.includes(v)),adm=items.filter(v=>ADMIN_VIEWS.includes(v));
  $('#nav').innerHTML=own.map(navButton).join('')+(adm.length?`<span class="nav-sep" aria-hidden="true"></span><span class="nav-label" aria-hidden="true">Gestión</span>${adm.map(navButton).join('')}`:'');
  $('#tabbar').innerHTML=primary.map(v=>`<button type="button" data-v="${v}" class="${view===v?'on':''}"${view===v?' aria-current="page"':''}><svg viewBox="0 0 24 24" aria-hidden="true">${NAV_ICON[v]}</svg><span>${NAV_LABEL[v]}</span></button>`).join('')+
    (more.length?`<button type="button" data-more="1" class="${more.includes(view)?'on':''}"><svg viewBox="0 0 24 24" aria-hidden="true">${NAV_ICON.mas}</svg><span>Más</span></button>`:'');
  $('#tabbar').hidden=false;
  $('#appTitle').textContent=NAV_LABEL[view]||'Nexe';
  const initials=(SESSION_USER?.name||'N').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase();
  $('#moreBtn').textContent=initials;
  $('#moreBtn').setAttribute('aria-label',`Cuenta de ${SESSION_USER?.name||'usuario'} y más secciones`);
  window.__navMore=more;
}

function openSheet(){
  const more=window.__navMore||[];
  const u=SESSION_USER||{};
  $('#sheetBody').innerHTML=
    (more.length?`<h3 class="sheet-h">Secciones</h3><div class="sheet-list">${more.map(v=>`<button type="button" class="sheet-item" data-v="${v}"><svg viewBox="0 0 24 24" aria-hidden="true">${NAV_ICON[v]}</svg><span>${NAV_LABEL[v]}</span></button>`).join('')}</div>`:'')+
    `<h3 class="sheet-h">Cuenta</h3><div class="sheet-account"><b>${esc(u.name||'')}</b><span class="meta">${u.dip?'DIP ••••'+esc(String(u.dip).slice(-5)):''}</span><div class="chips">${(u.roles||[]).map(r=>`<span class="chip c-mut">${esc(ROL_TXT[r]||r)}</span>`).join('')}</div></div>
     <div class="sheet-list"><button type="button" class="sheet-item danger" data-logout="1"><span>Cerrar sesión</span></button></div>`;
  $('#sheet').hidden=false;
  document.body.classList.add('sheet-open');
  $('#sheetBody').querySelector('button')?.focus();
}
function closeSheet(){
  $('#sheet').hidden=true;
  document.body.classList.remove('sheet-open');
}
document.addEventListener('click',e=>{
  if(e.target.closest('#moreBtn')||e.target.closest('[data-more]')){openSheet();return}
  if(e.target.id==='sheet'){closeSheet();return}
  if(e.target.closest('[data-logout]')){void logoutPlacetaid();return}
  if(e.target.closest('#sheet [data-v]'))closeSheet();
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#sheet').hidden)closeSheet()});

/* ---- Calendario institucional 2027 y días individuales ---- */
const CAL_ANO='2027';
let calData=null,calLoadedAt=0,calMes='',calSel='';
const CAL_MSG={
  antelacion_insuficiente:'Solicita con al menos siete días naturales de antelación.',
  es_festivo:'Ese día ya es festivo institucional.',
  fecha_invalida:'La fecha no es válida para 2027.',
  ya_solicitado:'Ya tienes una solicitud para ese día.',
  sin_saldo:'Ya has usado tus diez días individuales.',
  conflicto_actividad:'Tienes una actividad aceptada ese día.',
  conflicto_descanso:'Tienes un día de descanso aprobado ese día.',
  descanso_no_pendiente:'Esta solicitud ya no está pendiente.',
  motivo_requerido:'Escribe un motivo de al menos cinco caracteres.',
  no_aceptada:'No tenías aceptada esa actividad.',
  ya_aceptada:'Ya has aceptado esta actividad.',
  no_autorizado:'Solo administración puede hacer esto.',
  titulo_requerido:'Escribe un título para la actividad.',
};
const calMsg=c=>CAL_MSG[c]||'No se pudo completar la operación. Inténtalo de nuevo.';
const calAdd=(iso,n)=>{const d=new Date(iso+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const calFecha=iso=>{try{return new Date(iso+'T12:00:00Z').toLocaleDateString('es-ES',{weekday:'long',day:'numeric',month:'long'})}catch(e){return iso}};

let calJson='';
async function loadCalendario(force=false){
  const box=document.getElementById('calendario-view');
  if(!box)return;
  // Solo se redibuja si cambian los datos: así no se pierde lo que la persona está escribiendo.
  if(!force&&calData&&Date.now()-calLoadedAt<60000){if(!box.childElementCount)renderCalendario(box);return}
  try{
    const r=await fetch(`/api/calendario?ano=${CAL_ANO}`,{credentials:'same-origin',cache:'no-store'});
    if(!r.ok)throw new Error('calendario_'+r.status);
    const data=(await r.json()).data;
    calLoadedAt=Date.now();
    const json=JSON.stringify(data);
    if(json===calJson&&!force&&box.childElementCount)return;
    calJson=json;calData=data;
    renderCalendario(box);
  }catch(error){
    console.error('Calendario no disponible:',error);
    box.innerHTML='<div class="warn">No se pudo cargar el calendario. Recarga la página para intentarlo de nuevo.</div>';
  }
}

function renderCalendario(box){
  const d=calData;
  if(!d){box.innerHTML='<div class="empty">Cargando calendario…</div>';return}
  const minFecha=calAdd(d.hoy,d.antelacionDias);
  const estadoChip={
    pendiente:'<span class="chip c-wait">Pendiente</span>',
    aprobada:'<span class="chip c-ok">Aprobada</span>',
    rechazada:'<span class="chip c-bad">Rechazada</span>',
    cancelada:'<span class="chip c-mut">Cancelada</span>',
  };
  const mis=d.misDescansos.length?d.misDescansos.map(s=>`<li class="cal-row">
      <div><b>${esc(calFecha(s.fecha))}</b>${s.motivo?`<div class="meta">${esc(s.motivo)}</div>`:''}</div>
      <div class="cal-act">${estadoChip[s.estado]||''}${s.estado==='pendiente'?`<button class="btn sec sm" type="button" data-cal-act="cancelar" data-id="${esc(s.id)}">Cancelar</button>`:''}</div>
    </li>`).join(''):'<li class="meta">Aún no has solicitado ningún día.</li>';

  const acts=d.actividades.length?d.actividades.map(a=>`<li class="cal-card">
      <div class="cal-card-head"><b>${esc(a.titulo)}</b><span class="meta">${esc(calFecha(a.fecha))}</span></div>
      ${a.descripcion?`<p class="meta">${esc(a.descripcion)}</p>`:''}
      <div class="cal-act">
        ${a.pasada?'<span class="chip c-mut">Finalizada</span>':''}
        ${a.aceptada?'<span class="chip c-ok">Aceptada</span>':''}
        ${typeof a.inscritas==='number'?`<span class="chip c-mut">${a.inscritas} inscritas</span>`:''}
        ${a.pasada?'':a.aceptada
          ?`<button class="btn sec sm" type="button" data-cal-act="renunciar" data-id="${esc(a.id)}">Renunciar</button>`
          :`<button class="btn ok sm" type="button" data-cal-act="aceptar" data-id="${esc(a.id)}">Aceptar</button>`}
      </div>
    </li>`).join(''):'<li class="meta">No hay actividades publicadas todavía.</li>';

  const pend=d.administra?(d.pendientesRevision.length?d.pendientesRevision.map(p=>`<li class="cal-row cal-review">
      <div><b>${esc(p.nombre)}</b> <span class="meta">${esc(p.dip)}</span><div class="meta">${esc(calFecha(p.fecha))}</div>
        ${p.conflicto?'<div class="warn cal-warn">Tiene una actividad aceptada ese día.</div>':''}</div>
      <div class="cal-review-form">
        <input type="text" maxlength="400" placeholder="Motivo (obligatorio si rechazas)" aria-label="Motivo" data-cal-motivo="${esc(p.id)}">
        <div class="cal-act"><button class="btn ok sm" type="button" data-cal-act="aprobar" data-id="${esc(p.id)}">Aprobar</button>
        <button class="btn bad sm" type="button" data-cal-act="rechazar" data-id="${esc(p.id)}">Rechazar</button></div>
      </div></li>`).join(''):'<li class="meta">No hay solicitudes pendientes de revisar.</li>'):'';

  // Cuadrícula del mes: un clic en un día muestra qué hay y qué se puede hacer.
  const hoy=d.hoy;
  if(!calMes)calMes=(hoy.slice(0,4)===CAL_ANO?hoy:`${CAL_ANO}-01-01`).slice(0,7);
  const fest=new Map(d.festivos.map(f=>[f.fecha,f.nombre]));
  const misPorDia=new Map(d.misDescansos.filter(x=>x.estado!=='cancelada').map(x=>[x.fecha,x]));
  const actsPorDia=new Map();d.actividades.forEach(a=>{if(!actsPorDia.has(a.fecha))actsPorDia.set(a.fecha,[]);actsPorDia.get(a.fecha).push(a)});
  const [y,mm]=calMes.split('-').map(Number);
  const first=new Date(Date.UTC(y,mm-1,1)),dias=new Date(Date.UTC(y,mm,0)).getUTCDate();
  const offset=(first.getUTCDay()+6)%7;
  const titulo=first.toLocaleDateString('es-ES',{month:'long',year:'numeric',timeZone:'UTC'});
  const celdas=[];
  for(let i=0;i<offset;i++)celdas.push('<div class="cal-cell empty-cell" aria-hidden="true"></div>');
  for(let n=1;n<=dias;n++){
    const iso=`${calMes}-${String(n).padStart(2,'0')}`;
    const wd=(offset+n-1)%7,f=fest.get(iso),mi=misPorDia.get(iso),acts=actsPorDia.get(iso)||[];
    const cls=['cal-cell',iso===hoy?'today':'',iso===calSel?'sel':'',iso<hoy?'past':'',wd>4?'weekend':'',f?'festivo':'',mi?'rest-'+mi.estado:''].filter(Boolean).join(' ');
    const marks=(f?`<span class="mk fest" title="${esc(f)}">${esc(f)}</span>`:'')+(mi?`<span class="mk rest ${esc(mi.estado)}">Descanso</span>`:'')+acts.map(a=>`<span class="mk act${a.aceptada?' on':''}" title="${esc(a.titulo)}">${esc(a.titulo)}</span>`).join('');
    const label=`${calFecha(iso)}${f?', festivo: '+f:''}${mi?', descanso '+mi.estado:''}${acts.length?`, ${acts.length} actividad${acts.length>1?'es':''}`:''}`;
    celdas.push(`<button type="button" class="${cls}" data-cal-day="${iso}" aria-pressed="${iso===calSel}" aria-label="${esc(label)}"><span class="dn">${n}</span><span class="marks">${marks}</span></button>`);
  }
  let panel='<p class="meta">Pulsa un día para ver qué hay y pedir descanso o apuntarte a una actividad.</p>';
  if(calSel){
    const f=fest.get(calSel),mi=misPorDia.get(calSel),acts=actsPorDia.get(calSel)||[];
    let accion='';
    if(mi)accion=`<div class="cal-act">${estadoChip[mi.estado]||''}<span class="meta">Ya pediste este día${mi.motivo?': '+esc(mi.motivo):''}.</span>${mi.estado==='pendiente'?`<button class="btn sec sm" type="button" data-cal-act="cancelar" data-id="${esc(mi.id)}">Cancelar solicitud</button>`:''}</div>`;
    else if(f)accion=`<p class="meta">Es festivo institucional (${esc(f)}): no hace falta pedirlo.</p>`;
    else if(calSel<minFecha)accion=`<p class="meta">${calSel<hoy?'Este día ya ha pasado.':`Los descansos se piden con ${d.antelacionDias} días de antelación: el primer día disponible es el ${esc(calFecha(minFecha))}.`}</p>`;
    else if(d.descansos.disponibles<=0)accion='<p class="meta">No te quedan días individuales disponibles este año.</p>';
    else accion=`<input type="hidden" id="cal-fecha" value="${esc(calSel)}"><button class="btn ok" type="button" data-cal-act="solicitar">Pedir este día de descanso</button><p class="meta">Te quedarán ${d.descansos.disponibles-1} de ${d.descansos.total}.</p>`;
    const actHtml=acts.map(a=>`<div class="cal-card"><div class="cal-card-head"><b>${esc(a.titulo)}</b>${a.aceptada?'<span class="chip c-ok">Apuntado/a</span>':''}</div>${a.descripcion?`<p class="meta">${esc(a.descripcion)}</p>`:''}<div class="cal-act">${typeof a.inscritas==='number'?`<span class="chip c-mut">${a.inscritas} inscritas</span>`:''}${a.pasada?'<span class="chip c-mut">Finalizada</span>':a.aceptada?`<button class="btn sec sm" type="button" data-cal-act="renunciar" data-id="${esc(a.id)}">Renunciar</button>`:`<button class="btn ok sm" type="button" data-cal-act="aceptar" data-id="${esc(a.id)}">Apuntarme</button>`}</div></div>`).join('');
    panel=`<h3 class="cal-day-title">${esc(calFecha(calSel))}</h3>${accion}${actHtml?`<h4>Actividades de este día</h4>${actHtml}`:''}`;
  }
  const prevOk=calMes>`${CAL_ANO}-01`,nextOk=calMes<`${CAL_ANO}-12`;
  box.innerHTML=`
    <div class="page-head"><div><h2>Calendario ${CAL_ANO}</h2><p class="meta">Tus días de descanso, actividades y festivos. Los descansos se piden con ${d.antelacionDias} días de antelación.</p></div>
      <div class="stats mini"><div class="stat accent"><span>Disponibles</span><b>${d.descansos.disponibles}<small> / ${d.descansos.total}</small></b></div><div class="stat"><span>Pendientes</span><b>${d.descansos.pendientes}</b></div><div class="stat"><span>Aprobados</span><b>${d.descansos.aprobados}</b></div></div></div>
    <div class="cal-layout">
      <section class="block cal-month" aria-label="Mes">
        <div class="cal-nav"><button class="btn sm ghost" type="button" data-cal-nav="-1" ${prevOk?'':'disabled'} aria-label="Mes anterior">‹</button><h3>${esc(titulo.charAt(0).toUpperCase()+titulo.slice(1))}</h3><button class="btn sm ghost" type="button" data-cal-nav="1" ${nextOk?'':'disabled'} aria-label="Mes siguiente">›</button><button class="btn sm sec" type="button" data-cal-nav="0">Hoy</button></div>
        <div class="cal-grid" role="grid">${['L','M','X','J','V','S','D'].map(x=>`<div class="cal-wd" aria-hidden="true">${x}</div>`).join('')}${celdas.join('')}</div>
        <div class="cal-legend"><span><i class="lg fest"></i>Festivo</span><span><i class="lg act"></i>Actividad</span><span><i class="lg rest"></i>Mi descanso</span><span><i class="lg today"></i>Hoy</span></div>
      </section>
      <aside class="block cal-side" aria-live="polite">${panel}</aside>
    </div>

    <article class="panel"><h2>Mis solicitudes</h2><ul class="cal-list">${mis}</ul></article>

    <article class="panel"><h2>Actividades</h2>
      <p class="meta">La participación es voluntaria. Aceptar una actividad bloquea ese día para un descanso individual.</p>
      <ul class="cal-list">${acts}</ul>
    </article>

    ${d.administra?`<article class="panel"><h2>Revisión de solicitudes</h2><ul class="cal-list">${pend}</ul></article>
    <details class="panel"><summary><b>Publicar una actividad</b></summary>
      <div class="f" style="margin-top:10px"><label for="cal-act-titulo">Título</label><input id="cal-act-titulo" type="text" maxlength="120"></div>
      <div class="f"><label for="cal-act-fecha">Fecha</label><input id="cal-act-fecha" type="date" min="${CAL_ANO}-01-01" max="${CAL_ANO}-12-31" value="${esc(calSel&&calSel>=hoy?calSel:'')}"></div>
      <div class="f"><label for="cal-act-desc">Descripción</label><textarea id="cal-act-desc" rows="3" maxlength="1000"></textarea></div>
      <button class="btn" type="button" data-cal-act="publicar">Publicar actividad</button>
    </details>`:''}

    <details class="panel"><summary><b>Festivos institucionales ${CAL_ANO}</b> <span class="meta">(${d.festivos.length})</span></summary>
      <ul class="cal-list cal-festivos">${d.festivos.map(f=>`<li class="cal-row"><span>${esc(calFecha(f.fecha))}</span><span class="meta">${esc(f.nombre)}</span></li>`).join('')}</ul>
    </details>`;
}
document.addEventListener('click',e=>{
  const day=e.target.closest('[data-cal-day]');
  const nav=e.target.closest('[data-cal-nav]');
  if(!day&&!nav)return;
  const box=document.getElementById('calendario-view');if(!box||!calData)return;
  if(day){calSel=calSel===day.dataset.calDay?'':day.dataset.calDay;renderCalendario(box);box.querySelector(`[data-cal-day="${calSel}"]`)?.focus({preventScroll:true});return}
  const step=Number(nav.dataset.calNav);
  if(step===0){const h=calData.hoy;calMes=(h.slice(0,4)===CAL_ANO?h:`${CAL_ANO}-01-01`).slice(0,7)}
  else{const [yy,mo]=calMes.split('-').map(Number);const nd=new Date(Date.UTC(yy,mo-1+step,1));const v=nd.toISOString().slice(0,7);if(v.startsWith(CAL_ANO))calMes=v}
  renderCalendario(box);
});

async function calPost(body){
  const r=await fetch('/api/calendario',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const j=await r.json().catch(()=>({}));
  return {ok:r.ok,json:j};
}

document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-cal-act]');
  if(!b||b.disabled)return;
  const act=b.dataset.calAct,id=b.dataset.id;
  const run=async(body,ok)=>{
    b.disabled=true;
    try{
      const res=await calPost({ano:CAL_ANO,...body});
      if(!res.ok){toast(calMsg(res.json.error));return}
      if(ok)toast(ok);
      await loadCalendario(true);
    }catch(error){console.error(error);toast('Sin conexión. Inténtalo de nuevo.')}
    finally{b.disabled=false}
  };
  if(act==='solicitar'){
    const fecha=document.getElementById('cal-fecha')?.value;
    if(!fecha)return toast('Elige una fecha');
    return run({action:'solicitar_descanso',fecha},'Solicitud enviada');
  }
  if(act==='cancelar')return run({action:'cancelar_descanso',id},'Solicitud cancelada');
  if(act==='aceptar')return run({action:'aceptar_actividad',actividadId:id},'Actividad aceptada');
  if(act==='renunciar')return run({action:'renunciar_actividad',actividadId:id},'Has renunciado a la actividad');
  if(act==='publicar'){
    const titulo=document.getElementById('cal-act-titulo').value.trim();
    const fecha=document.getElementById('cal-act-fecha').value;
    const descripcion=document.getElementById('cal-act-desc').value.trim();
    if(!titulo)return toast('Escribe un título');
    if(!fecha)return toast('Elige la fecha');
    return run({action:'publicar_actividad',titulo,fecha,descripcion},'Actividad publicada');
  }
  if(act==='aprobar')return run({action:'revisar_descanso',id,decision:'aprobar'},'Solicitud aprobada');
  if(act==='rechazar'){
    const motivo=document.querySelector(`[data-cal-motivo="${CSS.escape(id)}"]`)?.value.trim()||'';
    return run({action:'revisar_descanso',id,decision:'rechazar',motivo},'Solicitud rechazada');
  }
});

/* ---- Auditoría (solo presidencia) ---- */
let audJson='';
async function loadAuditoria(){
  const box=document.getElementById('auditoria-view');
  if(!box)return;
  try{
    const r=await fetch('/api/auditoria?limite=100',{credentials:'same-origin',cache:'no-store'});
    if(r.status===403){box.innerHTML='<div class="warn">Esta vista es solo para presidencia.</div>';return}
    if(!r.ok)throw new Error('auditoria_'+r.status);
    const rows=(await r.json()).data;
    const json=JSON.stringify(rows);
    if(json===audJson&&box.childElementCount)return;
    audJson=json;
    box.innerHTML=`<article class="panel"><h2>Registro de auditoría</h2>
      <p class="meta">Últimas ${rows.length} operaciones. Solo lectura: nadie puede modificar ni borrar este registro. Los DIP aparecen enmascarados.</p>
      <div class="tw"><table><thead><tr><th>Fecha</th><th>Persona</th><th>Acción</th><th>Dato</th><th>IP</th></tr></thead><tbody>${
        rows.length?rows.map(x=>`<tr><td class="meta">${esc(new Date(x.fecha).toLocaleString('es-ES',{dateStyle:'short',timeStyle:'short'}))}</td><td>${esc(x.persona)}</td><td>${esc(x.accion)}</td><td class="meta">${esc(x.coleccion)} · ${esc(x.documento)}</td><td class="meta">${esc(x.ip)}</td></tr>`).join(''):'<tr><td colspan="5" class="meta">Todavía no hay operaciones registradas.</td></tr>'
      }</tbody></table></div></article>`;
  }catch(error){
    console.error('Auditoría no disponible:',error);
    box.innerHTML='<div class="warn">No se pudo cargar el registro de auditoría.</div>';
  }
}

/* ---- Archivo de presidencia: todas las personas y sus registros ---- */
let arcLoadedAt=0;
const ROL_TXT={presidencia:'Presidencia',administracion:'Administración',vicepresidencia:'Vicepresidencia',secretaria:'Secretaría',direccion:'Dirección',colaborador:'Colaborador/a',aspirante:'Aspirante'};
async function loadArchivo(dip){
  const box=document.getElementById('archivo-view');
  if(!box)return;
  try{
    const r=await fetch(dip?`/api/archivo?dip=${encodeURIComponent(dip)}`:'/api/archivo',{credentials:'same-origin',cache:'no-store'});
    if(r.status===403){box.innerHTML='<div class="warn">Este archivo es solo para presidencia.</div>';return}
    if(!r.ok)throw new Error('archivo_'+r.status);
    const data=(await r.json()).data;
    if(dip)renderFicha(box,data); else renderLista(box,data);
    arcLoadedAt=Date.now();
  }catch(error){
    console.error('Archivo no disponible:',error);
    box.innerHTML='<div class="warn">No se pudo cargar el archivo. Inténtalo de nuevo.</div>';
  }
}
function renderLista(box,lista){
  const filas=lista.map(p=>`<tr data-q="${esc((p.nombre+' '+p.dip).toLowerCase())}">
      <td><button class="btn sec sm" type="button" data-arc-dip="${esc(p.dip)}">${esc(p.nombre)}</button><div class="meta">${esc(p.dip)}</div></td>
      <td>${p.roles.map(r=>`<span class="chip ${r==='presidencia'||r==='administracion'?'c-blue':'c-mut'}">${esc(ROL_TXT[r]||r)}</span>`).join(' ')}</td>
      <td>${p.plazas.length}</td><td>${p.firmasConvenio}</td>
      <td class="meta">${p.activo?'':'Inactiva'}${p.rspVerificado?'':' · DIP sin verificar'}</td></tr>`).join('');
  box.innerHTML=`<article class="panel"><h2>Archivo de personas</h2>
    <p class="meta">Roles calculados desde las plazas vigentes. Solo lectura. Quien tiene una plaza conserva el rol de aspirante.</p>
    <div class="f" style="margin:10px 0"><label for="arc-q">Buscar por nombre o DIP</label><input id="arc-q" type="search" placeholder="Nombre o DIP"></div>
    <div class="tw"><table><thead><tr><th>Persona</th><th>Roles</th><th>Plazas</th><th>Firmas</th><th></th></tr></thead><tbody id="arc-body">${filas||'<tr><td colspan="5" class="meta">No hay personas registradas.</td></tr>'}</tbody></table></div>
  </article>`;
}
function renderFicha(box,f){
  const chips=(f.plazas||[]).map(p=>`<li class="cal-row"><div><b>${esc(p.convocatoria)}</b><div class="meta">Rol concedido: ${esc(ROL_TXT[p.rolConcedido]||p.rolConcedido)}</div></div><span class="chip c-ok">${esc(p.estado)}</span></li>`).join('');
  const firmas=(f.firmasConvenio||[]).map(x=>`<li class="cal-row"><div><b>${esc(x.cargo)}</b> · ${esc(x.ano)}<div class="meta">${esc(x.firmadoAt?new Date(x.firmadoAt).toLocaleString('es-ES',{dateStyle:'short',timeStyle:'short'}):'')}</div></div><a class="csv-code" href="/verificar?csv=${encodeURIComponent(x.csv||'')}" target="_blank" rel="noopener">${esc(x.csv||'')}</a></li>`).join('');
  const des=(f.descansos||[]).map(d=>`<li class="cal-row"><span>${esc(calFecha(d.fecha))}</span><span class="chip ${d.estado==='aprobada'?'c-ok':d.estado==='pendiente'?'c-wait':'c-mut'}">${esc(d.estado)}</span></li>`).join('');
  box.innerHTML=`<button class="btn sec sm" type="button" data-arc-back="1" style="margin-bottom:12px">← Volver al archivo</button>
  <article class="panel"><h2>${esc(f.nombre)}</h2><div class="meta">DIP ${esc(f.dip)}</div>
    <h3>Plazas</h3>${chips?`<ul class="cal-list">${chips}</ul>`:'<p class="meta">Sin plazas adjudicadas.</p>'}
    <h3>Firmas del convenio</h3>${firmas?`<ul class="cal-list">${firmas}</ul>`:'<p class="meta">Sin firmas registradas.</p>'}
    <h3>Convenio general aceptado</h3><p class="meta">${f.convenioAceptado?`Versión ${esc(f.convenioAceptado.version||'—')} · ${esc(f.convenioAceptado.fecha?new Date(f.convenioAceptado.fecha).toLocaleDateString('es-ES'):'')}`:'No consta aceptación.'}</p>
    <h3>Días individuales</h3>${des?`<ul class="cal-list">${des}</ul>`:'<p class="meta">Sin solicitudes.</p>'}
    <h3>Actividades aceptadas</h3><p class="meta">${(f.actividades||[]).length?f.actividades.map(a=>esc(calFecha(a.fecha))).join(' · '):'Ninguna.'}</p>
  </article>`;
}
document.addEventListener('input',e=>{
  if(e.target.id!=='arc-q')return;
  const q=e.target.value.trim().toLowerCase();
  document.querySelectorAll('#arc-body tr[data-q]').forEach(tr=>{tr.hidden=q&&!tr.dataset.q.includes(q)});
});
document.addEventListener('click',e=>{
  const dipBtn=e.target.closest('[data-arc-dip]');
  if(dipBtn){void loadArchivo(dipBtn.dataset.arcDip);return}
  if(e.target.closest('[data-arc-back]')){void loadArchivo();}
});

/* ---- Importar pruebas en JSON (p. ej. generadas con IA) ---- */
const PROMPT_IA='Genera una prueba de acceso para el ámbito «ÁMBITO» del Grupo de La Placeta. Devuelve SOLO JSON con este formato: {"preguntas":[{"tipo":"opciones","texto":"…","opciones":["A","B","C"],"correcta":1},{"tipo":"verdadero_falso","texto":"…","correcta":true},{"tipo":"texto","texto":"…","correcta":"respuesta corta"}]}. En "opciones", "correcta" es el número de la opción (empezando en 1).';
const PREDEF={
 atencion:{nombre:'Atención al público · test de opciones',preguntas:[
  {tipo:'opciones',texto:'Una persona llega enfadada por un retraso. ¿Qué haces primero?',opciones:['Escucharla sin interrumpir y reconocer su malestar','Explicarle la normativa','Pedirle que vuelva otro día','Derivarla sin más'],correcta:1},
  {tipo:'opciones',texto:'¿Qué tono es más adecuado al atender por teléfono?',opciones:['Cordial, claro y pausado','Muy rápido para ahorrar tiempo','Informal, con bromas','Seco y breve'],correcta:1},
  {tipo:'opciones',texto:'Si no conoces la respuesta a una consulta, lo correcto es…',opciones:['Inventar una respuesta razonable','Comprometerte a informarte y responder en un plazo concreto','Decir que no es asunto tuyo','Colgar'],correcta:2}]},
 documental:{nombre:'Gestión documental · verdadero/falso',preguntas:[
  {tipo:'verdadero_falso',texto:'Conviene archivar los documentos con un criterio de nombres coherente.',correcta:true},
  {tipo:'verdadero_falso',texto:'Un documento con datos personales puede dejarse a la vista sobre la mesa.',correcta:false},
  {tipo:'verdadero_falso',texto:'Las copias de seguridad periódicas evitan pérdidas de información.',correcta:true},
  {tipo:'verdadero_falso',texto:'Un PDF se puede editar por defecto en cualquier programa.',correcta:false}]},
 ofimatica:{nombre:'Ofimática · respuesta corta',preguntas:[
  {tipo:'texto',texto:'¿Qué función de una hoja de cálculo suma un rango de celdas? (una palabra)',correcta:'suma'},
  {tipo:'texto',texto:'¿Qué extensión tiene por defecto un documento moderno de Word? (sin punto)',correcta:'docx'},
  {tipo:'texto',texto:'¿Qué atajo copia lo seleccionado en Windows? Escríbelo como Ctrl+C',correcta:'ctrl+c'}]},
 redaccion:{nombre:'Comunicación escrita · mixta',preguntas:[
  {tipo:'opciones',texto:'¿Qué cierre es más adecuado en un correo formal?',opciones:['Un saludo cordial,','Chao,','Besos','Hasta luego, crack'],correcta:1},
  {tipo:'verdadero_falso',texto:'Un correo formal debe incluir un asunto claro.',correcta:true},
  {tipo:'texto',texto:'Completa: «Quedo a su ___ para cualquier duda» (una palabra)',correcta:'disposicion'}]}};
async function importArr(arr,c,am){
  if(!arr?.length||!c)return toast('No hay preguntas que importar');let n=0;
  await w(async()=>{for(const p of arr){let op=p.opciones,k=p.correcta;
    if(p.tipo==='verdadero_falso'){op=['Verdadero','Falso'];k=(k===true||norm(k)==='verdadero')?0:1}
    else if(op?.length)k=typeof k==='number'?k-1:op.findIndex(o=>norm(o)===norm(k));
    if(!p.texto||k===undefined||k===null||k===''||(op?.length&&!(k>=0&&k<op.length)))continue;
    const qid='q'+Date.now().toString(36)+(++n);
    await db.doc('questions/'+qid).set({convId:c,amb:am,orden:Date.now()+n,texto:String(p.texto),...(op?.length?{opciones:op.map(String)}:{})});
    await db.doc('keys/'+qid).set({resp:k})}},'');
  toast(n+' pregunta(s) importada(s)');
}
async function importJSON(){
  let j;try{j=JSON.parse(val('g-j'))}catch(e){return toast('El JSON no es válido')}
  const [c,am]=val('g-qs').split('|');await importArr(Array.isArray(j)?j:j.preguntas,c,am);$('#g-j').value='';
}
async function provisionar(c,win){
  const orgs=(await db.collection('orgs').get()).docs,projs=(await db.collection('projects').get()).docs;
  const an=c.area||'Grupo de La Placeta',oid=orgs.find(d=>norm(d.data().name)===norm(an))?.id||(await db.collection('orgs').add({name:an})).id;
  const pid=projs.find(d=>d.data().orgId===oid&&norm(d.data().name)===norm(c.proyecto||c.titulo))?.id||(await db.collection('projects').add({name:c.proyecto||c.titulo,orgId:oid})).id;
  for(const r of win){const ref=db.doc('assignments/'+r.u),cur=(await ref.get()).data()?.projectIds||[];
    if(!cur.includes(pid))await ref.set({projectIds:[...cur,pid]});
    await db.doc('members/'+r.u).set({name:r.v.nombre})}
}
/* ---- Administración ---- */
const val=id=>document.getElementById(id)?.value??'';
function rGest(){
  const e=edit&&conv(edit);
  const pairs=S.conv.flatMap(c=>(c.ambitos||[]).map(a=>[c.id+'|'+a.id,c.titulo+' · '+a.nombre]));
  if(!qSel&&pairs.length)qSel=pairs[0][0];
  const [qc,qa]=qSel.split('|'),qs=S.q.filter(q=>q.convId===qc&&q.amb===qa);
  return `<article class="card"><h2>${e?'Editar convocatoria':'Nueva convocatoria'}</h2><div class="f">
    <input type="text" id="g-t" placeholder="Título (p. ej. Administrativo/a 2027)" value="${esc(e?.titulo)}">
    <div class="g2"><input type="text" id="g-ar" placeholder="Área" value="${esc(e?.area)}" style="margin-bottom:8px"><input type="text" id="g-p" placeholder="Proyecto" value="${esc(e?.proyecto)}"><input type="number" id="g-n" min="1" placeholder="Nº de plazas" value="${e?.plazas||''}"></div>
    <div><label for="g-c">Fecha de cierre</label><input type="date" id="g-c" value="${esc(e?.cierre)}"></div>
    <div><label for="g-rol">Rol que concede la plaza</label><select id="g-rol">${[['colaborador','Colaborador/a'],['direccion','Dirección de departamento'],['secretaria','Secretaría'],['vicepresidencia','Vicepresidencia'],['administracion','Administración']].filter(([v])=>v!=='administracion'||isPres||e?.rolConcedido==='administracion').map(([v,l])=>`<option value="${v}"${(e?.rolConcedido||'colaborador')===v?' selected':''}>${l}</option>`).join('')}</select><p class="meta" style="margin:4px 0 0">Quien obtenga plaza recibe este rol además del de aspirante. Puede tener varios a la vez.${isPres?'':' Solo presidencia puede crear convocatorias que concedan Administración.'}</p></div>
    <div><label for="g-pen">Penalización por invalidación (puntos que resta en la selección)</label><input type="number" id="g-pen" min="0" step="0.5" value="${e?.penaliza??1}"></div>
    <div><label for="g-r">Requisitos (uno por línea)</label><textarea id="g-r" rows="3">${esc((e?.requisitos||[]).join('\n'))}</textarea></div>
    <div><label for="g-a">Ámbitos de las pruebas (uno por línea)</label><textarea id="g-a" rows="3">${esc((e?.ambitos||[]).map(a=>a.nombre).join('\n'))}</textarea></div>
  </div><button class="btn ok" data-act="gsave">Guardar convocatoria</button> ${e?'<button class="btn sec" data-act="gcancel">Cancelar</button>':''}</article>
  ${S.conv.map(c=>`<article class="card"><b>${esc(c.titulo)}</b> <span class="chip ${c.estado==='abierta'?'c-ok':'c-mut'}">${c.estado}</span><div class="meta">${esc(c.proyecto)} · ${c.plazas} plaza(s) · ${esc(c.cierre||'sin cierre')}</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"><button class="btn sm sec" data-act="gedit" data-id="${c.id}">Editar</button><button class="btn sm sec" data-act="gtoggle" data-id="${c.id}">${c.estado==='abierta'?'Cerrar':'Reabrir'}</button><button class="btn sm bad" data-act="gdel" data-id="${c.id}">Eliminar</button></div></article>`).join('')}
  <article class="card"><h2>Banco de preguntas</h2>${pairs.length?`<div class="f"><select id="g-qs" aria-label="Convocatoria y ámbito">${pairs.map(([v,t])=>`<option value="${esc(v)}" ${v===qSel?'selected':''}>${esc(t)}</option>`).join('')}</select>
    <textarea id="g-qt" rows="2" placeholder="Enunciado de la pregunta"></textarea>
    <textarea id="g-qo" rows="3" placeholder="Opciones, una por línea (vacío = respuesta corta)"></textarea>
    <input type="text" id="g-qk" placeholder="Correcta: nº de opción (1, 2…) o texto de la respuesta corta"></div><button class="btn ok" data-act="qadd">Añadir pregunta</button>
    <h3>Pruebas predefinidas</h3><div class="f"><select id="g-pre" aria-label="Prueba predefinida">${Object.entries(PREDEF).map(([k,v])=>`<option value="${k}">${esc(v.nombre)}</option>`).join('')}</select><div><button class="btn" data-act="qpre">Cargar en el ámbito seleccionado</button></div></div>
    <h3>Importar pruebas (JSON)</h3><textarea id="g-j" rows="5" placeholder='{"preguntas":[{"tipo":"opciones","texto":"…","opciones":["A","B"],"correcta":1}]}'></textarea>
    <div style="margin-top:8px"><button class="btn" data-act="qimp">Importar en el ámbito seleccionado</button></div>
    <details style="margin-top:8px"><summary class="meta">Prompt para generar la prueba con una IA</summary><pre class="p">${esc(PROMPT_IA)}</pre></details>`:'<div class="meta">Crea primero una convocatoria con ámbitos.</div>'}
    ${qs.map(q=>`<div class="row"><span>${esc(q.texto)} <span class="meta">${q.opciones?.length?q.opciones.length+' opciones':'resp. corta'}</span></span><button class="btn sm bad" data-act="qdel" data-id="${q.id}">Eliminar</button></div>`).join('')}</article>`;
}
document.addEventListener('change',e=>{if(e.target.id==='g-qs'){qSel=e.target.value;render()}
  const mi=e.target.closest('[data-mer]');if(mi&&isAdmin){const [u,c]=mi.dataset.mer.split('|'),p=parseFloat(mi.value)||0;
    w(async()=>{await db.doc(`notas/${u}/mer/${c}`).set({pts:p});const v=ADM[u],o=v.mer.find(x=>x.id===c);o?o.pts=p:v.mer.push({id:c,pts:p});selRender()},'Méritos guardados')}});
async function adminAct(act,id,a){
  const now=new Date().toISOString();
  if(act==='gsave'){const t=val('g-t').trim(),n=parseInt(val('g-n'))||0;if(!t||n<1)return toast('Indica título y número de plazas');
    const amb=lines(val('g-a')).map(x=>({id:slug(x),nombre:x}));if(!amb.length)return toast('Añade al menos un ámbito');
    const prev=edit&&conv(edit),cid=edit||'c'+Date.now().toString(36);
    await w(()=>db.doc('convocatorias/'+cid).set({titulo:t,area:val('g-ar').trim(),proyecto:val('g-p').trim(),plazas:n,cierre:val('g-c'),rolConcedido:val('g-rol')||'colaborador',penaliza:Math.max(0,parseFloat(val('g-pen'))||0),requisitos:lines(val('g-r')),ambitos:amb,estado:prev?.estado||'abierta',creada:prev?.creada||now}),'Convocatoria guardada');edit=null;render()}
  else if(act==='gedit'){edit=id;render();scrollTo(0,0)}
  else if(act==='gcancel'){edit=null;render()}
  else if(act==='gtoggle'){const c=conv(id);w(()=>db.doc('convocatorias/'+id).update({estado:c.estado==='abierta'?'cerrada':'abierta'}))}
  else if(act==='gdel'){if(!confirm('¿Eliminar la convocatoria? Se conservan los expedientes ya generados.'))return;w(()=>db.doc('convocatorias/'+id).delete(),'Eliminada')}
  else if(act==='qadd'){const [c,am]=val('g-qs').split('|'),t=val('g-qt').trim(),op=lines(val('g-qo')),k=val('g-qk').trim();if(!t||!k)return toast('Indica enunciado y respuesta correcta');
    let key=k;if(op.length){const i=parseInt(k)-1;if(!(i>=0&&i<op.length))return toast('La correcta debe ser un nº entre 1 y '+op.length);key=i}
    const qid='q'+Date.now().toString(36);
    await w(async()=>{await db.doc('questions/'+qid).set({convId:c,amb:am,orden:Date.now(),texto:t,...(op.length?{opciones:op}:{})});await db.doc('keys/'+qid).set({resp:key})},'Pregunta añadida');$('#g-qt').value=$('#g-qo').value=$('#g-qk').value=''}
  else if(act==='qdel')w(async()=>{await db.doc('questions/'+id).delete();await db.doc('keys/'+id).delete()},'Pregunta eliminada');
  else if(act==='qimp')importJSON();
  else if(act==='qpre'){const [c,am]=val('g-qs').split('|');importArr(PREDEF[val('g-pre')].preguntas,c,am)}
  else if(act==='sload'){ADM=null;render()}
  else if(act==='scorr'){await autocorregir();ADM=null;render()}
  else if(act==='sclear'){await w(()=>db.doc(`aspirantes/${a.dataset.u}/intentos/${id}`).delete(),'Invalidación anulada: puede repetir la prueba');ADM=null;render()}
  else if(act==='sadj')adjudicar();
  else if(act==='tosel'){selC=id;view='sel';render()}
}
async function loadAll(){
  const g=async p=>(await db.collection(p).get()).docs.map(d=>({id:d.id,...d.data()})),out={};
  const asp=(await db.collection('aspirantes').get()).docs;
  if(db.group){
    // Seis consultas en total, sea cual sea el número de aspirantes.
    const keys=['inscripciones','intentos','notas','mer','res'];
    const groups=await Promise.all(keys.map(k=>db.group(k)));
    const by=keys.map(()=>new Map());
    groups.forEach((rows,k)=>rows.forEach(r=>{const m=by[k];if(!m.has(r.dip))m.set(r.dip,[]);m.get(r.dip).push({id:r.document_id,...(r.payload||{})})}));
    asp.forEach(a=>{const [insc,int,notas,mer,res]=by.map(m=>m.get(a.id)||[]);out[a.id]={nombre:a.data().nombre||'Aspirante',insc,int,notas,mer,res}});
  }else{
    await Promise.all(asp.map(async a=>{const i=a.id;
      const [insc,int,notas,mer,res]=await Promise.all([g(`aspirantes/${i}/inscripciones`),g(`aspirantes/${i}/intentos`),g(`notas/${i}/r`),g(`notas/${i}/mer`),g(`notas/${i}/res`)]);
      out[i]={nombre:a.data().nombre||'Aspirante',insc,int,notas,mer,res}}));
  }
  ADM=out;
}
function ranking(c){
  const pen=c.penaliza??1;
  return Object.entries(ADM).filter(([,v])=>v.insc.some(i=>i.id===c.id)).map(([u,v])=>{
    const ints=v.int.filter(i=>i.convId===c.id),inv=ints.filter(i=>i.estado==='invalidado'),sent=ints.filter(i=>i.estado==='enviado'),nt=v.notas.filter(n=>n.convId===c.id),sa=new Set(sent.map(i=>i.amb));
    const nota=nt.reduce((x,n)=>x+n.nota,0),max=nt.reduce((x,n)=>x+n.max,0),mer=v.mer.find(m=>m.id===c.id)?.pts||0,p=pen*inv.length;
    return {u,v,ints,inv,pend:sent.length-nt.length,faltan:(c.ambitos||[]).filter(a=>!sa.has(a.id)).length,nota,max,mer,pen:p,total:nota+mer-p,res:v.res.find(r=>r.id===c.id)?.estado}
  }).sort((a,b)=>b.total-a.total);
}
function selRender(){
  const m=$('#m');if(view!=='sel')return;
  if(!selC||!conv(selC))selC=S.conv[0]?.id||null;
  if(!selC)return m.innerHTML='<div class="empty">Aún no hay convocatorias. Créalas en Gestionar.</div>';
  if(!ADM){m.innerHTML='<div class="empty">Cargando expedientes…</div>';loadAll().then(selRender).catch(e=>{m.innerHTML='<div class="empty">No se pudieron cargar los expedientes.</div>';console.error(e)});return}
  const c=conv(selC),rk=ranking(c);
  m.innerHTML=`<div class="f"><select id="sel-c" aria-label="Convocatoria">${S.conv.map(x=>`<option value="${x.id}" ${x.id===selC?'selected':''}>${esc(x.titulo)}</option>`).join('')}</select></div>
  <div class="meta" style="margin-bottom:8px">${rk.filter(r=>r.res==='plaza').length} de ${c.plazas} plazas adjudicadas${c.plazas>rk.filter(r=>r.res==='plaza').length?' · '+(c.plazas-rk.filter(r=>r.res==='plaza').length)+' pendiente(s)':''}</div>
  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px"><button class="btn sm sec" data-act="sload">Actualizar</button><button class="btn sm sec" data-act="scorr">Corregir pendientes</button>${isPres?`<button class="btn sm ok" data-act="sadj">Adjudicar plazas</button>`:''}</div>
  ${rk.length?`<article class="card tw"><table><thead><tr><th>Aspirante</th><th>Pruebas</th><th>Méritos</th><th>Total</th><th>Resolución</th></tr></thead><tbody>${rk.map((r,i)=>`<tr><td><b>${i+1}. ${esc(r.v.nombre)}</b><details><summary class="meta">Expediente</summary>${r.ints.map(t=>{const a=(c.ambitos||[]).find(x=>x.id===t.amb),n=r.v.notas.find(x=>x.id===t.id);
      return `<div class="meta">${esc(a?.nombre||t.amb)} · ${fdate(t.at)} · ${t.estado==='invalidado'?'<b style="color:var(--red)">Invalidada: '+esc(t.motivo)+'</b> <button class="btn sm bad" data-act="sclear" data-id="'+t.id+'" data-u="'+r.u+'">Anular</button>':n?'Nota '+n.nota+'/'+n.max:'Pendiente'}</div>`}).join('')||'<div class="meta">Sin pruebas realizadas</div>'}</details></td>
    <td>${r.nota}/${r.max}<div class="meta">${r.pend?r.pend+' pend. · ':''}${r.inv.length?r.inv.length+' invalid. (−'+r.pen+') · ':''}${r.faltan>0?r.faltan+' sin hacer':''}</div></td>
    <td><input type="number" step="0.5" data-mer="${r.u}|${c.id}" value="${r.mer}" style="width:80px" aria-label="Méritos"></td><td><b>${r.total}</b></td>
    <td>${r.res?`<span class="chip ${RES[r.res][1]}">${RES[r.res][0]}</span>`:'<span class="meta">—</span>'}</td></tr>`).join('')}</tbody></table></article>`:'<div class="empty">Nadie inscrito en esta convocatoria.</div>'}`;
  $('#sel-c').onchange=e=>{selC=e.target.value;selRender()};
}
async function adjudicar(){
  if(!isPres)return toast('Solo la presidencia puede adjudicar plazas');
  const c=conv(selC),rk=ranking(c);if(!rk.length)return toast('No hay aspirantes inscritos');
  if(rk.some(r=>r.pend>0))return toast('Hay pruebas sin corregir: pulsa «Corregir pendientes»');
  const fijos=rk.filter(r=>r.res==='plaza').length,libres=rk.filter(r=>r.res!=='plaza'),quedan=Math.max(0,c.plazas-fijos);
  if(!quedan)return toast('Todas las plazas ya están adjudicadas');
  if(!libres.length)return toast('No hay aspirantes sin plaza a quienes adjudicar');
  const asig=Math.min(quedan,libres.length),vac=quedan-asig,inc=libres.filter(r=>r.faltan>0).length;
  if(!confirm(`Se adjudicarán ${asig} plaza(s) por puntuación (con penalizaciones).${vac?` Como hay menos aspirantes que plazas, ${vac} plaza(s) quedarán pendientes.`:' El resto quedará en reserva.'} ${inc?inc+' aspirante(s) con pruebas sin completar puntúan 0 en ellas. ':''}¿Continuar?`))return;
  let n=0;
  await w(async()=>{for(const r of libres)await db.doc(`notas/${r.u}/res/${c.id}`).set({estado:n++<asig?'plaza':'reserva',total:r.total,at:new Date().toISOString()});
    await provisionar(c,libres.slice(0,asig));await db.doc('convocatorias/'+c.id).update({adjudicadas:fijos+asig})},'Resolución publicada'+(vac?` · ${vac} plaza(s) pendiente(s)`:''));
  ADM=null;render();
}

/* ---- Autocorrección automática (activa mientras una sesión de administración tiene Atrio abierta) ---- */
let KEYS=null,QS=null,KT=0;const graded=new Set();
async function loadKeys(){if(KEYS&&Date.now()-KT<30000)return;KEYS={};QS={};
  (await db.collection('keys').get()).docs.forEach(d=>KEYS[d.id]=d.data().resp);(await db.collection('questions').get()).docs.forEach(d=>QS[d.id]=d.data());KT=Date.now()}
async function gradeIntento(u,id,i){
  if(graded.has(id))return false;graded.add(id);
  try{await loadKeys();let ok=0,max=0;
    Object.entries(i.respuestas||{}).forEach(([qid,v])=>{if(!(qid in KEYS))return;max++;const q=QS[qid],k=KEYS[qid];if(q?.opciones?.length?String(v)===String(k):norm(v)===norm(k))ok++});
    await db.doc(`notas/${u}/r/${id}`).set({nota:ok,max,at:new Date().toISOString(),convId:i.convId,amb:i.amb});return true}
  catch(e){graded.delete(id);console.error(e);return false}
}
async function autocorregir(){
  if(!isAdmin)return;if(!ADM)await loadAll();let n=0;
  for(const [u,v] of Object.entries(ADM))for(const i of v.int)if(i.estado==='enviado'&&!v.notas.some(x=>x.id===i.id)&&await gradeIntento(u,i.id,i))n++;
  toast(n?n+' prueba(s) corregida(s)':'No hay pruebas pendientes');
}
/* ---- Panel de presidencia ---- */
function presRender(){
  const m=$('#m');if(view!=='pres')return;
  if(!ADM){m.innerHTML='<div class="empty">Cargando datos del sistema…</div>';loadAll().then(presRender).catch(e=>console.error(e));return}
  const rows=S.conv.map(c=>{const rk=ranking(c);return {c,ins:rk.length,done:rk.filter(r=>r.faltan===0).length,inv:rk.reduce((x,r)=>x+r.inv.length,0),pend:rk.reduce((x,r)=>x+r.pend,0),adj:rk.filter(r=>r.res==='plaza').length}});
  const T=k=>rows.reduce((x,r)=>x+r[k],0),ab=S.conv.filter(c=>c.estado==='abierta').length,pl=S.conv.reduce((x,c)=>x+(c.plazas||0),0);
  const rec=Object.values(ADM).flatMap(v=>v.int.filter(i=>i.estado==='invalidado').map(i=>({n:v.nombre,...i}))).sort((a,b)=>String(b.at).localeCompare(a.at)).slice(0,8);
  const K=(n,l)=>`<div class="kpi"><b>${n}</b><span class="meta">${l}</span></div>`;
  m.innerHTML=`<div class="kpis">${K(ab,'convocatorias abiertas')}${K(T('ins'),'inscripciones')}${K(T('pend'),'pruebas sin corregir')}${K(T('inv'),'invalidaciones')}${K(T('adj')+'/'+pl,'plazas adjudicadas')}</div>
  <article class="card tw"><h2>Convocatorias</h2>${rows.length?`<table><thead><tr><th>Convocatoria</th><th>Inscritos</th><th>Completos</th><th>Invalid.</th><th>Plazas</th><th></th></tr></thead><tbody>${rows.map(r=>`<tr><td><b>${esc(r.c.titulo)}</b><div class="meta">${esc(r.c.proyecto)} · <span class="chip ${r.c.estado==='abierta'?'c-ok':'c-mut'}">${r.c.estado}</span></div></td><td>${r.ins}</td><td>${r.done}</td><td>${r.inv}</td><td>${r.adj}/${r.c.plazas}</td>
  <td><button class="btn sm sec" data-act="tosel" data-id="${r.c.id}">Selección</button> <button class="btn sm sec" data-act="gtoggle" data-id="${r.c.id}">${r.c.estado==='abierta'?'Cerrar':'Reabrir'}</button></td></tr>`).join('')}</tbody></table>`:'<div class="meta">Sin convocatorias.</div>'}</article>
  <article class="card"><h2>Invalidaciones recientes</h2>${rec.length?rec.map(r=>`<div class="row"><span><b>${esc(r.n)}</b> <span class="meta">${esc(conv(r.convId)?.titulo||'')} · ${fdate(r.at)}</span></span><span class="chip c-bad">${esc(r.motivo)}</span></div>`).join(''):'<div class="meta">Ninguna.</div>'}</article>
  <button class="btn sec" data-act="sload">Actualizar datos</button>`;
}

async function seed(){
  const cid='c2027-ejemplo',id=n=>cid+'_'+n;
  await w(async()=>{
    await db.doc('convocatorias/'+cid).set({titulo:'Administrativo/a · Convocatoria de ejemplo',proyecto:'Proyecto de ejemplo',plazas:2,estado:'abierta',cierre:'2027-12-31',creada:new Date().toISOString(),requisitos:['Mayor de 18 años','Disponibilidad para trabajar en el proyecto'],ambitos:[{id:'atencion',nombre:'Atención al público'},{id:'gestion',nombre:'Gestión documental'}]});
    const Q=[['atencion',1,'¿Cuál es la primera actitud al atender a una persona que llega con una queja?',['Escuchar sin interrumpir','Derivarla a otro compañero','Explicar el reglamento'],0],
      ['atencion',2,'Escribe una palabra: ¿qué valor es clave al tratar con el público? (respeto)',null,'respeto'],
      ['gestion',1,'¿Qué debe llevar toda factura registrada?',['Fecha y número','Solo el importe','Solo el nombre'],0],
      ['gestion',2,'¿En qué formato se archiva un documento para conservarlo de forma estable? (pdf)',null,'pdf']];
    for(const [amb,o,t,op,k] of Q){const qid=id(amb+o);
      await db.doc('questions/'+qid).set({convId:cid,amb,orden:o,texto:t,...(op?{opciones:op}:{})});
      await db.doc('keys/'+qid).set({resp:k})}
  },'Convocatoria de ejemplo cargada');
}

let databaseSchemaWarningShown=false;
// Aviso sin conexión: los datos se actualizan solos al volver.
function syncOnline(){
  let bar=document.querySelector('.offline-banner');
  if(navigator.onLine){bar?.remove();return}
  if(bar)return;
  bar=document.createElement('div');bar.className='offline-banner';bar.setAttribute('role','status');
  bar.textContent='Sin conexión. Lo que ves puede no estar al día y los cambios no se guardarán hasta que vuelvas a conectarte.';
  document.body.prepend(bar);
}
window.addEventListener('online',syncOnline);window.addEventListener('offline',syncOnline);syncOnline();
const ERR_MSG={
  forbidden:'No tienes permiso para realizar esta acción.',
  forbidden_origin:'La petición no se ha podido verificar. Recarga la página e inténtalo de nuevo.',
  missing_session:'Tu sesión ha caducado. Vuelve a entrar con PlacetaID.',
  invalid_session:'Tu sesión ha caducado. Vuelve a entrar con PlacetaID.',
  document_too_large:'Los datos son demasiado grandes para guardarlos.',
  record_too_large:'Los datos son demasiado grandes para guardarlos.',
  records_unavailable:'Nexe no está disponible en este momento. Inténtalo más tarde.',
  audit_unavailable:'No se ha podido registrar la operación, así que no se ha guardado nada.',
  acceptance_receipt_invalid:'La firma del convenio no es válida. Vuelve a firmarlo.',
  acceptance_text_required:'Falta el texto del convenio. Vuelve a firmarlo.',
  database_schema_missing:'Falta instalar la base de datos de Nexe. Pide a Administración que aplique la migración.'
};
// Motor de datos. Una sola consulta periódica por colección, compartida por todas
// las vistas que la usan; solo avisa a la interfaz cuando los datos cambian, se
// pausa con la pestaña oculta, se refresca al momento tras cada escritura y
// espera cada vez más tras un error.
const POLL_MS=8000,POLL_MAX_MS=60000;
let sessionExpiredShown=false;
function showSessionExpired(){
  if(sessionExpiredShown)return;sessionExpiredShown=true;
  const bar=document.createElement('div');bar.className='session-banner';bar.setAttribute('role','alert');
  bar.innerHTML='<span>Tu sesión ha caducado. Los cambios no se guardarán hasta que vuelvas a entrar.</span><a class="btn ok sm" href="/api/placetaid-login">Volver a entrar</a>';
  document.body.prepend(bar);
}
function createApiAdapter(profile){
  const subs=new Map();
  const request=async(method,params,data)=>{
    const response=await fetch('/api/nexe-records?'+new URLSearchParams(params).toString(),{
      method,
      headers:method==='GET'?{}:{'Content-Type':'application/json'},
      ...(method==='GET'?{}:{body:JSON.stringify(data===undefined?{}:{data})}),
      credentials:'same-origin',cache:'no-store'
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok){
      if(response.status===401){showSessionExpired();subs.forEach(sub=>clearTimeout(sub.timer))}
      const error=new Error(ERR_MSG[result.error]||'No se pudo completar la operación. Inténtalo de nuevo.');
      error.code=result.error;
      error.status=response.status;
      throw error;
    }
    return result;
  };
  const api=async(method,path,id,data)=>{
    const params={path};if(id)params.id=id;
    const result=await request(method,params,data);
    if(method!=='GET')touch(path);
    return result.data;
  };
  const docSnapshot=row=>({id:row.document_id,data:()=>row.payload||{}});
  const notify=(sub,listener)=>{
    const snap={docs:JSON.parse(sub.last).map(docSnapshot)};
    for(const l of listener?[listener]:sub.listeners){try{l.cb(snap)}catch(error){console.error('Nexe render failed:',error)}}
  };
  const refresh=async sub=>{
    if(!sub.listeners.size)return;
    if(sub.running){sub.dirty=true;return}
    sub.running=true;clearTimeout(sub.timer);
    let delay=POLL_MS;
    try{
      const text=JSON.stringify(await api('GET',sub.path));
      sub.failures=0;
      if(text!==sub.last){sub.last=text;notify(sub)}
    }catch(error){
      sub.failures++;
      delay=Math.min(POLL_MAX_MS,POLL_MS*2**sub.failures);
      if(error.status===401)delay=null;
      else if(error.code==='database_schema_missing'){
        delay=null;
        if(!databaseSchemaWarningShown){databaseSchemaWarningShown=true;toast('Falta instalar la base de datos de Nexe. Pide a Administración ejecutar supabase/schema.sql y las migraciones de supabase/migrations.')}
      }else sub.listeners.forEach(l=>l.onError?l.onError(error):console.error('Nexe collection subscription failed:',error));
    }finally{
      sub.running=false;
      if(sub.dirty){sub.dirty=false;delay=0}
      if(delay!==null&&sub.listeners.size&&!document.hidden&&!sessionExpiredShown)sub.timer=setTimeout(()=>refresh(sub),delay);
    }
  };
  function touch(path){const sub=subs.get(path);if(sub)void refresh(sub)}
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)subs.forEach(sub=>clearTimeout(sub.timer));
    else if(!sessionExpiredShown)subs.forEach(sub=>void refresh(sub));
  });
  window.addEventListener('online',()=>{if(!sessionExpiredShown)subs.forEach(sub=>void refresh(sub))});
  const collection=path=>({
    get:async()=>({docs:(await api('GET',path)).map(docSnapshot)}),
    add:async data=>{
      const id=crypto.randomUUID();
      await api('PUT',path,id,data);
      return {id};
    },
    onSnapshot:(cb,onError)=>{
      let sub=subs.get(path);
      if(!sub){sub={path,listeners:new Set(),last:null,timer:null,running:false,dirty:false,failures:0};subs.set(path,sub)}
      const listener={cb,onError};
      sub.listeners.add(listener);
      if(sub.last!==null)notify(sub,listener);else void refresh(sub);
      return()=>{sub.listeners.delete(listener);if(!sub.listeners.size){clearTimeout(sub.timer);subs.delete(path)}};
    }
  });
  return {
    collection,
    // Vuelve a leer una colección ya (tras una operación hecha fuera del adaptador).
    refresh:path=>touch(path),
    // Lectura agrupada (solo administración): inscripciones, intentos, notas, mer, res.
    group:async name=>(await request('GET',{group:name})).data,
    doc:documentPath=>{
      const parts=documentPath.split('/');
      const id=parts.pop();
      const path=parts.join('/');
      return {
        get:async()=>{const row=await api('GET',path,id);return {exists:!!row,id,data:()=>row?.payload||{}}},
        set:data=>api('PUT',path,id,data),
        update:data=>api('PATCH',path,id,data),
        delete:()=>api('DELETE',path,id)
      };
    }
  };
}

function createApiUser(profile){
  return {
    id:async()=>profile.id,
    canEdit:async()=>(profile.roles||[profile.role]).some(r=>r==='administracion'||r==='presidencia'),
    isOwner:async()=>(profile.roles||[profile.role]).includes('presidencia'),
    profiles:async ids=>Object.fromEntries(ids.map(id=>[id,{name:id===profile.id?profile.name:'Aspirante'}]))
  };
}

async function logoutPlacetaid(){
  await fetch('/api/placetaid-logout',{method:'POST',credentials:'same-origin'});
  location.assign('/');
}

(async()=>{
  {
    try{
      if(window.claude?.use){
        db=await window.claude.use('db');
        user=await window.claude.use('user');
      }
    }catch(error){
      console.warn('Nexe host session adapter is unavailable; trying PlacetaID session:',error);
    }
    if(!db||!user){
      try{
        const response=await fetch('/api/placetaid-session',{credentials:'same-origin',cache:'no-store'});
        if(response.ok){
          const session=await response.json();
          if(session.authenticated&&session.user){
            db=createApiAdapter(session.user);
            user=createApiUser(session.user);
            SESSION_USER=session.user;
            CAPS=session.user.capacidades||{};
          }
        }else if(response.status!==401){
          const failure=await response.json().catch(()=>({}));
          const setup={
            supabase_not_configured:'Falta configurar Supabase en el servidor de Nexe.',
            database_schema_missing:'Falta instalar la base de datos de Nexe.'
          }[failure.error];
          if(setup){
            const boot=$('#boot');
            if(boot)boot.innerHTML='<b>'+setup+'</b><br>Pide a Administración que revise la instalación. El estado de cada servicio está en <a href="/api/estado">/api/estado</a>.';
            return;
          }
          throw new Error('No se pudo comprobar tu sesión de Nexe');
        }
      }catch(error){
        console.error('Nexe PlacetaID session initialization failed:',error);
        const boot=$('#boot');
        if(boot)boot.innerHTML='<b>No se pudo comprobar tu sesión.</b><br>Comprueba tu conexión e inténtalo de nuevo.<br><a class="btn ok" href="/api/placetaid-login" style="display:inline-block;margin-top:12px;text-decoration:none">Reintentar con PlacetaID</a>';
        return;
      }
    }
  }
  if(!db||!user){
    db=null;user=null;
    const boot=$('#boot');if(boot)boot.innerHTML='<b>Nexe necesita una sesión de PlacetaID.</b><br>Accede o crea tu cuenta para ver las convocatorias.<br><a class="btn ok" href="/api/placetaid-login" style="display:inline-block;margin-top:12px;text-decoration:none">Entrar con PlacetaID v27</a>';
    return;
  }
  uid=await user.id();isAdmin=await user.canEdit();isPres=await user.isOwner();
  // Sin sesión de Nexe (adaptador del host) las capacidades se derivan de los roles.
  if(!Object.keys(CAPS).length)CAPS={convocatorias:{gestionar:isAdmin},seleccion:{gestionar:isAdmin},presidencia:{panel:isPres}};
  SESSION_USER=SESSION_USER||{name:uid,dip:uid};
  if(!window.claude?.use){
    const sessionLabel=document.createElement('span');
    sessionLabel.className='session-user';
    const nombre=String(SESSION_USER?.name||'').trim();
    const iniciales=(nombre||'N').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase();
    const rol=ROL_TXT[(SESSION_USER?.roles||[]).find(r=>r!=='aspirante')||'aspirante']||'Aspirante';
    sessionLabel.innerHTML=`<span class="avatar" aria-hidden="true">${esc(iniciales)}</span><span class="who-txt"><b>${esc(nombre&&nombre!==uid?nombre:'DIP ••••'+String(uid).slice(-5))}</b><span>${esc(rol)} · ••••${esc(String(uid).slice(-5))}</span></span>`;
    $('#navUser').appendChild(sessionLabel);
    const logoutButton=document.createElement('button');
    logoutButton.type='button';
    logoutButton.textContent='Salir';
    logoutButton.addEventListener('click',()=>void logoutPlacetaid());
    $('#navUser').appendChild(logoutButton);
  }
  try{const p=await user.profiles([uid]),nombre=p[uid]?.name||'Aspirante',actual=await db.doc('aspirantes/'+uid).get();
    // Solo se escribe si el expediente no existe o el nombre ha cambiado: así no se
    // reemplaza el documento ni se añade una entrada de auditoría en cada visita.
    if(!actual.exists)await db.doc('aspirantes/'+uid).set({nombre});
    else if(actual.data().nombre!==nombre)await db.doc('aspirantes/'+uid).update({nombre})}
  catch(error){console.error('Nexe profile initialization failed:',error);toast('Sesión iniciada, pero no se pudo cargar tu perfil. Recarga la página.')}
  const sub=(path,key)=>db.collection(path).onSnapshot(s=>{S[key]=s.docs.map(d=>({id:d.id,...d.data()}));render()},e=>console.error(e));
  sub('convocatorias','conv');sub('questions','q');sub(`aspirantes/${uid}/inscripciones`,'insc');sub(`aspirantes/${uid}/intentos`,'int');sub(`notas/${uid}/r`,'notas');sub(`notas/${uid}/res`,'res');
  render();
})();
