const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
let rawRows=[],rows=[],mapping={},sourceLabel='CSV נטען',currentFilter={space:'',room:'',day:'',q:''};

const aliases={
  space:['space','space_name','space_title','workspace','venue','community','community_name'],
  name:['name','user_name','username','display_name','participant','participant_name','member','full_name','user','person'],
  room:['room','room_name','roomname','location','room_title'],
  start:['joined_at','join_time','joined','entered_at','entry_time','start_time','start','created_at','timestamp','local_time'],
  end:['left_at','leave_time','left','exited_at','exit_time','end_time','end','disconnected_at'],
  action:['action','event','event_name','activity','activity_name']
};

function norm(s){return String(s||'').trim().toLowerCase().replace(/[\s\-]+/g,'_')}
function guess(headers,key){
  const ns=headers.map(h=>[h,norm(h)]);
  for(const a of aliases[key]){const hit=ns.find(x=>x[1]===a);if(hit)return hit[0]}
  for(const a of aliases[key]){const hit=ns.find(x=>x[1].includes(a));if(hit)return hit[0]}
  return '';
}
function parseDate(v){
  if(!v)return null;
  const s=String(v).trim();
  let m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if(m)return new Date(+m[1],+m[2]-1,+m[3],+m[4],+m[5],+(m[6]||0));
  m=s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if(m){let y=+m[3];if(y<100)y+=2000;return new Date(y,+m[2]-1,+m[1],+(m[4]||0),+(m[5]||0),+(m[6]||0))}
  const d=new Date(s); return isNaN(d)?null:d;
}
function fmtTime(d){return d?new Intl.DateTimeFormat('he-IL',{hour:'2-digit',minute:'2-digit'}).format(d):'—'}
function fmtDate(d){return d?new Intl.DateTimeFormat('he-IL',{day:'2-digit',month:'2-digit',year:'2-digit'}).format(d):'—'}
function durMin(r){return r?.end?Math.max(0,(r.end-r.start)/60000):0}
function fmtDur(min){if(!isFinite(min)||min<=0)return '0 דק׳';if(min<1)return '<1 דק׳';if(min<60)return Math.round(min)+' דק׳';const h=Math.floor(min/60),m=Math.round(min%60);return m?h+' ש׳ '+m+' דק׳':h+' ש׳'}
function visitDur(r){if(!r.end)return 'לא ידוע';const m=durMin(r);return m<1?'<1 דק׳':fmtDur(m)}
function initials(n){return String(n||'?').trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase()}
function esc(s){return String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m]))}
function dayKey(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}

function fillSelect(id,headers,selected){
  const sel=$(id);
  sel.innerHTML='<option value="">לא זוהה / לא קיים</option>'+headers.map(h=>'<option value="'+esc(h)+'" '+(selected===h?'selected':'')+'>'+esc(h)+'</option>').join('');
}
function setupMapping(data,fileName){
  rawRows=data.filter(r=>Object.values(r).some(v=>String(v||'').trim()));
  if(!rawRows.length)return alert('לא נמצאו שורות בקובץ.');
  sourceLabel=fileName||'CSV';
  const headers=Object.keys(rawRows[0]);
  mapping={
    space:guess(headers,'space'),name:guess(headers,'name'),room:guess(headers,'room'),
    start:guess(headers,'start'),end:guess(headers,'end'),action:guess(headers,'action')
  };
  fillSelect('mapSpace',headers,mapping.space);fillSelect('mapName',headers,mapping.name);
  fillSelect('mapRoom',headers,mapping.room);fillSelect('mapStart',headers,mapping.start);
  fillSelect('mapEnd',headers,mapping.end);fillSelect('mapAction',headers,mapping.action);
  $('emptyState').classList.add('hidden');$('dashboard').classList.add('hidden');
  $('mappingPanel').classList.remove('hidden');$('sourceName').textContent=sourceLabel;
  if(mapping.name&&mapping.room&&mapping.start&&(mapping.end||mapping.action))applyMapping(sourceLabel);
}

function intervalRows(){
  return rawRows.map((r,i)=>{
    const start=parseDate(r[mapping.start]),end=mapping.end?parseDate(r[mapping.end]):null;
    return {id:'i'+i,space:mapping.space?String(r[mapping.space]||'ללא מרחב').trim():'מרחב',
      name:String(r[mapping.name]||'לא ידוע').trim(),room:String(r[mapping.room]||'לא ידוע').trim(),
      start,end,source:'interval',raw:r};
  }).filter(r=>r.start&&r.name&&r.room);
}

function eventRows(){
  const events=rawRows.map((r,i)=>({
    id:i,space:mapping.space?String(r[mapping.space]||'ללא מרחב').trim():'מרחב',
    name:String(r[mapping.name]||'לא ידוע').trim(),room:String(r[mapping.room]||'').trim(),
    at:parseDate(r[mapping.start]),action:String(r[mapping.action]||'').trim(),raw:r
  })).filter(e=>e.at&&e.name);

  const byPerson=new Map();
  for(const e of events){if(!byPerson.has(e.name))byPerson.set(e.name,[]);byPerson.get(e.name).push(e)}
  const visits=[]; let vid=0; const MAX_RELIABLE_MS=12*60*60*1000;

  function push(active,end,reason){
    if(!active)return;
    let reliableEnd=end||null;
    if(reliableEnd&&reliableEnd<active.start)reliableEnd=null;
    if(reliableEnd&&reliableEnd-active.start>MAX_RELIABLE_MS){
      reliableEnd=(active.lastSeen&&active.lastSeen>active.start&&active.lastSeen-active.start<=MAX_RELIABLE_MS)?active.lastSeen:null;
    }
    visits.push({id:'e'+(++vid),space:active.space||'ללא מרחב',name:active.name,room:active.room||'ללא חדר',
      start:active.start,end:reliableEnd,source:'event',closeReason:reason||'',raw:active.raw});
  }

  for(const [name,evs] of byPerson){
    evs.sort((a,b)=>a.at-b.at||a.id-b.id);
    let active=null;
    for(const e of evs){
      const action=e.action.toLowerCase();
      const isEnterRoom=action==='entered room';
      const isJoinSpace=action==='joined the space';
      const isLeaveRoom=action==='left room';
      const isLeaveSpace=action==='left the space';
      const hasRoom=!!e.room;

      if(active&&hasRoom&&e.room===active.room)active.lastSeen=e.at;

      if(isEnterRoom||isJoinSpace){
        if(active){
          if(active.room===e.room&&e.at-active.start<60000){active.lastSeen=e.at;continue}
          const inferredEnd=(e.at-active.lastSeen<=30*60*1000)?e.at:active.lastSeen;
          push(active,inferredEnd,'movement');
        }
        active={name,space:e.space,room:e.room||'ללא חדר',start:e.at,lastSeen:e.at,raw:e.raw};
        continue;
      }

      if(isLeaveRoom){
        if(active&&(!e.room||active.room===e.room)){push(active,e.at,'left_room');active=null}
        continue;
      }
      if(isLeaveSpace){
        if(active){push(active,e.at,'left_space');active=null}
        continue;
      }

      if(hasRoom){
        if(!active){
          active={name,space:e.space,room:e.room,start:e.at,lastSeen:e.at,raw:e.raw};
        }else if(active.room!==e.room){
          const inferredEnd=(e.at-active.lastSeen<=30*60*1000)?e.at:active.lastSeen;
          push(active,inferredEnd,'activity_moved');
          active={name,space:e.space,room:e.room,start:e.at,lastSeen:e.at,raw:e.raw};
        }else active.lastSeen=e.at;
      }
    }
    if(active)push(active,active.lastSeen>active.start?active.lastSeen:null,'open');
  }
  return visits.filter(v=>v.start&&v.name&&v.room);
}

function applyMapping(fileName){
  mapping={space:$('mapSpace').value,name:$('mapName').value,room:$('mapRoom').value,start:$('mapStart').value,end:$('mapEnd').value,action:$('mapAction').value};
  if(!mapping.name||!mapping.room||!mapping.start)return alert('צריך לפחות שם, חדר וזמן.');
  if(!mapping.end&&!mapping.action)return alert('צריך עמודת יציאה, או עמודת אירוע/פעולה של Sparkco.');
  rows=mapping.action?eventRows():intervalRows();
  if(!rows.length)return alert('זיהינו את העמודות, אבל לא הצלחנו לבנות מהן ביקורים. בדקו את מיפוי הזמן והפעולות.');
  $('mappingPanel').classList.add('hidden');$('dashboard').classList.remove('hidden');
  $('sourceName').textContent=(fileName||sourceLabel)+' · '+rawRows.length+' רשומות → '+rows.length+' ביקורים';
  currentFilter={space:'',room:'',day:'',q:''}; populateFilters();render();
}

function getFiltered(){
  return rows.filter(r=>{
    const day=dayKey(r.start);
    return(!currentFilter.space||r.space===currentFilter.space)&&(!currentFilter.room||r.room===currentFilter.room)&&
      (!currentFilter.day||day===currentFilter.day)&&(!currentFilter.q||r.name.toLowerCase().includes(currentFilter.q));
  });
}
function groupPeople(data){
  const map=new Map();
  for(const r of data){
    if(!map.has(r.name))map.set(r.name,{name:r.name,rows:[],spaces:new Set(),rooms:new Set(),first:r.start,last:r.end||r.start,minutes:0,known:0});
    const p=map.get(r.name);p.rows.push(r);p.spaces.add(r.space);p.rooms.add(r.room);
    if(r.start<p.first)p.first=r.start;if((r.end||r.start)>p.last)p.last=r.end||r.start;
    if(r.end){p.minutes+=durMin(r);p.known++}
  }
  return [...map.values()].sort((a,b)=>b.minutes-a.minutes||b.rows.length-a.rows.length);
}
function groupRooms(data){
  const map=new Map();
  for(const r of data){
    const key=r.space+'|||'+r.room;
    if(!map.has(key))map.set(key,{space:r.space,room:r.room,rows:[],people:new Set(),minutes:0,known:0});
    const x=map.get(key);x.rows.push(r);x.people.add(r.name);if(r.end){x.minutes+=durMin(r);x.known++}
  }
  return [...map.values()].sort((a,b)=>b.people.size-a.people.size||b.rows.length-a.rows.length);
}
function groupSpaces(data){
  const map=new Map();
  for(const r of data){
    if(!map.has(r.space))map.set(r.space,{space:r.space,rows:[],people:new Set(),rooms:new Set(),minutes:0});
    const x=map.get(r.space);x.rows.push(r);x.people.add(r.name);x.rooms.add(r.room);if(r.end)x.minutes+=durMin(r);
  }
  return [...map.values()].sort((a,b)=>b.people.size-a.people.size||b.rows.length-a.rows.length);
}
function render(){
  const data=getFiltered(),people=groupPeople(data),rooms=groupRooms(data);
  const contextRows=rows.filter(r=>(!currentFilter.day||dayKey(r.start)===currentFilter.day)&&(!currentFilter.q||r.name.toLowerCase().includes(currentFilter.q)));
  const spaces=groupSpaces(contextRows),known=data.filter(r=>r.end),totalMin=known.reduce((s,r)=>s+durMin(r),0),peopleWithKnown=groupPeople(known).length;
  $('kpiPeople').textContent=people.length;$('kpiVisits').textContent=data.length;$('kpiTime').textContent=fmtDur(totalMin);
  $('kpiAvg').textContent=fmtDur(peopleWithKnown?totalMin/peopleWithKnown:0);$('peopleCount').textContent=people.length;

  $('spacesStrip').innerHTML=spaces.map(s=>`<button class="space-chip ${currentFilter.space===s.space?'active':''}" data-space="${encodeURIComponent(s.space)}"><span>${esc(s.space)}</span><b>${s.people.size}</b><small>${s.rooms.size} חדרים · ${s.rows.length} ביקורים</small></button>`).join('');

  $('peopleList').innerHTML=people.length?people.map(p=>`<div class="person-row" data-person="${encodeURIComponent(p.name)}"><div class="avatar">${esc(initials(p.name))}</div><div class="person-main"><b>${esc(p.name)}</b><span>${p.spaces.size>1?p.spaces.size+' מרחבים · ':''}${p.rooms.size} חדרים · ${p.rows.length} ביקורים</span></div><div class="cell"><small>נכנס/ה</small><b>${fmtDate(p.first)} · ${fmtTime(p.first)}</b></div><div class="cell"><small>נראה/תה לאחרונה</small><b>${fmtDate(p.last)} · ${fmtTime(p.last)}</b></div><div class="cell"><small>זמן מזוהה</small><b>${fmtDur(p.minutes)}</b></div><div class="arrow">‹</div></div>`).join(''):'<div class="empty">אין נתונים בטווח הזה.</div>';

  const maxPeople=Math.max(1,...rooms.map(r=>r.people.size));
  $('roomsList').innerHTML=rooms.map(r=>`<div class="room-row" data-room="${encodeURIComponent(r.room)}" data-room-space="${encodeURIComponent(r.space)}"><div><b>${esc(r.room)}</b><small>${r.people.size} אנשים · ${r.rows.length} ביקורים${currentFilter.space?'':' · '+esc(r.space)}</small><div class="bar"><i style="width:${r.people.size/maxPeople*100}%"></i></div></div><div class="room-stat"><strong>${fmtDur(r.minutes)}</strong><small>זמן מזוהה</small></div></div>`).join('');
  renderHours(data);

  document.querySelectorAll('[data-space]').forEach(el=>el.onclick=()=>{const v=decodeURIComponent(el.dataset.space);currentFilter.space=currentFilter.space===v?'':v;$('spaceFilter').value=currentFilter.space;currentFilter.room='';populateRoomFilter();render()});
  document.querySelectorAll('[data-person]').forEach(el=>el.onclick=()=>openPerson(decodeURIComponent(el.dataset.person)));
  document.querySelectorAll('[data-room]').forEach(el=>el.onclick=()=>openRoom(decodeURIComponent(el.dataset.room),decodeURIComponent(el.dataset.roomSpace)));
}
function renderHours(data){
  const buckets=Array.from({length:24},(_,i)=>({h:i,c:0}));for(const r of data)buckets[r.start.getHours()].c++;
  const visible=buckets.filter(x=>x.c>0);const use=visible.length?visible:buckets.slice(8,20);const max=Math.max(1,...use.map(x=>x.c));
  $('hourChart').style.gridTemplateColumns=`repeat(${use.length},1fr)`;
  $('hourChart').innerHTML=use.map(x=>`<div class="hour-col" title="${x.c} ביקורים"><div class="hour-bar" style="height:${Math.max(4,x.c/max*110)}px"></div><small>${String(x.h).padStart(2,'0')}:00</small></div>`).join('');
}
function openDrawer(title,sub,kpis,items){
  $('drawerContent').innerHTML=`<small class="eyebrow">DETAIL</small><h2>${esc(title)}</h2><div class="sub">${esc(sub)}</div><div class="drawer-kpis">${kpis.map(k=>`<div><small>${esc(k[0])}</small><strong>${esc(k[1])}</strong></div>`).join('')}</div>${items.map(r=>`<div class="visit-item"><div><b>${esc(r.room)}</b><span>${esc(r.space)} · ${fmtDate(r.start)} · ${fmtTime(r.start)}${r.end?'–'+fmtTime(r.end):' · יציאה לא זוהתה'}</span></div><strong>${visitDur(r)}</strong></div>`).join('')}`;
  $('drawerBackdrop').classList.remove('hidden');$('detailDrawer').classList.add('open');$('detailDrawer').setAttribute('aria-hidden','false');
}
function openPerson(name){
  const personRows=getFiltered().filter(r=>r.name===name),p=groupPeople(personRows)[0];if(!p)return;
  openDrawer(p.name,currentFilter.space?'פירוט נוכחות ב־'+currentFilter.space:'פירוט נוכחות במרחבים',
    [['זמן מזוהה',fmtDur(p.minutes)],['חדרים',String(p.rooms.size)],['ביקורים',String(p.rows.length)]],p.rows.sort((a,b)=>b.start-a.start));
}
function openRoom(room,space){
  const roomRows=getFiltered().filter(r=>r.room===room&&r.space===space),x=groupRooms(roomRows)[0];if(!x)return;
  openDrawer(x.room,'פירוט פעילות · '+x.space,[['אנשים',String(x.people.size)],['זמן מזוהה',fmtDur(x.minutes)],['ביקורים',String(x.rows.length)]],x.rows.sort((a,b)=>b.start-a.start));
}
function closeDrawer(){$('drawerBackdrop').classList.add('hidden');$('detailDrawer').classList.remove('open');$('detailDrawer').setAttribute('aria-hidden','true')}
function populateRoomFilter(){
  const room=[...new Set(rows.filter(r=>!currentFilter.space||r.space===currentFilter.space).map(r=>r.room))].sort();
  $('roomFilter').innerHTML='<option value="">כל החדרים</option>'+room.map(x=>'<option '+(currentFilter.room===x?'selected':'')+'>'+esc(x)+'</option>').join('');
  if(currentFilter.room&&!room.includes(currentFilter.room)){currentFilter.room='';$('roomFilter').value=''}
}
function populateFilters(){
  const spaces=[...new Set(rows.map(r=>r.space))].sort(),days=[...new Set(rows.map(r=>dayKey(r.start)))].sort().reverse();
  $('spaceFilter').innerHTML='<option value="">כל המרחבים</option>'+spaces.map(x=>'<option>'+esc(x)+'</option>').join('');
  populateRoomFilter();
  $('dayFilter').innerHTML='<option value="">כל הימים</option>'+days.map(x=>'<option value="'+x+'">'+fmtDate(parseDate(x+' 12:00'))+'</option>').join('');
}
function loadDemo(){
  const names=['נועה לוי','יעל רז','מיכל כהן','דנה שחר','ליאת בר','מירב דור','הילה אדר','שרון לב'],spaces=['מועדון נשות עסקים','קהילת קוד פתוח','The Link'],roomsD=['Member Hub','Spark-Match','Knowledge sharing','The MasterMind Space','Community Board'],day='2026-12-01';
  rawRows=[];
  for(let i=0;i<names.length;i++){const visits=1+(i%3);for(let v=0;v<visits;v++){const h=9+((i*2+v*3)%9),min=(i*7+v*13)%50,dur=18+((i*11+v*17)%55),start=`${day} ${String(h).padStart(2,'0')}:${String(min).padStart(2,'0')}`,endDate=new Date(parseDate(start).getTime()+dur*60000),end=`${day} ${String(endDate.getHours()).padStart(2,'0')}:${String(endDate.getMinutes()).padStart(2,'0')}`;rawRows.push({Space:spaces[(i+v)%spaces.length],Name:names[i],Room:roomsD[(i+v)%roomsD.length],Joined:start,Left:end})}}
  setupMapping(rawRows,'נתוני דוגמה');
}
$('csvFile').addEventListener('change',e=>{const f=e.target.files?.[0];if(!f)return;Papa.parse(f,{header:true,skipEmptyLines:true,transformHeader:h=>String(h||'').replace(/^\uFEFF/,''),complete:r=>setupMapping(r.data,f.name),error:err=>alert('לא הצלחנו לקרוא את הקובץ: '+err.message)})});
$('applyMapping').onclick=()=>applyMapping(sourceLabel);
$('demoBtn').onclick=loadDemo;
$('spaceFilter').onchange=e=>{currentFilter.space=e.target.value;currentFilter.room='';populateRoomFilter();render()};
$('roomFilter').onchange=e=>{currentFilter.room=e.target.value;render()};
$('dayFilter').onchange=e=>{currentFilter.day=e.target.value;render()};
$('searchPeople').oninput=e=>{currentFilter.q=e.target.value.trim().toLowerCase();render()};
$('closeDrawer').onclick=$('drawerBackdrop').onclick=closeDrawer;
if(params.get('embed')==='1'||window.self!==window.top)document.body.classList.add('embed');
if(params.get('demo')==='1')loadDemo();