const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
let rawRows=[],rows=[],mapping={},currentFilter={space:'',room:'',day:'',q:''};
const aliases={
 space:['space','space_name','space_title','workspace','venue','community','community_name'],
 name:['name','user_name','username','display_name','participant','participant_name','member','full_name','user'],
 room:['room','room_name','roomname','location','room_title'],
 start:['joined_at','join_time','joined','entered_at','entry_time','start_time','start','created_at','timestamp'],
 end:['left_at','leave_time','left','exited_at','exit_time','end_time','end','disconnected_at']
};
function norm(s){return String(s||'').trim().toLowerCase().replace(/[\s\-]+/g,'_')}
function guess(headers,key){const ns=headers.map(h=>[h,norm(h)]);for(const a of aliases[key]){const hit=ns.find(x=>x[1]===a);if(hit)return hit[0]}for(const a of aliases[key]){const hit=ns.find(x=>x[1].includes(a));if(hit)return hit[0]}return ''}
function parseDate(v){if(!v)return null;let d=new Date(v);if(!isNaN(d))return d;const m=String(v).match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);if(m){let y=+m[3];if(y<100)y+=2000;d=new Date(y,+m[2]-1,+m[1],+(m[4]||0),+(m[5]||0),+(m[6]||0));return d}return null}
function fmtTime(d){return d?new Intl.DateTimeFormat('he-IL',{hour:'2-digit',minute:'2-digit'}).format(d):'—'}
function fmtDate(d){return d?new Intl.DateTimeFormat('he-IL',{day:'2-digit',month:'2-digit',year:'2-digit'}).format(d):'—'}
function durMin(r){return Math.max(0,Math.round(((r.end||r.start)-r.start)/60000))}
function fmtDur(min){if(!isFinite(min)||min<=0)return '0 דק׳';if(min<60)return Math.round(min)+' דק׳';const h=Math.floor(min/60),m=Math.round(min%60);return m?h+' ש׳ '+m+' דק׳':h+' ש׳'}
function initials(n){return String(n||'?').trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase()}
function esc(s){return String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m]))}
function setupMapping(data,fileName){
 rawRows=data.filter(r=>Object.values(r).some(v=>String(v||'').trim()));
 if(!rawRows.length)return alert('לא נמצאו שורות בקובץ.');
 const headers=Object.keys(rawRows[0]);
 mapping={space:guess(headers,'space'),name:guess(headers,'name'),room:guess(headers,'room'),start:guess(headers,'start'),end:guess(headers,'end')};
 ['Space','Name','Room','Start','End'].forEach(k=>{const key=k.toLowerCase();const sel=$('map'+k);sel.innerHTML='<option value="">לא זוהה</option>'+headers.map(h=>'<option '+(mapping[key]===h?'selected':'')+'>'+esc(h)+'</option>').join('')});
 $('emptyState').classList.add('hidden');$('dashboard').classList.add('hidden');$('mappingPanel').classList.remove('hidden');$('sourceName').textContent=fileName||'CSV';
 if(mapping.name&&mapping.room&&mapping.start&&mapping.space){applyMapping(fileName)}
}
function applyMapping(fileName){
 mapping={space:$('mapSpace').value,name:$('mapName').value,room:$('mapRoom').value,start:$('mapStart').value,end:$('mapEnd').value};
 if(!mapping.name||!mapping.room||!mapping.start)return alert('צריך לפחות שם, חדר וזמן כניסה.');
 rows=rawRows.map((r,i)=>{const start=parseDate(r[mapping.start]);const end=mapping.end?parseDate(r[mapping.end]):null;return{id:i,space:mapping.space?String(r[mapping.space]||'ללא מרחב').trim():'מרחב',name:String(r[mapping.name]||'לא ידוע').trim(),room:String(r[mapping.room]||'לא ידוע').trim(),start,end,raw:r}}).filter(r=>r.start);
 $('mappingPanel').classList.add('hidden');$('dashboard').classList.remove('hidden');$('sourceName').textContent=fileName||'CSV נטען';populateFilters();render();
}
function getFiltered(){
 return rows.filter(r=>{
   const day=r.start.toISOString().slice(0,10);
   return(!currentFilter.space||r.space===currentFilter.space)&&(!currentFilter.room||r.room===currentFilter.room)&&(!currentFilter.day||day===currentFilter.day)&&(!currentFilter.q||r.name.toLowerCase().includes(currentFilter.q));
 })
}
function groupPeople(data){
 const map=new Map();for(const r of data){if(!map.has(r.name))map.set(r.name,{name:r.name,rows:[],spaces:new Set(),rooms:new Set(),first:r.start,last:r.end||r.start,minutes:0});const p=map.get(r.name);p.rows.push(r);p.spaces.add(r.space);p.rooms.add(r.room);if(r.start<p.first)p.first=r.start;if((r.end||r.start)>p.last)p.last=r.end||r.start;p.minutes+=durMin(r)}
 return [...map.values()].sort((a,b)=>b.minutes-a.minutes);
}
function groupSpaces(data){
 const map=new Map();for(const r of data){if(!map.has(r.space))map.set(r.space,{space:r.space,rows:[],people:new Set(),rooms:new Set(),minutes:0});const x=map.get(r.space);x.rows.push(r);x.people.add(r.name);x.rooms.add(r.room);x.minutes+=durMin(r)}
 return [...map.values()].sort((a,b)=>b.people.size-a.people.size||b.minutes-a.minutes);
}
function groupRooms(data){
 const map=new Map();for(const r of data){if(!map.has(r.room))map.set(r.room,{room:r.room,rows:[],people:new Set(),minutes:0});const x=map.get(r.room);x.rows.push(r);x.people.add(r.name);x.minutes+=durMin(r)}
 return [...map.values()].sort((a,b)=>b.people.size-a.people.size||b.minutes-a.minutes);
}
function render(){
 const data=getFiltered(),people=groupPeople(data),rooms=groupRooms(data),spaces=groupSpaces(rows.filter(r=>(!currentFilter.day||r.start.toISOString().slice(0,10)===currentFilter.day)&&(!currentFilter.q||r.name.toLowerCase().includes(currentFilter.q))));const totalMin=data.reduce((s,r)=>s+durMin(r),0);
 $('kpiPeople').textContent=people.length;$('kpiVisits').textContent=data.length;$('kpiTime').textContent=fmtDur(totalMin);$('kpiAvg').textContent=fmtDur(people.length?totalMin/people.length:0);$('peopleCount').textContent=people.length;
 $('peopleList').innerHTML=people.length?people.map((p,i)=>`<div class="person-row" data-person="${encodeURIComponent(p.name)}"><div class="avatar">${esc(initials(p.name))}</div><div class="person-main"><b>${esc(p.name)}</b><span>${p.spaces.size>1?p.spaces.size+' מרחבים · ':''}${p.rooms.size} חדרים · ${p.rows.length} ביקורים</span></div><div class="cell"><small>נכנס/ה</small><b>${fmtDate(p.first)} · ${fmtTime(p.first)}</b></div><div class="cell"><small>נראה/תה לאחרונה</small><b>${fmtDate(p.last)} · ${fmtTime(p.last)}</b></div><div class="cell"><small>סה״כ</small><b>${fmtDur(p.minutes)}</b></div><div class="arrow">‹</div></div>`).join(''):'<div class="empty">אין נתונים בטווח הזה.</div>';
 $('spacesStrip').innerHTML=spaces.map(s=>`<button class="space-chip ${currentFilter.space===s.space?'active':''}" data-space="${encodeURIComponent(s.space)}"><span>${esc(s.space)}</span><b>${s.people.size}</b><small>${s.rooms.size} חדרים</small></button>`).join('');
 document.querySelectorAll('[data-space]').forEach(el=>el.onclick=()=>{const value=decodeURIComponent(el.dataset.space);currentFilter.space=currentFilter.space===value?'':value;$('spaceFilter').value=currentFilter.space;populateRoomFilter();render()});
 const maxPeople=Math.max(1,...rooms.map(r=>r.people.size));
 $('roomsList').innerHTML=rooms.map(r=>`<div class="room-row" data-room="${encodeURIComponent(r.room)}"><div><b>${esc(r.room)}</b><small>${r.people.size} אנשים · ${r.rows.length} ביקורים${currentFilter.space?'':' · '+esc(r.rows[0]?.space||'')}</small><div class="bar"><i style="width:${r.people.size/maxPeople*100}%"></i></div></div><div class="room-stat"><strong>${fmtDur(r.minutes)}</strong><small>זמן מצטבר</small></div></div>`).join('');
 renderHours(data);
 document.querySelectorAll('[data-person]').forEach(el=>el.onclick=()=>openPerson(decodeURIComponent(el.dataset.person)));
 document.querySelectorAll('[data-room]').forEach(el=>el.onclick=()=>openRoom(decodeURIComponent(el.dataset.room)));
}
function renderHours(data){
 const buckets=Array.from({length:12},(_,i)=>({h:i+8,c:0}));for(const r of data){const h=r.start.getHours();const b=buckets.find(x=>x.h===h);if(b)b.c++}const max=Math.max(1,...buckets.map(x=>x.c));$('hourChart').innerHTML=buckets.map(x=>`<div class="hour-col" title="${x.c} כניסות"><div class="hour-bar" style="height:${Math.max(4,x.c/max*110)}px"></div><small>${String(x.h).padStart(2,'0')}:00</small></div>`).join('');
}
function openDrawer(title,sub,kpis,items){
 $('drawerContent').innerHTML=`<small class="eyebrow">DETAIL</small><h2>${esc(title)}</h2><div class="sub">${esc(sub)}</div><div class="drawer-kpis">${kpis.map(k=>`<div><small>${esc(k[0])}</small><strong>${esc(k[1])}</strong></div>`).join('')}</div>${items.map(r=>`<div class="visit-item"><div><b>${esc(r.room)}</b><span>${esc(r.space)} · ${fmtDate(r.start)} · ${fmtTime(r.start)}–${fmtTime(r.end)}</span></div><strong>${fmtDur(durMin(r))}</strong></div>`).join('')}`;
 $('drawerBackdrop').classList.remove('hidden');$('detailDrawer').classList.add('open');$('detailDrawer').setAttribute('aria-hidden','false');
}
function openPerson(name){const personRows=getFiltered().filter(r=>r.name===name);const p=groupPeople(personRows)[0];if(!p)return;openDrawer(p.name,currentFilter.space?'פירוט נוכחות ב־'+currentFilter.space:'פירוט נוכחות בכל המרחבים',[['זמן',fmtDur(p.minutes)],['חדרים',String(p.rooms.size)],['ביקורים',String(p.rows.length)]],p.rows.sort((a,b)=>b.start-a.start))}
function openRoom(room){const x=groupRooms(getFiltered().filter(r=>r.room===room))[0];if(!x)return;openDrawer(x.room,'פירוט פעילות בחדר',[['אנשים',String(x.people.size)],['זמן',fmtDur(x.minutes)],['ביקורים',String(x.rows.length)]],x.rows.sort((a,b)=>b.start-a.start))}
function closeDrawer(){$('drawerBackdrop').classList.add('hidden');$('detailDrawer').classList.remove('open');$('detailDrawer').setAttribute('aria-hidden','true')}
function populateRoomFilter(){
 const room=[...new Set(rows.filter(r=>!currentFilter.space||r.space===currentFilter.space).map(r=>r.room))].sort();
 $('roomFilter').innerHTML='<option value="">כל החדרים</option>'+room.map(x=>'<option '+(currentFilter.room===x?'selected':'')+'>'+esc(x)+'</option>').join('');
 if(currentFilter.room&&!room.includes(currentFilter.room)){currentFilter.room='';$('roomFilter').value=''}
}
function populateFilters(){
 const spaces=[...new Set(rows.map(r=>r.space))].sort(),days=[...new Set(rows.map(r=>r.start.toISOString().slice(0,10)))].sort().reverse();
 $('spaceFilter').innerHTML='<option value="">כל המרחבים</option>'+spaces.map(x=>'<option>'+esc(x)+'</option>').join('');
 populateRoomFilter();
 $('dayFilter').innerHTML='<option value="">כל הימים</option>'+days.map(x=>'<option value="'+x+'">'+fmtDate(new Date(x+'T12:00:00'))+'</option>').join('');
}
function loadDemo(){
 const names=['נועה לוי','יעל רז','מיכל כהן','דנה שחר','ליאת בר','מירב דור','הילה אדר','שרון לב'];const spaces=['מועדון נשות עסקים','קהילת קוד פתוח','The Link'];const rooms=['Member Hub','Spark-Match','Knowledge sharing','The MasterMind Space','Community Board'];const day='2026-12-01';rawRows=[];let idx=0;
 for(let i=0;i<names.length;i++){const visits=1+(i%3);for(let v=0;v<visits;v++){const h=9+((i*2+v*3)%9),min=(i*7+v*13)%50,dur=18+((i*11+v*17)%55);const start=new Date(`${day}T${String(h).padStart(2,'0')}:${String(min).padStart(2,'0')}:00`);const end=new Date(start.getTime()+dur*60000);rawRows.push({Space:spaces[(i+v)%spaces.length],Name:names[i],Room:rooms[(i+v)%rooms.length],Joined:start.toISOString(),Left:end.toISOString()});idx++}}
 setupMapping(rawRows,'נתוני דוגמה');
}
$('csvFile').addEventListener('change',e=>{const f=e.target.files?.[0];if(!f)return;Papa.parse(f,{header:true,skipEmptyLines:true,complete:r=>setupMapping(r.data,f.name),error:err=>alert('לא הצלחנו לקרוא את הקובץ: '+err.message)})});
$('applyMapping').onclick=()=>applyMapping($('sourceName').textContent);
$('demoBtn').onclick=loadDemo;
$('spaceFilter').onchange=e=>{currentFilter.space=e.target.value;currentFilter.room='';populateRoomFilter();render()};
$('roomFilter').onchange=e=>{currentFilter.room=e.target.value;render()};
$('dayFilter').onchange=e=>{currentFilter.day=e.target.value;render()};
$('searchPeople').oninput=e=>{currentFilter.q=e.target.value.trim().toLowerCase();render()};
$('closeDrawer').onclick=$('drawerBackdrop').onclick=closeDrawer;
if(params.get('embed')==='1'||window.self!==window.top)document.body.classList.add('embed');
if(params.get('demo')==='1')loadDemo();