const $=s=>document.querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmt=n=>n==null?'':n.toLocaleString('en-GB');
const usd=n=>!n?'':'$'+Math.round(n).toLocaleString('en-GB');
const niceDate=iso=>{if(!iso)return '';const d=new Date(iso+'T00:00:00');
  return d.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});};

let DATA, M, A, srcName=BAKED.source, importNote='', leadNote='';
Pipeline.configure(BAKED.config);
let sortK='last', sortD=-1, open=new Set();

const FAMILIES=BAKED.config.families||{},GROUPS=BAKED.config.groups||{};
const PRODUCTS=Object.fromEntries(Object.entries(BAKED.config.products||{}).map(([k,v])=>[k.toLowerCase(),v]));
const TINTS=['f-one','f-two','f-both','k-quote','e-active','f-other'];
const famName=f=>(FAMILIES[f]||{}).name||f;
const famTag=f=>`<span class="pill ${TINTS[Object.keys(FAMILIES).indexOf(f)%TINTS.length]||'f-none'}">${esc(famName(f))}</span>`;
const relTag=r=>`<span class="pill ${r==='New'?'r-new':r.includes(' and ')?'r-amc':['r-adc','r-mec'][Object.values(GROUPS).findIndex(g=>r===g+' customer')]||'r-new'}">${esc(r)}</span>`;
const ENGCLS={'Active':'e-active','Demo completed, unpurchased':'e-stall','Single touch':'e-single','Untouched':'e-unt'};
function stc(s){const t=(s||'').toLowerCase();
 if(t.includes('hot'))return 's-hot'; if(t.includes('warm'))return 's-warm';
 if(t.startsWith('purchas'))return 's-won'; if(t.includes('cold'))return 's-cold';
 if(t.includes('lost')||t.includes('invalid')||t.includes('unqual')||t.includes('closed'))return 's-dead';
 return 's-oth';}
const today=()=>new Date(M.built);
function back(n){const d=today();d.setMonth(d.getMonth()-n);return d.toISOString().slice(0,10);}
const days=(a,b)=>(!a||!b)?null:Math.round((new Date(b)-new Date(a))/864e5);

function load(rows,todayISO,name){
  DATA=Pipeline.build(rows,todayISO); M=DATA.meta; A=DATA.accounts; srcName=name; importNote='';
  orphans=[]; leadNote=''; dropped={invalid:new Set(),repeats:0,personal:new Set()};
  A.forEach(a=>a.contacts.forEach(c=>{if(!c.s.length)c.s.push('CRM');}));
  attachSuppressed(BAKED.suppressed);
  applyBakedLeads();
  const gone=dropInvalid(BAKED.suppressed);
  if(gone)leadNote=(leadNote?leadNote+' · ':'')+fmt(gone)+' invalid addresses removed';
  A.forEach(refreshAcc);
  buildHead(); paintSummary(); paintCtx(); initDesigner(); open.clear(); render();
}
function refreshAcc(a){
  const s=new Set(); a.contacts.forEach(c=>c.s.forEach(x=>s.add(x)));
  a.sources=[...s];
  a.unsubc=a.contacts.filter(c=>c.sup==='unsubscribed').length;
  a.supc=a.contacts.filter(c=>c.sup).length;
  a.consc=a.contacts.filter(c=>c.c).length;
}
// Attach suppressed emails to their account with the reason. Invalid addresses are
// removed outright, including any that arrived from the CRM, so nothing shows as
// mailable when it is actually blocked.
function dropInvalid(map){
  const bad=new Set();
  for(const em in map)if(map[em]==='invalid')bad.add(em);
  if(!bad.size)return 0;
  let n=0;
  for(const a of A){
    const before=a.contacts.length;
    a.contacts=a.contacts.filter(c=>{const e=c.e.toLowerCase();if(bad.has(e))dropped.invalid.add(e);return !bad.has(e);});
    n+=before-a.contacts.length;
  }
  const ob=orphans.length;
  orphans=orphans.filter(c=>{const e=c.e.toLowerCase();if(bad.has(e))dropped.invalid.add(e);return !bad.has(e);});
  return n+(ob-orphans.length);
}
function attachSuppressed(map){
  const byK=new Map(A.map(a=>[a.k,a]));
  for(const em in map){
    const reason=map[em];
    if(reason==='invalid')continue;
    const dom=reg(em.split('@')[1]||''); if(!dom)continue;
    const a=byK.get(dom);
    const blank=()=>({e:em,n:'',s:[],un:false,c:'',sup:reason,t:'',pr:'',tr:'',dm:false,it:false});
    if(!a){ // domain not in the CRM: keep it visible with no account rather than hiding it
      if(!orphans.some(c=>c.e.toLowerCase()===em)){const o=blank();o.dom=dom;o.vert='';orphans.push(o);}
      continue;
    }
    const ex=a.contacts.find(c=>c.e.toLowerCase()===em);
    if(ex){if(!ex.sup)ex.sup=reason;}
    else a.contacts.push(blank());
  }
}
/* ---------------- contact grain: one row per email ---------------- */
let grain='company';
let dropped={invalid:new Set(),repeats:0,personal:new Set()}; // left out of every campaign
let orphans=[]; // contacts on personal mailboxes, kept visible but given no account
function allContacts(){
  const out=[];
  for(const a of A)for(const c of a.contacts)out.push({c,a,acc:a.name,dom:a.k,vert:a.vert});
  for(const c of orphans)out.push({c,a:null,acc:'',dom:c.dom||'',vert:c.vert||''});
  return out;
}
function cStatus(c){return c.sup?c.sup:'mailable';}
// a contact passes if its account passes the account-level filters, plus its own
function cPass(l){
  const c=l.c;
  if(l.a){
    if(F.name&&!(l.a.name+' '+l.a.k).toLowerCase().includes(F.name.toLowerCase()))return false;
    if(F.vert&&l.a.vert!==F.vert)return false;
    if(F.rel){if(F.rel==='Lapsed'){if(!l.a.lapsed)return false;}else if(l.a.rel!==F.rel)return false;}
  }else{ // personal mailbox, no account
    if(F.name||F.rel)return false;
    if(F.vert&&l.vert!==F.vert)return false;
  }
  const q=$('#q').value.toLowerCase().trim();
  if(q&&!((c.e+' '+(c.n||'')+' '+(c.t||'')+' '+l.acc+' '+l.dom+' '+c.s.join(' ')).toLowerCase().includes(q)))return false;
  if(F.e&&!c.e.toLowerCase().includes(F.e.toLowerCase()))return false;
  if(F.pn&&!(c.n||'').toLowerCase().includes(F.pn.toLowerCase()))return false;
  if(F.sources&&!c.s.includes(F.sources))return false;
  if(F.role==='Decision maker'&&!c.dm)return false;
  if(F.role==='IT / Security'&&!c.it)return false;
  if(F.role==='Has a title'&&!c.t)return false;
  if(F.st==='Mailable'&&c.sup)return false;
  if(F.st==='Suppressed'&&!c.sup)return false;
  if(F.st==='Unsubscribed'&&c.sup!=='unsubscribed')return false;
  return true;
}
function renderContacts(){
  const rs=allContacts().filter(cPass);
  const key=l=>({e:l.c.e,pn:l.c.n||'',role:l.c.t||'',name:l.acc||l.dom,vert:l.vert||'',
    rel:l.a?l.a.rel:'',sources:l.c.s.join(),st:cStatus(l.c)})[sortK];
  if(cols().some(c=>c[0]===sortK))rs.sort((x,y)=>{const a=key(x)||'',b=key(y)||'';
    return (a>b?1:a<b?-1:0)*sortD;});
  $('#cnt').textContent=`${fmt(rs.length)} contacts`;
  $('#tb2').innerHTML=rs.slice(0,600).map(l=>{
    const c=l.c,st=cStatus(c);
    const cls=c.sup?(c.sup==='unsubscribed'?'s-hot':'s-dead'):'s-won';
    const tags=[c.dm?'<span class="chip src-chip">DM</span>':'',c.it?'<span class="chip src-chip">IT</span>':''].join('');
    const rel=l.a?`${relTag(l.a.rel)}${l.a.lapsed?' <span class="pill r-lap">Lapsed</span>':''}`:'';
    return `<tr><td class="cut">${esc(c.e)}</td><td class="cut">${esc(c.n||'')}</td><td class="sub cut">${esc(c.t||'')}${tags?' '+tags:''}</td>
      <td class="nm">${esc(l.acc||l.dom)}</td><td>${esc(l.vert||'')}</td><td>${rel}</td>
      <td>${c.s.map(s=>`<span class="chip src-chip">${esc(s)}</span>`).join('')}</td>
      <td><span class="st ${cls}">${esc(st)}</span></td></tr>`;}).join('')
    +(rs.length>600?`<tr><td colspan="${CCOLS.length}" class="sub" style="padding:10px">Showing first 600 of ${fmt(rs.length)}. Download CSV has the full set.</td></tr>`:'');
}
function setGrain(g){
  grain=g;
  $('#gCo').classList.toggle('on',g==='company');
  $('#gCt').classList.toggle('on',g==='contact');
  sortK=g==='contact'?'e':'last'; sortD=g==='contact'?1:-1;
  open.clear();buildHead();paintSummary();render();
}
$('#gCo').onclick=()=>setGrain('company');
$('#gCt').onclick=()=>setGrain('contact');
$('#clr').onclick=()=>{F={};$('#q').value='';buildHead();paintSummary();render();};

// personal and shared mailboxes: nobody's company
const PERSONAL=Pipeline.SHARED;
function paintCtx(){$('#ctx').textContent=`${srcName} · data export ${niceDate(M.built)}`
  +(leadNote?' · '+leadNote:'')+(importNote?' · '+importNote:'');}
function paintSummary(){
  const order=['All'].concat(M.verts);
  let cc=null;
  if(grain==='contact'){cc={All:0};allContacts().forEach(l=>{cc.All++;if(l.vert)cc[l.vert]=(cc[l.vert]||0)+1;});}
  $('#sum').innerHTML=order.map(v=>{
    const n=cc?(cc[v]||0):(v==='All'?M.vcount.All:(M.vcount[v]||0));
    const on=(v==='All'&&!F.vert)||v===F.vert;
    return `<button class="sc ${on?'on':''}" data-v="${v==='All'?'':v}"><span class="l">${esc(v)}</span><span class="n">${fmt(n)}</span></button>`;
  }).join('');
  $('#sum').querySelectorAll('.sc').forEach(el=>el.onclick=()=>{
    F.vert=el.dataset.v;open.clear();buildHead();paintSummary();render();});
}

const WIN={'Last 3 months':3,'Last 6 months':6,'Last 12 months':12,'Last 24 months':24};
function pass(a,skipQ){
  const q=skipQ?'':$('#q').value.toLowerCase().trim();
  if(q){const hay=(a.name+' '+a.city+' '+a.k+' '+a.owners.join(' ')+' '+a.rel+(a.lapsed?' lapsed':'')+' '+a.eng+' '+(a.interests||[]).map(famName).join(' ')+' '+(a.reseller||'')+' '+(a.sources||[]).join(' ')+' '+a.prods.map(p=>p[0]).join(' ')).toLowerCase();
    if(!hay.includes(q))return false;}
  if(F.name&&!(a.name+' '+a.k).toLowerCase().includes(F.name.toLowerCase()))return false;
  if(F.vert&&a.vert!==F.vert)return false;
  if(F.rel){if(F.rel==='Lapsed'){if(!a.lapsed)return false;}else if(a.rel!==F.rel)return false;}
  if(F.eng&&a.eng!==F.eng)return false;
  if(F.interests&&!(a.interests||[]).some(f=>famName(f)===F.interests))return false;
  if(F.reseller&&a.reseller!==F.reseller)return false;
  if(F.sources&&!(a.sources||[]).includes(F.sources))return false;
  if(F.supc){if(F.supc==='Has suppressed'?!a.supc:!!a.supc)return false;}
  if(F.unsubc){if(F.unsubc==='Has unsubscribes'?!a.unsubc:!!a.unsubc)return false;}
  if(F.consc){if(F.consc==='Has consent'?!a.consc:!!a.consc)return false;}
  if(F.qv){if(F.qv==='Quoted'?!a.qv:!!a.qv)return false;}
  if(F.rev){if(F.rev==='Won'?!a.rev:!!a.rev)return false;}
  if(!dateOK(a.last,F.last)||!dateOK(a.first,F.first))return false;
  return true;
}
function dateOK(d,f){
  if(!f)return true;
  if(f==='Never')return !d;
  if(f==='Not in 12 months')return !d||d<back(12);
  return !!d&&d>=back(WIN[f]);
}
/* columns: [key, label, isNumeric, filter]
   filter: {t:'text'} free text · {t:'sel',o:fn} dropdown · undefined = no filter */
const SRCOPTS=()=>{const s=new Set();A.forEach(a=>(a.sources||[]).forEach(x=>s.add(x)));
  orphans.forEach(c=>c.s.forEach(x=>s.add(x)));return [...s].sort();};
const DATEOPTS=['Last 3 months','Last 6 months','Last 12 months','Last 24 months','Not in 12 months','Never'];
const COLS=[['name','Account',0,{t:'text'}],['vert','Vertical',0,{t:'sel',o:()=>M.verts}],
  ['rel','Relationship',0,{t:'sel',o:()=>M.rels.concat(['Lapsed'])}],
  ['eng','Engagement',0,{t:'sel',o:()=>M.engs}],
  ['interests','Interested in',0,{t:'sel',o:()=>Object.keys(FAMILIES).map(famName)}],
  ['reseller','Reseller',0,{t:'sel',o:()=>M.resellers}],
  ['qv','Quoted',1,{t:'sel',o:()=>['Quoted','Not quoted']}],
  ['rev','Won',1,{t:'sel',o:()=>['Won','Not won']}],
  ['first','First touch',0,{t:'sel',o:()=>DATEOPTS}],
  ['last','Last touch',0,{t:'sel',o:()=>DATEOPTS}],
  ['spark','Activity',0],['span','Days',1],
  ['supc','Suppressed',1,{t:'sel',o:()=>['Has suppressed','None']}],
  ['unsubc','Unsub',1,{t:'sel',o:()=>['Has unsubscribes','None']}],
  ['consc','Consent',1,{t:'sel',o:()=>['Has consent','None']}],
  ['sources','Source',0,{t:'sel',o:SRCOPTS}]];
const CCOLS=[['e','Email',0,{t:'text'}],['pn','Name',0,{t:'text'}],
  ['role','Title',0,{t:'sel',o:()=>['Decision maker','IT / Security','Has a title']}],
  ['name','Account',0,{t:'text'}],['vert','Vertical',0,{t:'sel',o:()=>M.verts}],
  ['rel','Relationship',0,{t:'sel',o:()=>M.rels.concat(['Lapsed'])}],
  ['sources','Source',0,{t:'sel',o:SRCOPTS}],
  ['st','Status',0,{t:'sel',o:()=>['Mailable','Suppressed','Unsubscribed']}]];
let F={};                       // active per-column filter values, shared across grains
const cols=()=>grain==='contact'?CCOLS:COLS;
function buildHead(){
  const cs=cols();
  $('#hd').innerHTML=cs.map(c=>`<th data-k="${c[0]}" class="${c[2]?'num':''}">${c[1]}<span class="ar"></span></th>`).join('');
  $('#hf').innerHTML=cs.map(c=>{
    const f=c[3],v=F[c[0]]||'';
    if(!f)return '<th></th>';
    if(f.t==='text')return `<th><input data-f="${c[0]}" value="${esc(v)}" placeholder="filter" class="${v?'set':''}"></th>`;
    return `<th><select data-f="${c[0]}" class="${v?'set':''}"><option value="">all</option>`
      +f.o().map(o=>`<option${o===v?' selected':''}>${esc(o)}</option>`).join('')+'</select></th>';
  }).join('');
  $('#hf').querySelectorAll('[data-f]').forEach(el=>{
    const ev=el.tagName==='INPUT'?'input':'change';
    el.addEventListener(ev,()=>{const k=el.dataset.f;F[k]=el.value;
      el.classList.toggle('set',!!el.value);paintSummary();render();});
  });
  $('#hd').querySelectorAll('th').forEach(t=>t.onclick=()=>{const k=t.dataset.k;
    if(sortK===k)sortD*=-1;else{sortK=k;sortD=-1;}paintArrows();render();});
  paintArrows();
}
function paintArrows(){
  $('#hd').querySelectorAll('th').forEach(t=>{
    t.querySelector('.ar').textContent=t.dataset.k===sortK?(sortD>0?' ▲':' ▼'):'';});
}

function spark(a){
  if(!a.months.length)return '<span class="sub">no dated activity</span>';
  const end=today(), keys=[];
  for(let i=23;i>=0;i--){const d=new Date(end);d.setMonth(d.getMonth()-i);keys.push(d.toISOString().slice(0,7));}
  const m=Object.fromEntries(a.months), mx=Math.max(1,...keys.map(k=>m[k]||0));
  return '<span class="yr">'+keys.map(k=>{const v=m[k]||0;
    return `<i class="${v?'hot':''}" style="height:${v?Math.max(3,Math.round(18*v/mx)):1}px" title="${k}: ${v}"></i>`;}).join('')+'</span>';
}
function render(){ grain==='contact'?renderContacts():renderAccounts(); }
function renderAccounts(){
  const rs=A.filter(a=>pass(a));
  rs.sort((x,y)=>{
    let a=x[sortK],b=y[sortK];
    if(sortK==='span'){a=days(x.first,x.last);b=days(y.first,y.last);}
    if(sortK==='prods'){a=x.prods.length;b=y.prods.length;}
    if(sortK==='spark'){a=x.touches;b=y.touches;}
    if(sortK==='interests'){a=(x.interests||[]).join();b=(y.interests||[]).join();}
    if(sortK==='sources'){a=(x.sources||[]).join();b=(y.sources||[]).join();}
    if(a==null&&b==null)return 0; if(a==null)return 1; if(b==null)return -1;
    return (a>b?1:a<b?-1:0)*sortD;});
  $('#cnt').textContent=`${fmt(rs.length)} companies`;
  const show=rs.slice(0,600);
  let h='';
  show.forEach(a=>{
    const sp=days(a.first,a.last);
    h+=`<tr class="acc ${open.has(a.k)?'open':''}" data-k="${esc(a.k)}">
      <td class="nm">${esc(a.name)}<div class="sub">${esc(a.city)}${a.keyBy==='domain'?' · '+esc(a.k):''}</div></td>
      <td>${esc(a.vert)}${a.vertConflict?`<div class="sub warnrow">conflict: ${a.verts.map(esc).join(', ')}</div>`:''}</td>
      <td>${relTag(a.rel)}${a.lapsed?' <span class="pill r-lap">Lapsed</span>':''}</td>
      <td><span class="pill ${ENGCLS[a.eng]||'e-unt'}">${esc(a.eng)}</span></td>
      <td>${(a.interests||[]).map(famTag).join('')}</td>
      <td>${a.reseller?esc(a.reseller):''}</td>
      <td class="num">${usd(a.qv)}</td>
      <td class="num">${usd(a.rev)}</td>
      <td class="num">${a.first||''}${a.firstCreated&&a.first&&a.firstCreated<a.first?`<div class="sub">CRM ${a.firstCreated}</div>`:''}</td>
      <td class="num">${a.last||''}</td>
      <td>${spark(a)}</td>
      <td class="num">${sp==null?'':sp}</td>
      <td class="num">${a.supc||''}</td>
      <td class="num">${a.unsubc||''}</td>
      <td class="num">${a.consc||''}</td>
      <td>${(a.sources||[]).map(s=>`<span class="chip src-chip">${esc(s)}</span>`).join('')}</td></tr>`;
    if(open.has(a.k)) h+=`<tr class="exp"><td colspan="${COLS.length}"><div class="expin">${detail(a)}</div></td></tr>`;
  });
  $('#tb2').innerHTML=h+(rs.length>600?`<tr><td colspan="${COLS.length}" class="sub" style="padding:10px">Showing first 600 of ${fmt(rs.length)}. Download CSV has the full set.</td></tr>`:'');
  $('#tb2').querySelectorAll('tr.acc').forEach(t=>t.onclick=()=>{
    const k=t.dataset.k; open.has(k)?open.delete(k):open.add(k); render();});
}
function detail(a){
  let h='<h4>Products</h4><table class="ptab"><thead><tr><th>Product</th><th>Family</th><th class="num">Tasks</th><th>Status</th><th>Demo</th><th class="num">Quoted</th><th class="num">Won</th><th>Last</th></tr></thead><tbody>';
  a.prods.forEach(p=>{h+=`<tr><td><b>${esc(prodLabel(p[0].toLowerCase()))}</b></td><td>${p[1]?famTag(p[1]):''}</td>
    <td class="num">${p[2]}</td><td>${p[3]?`<span class="st ${stc(p[3])}">${esc(p[3])}</span>`:''}</td>
    <td>${esc(p[4]||'')}</td><td class="num">${usd(p[5])}</td><td class="num">${usd(p[6])}</td><td>${p[7]||''}</td></tr>`;});
  h+='</tbody></table>';
  if(a.contacts&&a.contacts.length){
    h+='<h4>Contacts</h4><table class="ptab"><thead><tr><th>Email</th><th>Name</th><th>Source</th><th>Status</th></tr></thead><tbody>';
    a.contacts.forEach(c=>{
      const st=c.sup?c.sup:(c.c?'consent: '+c.c:'');
      const cls=c.sup?(c.sup==='unsubscribed'?'s-hot':'s-dead'):'s-won';
      h+=`<tr><td>${esc(c.e)}</td><td>${esc(c.n||'')}</td><td class="sub">${esc(c.s.join(', '))}</td>
        <td>${st?`<span class="st ${cls}">${esc(st)}</span>`:''}</td></tr>`;});
    h+='</tbody></table>';
  }
  const marks=[];
  a.demoDates.forEach(d=>marks.push([d,'demo','Demo date']));
  a.quoteDates.forEach(d=>marks.push([d,'quote','Quote sent']));
  a.wonDates.forEach(d=>marks.push([d,'quote','Purchased']));
  a.lostDates.forEach(d=>marks.push([d,'other','Lost']));
  const all=a.ev.concat(marks).sort((x,y)=>x[0]<y[0]?1:-1);
  h+=`<h4>Timeline${a.evCap?` (newest 80 of ${a.touches})`:''}</h4>`;
  h+= all.length? '<div class="tl">'+all.map(e=>
      `<div class="row"><span class="d">${e[0]}</span><span class="k st k-${e[1]}">${e[1]}</span><span class="s">${esc(e[2])}</span></div>`).join('')+'</div>'
    : '<div class="sub">No dated activity.</div>';
  const line1=[`<b>${esc(a.rel)}</b>${a.lapsed?', <b>lapsed</b>':''}`,esc(a.eng),esc(a.status),
    a.reseller?'via '+esc(a.reseller):'',`${a.tasks} CRM task${a.tasks>1?'s':''}`,
    a.owned.length?'owns '+a.owned.map(t=>esc(prodLabel(t))).join(', '):''].filter(Boolean);
  const line2=[a.owners.length?'Owners: '+a.owners.map(esc).join(', '):'',a.profile?esc(a.profile):'',
    a.user?esc(a.user):'',a.src?'First source: '+esc(a.src):'',a.fwd?'sent to reseller':''].filter(Boolean);
  h+=`<div class="sub" style="margin-top:8px">${line1.join(' · ')}</div>`;
  if(line2.length)h+=`<div class="sub" style="margin-top:4px">${line2.join(' · ')}</div>`;
  return h;
}
$('#csv').onclick=()=>{
  if(grain==='contact'){
    const cs=allContacts().filter(cPass);
    dl('contacts.csv',['email','name','title','account','domain','vertical','relationship','sources','status','consent','priority','tier','decision_maker','it_security'],
      cs.map(l=>[l.c.e,l.c.n||'',l.c.t||'',l.acc||'',l.dom,l.vert||'',l.a?l.a.rel+(l.a.lapsed?' (lapsed)':''):'',
        l.c.s.join('|'),cStatus(l.c),l.c.c||'',l.c.pr||'',l.c.tr||'',l.c.dm?'Y':'',l.c.it?'Y':'']));
    return;
  }
  const rs=A.filter(a=>pass(a));
  const head=['account','key','key_by','vertical','vertical_conflict','city','reseller','interested_in','relationship','lapsed','engagement','status',
    'tasks','products','statuses','touches','first_touch','crm_created','last_touch','days_active','demos_done',
    'quoted_usd','won_usd','owned_products','has_revenue','owners','profile','customer_type',
    'first_source','forwarded_to_reseller','suppressed','unsubscribed','with_consent','source'];
  const q=s=>'"'+String(s==null?'':s).replace(/"/g,'""')+'"';
  const lines=[head.join(',')].concat(rs.map(a=>[a.name,a.k,a.keyBy,a.vert,a.vertConflict?a.verts.join('|'):'',
    a.city,a.reseller,(a.interests||[]).map(famName).join('|'),a.rel,a.lapsed?'yes':'',a.eng,a.status,a.tasks,a.prods.map(p=>p[0]+(p[2]>1?'×'+p[2]:'')).join('|'),
    a.prods.map(p=>p[0]+':'+(p[3]||'')).join('|'),a.touches,a.first||'',a.firstCreated||'',a.last||'',
    days(a.first,a.last)??'',a.demoDone,a.qv,a.rev,a.owned.join('|'),a.hasRev?'yes':'',
    a.owners.join('|'),a.profile,a.user,a.src,a.fwd,a.supc||0,a.unsubc||0,a.consc||0,(a.sources||[]).join('|')].map(q).join(',')));
  const b=new Blob([lines.join('\n')],{type:'text/csv'});
  const u=URL.createObjectURL(b), l=document.createElement('a');
  l.href=u; l.download='companies.csv'; l.click(); URL.revokeObjectURL(u);
};
$('#imp').onclick=()=>$('#file').click();
let pendingLeads=null;
function srcColIdx(H){return H.findIndex(h=>h==='source(s)'||h==='source'||h==='sources');}
$('#file').onchange=e=>{
  const f=e.target.files[0]; if(!f)return;
  const r=new FileReader();
  r.onload=()=>{ try{
      const rows=Pipeline.parseCSV(r.result);
      let hi=rows.findIndex(x=>x.some(c=>String(c).trim().toLowerCase()==='email'));
      const H=hi<0?[]:rows[hi].map(c=>String(c).trim().toLowerCase());
      const si=srcColIdx(H);
      // only offer the file's Source column if it actually names data sources
      let own=false;
      if(si>=0){
        const vals=rows.slice(hi+1,hi+400).map(r2=>String(r2[si]||'').trim()).filter(Boolean);
        const ok=vals.filter(v=>v.split(/[+;,/]|\band\b/).map(x=>x.trim().toLowerCase())
          .every(x=>!x||(x in SRC_CANON))).length;
        own=vals.length>0&&ok>=vals.length*0.6;
      }
      pendingLeads={rows,name:f.name,hasOwn:own};
      $('#srcOwn').hidden=!pendingLeads.hasOwn;
      $('#srcNewName').hidden=true;$('#srcOk').hidden=true;$('#srcNewName').value='';
      $('#srcdlg').hidden=false;
    }catch(err){alert('Could not read that CSV: '+err.message);} };
  r.readAsText(f); e.target.value='';
};
$('#srcList').innerHTML=['CRM'].concat(BAKED.config.lead_sources||[]).map(x=>`<button data-src="${esc(x)}">${esc(x)}</button>`).join('');
$('#srcVert').innerHTML=Object.keys(BAKED.config.verticals||{}).concat('Others').map(v=>`<option${v==='Others'?' selected':''}>${esc(v)}</option>`).join('');
document.querySelectorAll('#srcdlg [data-src]').forEach(b=>b.onclick=()=>applySource(b.dataset.src));
$('#srcOwn').onclick=()=>applySource(null);
$('#srcNewBtn').onclick=()=>{$('#srcNewName').hidden=false;$('#srcOk').hidden=false;$('#srcNewName').focus();};
$('#srcOk').onclick=()=>{const v=$('#srcNewName').value.trim();if(v)applySource(v);};
$('#srcCancel').onclick=()=>{pendingLeads=null;$('#srcdlg').hidden=true;};
function applySource(src){
  $('#srcdlg').hidden=true;
  if(!pendingLeads)return;
  const{rows,name}=pendingLeads; pendingLeads=null;
  if(src==='CRM'){load(rows,new Date().toISOString().slice(0,10),name);return;}
  overlayLeads(rows,src,$('#srcVert').value,name);
}
// "CRM + Data Team" -> ["CRM","Data Team"], using the names in config.json
const LEAD_SOURCES=BAKED.config.lead_sources||[];
const SRC_CANON=Object.fromEntries(['CRM'].concat(LEAD_SOURCES).map(x=>[x.toLowerCase(),x]));
function parseSources(v){
  return String(v||'').split(/[+;,/]|\band\b/i).map(s=>s.trim()).filter(Boolean)
    .map(s=>SRC_CANON[s.toLowerCase()]||s);
}
// src=null means: read the per-row Source column in the file.
// silent=true skips the repaint and returns counts, for the baked files at load.
function overlayLeads(rows,src,vert,name,silent){
  let hi=rows.findIndex(r=>r.some(c=>String(c).trim().toLowerCase()==='email'));
  if(hi<0){alert('No Email column found in this file.');return;}
  const H=rows[hi].map(c=>String(c).trim().toLowerCase());
  const col=names=>names.map(n=>H.indexOf(n)).find(i=>i>=0);
  const has=frag=>H.findIndex(h=>h.includes(frag));
  const ei=H.indexOf('email');
  const si=srcColIdx(H);
  const ci=col(['company name','company','institution / employer','institution','organisation','organization','account','employer']);
  const ni=col(['contact name','full name','name']);
  const fi=col(['first name']),li=col(['last name']);
  const ti=col(['title / role','title','role','job title']);
  const ui=H.findIndex(h=>h.includes('unsub')||h.includes('opt out')||h.includes('opt-out'));
  const coi=has('consent'),pri=has('priority'),tri=has('tier'),dmi=has('decision'),iti=H.findIndex(h=>h.includes('it/')||h.includes('security'));
  const NEG=new Set(['','no','n','false','0','subscribed','opted in','opt in']);
  const YES=v=>{const s=String(v||'').trim().toLowerCase();return s==='y'||s==='yes'||s==='true'||s==='1';};
  const byK=new Map(A.map(a=>[a.k,a]));
  const touched=new Set();
  let matched=0,created=0,unsubbed=0,personal=0,already=0,invalid=0;
  for(let i=hi+1;i<rows.length;i++){
    const row=rows[i];
    const em=String(row[ei]||'').trim().toLowerCase();
    if(!em.includes('@'))continue;
    if(BAKED.suppressed[em]==='invalid'){invalid++;dropped.invalid.add(em);continue;}   // junk addresses stay out entirely
    const dom=reg(em.split('@')[1]||'');
    if(!dom)continue;
    const srcs=src===null?parseSources(row[si]):[src];
    if(!srcs.length)srcs.push('Unknown');
    let nm2='';
    if(ni!=null&&row[ni])nm2=String(row[ni]).trim();
    else if(fi!=null||li!=null)nm2=[fi!=null?row[fi]:'',li!=null?row[li]:''].map(x=>String(x||'').trim()).filter(Boolean).join(' ');
    const un=ui>=0&&!NEG.has(String(row[ui]||'').trim().toLowerCase());
    const extra={t:ti!=null&&row[ti]?String(row[ti]).trim():'',
      c:coi>=0?String(row[coi]||'').trim():'',
      pr:pri>=0?String(row[pri]||'').trim():'',
      tr:tri>=0?String(row[tri]||'').trim():'',
      dm:dmi>=0&&YES(row[dmi]),it:iti>=0&&YES(row[iti])};
    // personal mailbox: keep the lead, never create an account for it
    let a=null;
    if(PERSONAL.has(dom)){personal++;dropped.personal.add(em);}
    else{
      a=byK.get(dom);
      if(a){matched++;}
      else{
        const cnm=(ci!=null&&row[ci]?String(row[ci]).trim():'')||dom;
        a={k:dom,name:cnm,keyBy:'domain',vert,vertConflict:0,verts:[],city:'',tasks:0,prods:[],touches:0,
          first:null,firstCreated:null,last:null,months:[],demoDone:0,demoDates:[],wonDates:[],lostDates:[],quoteDates:[],
          qv:0,rev:0,user:'',profile:'',src:'',owners:[],fwd:0,reseller:'',rel:'New',lapsed:false,
          eng:'Untouched',status:'Live',interests:[],owned:[],hasRev:false,families:[],groups:[],hasHot:false,demoScheduled:false,
          contacts:[],sources:[],unsubc:0,consc:0};
        A.push(a);byK.set(dom,a);
        M.vcount.All++;M.vcount[vert]=(M.vcount[vert]||0)+1;
        created++;
      }
    }
    const list=a?a.contacts:orphans;
    let c0=list.find(c=>c.e.toLowerCase()===em);
    if(c0)dropped.repeats++;
    if(!c0){c0={e:em,n:'',s:[],un:false,c:'',sup:'',t:'',pr:'',tr:'',dm:false,it:false};
      if(!a){c0.dom=dom;c0.vert=vert;}
      list.push(c0);}
    srcs.forEach(s=>{if(!c0.s.includes(s))c0.s.push(s);});
    if(nm2&&!c0.n)c0.n=nm2;
    if(extra.c&&!c0.c)c0.c=extra.c;
    if(extra.t&&!c0.t)c0.t=extra.t;
    if(extra.pr&&!c0.pr)c0.pr=extra.pr;
    if(extra.tr&&!c0.tr)c0.tr=extra.tr;
    if(extra.dm)c0.dm=true;
    if(extra.it)c0.it=true;
    if(suppSet.has(em)&&!c0.sup){c0.sup=BAKED.suppressed[em]||'suppressed';already++;}
    if(un&&!c0.un){c0.un=true;if(!c0.sup)c0.sup='unsubscribed';suppSet.add(em);unsubbed++;}
    if(a)touched.add(a);
  }
  touched.forEach(refreshAcc);
  const stats={matched,created,unsubbed,already,personal,invalid};
  if(silent)return stats;
  const parts=[fmt(matched)+' matched',fmt(created)+' new'];
  if(unsubbed)parts.push(fmt(unsubbed)+' unsubscribed');
  if(already)parts.push(fmt(already)+' already suppressed');
  if(personal)parts.push(fmt(personal)+' on personal mailboxes');
  if(invalid)parts.push(fmt(invalid)+' invalid, left out');
  importNote=`${name}: ${parts.join(', ')}`+(src?` (${src})`:'');
  paintCtx();buildHead();paintSummary();open.clear();render();updateNote();
  return stats;
}
// apply every csv baked in from the ./leads folder
function applyBakedLeads(){
  if(!BAKED.leads.length)return;
  let files=0,matched=0,created=0;
  for(const f of BAKED.leads){
    if(!f.text)continue;
    const rows=Pipeline.parseCSV(f.text);
    // the build already decided whether the file's own Source column is provenance
    const s=overlayLeads(rows,f.own?null:(f.src||'Unknown'),f.vert,f.name,true);
    if(!s)continue;
    files++;matched+=s.matched;created+=s.created;
  }
  if(files)leadNote=`${files} lead file${files>1?'s':''}: ${fmt(matched)} matched, ${fmt(created)} new`;
}
$('#q').addEventListener('input',()=>{open.clear();render();});

/* ================= Plan a campaign ================= */
// The rules live in rules.js. This part only draws them.
const PITCHES=BAKED.pitches;
const UK_SLD=new Set(["co","org","ac","sch","gov","nhs","net","plc","ltd","me","mod","police"]);
function reg(d){const p=String(d||'').toLowerCase().split('.').filter(Boolean);if(p.length<2)return d;
  if(p[p.length-1]==='uk'&&p.length>=3&&UK_SLD.has(p[p.length-2]))return p.slice(-3).join('.');return p.slice(-2).join('.');}
let suppSet=new Set(Object.keys(BAKED.suppressed));
let C={owns:[],lacks:[],vert:'',rel:'',eng:'',interest:'',reseller:'',count:'',pitch:'auto',pitchIdx:-1};
let PRODS=[];                                   // [product code, companies owning it], most common first
function buildProducts(){PRODS=Designer.productCounts(A);}
function prodLabel(t){
  if(t.startsWith('group:'))return 'any '+(GROUPS[t.slice(6)]||t.slice(6))+' product';
  if(t.startsWith('family:'))return 'any '+famName(t.slice(7))+' product';
  return (PRODUCTS[t]||{}).name||t;
}
function fillAdders(){
  for(const [sel,key] of [['#cOwnsAdd','owns'],['#cLacksAdd','lacks']]){
    const el=$(sel);el.innerHTML='';
    el.add(new Option(key==='owns'?'Add a product they own':"Add a product they don't own",''));
    const gc=document.createElement('optgroup');gc.label='Any product of a kind';
    Object.keys(GROUPS).map(g=>'group:'+g).concat(Object.keys(FAMILIES).map(f=>'family:'+f))
      .forEach(t=>gc.appendChild(new Option(prodLabel(t),t)));if(gc.children.length)el.appendChild(gc);
    const gp=document.createElement('optgroup');gp.label='Product';
    PRODS.forEach(([t,c])=>gp.appendChild(new Option(prodLabel(t)+'  ('+fmt(c)+')',t)));
    el.appendChild(gp);
  }
}
function chipRow(key){
  const el=$(key==='owns'?'#cOwnsChips':'#cLacksChips');
  el.innerHTML=C[key].map(t=>`<span class="chip-x">${esc(prodLabel(t))}<button data-k="${key}" data-t="${esc(t)}" aria-label="Remove ${esc(prodLabel(t))}">×</button></span>`).join('');
  el.querySelectorAll('button').forEach(b=>b.onclick=()=>{
    C[b.dataset.k]=C[b.dataset.k].filter(x=>x!==b.dataset.t);paintComposer();});
}
const limits=()=>({recent:+$('#dhot').value,quiet:+$('#dfossil').value});
const currentPlan=()=>Designer.plan(A,C,limits(),M.built,suppSet);
function initDesigner(){
  buildProducts();fillAdders();
  const set=(sel,vals,ph)=>{const el=$(sel);el.innerHTML='';el.add(new Option(ph,''));
    vals.forEach(v=>el.add(new Option(v,v)));};
  set('#cVert',M.verts,'Any vertical');
  set('#cRel',M.rels.concat(['Lapsed']),'Any relationship');
  set('#cEng',M.engs,'Any engagement');
  const fi=$('#cInterest');fi.innerHTML='';fi.add(new Option('Any interest',''));Object.keys(FAMILIES).forEach(f=>fi.add(new Option(famName(f),f)));
  set('#cReseller',M.resellers,'Any reseller');
  const an=$('#cCount');an.innerHTML='';an.add(new Option('Any product count',''));
  [['0','No products'],['1','Exactly 1 product'],['2','Exactly 2 products'],['3','3 or more products']]
    .forEach(([v,l])=>an.add(new Option(l,v)));
  const p=$('#cPreset');p.innerHTML='';p.add(new Option('Start from scratch',''));
  PITCHES.forEach((c,i)=>p.add(new Option(c.title+(c.product?'  ('+c.product+')':''),String(i))));
  $('#cPreset').value='0';$('#cPreset').onchange();updateNote();
}
function paintComposer(){
  chipRow('owns');chipRow('lacks');
  $('#cVert').value=C.vert;$('#cRel').value=C.rel;$('#cEng').value=C.eng;
  $('#cInterest').value=C.interest;$('#cReseller').value=C.reseller;$('#cCount').value=C.count;
  const g=Designer.gaps(A,C,PRODS,PITCHES);
  $('#cGaps').innerHTML=g.rows.length
    ? `<div class="gapt">What this group doesn't own yet. Click one to narrow the campaign to it.</div>`
      +g.rows.map(r=>
        `<button class="gapb" data-t="${esc(r.t)}"><span>${fmt(r.n)} of ${fmt(g.base)}</span>`
        +`<b>${esc(prodLabel(r.t))}</b>${r.p?`<div class="gapp">${esc(r.p.title)}</div>`:''}</button>`).join('')
    : (C.owns.length?'':'<div class="gapt">Pick something they own to see what they might need next</div>');
  $('#cGaps').querySelectorAll('.gapb').forEach(b=>b.onclick=()=>{
    C.lacks.push(b.dataset.t);if(C.pitch==='pin')C.pitch='auto';paintComposer();});
  renderPanel();
}
// The extra detail shown beside each left-out company, so the reason can be checked.
function proof(a,why){
  if(why==='won')return a.wonDates.length?'bought '+niceDate(a.wonDates[a.wonDates.length-1]):'';
  if(why==='closed')return a.lostDates.length?'lost '+niceDate(a.lostDates[a.lostDates.length-1]):'';
  return a.last?'last contact '+niceDate(a.last):'no contact on record';
}
function leftOutHTML(p){
  const group=(label,n,items)=>`<details class="why"><summary><b>${esc(label)}</b><span>${fmt(n)}</span></summary><ul>${items.join('')}</ul></details>`;
  const comp=Designer.COMPANY_REASONS.map(([k,label])=>{
    const xs=p.outCompanies.filter(x=>x.why===k);if(!xs.length)return '';
    if(k==='recent')label=`Contacted in the last ${$('#dhot').selectedOptions[0].textContent}`;
    if(k==='quiet')label=`Quiet for over ${$('#dfossil').selectedOptions[0].textContent}`;
    return group(label,xs.length,xs.map(x=>`<li>${esc(x.a.name)}<i>${esc(proof(x.a,k))}</i></li>`));}).join('');
  const by={};p.outPeople.forEach(x=>(by[x.why]=by[x.why]||[]).push(x));
  const ppl=Object.entries(by).sort((a,b)=>b[1].length-a[1].length).map(([why,xs])=>
    group(why[0].toUpperCase()+why.slice(1),xs.length,xs.map(x=>`<li>${esc(x.c.e)}<i>${esc(x.a.name)}</i></li>`))).join('');
  const all=[[dropped.invalid.size,'invalid addresses'],[dropped.personal.size,'people on personal or shared mailboxes'],[dropped.repeats,'repeated rows merged']]
    .filter(x=>x[0]).map(x=>fmt(x[0])+' '+x[1]).join(', ');
  return `<div class="left"><h2>Left out, and why</h2>
    <div class="sub">Click a reason to see the names.</div>
    ${comp?'<h3>Whole companies</h3>'+comp:''}
    ${ppl?'<h3>People at companies you can contact</h3>'+ppl:''}
    ${comp||ppl?'':'<div class="sub" style="margin-top:12px">Nobody was left out of this campaign.</div>'}
    ${all?`<div class="sub" style="margin-top:14px">Kept out of every campaign: ${all}.</div>`:''}</div>`;
}
function renderPanel(){
  const p=currentPlan();
  const K=(v,k)=>`<div><div class="v">${fmt(v)}</div><div class="k">${k}</div></div>`;
  const bits=[];
  if(C.owns.length)bits.push('owns '+C.owns.map(prodLabel).join(' + '));
  if(C.lacks.length)bits.push("doesn't own "+C.lacks.map(prodLabel).join(', '));
  [C.vert,C.rel,C.eng,C.interest&&'interested in '+famName(C.interest),C.reseller].forEach(v=>{if(v)bits.push(v);});
  if(C.count!=='')bits.push($('#cCount').selectedOptions[0].textContent.toLowerCase());
  const hits=Designer.matchPitches(PITCHES,C,prodLabel);
  if(C.pitch==='auto')C.pitchIdx=hits.length?hits[0].i:-1;
  const pitch=C.pitchIdx>=0?PITCHES[C.pitchIdx]:null;
  const why=hits.find(h=>h.i===C.pitchIdx);
  $('#dpanel').innerHTML=`<div style="font-size:16px;font-weight:600">${bits.length?esc(bits.join(' · ')):'Everyone'}</div>
  <div class="sub" style="margin:3px 0 10px">${fmt(p.matched.length)} companies fit this campaign</div>
  <div class="kpi">${K(p.companies.length,p.companies.length===1?'company to contact':'companies to contact')}${K(p.people.length,p.people.length===1?'person to email':'people to email')}${K(p.outCompanies.length,p.outCompanies.length===1?'company left out':'companies left out')}${K(p.outPeople.length,p.outPeople.length===1?'person left out':'people left out')}</div>
  ${p.nobody.length?`<div class="sub" style="margin:-8px 0 14px">${fmt(p.nobody.length)} of the companies to contact ${p.nobody.length>1?'have':'has'} nobody you can email.</div>`:''}
  <div style="margin-bottom:10px"><select id="cPitch" aria-label="Pitch" style="width:100%;max-width:520px"></select></div>
  ${pitch?`<div class="pitchbox">
      <div class="lab">${[pitch.product,why?'fits because: '+why.on:'chosen by you'].filter(Boolean).map(esc).join(' · ')}</div>
      <div style="font-weight:600;margin-bottom:5px">${esc(pitch.title)}</div>${esc(pitch.why)}
      ${pitch.outcome?`<div class="sub" style="margin-top:7px">What they get: ${esc(pitch.outcome)}</div>`:''}</div>`
    :`<div class="pitchbox"><div class="lab">No pitch</div>Nothing in pitches.json fits this group. Pick one above, or add one to the file.</div>`}
  <div class="banner">Check you have consent before you send.</div>
  <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
    <button id="expList" class="pri">Download send list (${fmt(p.people.length)})</button>
    <button id="expAcc">Download companies (${fmt(p.companies.length)})</button>
    <button id="expOut">Download left-out list</button>
  </div>${leftOutHTML(p)}`;
  const ps=$('#cPitch');
  ps.add(new Option(hits.length?'Best fit ('+hits.length+' match'+(hits.length>1?'es':'')+')':'No pitch fits this','auto'));
  if(hits.length){
    const g=document.createElement('optgroup');g.label='Fits this group';
    hits.forEach(h2=>g.appendChild(new Option(PITCHES[h2.i].title,String(h2.i))));ps.appendChild(g);
  }
  const ga=document.createElement('optgroup');ga.label='Everything else';
  PITCHES.forEach((c,i)=>{if(!hits.some(h2=>h2.i===i))ga.appendChild(new Option(c.title,String(i)));});
  ps.appendChild(ga);
  ps.add(new Option('No pitch','none'));
  ps.value=C.pitch==='auto'?'auto':(C.pitch==='none'?'none':String(C.pitchIdx));
  ps.onchange=()=>{const v=ps.value;
    if(v==='auto'){C.pitch='auto';}
    else if(v==='none'){C.pitch='none';C.pitchIdx=-1;}
    else{C.pitch='pin';C.pitchIdx=+v;}
    renderPanel();};
  $('#expAcc').onclick=()=>dl('campaign_companies.csv',['account','domain','vertical','relationship','engagement','interested_in','reseller','owned','last_touch','quoted_usd','won_usd'],
    p.companies.map(a=>[a.name,a.k,a.vert,a.rel+(a.lapsed?' (lapsed)':''),a.eng,(a.interests||[]).map(famName).join('|'),a.reseller||'',a.owned.map(prodLabel).join('|'),a.last||'',a.qv,a.rev]));
  $('#expList').onclick=()=>dl('campaign_sendlist.csv',['account','domain','vertical','campaign','email','name'],
    p.people.map(({a,c})=>[a.name,a.k,a.vert,pitch?pitch.title:'',c.e,c.n||'']));
  $('#expOut').onclick=()=>dl('left_out.csv',['account','domain','left_out','reason','email','name','last_touch'],Designer.leftOutRows(p));
}
function updateNote(){
  $('#dnote').textContent=suppSet.size?fmt(suppSet.size)+' addresses never to contact':'';
}
// wire the composer
['cVert','cRel','cEng','cInterest','cReseller','cCount'].forEach(id=>{
  const key={cVert:'vert',cRel:'rel',cEng:'eng',cInterest:'interest',cReseller:'reseller',cCount:'count'}[id];
  $('#'+id).addEventListener('change',()=>{C[key]=$('#'+id).value;paintComposer();});
});
for(const [sel,key] of [['#cOwnsAdd','owns'],['#cLacksAdd','lacks']]){
  $(sel).addEventListener('change',()=>{const v=$(sel).value;
    if(v&&!C[key].includes(v))C[key].push(v);
    $(sel).value='';paintComposer();});
}
['#dhot','#dfossil'].forEach(s=>$(s).addEventListener('change',renderPanel));
$('#cReset').onclick=()=>{C={owns:[],lacks:[],vert:'',rel:'',eng:'',interest:'',reseller:'',count:'',pitch:'auto',pitchIdx:-1};
  $('#cPreset').value='';paintComposer();};
$('#cPreset').onchange=()=>{
  const i=$('#cPreset').value; if(i==='')return;
  const c=PITCHES[+i]; if(!c)return;
  const w=c.when;
  C.owns=(w.owns||[]).slice();C.lacks=(w.lacks||[]).slice();
  C.rel=w.rel||'';C.eng=w.eng||'';C.vert=w.vert||C.vert;C.interest='';C.reseller='';C.count='';
  C.pitch='pin';C.pitchIdx=+i;paintComposer();};
function dl(name,head,rows){
  const q=s=>'"'+String(s==null?'':s).replace(/"/g,'""')+'"';
  const csv=[head.join(',')].concat(rows.map(r=>r.map(q).join(','))).join('\n');
  const u=URL.createObjectURL(new Blob([csv],{type:'text/csv'})),l=document.createElement('a');
  l.href=u;l.download=name;l.click();URL.revokeObjectURL(u);
}
$('#tabExplore').onclick=()=>setMode('explore');
$('#tabDesign').onclick=()=>setMode('design');
if(BAKED.config.note){$('#note').textContent=BAKED.config.note;$('#note').hidden=false;}
function setMode(m){
  $('#explore').hidden=m!=='explore';$('#designer').hidden=m!=='design';
  $('#tabExplore').classList.toggle('on',m==='explore');
  $('#tabDesign').classList.toggle('on',m==='design');
  if(m==='design')paintComposer();}

$('#dsupp').onclick=()=>$('#dsuppfile').click();
$('#dsuppfile').onchange=e=>{const files=[...e.target.files];let done=0;if(!files.length)return;
  const added={};
  files.forEach(f=>{const r=new FileReader();r.onload=()=>{(r.result.match(/[^\s,;"]+@[^\s,;"]+/g)||[]).forEach(m=>{const em=m.toLowerCase();suppSet.add(em);added[em]='do not contact';});
    if(++done===files.length){attachSuppressed(added);A.forEach(refreshAcc);updateNote();paintComposer();render();}};r.readAsText(f);});e.target.value='';};

// first load, from the data built into the page
load(Pipeline.parseCSV(BAKED.crm), BAKED.today, BAKED.source);
setMode('design');
if(BAKED.config.note){$('#note').textContent=BAKED.config.note;$('#note').hidden=false;}
