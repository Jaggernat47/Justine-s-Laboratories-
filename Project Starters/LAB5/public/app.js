const socket=io();
const $=(id)=>document.getElementById(id);
const num=(value)=>Number.isFinite(Number(value))?Number(value):0;
async function api(method,path,body){
  const response=await fetch(path,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||data.message||'Request failed');
  return data;
}
function toast(message){const el=$('toast');el.textContent=message;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),3000);}
function table(headers,rows){
  return `<table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
document.querySelectorAll('.nav').forEach(button=>button.onclick=()=>{
  document.querySelectorAll('.nav').forEach(item=>item.classList.remove('active'));
  document.querySelectorAll('.view').forEach(view=>view.classList.remove('active'));
  button.classList.add('active');$(button.dataset.view).classList.add('active');
  $('title').textContent=button.textContent;
  if(button.dataset.view==='dashboard')loadDashboard();
  if(button.dataset.view==='bookings')loadBookings();
  if(button.dataset.view==='rooms')loadRooms();
  if(button.dataset.view==='pos')loadPOS();
  if(button.dataset.view==='mdm')loadMDM();
  if(button.dataset.view==='sync')loadSync();
});
async function loadDashboard(){
  try{
    const stats=await api('GET','/api/dashboard/stats');
    const occupied=num(stats.rooms.Occupied),reserved=num(stats.rooms.Reserved),total=num(stats.rooms.total);
    $('occupancy').textContent=`${total?Math.round((occupied+reserved)/total*100):0}%`;
    $('occupancySub').textContent=`${occupied+reserved} of ${total} rooms`;
    $('revenue').textContent=`$${num(stats.revenue).toLocaleString()}`;
    $('active').textContent=stats.activeBookings;
    $('today').textContent=num(stats.arrivalsToday)+num(stats.departuresToday);
    $('todaySub').textContent=`${stats.arrivalsToday} arrivals / ${stats.departuresToday} departures`;
    const reservations=await api('GET','/api/reservations');
    $('dashboardReservations').innerHTML=reservations.filter(r=>['Checked-In','Reserved'].includes(r.status)).length
      ?table(['Guest','Room','Status','Folio'],reservations.filter(r=>['Checked-In','Reserved'].includes(r.status)).slice(0,8).map(r=>[r.guest_name,r.room_number,r.status,`$${num(r.folio_charges).toFixed(2)}`]))
      :'<p>No active reservations.</p>';
  }catch(error){toast(error.message);}
}
async function loadHotels(){
  const hotels=await api('GET','/api/hotels');
  $('hotel').innerHTML='<option value="">Select hotel</option>'+hotels.map(h=>`<option value="${h.id}">${h.name}</option>`).join('');
  $('hotelFilter').innerHTML='<option value="">All Hotels</option>'+hotels.map(h=>`<option value="${h.id}">${h.name}</option>`).join('');
}
$('hotel').onchange=async()=>{const rooms=await api('GET',`/api/rooms?hotel_id=${$('hotel').value}`);$('room').innerHTML='<option value="">Select room</option>'+rooms.map(r=>`<option value="${r.id}">${r.room_number} - ${r.room_type} ($${r.rate_per_night}/night)</option>`).join('');};
async function loadBookings(){
  await loadHotels();
  const today=new Date().toISOString().slice(0,10);
  const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
  const checkIn=$('checkIn'),checkOut=$('checkOut');
  if(!checkIn.value){checkIn.value=today;checkOut.value=tomorrow;}
  const reservations=await api('GET','/api/reservations');
  $('bookingTable').innerHTML=table(['ID','Guest','Room','Dates','Total','Status','Actions'],reservations.map(r=>{
    const actions=r.status==='Reserved'?`<button onclick="setStatus(${r.id},'Checked-In')">Check-In</button><button onclick="setStatus(${r.id},'Cancelled')">Cancel</button>`:r.status==='Checked-In'?`<button onclick="setStatus(${r.id},'Checked-Out')">Check-Out</button>`:'';
    return [r.id,r.guest_name,r.room_number,`${r.check_in_date}<br>${r.check_out_date}`,`$${num(r.grand_total).toFixed(2)}`,r.status,actions];
  }));
}
window.setStatus=async(id,status)=>{
  await api('PUT',`/api/reservations/${id}/status`,{status});toast(`Reservation ${status}`);loadBookings();loadRooms();
};
$('createBooking').onclick=async()=>{
  try{
    const data=await api('POST','/api/reservations',{guest_name:$('guestName').value,email:$('email').value,phone:$('phone').value,room_id:Number($('room').value),check_in_date:$('checkIn').value,check_out_date:$('checkOut').value});
    toast(`Booking #${data.reservation_id} created: ${data.nights} nights`);
    loadBookings();
  }catch(error){toast(error.message);}
};
$('hotelFilter').onchange=loadRooms;$('statusFilter').onchange=loadRooms;
async function loadRooms(){
  let path='/api/rooms?';if($('hotelFilter').value)path+=`hotel_id=${$('hotelFilter').value}&`;if($('statusFilter').value)path+=`status=${$('statusFilter').value}`;
  const rooms=await api('GET',path);
  $('roomGrid').innerHTML=rooms.map(r=>`<article class="room ${r.status}"><strong>${r.room_number}</strong><div>${r.hotel_name}</div><div>${r.room_type}</div><b>${r.status}</b><div>$${num(r.rate_per_night).toFixed(0)}/night</div></article>`).join('');
}
async function loadPOS(){
  const rows=await api('GET','/api/reservations');
  const checked=rows.filter(r=>r.status==='Checked-In');
  $('checkedIn').innerHTML=table(['Guest','Room','Folio'],checked.map(r=>[r.guest_name,r.room_number,`$${num(r.folio_charges).toFixed(2)}`]));
}
$('chargeBtn').onclick=async()=>{
  try{
    const key=$('idem').checked?`manual-${$('posName').value}-${$('posAmount').value}-${Date.now()}`:undefined;
    const data=await api('POST','/api/pos/charge',{customer_name:$('posName').value,amount:Number($('posAmount').value),idempotency_key:key});
    $('posStatus').textContent=JSON.stringify(data,null,2);toast(data.message);loadPOS();
  }catch(error){$('posStatus').textContent=error.message;toast(error.message);}
};
async function loadMDM(){
  const rows=await api('GET','/api/mdm/data');
  $('mdmTable').innerHTML=rows.length?table(['Name','POS Spend','Confidence','Stays','Nights','Tier'],rows.map(r=>[r.clean_name,`$${num(r.total_pos_spend).toFixed(2)}`,`${num(r.match_confidence).toFixed(0)}%`,r.total_stays,r.total_nights,r.loyalty_tier])):'<p>Run ETL to populate golden records.</p>';
}
$('runEtl').onclick=async()=>{try{const data=await api('POST','/api/etl');toast(`ETL complete: ${data.processed} guests, ${data.orphans} orphans`);loadMDM();}catch(error){toast(error.message);}};
$('raceUnsafe').onclick=()=>runRace('unsafe');$('raceSafe').onclick=()=>runRace('safe');
async function runRace(mode){
  try{
    const data=await api('POST','/api/pos/concurrent-charge',{customer_name:$('raceName').value,amounts:[Number($('raceA').value),Number($('raceB').value)],mode});
    $('raceResult').textContent=JSON.stringify(data,null,2);toast(data.lost_update?'Lost update detected':'Atomic update successful');
  }catch(error){$('raceResult').textContent=error.message;}
}
$('checkoutBtn').onclick=async()=>{try{const data=await api('GET',`/api/checkout/${$('checkoutId').value}`);$('checkoutResult').textContent=JSON.stringify(data,null,2);}catch(error){$('checkoutResult').textContent=error.message;}};
socket.on('sync-event',event=>{
  syncCount++;const row=document.createElement('div');row.className=event.status==='FAILED'?'failed':'';
  row.textContent=`${event.event_type}: ${event.description}`;$('miniSync').prepend(row);$('syncFeed').prepend(row.cloneNode(true));loadDashboard();
});
let syncCount=0;
async function loadSync(){
  const events=await api('GET','/api/sync/log?limit=100');
  $('syncFeed').innerHTML=events.map(e=>`<div class="${e.status==='FAILED'?'failed':''}"><strong>${e.event_type}</strong>: ${e.description}</div>`).join('');
}
$('resetBtn').onclick=async()=>{if(confirm('Reset dynamic data to seed state?')){await api('POST','/api/reset');toast('System reset');loadDashboard();}};
setInterval(()=>{$('clock').textContent=new Date().toLocaleString();},1000);
loadDashboard();
