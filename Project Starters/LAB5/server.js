require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const stringSimilarity = require('string-similarity');
const { pmsDb, posDb, mdmDb } = require('./config/db');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const safeNumber = value => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

async function logSync(eventType, description, source, target, status = 'SUCCESS', metadata = null) {
  try {
    const [result] = await mdmDb.query(
      `INSERT INTO sync_events
       (event_type,description,source_system,target_system,status,metadata)
       VALUES (?,?,?,?,?,?)`,
      [eventType, description, source, target, status, metadata ? JSON.stringify(metadata) : null]
    );
    io.emit('sync-event', {
      id: result.insertId,
      event_type: eventType,
      description,
      source_module: source,
      target_module: target,
      status,
      metadata,
      created_at: new Date().toISOString()
    });
  } catch (error) {
    console.error('Sync log error:', error.message);
  }
}

function findBestGuestMatch(typedName, guests, threshold = 0.55) {
  if (!typedName || !typedName.trim() || !guests.length) return null;
  const names = guests.map(guest => guest.guest_name);
  const result = stringSimilarity.findBestMatch(typedName.trim(), names);
  if (result.bestMatch.rating >= threshold) {
    return {
      guest: guests[result.bestMatchIndex],
      score: Math.round(result.bestMatch.rating * 100),
      matchedName: result.bestMatch.target
    };
  }
  return null;
}

app.get('/api/health', async (req, res) => {
  try {
    await Promise.all([pmsDb.query('SELECT 1'), posDb.query('SELECT 1'), mdmDb.query('SELECT 1')]);
    res.json({ status: 'online', databases: ['pms_db', 'pos_db', 'mdm_db'] });
  } catch (error) {
    res.status(500).json({ status: 'offline', error: error.message });
  }
});

app.get('/api/dashboard/stats', async (req, res) => {
  try {
    const [statusRows] = await pmsDb.query('SELECT status, COUNT(*) count FROM rooms GROUP BY status');
    const rooms = { Available: 0, Reserved: 0, Occupied: 0, Cleaning: 0, Maintenance: 0 };
    statusRows.forEach(row => { if (Object.prototype.hasOwnProperty.call(rooms, row.status)) rooms[row.status] = safeNumber(row.count); });
    const total = Object.values(rooms).reduce((sum, value) => sum + value, 0);
    const [[revenue]] = await pmsDb.query("SELECT COALESCE(SUM(total_amount+COALESCE(folio_charges,0)),0) total FROM reservations WHERE status IN ('Checked-In','Checked-Out')");
    const [[active]] = await pmsDb.query("SELECT COUNT(*) c FROM reservations WHERE status IN ('Reserved','Checked-In')");
    const [[arrivals]] = await pmsDb.query("SELECT COUNT(*) c FROM reservations WHERE check_in_date=CURDATE() AND status='Reserved'");
    const [[departures]] = await pmsDb.query("SELECT COUNT(*) c FROM reservations WHERE check_out_date=CURDATE() AND status='Checked-In'");
    const [trend] = await pmsDb.query(`SELECT DATE(created_at) date, COALESCE(SUM(total_amount+COALESCE(folio_charges,0)),0) total
      FROM reservations WHERE created_at>=DATE_SUB(CURDATE(),INTERVAL 6 DAY)
      GROUP BY DATE(created_at) ORDER BY date`);
    res.json({
      rooms: { ...rooms, total },
      revenue: safeNumber(revenue.total),
      activeBookings: safeNumber(active.c),
      arrivalsToday: safeNumber(arrivals.c),
      departuresToday: safeNumber(departures.c),
      revenueTrend: trend.map(row => ({ date: row.date, total: safeNumber(row.total) }))
    });
  } catch (error) {
    res.status(500).json({ error: error.message, rooms: { Available: 0, Reserved: 0, Occupied: 0, total: 0 }, revenue: 0, activeBookings: 0, arrivalsToday: 0, departuresToday: 0, revenueTrend: [] });
  }
});

app.get('/api/hotels', async (req, res) => {
  const [rows] = await pmsDb.query('SELECT * FROM hotels ORDER BY id');
  res.json(rows);
});

app.get('/api/rooms', async (req, res) => {
  let sql = `SELECT r.*,h.name hotel_name FROM rooms r JOIN hotels h ON r.hotel_id=h.id WHERE 1=1`;
  const params = [];
  if (req.query.status) { sql += ' AND r.status=?'; params.push(req.query.status); }
  if (req.query.hotel_id) { sql += ' AND r.hotel_id=?'; params.push(req.query.hotel_id); }
  sql += ' ORDER BY h.name,r.room_number';
  const [rows] = await pmsDb.query(sql, params);
  res.json(rows);
});

app.get('/api/reservations', async (req, res) => {
  const [rows] = await pmsDb.query(`
    SELECT r.*,g.guest_name,g.email,g.phone,rm.room_number,rm.room_type,rm.rate_per_night,h.name hotel_name,
      COALESCE(r.total_amount,0)+COALESCE(r.folio_charges,0) grand_total
    FROM reservations r JOIN guests g ON r.guest_id=g.id JOIN rooms rm ON r.room_id=rm.id JOIN hotels h ON rm.hotel_id=h.id
    ORDER BY r.check_in_date`);
  res.json(rows);
});

app.post('/api/reservations', async (req, res) => {
  const { guest_name, email, phone, room_id, check_in_date, check_out_date } = req.body;
  if (!guest_name || !room_id || !check_in_date || !check_out_date) return res.status(400).json({ error: 'Missing required fields' });
  if (new Date(check_in_date) >= new Date(check_out_date)) return res.status(400).json({ error: 'Check-out date must be after check-in date' });
  try {
    let [[guest]] = await pmsDb.query('SELECT id FROM guests WHERE guest_name=?',[guest_name]);
    let guestId = guest?.id;
    if (!guestId) {
      const [insert] = await pmsDb.query('INSERT INTO guests (guest_name,email,phone) VALUES (?,?,?)',[guest_name,email||'',phone||'']);
      guestId = insert.insertId;
    }
    const [[room]] = await pmsDb.query('SELECT * FROM rooms WHERE id=?',[room_id]);
    if (!room) return res.status(404).json({ error:'Room not found' });
    const [conflict] = await pmsDb.query(`SELECT id FROM reservations WHERE room_id=? AND status IN ('Reserved','Checked-In')
      AND check_in_date<? AND check_out_date>?`,[room_id,check_out_date,check_in_date]);
    if (conflict.length) return res.status(409).json({ error:`Room ${room.room_number} is already booked for these dates` });
    const nights = Math.max(1, Math.ceil((new Date(check_out_date)-new Date(check_in_date))/86400000));
    const total = nights * safeNumber(room.rate_per_night);
    const [insert] = await pmsDb.query(`INSERT INTO reservations
      (guest_id,room_id,check_in_date,check_out_date,status,total_amount,folio_charges)
      VALUES (?,?,?,?, 'Reserved',?,0)`,[guestId,room_id,check_in_date,check_out_date,total]);
    await pmsDb.query("UPDATE rooms SET status='Reserved' WHERE id=?",[room_id]);
    await logSync('BOOKING_CREATED',`New booking #${insert.insertId}: ${guest_name} - ${room.room_number} (${nights} nights, $${total})`,'Bookings','Rooms');
    res.json({ success:true,reservation_id:insert.insertId,nights,total,room_number:room.room_number });
  } catch (error) {
    res.status(500).json({ error:error.message });
  }
});

app.put('/api/reservations/:id/status', async (req,res) => {
  const valid=['Reserved','Checked-In','Checked-Out','Cancelled','No-Show'];
  if (!valid.includes(req.body.status)) return res.status(400).json({ error:'Invalid status' });
  const [[reservation]] = await pmsDb.query('SELECT * FROM reservations WHERE id=?',[req.params.id]);
  if (!reservation) return res.status(404).json({ error:'Reservation not found' });
  await pmsDb.query('UPDATE reservations SET status=? WHERE id=?',[req.body.status,req.params.id]);
  const roomStatus=req.body.status==='Checked-In'?'Occupied':(['Checked-Out','Cancelled','No-Show'].includes(req.body.status)?'Available':null);
  if(roomStatus) await pmsDb.query('UPDATE rooms SET status=? WHERE id=?',[roomStatus,reservation.room_id]);
  await logSync(`RESERVATION_${req.body.status.toUpperCase().replace('-','_')}`,`Reservation #${req.params.id} status updated to ${req.body.status}`,'Bookings','Rooms');
  res.json({ success:true });
});

app.get('/api/pms/data', async (req,res) => {
  const [rows]=await pmsDb.query(`SELECT r.id,g.guest_name,rm.room_number,rm.room_type,r.check_in_date,r.check_out_date,
    COALESCE(r.total_amount,0) total_amount,COALESCE(r.folio_charges,0) folio_charges,
    COALESCE(r.total_amount,0)+COALESCE(r.folio_charges,0) grand_total,r.status
    FROM reservations r JOIN guests g ON r.guest_id=g.id JOIN rooms rm ON r.room_id=rm.id
    WHERE r.status IN ('Checked-In','Reserved')`);
  res.json(rows);
});

app.post('/api/pos/charge', async (req,res) => {
  const { customer_name, amount, idempotency_key } = req.body;
  if(!customer_name?.trim() || !amount || safeNumber(amount)<=0) return res.status(400).json({ success:false,message:'Valid customer name and positive amount are required' });
  const key=idempotency_key || `${customer_name}|${amount}|${Date.now()}|${Math.random()}`;
  const [existing]=await posDb.query('SELECT id FROM transactions WHERE idempotency_key=?',[key]);
  if(existing.length){
    await logSync('IDEMPOTENT_SKIP',`Duplicate request for "${customer_name}" ($${amount}) ignored`,'POS','PMS');
    return res.json({success:true,idempotent:true,message:'Duplicate request ignored (idempotent)',existing_transaction_id:existing[0].id});
  }
  try{
    const [result]=await posDb.query('INSERT INTO transactions (customer_name,item_ordered,amount,idempotency_key) VALUES (?,?,?,?)',[customer_name,'External Charge',amount,key]);
    await logSync('POS_CHARGE',`$${amount} charged at POS for "${customer_name}"`,'POS','PMS');
    const [checkedIn]=await pmsDb.query(`SELECT g.id,g.guest_name,r.id reservation_id,rm.room_number FROM guests g
      JOIN reservations r ON g.id=r.guest_id JOIN rooms rm ON r.room_id=rm.id WHERE r.status='Checked-In'`);
    const match=findBestGuestMatch(customer_name,checkedIn);
    if(!match){
      await logSync('SYNC_FAILED',`Guest "${customer_name}" not found among checked-in guests. $${amount} stuck in POS.`,'POS','PMS','FAILED',{transaction_id:result.insertId});
      return res.json({success:'partial',message:`$${amount} charged to POS but "${customer_name}" not found among checked-in guests`,pos_transaction_id:result.insertId});
    }
    await pmsDb.query('UPDATE reservations SET folio_charges=COALESCE(folio_charges,0)+? WHERE id=?',[amount,match.guest.reservation_id]);
    await logSync('SYNC_SUCCESS',`Matched "${customer_name}" to "${match.matchedName}" (${match.score}% match). $${amount} added to folio.`,'POS','PMS','SUCCESS',{confidence:match.score,matched_to:match.matchedName,reservation_id:match.guest.reservation_id});
    res.json({success:true,message:`$${amount} charged to ${match.guest.guest_name} (${match.score}% match)`,matched_to:match.guest.guest_name,confidence:match.score,room_number:match.guest.room_number});
  }catch(error){
    await logSync('SYNC_ERROR',`POS charge failed: ${error.message}`,'POS','PMS','FAILED');
    res.status(500).json({success:false,message:error.message});
  }
});

async function unsafeUpdate(reservationId,amount){
  const [[row]]=await pmsDb.query('SELECT COALESCE(folio_charges,0) folio FROM reservations WHERE id=?',[reservationId]);
  await new Promise(resolve=>setTimeout(resolve,150));
  await pmsDb.query('UPDATE reservations SET folio_charges=? WHERE id=?',[safeNumber(row.folio)+amount,reservationId]);
}

app.post('/api/pos/concurrent-charge',async(req,res)=>{
  const {customer_name,amounts,mode='unsafe'}=req.body;
  if(!customer_name||!Array.isArray(amounts)||amounts.length!==2) return res.status(400).json({error:'Provide customer_name and amounts [a,b]'});
  const [[reservation]]=await pmsDb.query(`SELECT r.id,COALESCE(r.folio_charges,0) folio FROM reservations r
    JOIN guests g ON r.guest_id=g.id WHERE g.guest_name=? AND r.status='Checked-In' LIMIT 1`,[customer_name]);
  if(!reservation) return res.status(404).json({error:'No checked-in reservation found'});
  const before=safeNumber(reservation.folio);
  await logSync('RACE_START',`Mode=${mode}: two concurrent charges $${amounts[0]} + $${amounts[1]}`,'POS-A / POS-B','PMS');
  if(mode==='unsafe') await Promise.all([unsafeUpdate(reservation.id,amounts[0]),unsafeUpdate(reservation.id,amounts[1])]);
  else await Promise.all(amounts.map(amount=>pmsDb.query('UPDATE reservations SET folio_charges=COALESCE(folio_charges,0)+? WHERE id=?',[amount,reservation.id])));
  const [[after]]=await pmsDb.query('SELECT COALESCE(folio_charges,0) folio FROM reservations WHERE id=?',[reservation.id]);
  const afterValue=safeNumber(after.folio),expected=safeNumber(amounts[0])+safeNumber(amounts[1]),actual=afterValue-before,lost=Math.abs(actual-expected)>0.01;
  await logSync(lost?'RACE_LOST_UPDATE':'RACE_COMPLETE',lost?`LOST UPDATE: expected +$${expected}, got +$${actual}`:`Both charges applied (+$${actual})`,'PMS','PMS',lost?'FAILED':'SUCCESS');
  res.json({mode,before,after:afterValue,expected_delta:expected,actual_delta:actual,lost_update:lost,explanation:lost?'LOST UPDATE: both terminals wrote a stale balance.':'Atomic increment applied both charges.'});
});

app.post('/api/etl',async(req,res)=>{
  const connection=await mdmDb.getConnection();
  try{
    await connection.beginTransaction();
    await logSync('ETL_START','Beginning ETL: extract, transform, load','PMS + POS','MDM');
    const [guests]=await pmsDb.query('SELECT * FROM guests');
    const [transactions]=await posDb.query('SELECT * FROM transactions');
    const [reservations]=await pmsDb.query('SELECT * FROM reservations');
    const details=[];
    for(const guest of guests){
      let spend=0,confidence=100;
      for(const tx of transactions){
        const match=findBestGuestMatch(tx.customer_name,[guest],0.4);
        if(match&&tx.amount>0){spend+=safeNumber(tx.amount);confidence=Math.min(confidence,match.score);}
      }
      const guestReservations=reservations.filter(row=>row.guest_id===guest.id);
      const totalStays=guestReservations.filter(row=>row.status==='Checked-Out').length;
      const totalNights=guestReservations.reduce((sum,row)=>sum+Math.max(0,Math.ceil((new Date(row.check_out_date)-new Date(row.check_in_date))/86400000)),0);
      const tier=spend>=500?'Platinum':spend>=200?'Gold':spend>=100?'Silver':'Bronze';
      await connection.query(`INSERT INTO golden_records
        (clean_name,pms_guest_id,total_pos_spend,match_confidence,loyalty_tier,total_stays,total_nights)
        VALUES (?,?,?,?,?,?,?)
        ON DUPLICATE KEY UPDATE clean_name=VALUES(clean_name),total_pos_spend=VALUES(total_pos_spend),
        match_confidence=VALUES(match_confidence),loyalty_tier=VALUES(loyalty_tier),
        total_stays=VALUES(total_stays),total_nights=VALUES(total_nights)`,
        [guest.guest_name,guest.id,spend,confidence,tier,totalStays,totalNights]);
      details.push({name:guest.guest_name,spend,tier,stays:totalStays});
    }
    const orphans=transactions.filter(tx=>!findBestGuestMatch(tx.customer_name,guests,0.4));
    await connection.commit();
    await logSync('ETL_COMPLETE',`Processed ${guests.length} guests. ${orphans.length} orphans flagged.`,'PMS + POS','MDM');
    res.json({processed:guests.length,orphans:orphans.length,details,orphan_transactions:orphans.map(tx=>({id:tx.id,name:tx.customer_name,item:tx.item_ordered,amount:tx.amount}))});
  }catch(error){
    await connection.rollback();
    await logSync('ETL_ERROR',`ETL failed: ${error.message}`,'PMS + POS','MDM','FAILED');
    res.status(500).json({message:`ETL Error: ${error.message}`});
  }finally{connection.release();}
});

app.get('/api/mdm/data',async(req,res)=>{
  const [rows]=await mdmDb.query('SELECT * FROM golden_records ORDER BY total_pos_spend DESC');
  res.json(rows);
});

app.get('/api/checkout/:guest_id',async(req,res)=>{
  const [rows]=await mdmDb.query(`SELECT g.clean_name,COALESCE(g.total_pos_spend,0) mdm_pos_spend,
    COALESCE(g.match_confidence,100) match_confidence,g.loyalty_tier,g.total_stays,g.total_nights,
    r.id reservation_id,rm.room_number,rm.room_type,COALESCE(rm.rate_per_night,0) rate_per_night,
    r.check_in_date,r.check_out_date,COALESCE(r.total_amount,0) total_amount,
    COALESCE(r.folio_charges,0) folio_charges,
    COALESCE(r.total_amount,0)+COALESCE(r.folio_charges,0) grand_total
    FROM golden_records g JOIN pms_db.reservations r ON g.pms_guest_id=r.guest_id
    JOIN pms_db.rooms rm ON r.room_id=rm.id
    WHERE g.pms_guest_id=? AND r.status IN ('Checked-In','Reserved') LIMIT 1`,[req.params.guest_id]);
  if(!rows.length) return res.status(404).json({error:'No active reservation found for this guest'});
  await logSync('CHECKOUT',`Virtualized receipt generated for guest #${req.params.guest_id}`,'MDM + PMS','Client');
  res.json({message:'Checkout receipt generated',receipt:rows[0],note:'Generated via cross-database JOIN'});
});

app.get('/api/sync/log',async(req,res)=>{
  const limit=Math.min(parseInt(req.query.limit)||50,200);
  const [rows]=await mdmDb.query('SELECT * FROM sync_events ORDER BY id DESC LIMIT ?', [limit]);
  res.json(rows);
});

app.post('/api/reset',async(req,res)=>{
  await pmsDb.query("UPDATE reservations SET folio_charges=0 WHERE status IN ('Reserved','Checked-In')");
  await posDb.query("DELETE FROM transactions WHERE idempotency_key NOT LIKE 'pre-%'");
  await mdmDb.query('DELETE FROM golden_records');
  await mdmDb.query('DELETE FROM sync_events');
  await logSync('SYSTEM_RESET','Folios, dynamic POS transactions, and MDM data reset','Admin','All');
  res.json({success:true,message:'System reset. Seed data preserved.'});
});

const PORT=Number(process.env.PORT)||3000;
server.listen(PORT,()=>console.log(`Grand Horizon Hotel Management System running at http://localhost:${PORT}`));
