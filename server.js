'use strict';
/* BGauss ACRMS — production server
   Run: npm install && npm start   (Node 22.5+)
   Config via environment variables — see .env.example */
const express = require('express');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const cron = require('node-cron');

const db = require('./lib/db');
const seed = require('./lib/seed');
const E = require('./lib/engine');

const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || 'change-me-' + require('crypto').randomBytes(8).toString('hex');
const app = express();
app.use(express.json({ limit: '2mb' }));

if (seed()) console.log('First run: database seeded. Default password for all users: ' +
  (process.env.DEFAULT_PASSWORD || 'Bgauss@123') + ' — change it after first login.');

/* ---------- auth ---------- */
function sign(u){ return jwt.sign({ id:u.id, name:u.name, role:u.role, hub:u.hub, city:u.city, partner:u.partner }, SECRET, { expiresIn:'12h' }); }
function auth(req, res, next){
  const h = req.headers.authorization;
  const t = (h && h.startsWith('Bearer ')) ? h.slice(7) : (parseCookie(req)['acrms'] || null);
  if (!t) return res.status(401).json({ error:'Login required' });
  try { req.user = jwt.verify(t, SECRET); next(); }
  catch { res.status(401).json({ error:'Session expired — login again' }); }
}
function parseCookie(req){
  const out = {}; (req.headers.cookie||'').split(';').forEach(p=>{ const i=p.indexOf('='); if(i>0) out[p.slice(0,i).trim()]=decodeURIComponent(p.slice(i+1)); });
  return out;
}

app.post('/api/login', (req, res) => {
  const { id, password } = req.body || {};
  const u = db.getUser(String(id||'').trim().toLowerCase());
  if (!u || !u.active) return res.status(401).json({ error:'Unknown or disabled user' });
  if (!bcrypt.compareSync(String(password||''), u.pass_hash||'')) return res.status(401).json({ error:'Wrong password' });
  const token = sign(u);
  res.setHeader('Set-Cookie', 'acrms='+token+'; HttpOnly; Path=/; Max-Age=43200; SameSite=Lax');
  res.json({ token, user:{ id:u.id, name:u.name, role:u.role, hub:u.hub, city:u.city, partner:u.partner } });
});
app.post('/api/logout', (req,res)=>{ res.setHeader('Set-Cookie','acrms=; Path=/; Max-Age=0'); res.json({ok:true}); });
app.post('/api/password', auth, (req,res)=>{
  const { current, newPass, targetId } = req.body || {};
  if (targetId && targetId !== req.user.id){
    if (req.user.role!=='SUPERADMIN') return res.status(403).json({ error:'Only Super Admin can reset others\' passwords' });
    if (!newPass || newPass.length<8) return res.status(400).json({ error:'New password must be 8+ characters' });
    db.setPass(targetId, bcrypt.hashSync(newPass,10)); return res.json({ ok:true });
  }
  const u = db.getUser(req.user.id);
  if (!bcrypt.compareSync(String(current||''), u.pass_hash||'')) return res.status(400).json({ error:'Current password is wrong' });
  if (!newPass || newPass.length<8) return res.status(400).json({ error:'New password must be 8+ characters' });
  db.setPass(u.id, bcrypt.hashSync(newPass,10)); res.json({ ok:true });
});

/* ---------- role-scoped state ---------- */
function visibleCases(u){
  let cs = db.allCases();
  if (u.role==='HUB') cs = cs.filter(c => c.vehicle.hub===u.hub || c.createdBy.startsWith(u.name));
  if (u.role==='FLEET') cs = cs.filter(c => c.vehicle.fleet===u.partner || [E.ST.DL_PENDING, E.ST.FLEET_APPROVAL_REQ].includes(c.status));
  return cs;
}
app.get('/api/state', auth, (req, res) => {
  const u = req.user, adminish = ['ADMIN','SUPERADMIN'].includes(u.role);
  res.json({
    user: u,
    masters: { cities:db.master('cities'), hubs:db.master('hubs'), fleets:db.master('fleets'),
      vehicles: adminish ? db.master('vehicles') : db.master('vehicles').map(v=>({reg:v.reg})) },
    sla: db.master('sla'),
    templates: adminish ? db.master('templates') : undefined,
    cases: visibleCases(u),
    reminderLog: adminish ? db.logs('reminder') : undefined,
    integrationLog: adminish ? db.logs('integration') : undefined,
    users: u.role==='SUPERADMIN' ? db.allUsers() : undefined,
    integrationModes: adminish ? {
      tata: process.env.TATA_API_URL ? 'LIVE' : 'SIMULATED',
      dms: process.env.DMS_API_URL ? 'LIVE' : 'SIMULATED',
      email: process.env.SMTP_HOST ? 'LIVE' : 'SIMULATED'
    } : undefined
  });
});

/* ---------- workflow actions ---------- */
app.post('/api/action', auth, async (req, res) => {
  try {
    const { type, caseId, payload } = req.body || {};
    if (!E.A[type]) return res.status(400).json({ error:'Unknown action: '+type });
    if (!E.canAct(req.user.role, type) && !(type!=='create' && req.user.role==='SUPERADMIN'))
      return res.status(403).json({ error:'Your role ('+E.ROLES[req.user.role]+') cannot perform this action.' });
    let c = null;
    if (type !== 'create'){
      c = db.getCase(caseId);
      if (!c) return res.status(404).json({ error:'Case not found' });
      if (c.locked && type!=='reopen') return res.status(423).json({ error:'Case is closed and locked. Admin reopen required.' });
      const vis = visibleCases(req.user).some(x=>x.id===c.id);
      if (!vis) return res.status(403).json({ error:'This case is not visible to your role.' });
    }
    const out = await E.A[type](req.user, c, payload||{});
    if (out.error) return res.status(400).json(out);
    res.json(out);
  } catch (e) { console.error(e); res.status(500).json({ error:'Server error: '+e.message }); }
});

/* ---------- reminders (manual trigger + cron) ---------- */
app.post('/api/reminders/run', auth, async (req, res) => {
  if (!E.canAct(req.user.role,'remind')) return res.status(403).json({ error:'Admin only' });
  const out = await E.runReminderJob(req.body.kind==='payment'?'payment':'approval', req.user, 'manual');
  res.json(out);
});
const TZ = process.env.TZ_CRON || 'Asia/Kolkata';
cron.schedule('0 11 * * *', async () => {
  await E.runReminderJob('approval', null, '11:00 AM');
  await E.runReminderJob('payment', null, '11:00 AM');
}, { timezone: TZ });
cron.schedule('0 17 * * *', async () => {
  await E.runReminderJob('approval', null, '5:00 PM');
}, { timezone: TZ });

/* ---------- file uploads (evidence) ---------- */
const ALLOWED_DOCS = new Set(['front','back','left','right','odo','chassis','damage','video','kyc','addl','dlfile','ffront','fback','fleft','fright','frepair','finv']);
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(db.DATA_DIR, 'uploads', req.query.caseId.replace(/[^A-Za-z0-9-]/g,''));
    fs.mkdirSync(dir, { recursive:true }); cb(null, dir);
  },
  filename: (req, file, cb) => cb(null, Date.now()+'-'+file.originalname.replace(/[^A-Za-z0-9._-]/g,'_'))
});
const upload = multer({ storage, limits:{ fileSize: 25*1024*1024 } });
app.post('/api/upload', auth, upload.single('file'), async (req, res) => {
  try {
    const key = req.query.doc, c = db.getCase(req.query.caseId);
    if (!c) return res.status(404).json({ error:'Case not found' });
    if (c.locked) return res.status(423).json({ error:'Case is locked' });
    if (!ALLOWED_DOCS.has(key)) return res.status(400).json({ error:'Unknown document type' });
    const uploadRole = { dlfile:'dl' }[key] || (['ffront','fback','fleft','fright','frepair','finv'].includes(key) ? 'finaldocs' : 'docs');
    if (!E.canAct(req.user.role, uploadRole)) return res.status(403).json({ error:'Your role cannot upload this document type.' });
    const rec = { name:req.file.originalname, file:'/files/'+path.basename(path.dirname(req.file.path))+'/'+path.basename(req.file.path), at:new Date().toISOString(), by:req.user.name };
    if (key==='damage'||key==='addl'){ c.docs[key]=c.docs[key]||[]; c.docs[key].push(rec); }
    else if (key==='dlfile') c.dl.file = rec;
    else c.docs[key] = rec;
    E.aud(c, req.user, 'Document uploaded: '+key+' ('+req.file.originalname+')','','','');
    db.saveCase(c);
    res.json({ ok:true, rec });
  } catch (e) { res.status(500).json({ error:e.message }); }
});
app.use('/files', auth, express.static(path.join(db.DATA_DIR, 'uploads')));

/* ---------- super admin: users & masters ---------- */
app.post('/api/users', auth, (req, res) => {
  if (req.user.role!=='SUPERADMIN') return res.status(403).json({ error:'Super Admin only' });
  const { op, user, password } = req.body || {};
  if (op==='save'){
    if (!user || !user.id || !user.name || !E.ROLES[user.role]) return res.status(400).json({ error:'id, name and valid role required' });
    user.id = user.id.trim().toLowerCase();
    const exists = db.getUser(user.id);
    const hash = password ? bcrypt.hashSync(password,10) : (exists ? null : bcrypt.hashSync(process.env.DEFAULT_PASSWORD||'Bgauss@123',10));
    db.putUser(user, hash);
    return res.json({ ok:true });
  }
  if (op==='disable'||op==='enable'){ db.setActive(req.body.id, op==='enable'); return res.json({ ok:true }); }
  res.status(400).json({ error:'Unknown op' });
});
app.post('/api/masters', auth, (req, res) => {
  if (req.user.role!=='SUPERADMIN') return res.status(403).json({ error:'Super Admin only' });
  const { key, value } = req.body || {};
  if (!['sla','templates','vehicles','hubs','cities','fleets'].includes(key)) return res.status(400).json({ error:'Unknown master' });
  db.setMaster(key, value);
  res.json({ ok:true });
});

/* ---------- static frontend ---------- */
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (req,res)=>res.json({ ok:true, up:process.uptime() }));

app.listen(PORT, () => console.log('BGauss ACRMS running on port '+PORT));
