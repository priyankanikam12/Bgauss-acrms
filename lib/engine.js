'use strict';
/* ACRMS workflow engine — server-authoritative.
   Ported 1:1 from the validated prototype (42 automated workflow tests). */
const db = require('./db');
const api = require('./integrations');

const ST = {
  REPORTED:'Accident Reported', DOCS_PENDING:'Documents Upload Pending', DL_PENDING:'DL Upload Pending',
  INSPECTION_PENDING:'Inspection Pending', ESTIMATE_CREATED:'Estimate Created', PKG_READY:'Claim Package Ready',
  CLAIM_SUBMITTED:'Claim Submitted', INIT_APPROVAL_PENDING:'Initial Approval Pending', ADDL_DOCS:'Additional Documents Required',
  APPROVED:'Approved', PARTIAL:'Partially Approved', REJECTED:'Rejected',
  FLEET_APPROVAL_REQ:'Zomato/Fleet Approval Required', FLEET_APPROVED:'Zomato/Fleet Approved', FLEET_REJECTED:'Zomato/Fleet Rejected',
  REPAIR:'Repair In Progress', HIDDEN:'Hidden Damage Identified', REVISED:'Revised Estimate Created',
  FINAL_CLAIM:'Final Claim Submitted', FINAL_SETTLE_PENDING:'Final Settlement Pending',
  PAY_PENDING:'Payment Pending', PARTIAL_PAY:'Partial Payment Received', PAID:'Payment Received',
  FIN_CLOSED:'Financial Closure Completed', CLOSED:'Case Closed', CLOSED_REJECTED:'Case Closed as Rejected'
};
const ROLES = {
  HUB:'Hub Operator', FLEET:'Zomato / Fleet Operator', SERVICE:'BGauss Service Team', ADMIN:'BGauss Admin / MIS',
  MARSH:'Marsh / Insurance Broker', TATA:'Tata Insurance', ACCOUNTS:'BGauss Accounts / Finance', SUPERADMIN:'Super Admin'
};
const MANDATORY_DOCS = ['front','back','left','right','odo','chassis'];
const FINAL_DOCS = ['ffront','fback','fleft','fright','frepair','finv'];
const OWNER_BY_STATUS = {
  [ST.REPORTED]:'HUB',[ST.DOCS_PENDING]:'HUB',[ST.DL_PENDING]:'FLEET',[ST.INSPECTION_PENDING]:'SERVICE',
  [ST.ESTIMATE_CREATED]:'SERVICE',[ST.PKG_READY]:'ADMIN',[ST.CLAIM_SUBMITTED]:'MARSH',[ST.INIT_APPROVAL_PENDING]:'MARSH',
  [ST.ADDL_DOCS]:'HUB',[ST.APPROVED]:'SERVICE',[ST.PARTIAL]:'SERVICE',[ST.REJECTED]:'FLEET',
  [ST.FLEET_APPROVAL_REQ]:'FLEET',[ST.FLEET_APPROVED]:'SERVICE',[ST.FLEET_REJECTED]:'ADMIN',
  [ST.REPAIR]:'SERVICE',[ST.HIDDEN]:'SERVICE',[ST.REVISED]:'SERVICE',
  [ST.FINAL_CLAIM]:'TATA',[ST.FINAL_SETTLE_PENDING]:'TATA',
  [ST.PAY_PENDING]:'ACCOUNTS',[ST.PARTIAL_PAY]:'ACCOUNTS',[ST.PAID]:'ACCOUNTS',
  [ST.FIN_CLOSED]:'ADMIN',[ST.CLOSED]:'-',[ST.CLOSED_REJECTED]:'-'
};
const CAN = {
  HUB:['docs','docsdone','addldocs','manualrc','create'],
  FLEET:['dl','fleetdec'],
  SERVICE:['inspect','estimate','revise','startrepair','hidden','finaldocs','completerepair'],
  MARSH:['initdec','settle'], TATA:['initdec','settle'],
  ACCOUNTS:['payment','finclose'],
  ADMIN:['docs','docsdone','addldocs','manualrc','create','submitclaim','override','close','reopen','remind'],
  SUPERADMIN:['docs','docsdone','addldocs','manualrc','create','dl','fleetdec','inspect','estimate','revise','startrepair','hidden','finaldocs','completerepair','initdec','settle','payment','finclose','submitclaim','override','close','reopen','remind','users']
};
const canAct = (role, action) => (CAN[role]||[]).includes(action);
const hrsSince = t => t ? Math.floor((Date.now() - new Date(t).getTime())/36e5) : 0;
const inr = n => n==null||isNaN(n) ? '-' : 'Rs.' + Number(n).toLocaleString('en-IN');
const agoTxt = t => { const h=hrsSince(t); return h<24 ? h+' hrs' : Math.floor(h/24)+'d '+(h%24)+'h'; };

function aud(c, user, action, oldS, newS, remarks){
  c.audit.push({ at:new Date().toISOString(), user:user.name, role:ROLES[user.role]||user.role, action, oldStatus:oldS||'', newStatus:newS||'', remarks:remarks||'' });
}
function setStatus(c, user, newS, remarks){
  const old = c.status; c.status = newS; c.statusAt = new Date().toISOString();
  aud(c, user, 'Status change', old, newS, remarks);
}
function docsComplete(c){ return MANDATORY_DOCS.every(k=>c.docs[k]) && (c.docs.damage||[]).length>=2; }
function finalDocsComplete(c){ return FINAL_DOCS.every(k=>c.docs[k]); }
function latestEstimate(c){ return c.estimates.length ? c.estimates[c.estimates.length-1] : null; }
function totalPaid(c){ return c.payments.reduce((s,p)=>s+Number(p.amount||0),0); }
function expectedPay(c){
  if (c.settlement) return Number(c.settlement.finalRepairCost||0);
  return latestEstimate(c) ? latestEstimate(c).amount : 0;
}
function isInsurancePath(c){ return !(c.fleetApproval && c.fleetApproval.decision==='Approved' && c.approval && c.approval.decision==='Rejected'); }
function sla(){ return db.master('sla'); }
function slaInfo(c){
  const s = sla(), h = hrsSince(c.statusAt);
  if ([ST.REPORTED,ST.DOCS_PENDING].includes(c.status)) return b(h, s.docUploadHrs, 'Doc upload');
  if (c.status===ST.DL_PENDING) return b(h, s.dlUploadHrs, 'DL upload');
  if (c.status===ST.INSPECTION_PENDING) return b(h, s.inspectionHrs, 'Inspection');
  if ([ST.CLAIM_SUBMITTED,ST.INIT_APPROVAL_PENDING,ST.ADDL_DOCS].includes(c.status)) return b(hrsSince(c.claim?c.claim.submittedAt:c.statusAt), s.approvalHrs, 'Approval');
  if ([ST.PAY_PENDING,ST.PARTIAL_PAY].includes(c.status)) return b(hrsSince(c.finalClaim?c.finalClaim.submittedAt:c.statusAt), s.paymentHrs, 'Payment');
  if (c.status===ST.REPAIR) return b(hrsSince(c.repair.startedAt||c.statusAt), s.repairDays*24, 'Repair');
  return { h, limit:null, label:'', breach:false };
  function b(h, limit, label){ return { h, limit, label:label+' SLA '+limit+'h', breach:h>limit }; }
}
const ownerOf = c => { const r = OWNER_BY_STATUS[c.status]; return r==='-' ? '-' : (ROLES[r]||r); };

function baseCase(v, dt, by){
  const seq = Number(db.meta('seq')||1); db.setMeta('seq', seq+1);
  const yr = new Date().getFullYear();
  return { id:'BG-ACC-'+yr+'-'+String(seq).padStart(4,'0'), createdAt:dt, createdBy:by,
    status:ST.REPORTED, statusAt:dt, locked:false,
    vehicle:{reg:v.reg,hub:v.hub,city:v.city,fleet:v.fleet,odometer:0,running:'Running',model:v.model||'',variant:v.variant||'',chassis:v.chassis||'',towing:false},
    accident:{dt,location:'',statement:'',parked:'No',driverName:'',driverMobile:'',dlNo:''},
    rc:{fetched:!!v.rcOwner,manual:!v.rcOwner,owner:v.rcOwner||'',validTill:v.rcValid||'',chassis:v.chassis||''},
    policy:{fetched:!!v.policyNo,manual:!v.policyNo,no:v.policyNo||'',insured:v.insured||'',validTill:v.policyValid||'',insurer:v.policyNo?'Tata AIG General Insurance':''},
    docs:{damage:[],addl:[]}, dl:{file:null,status:'Pending',no:''},
    inspection:null, estimates:[], claim:null, approval:null, addlDocReqs:[],
    fleetApproval:null, repair:{startedAt:null,completedAt:null,remarks:'',hidden:[]},
    settlement:null, finalClaim:null, finalRepairCost:null, payments:[], closure:null, overrides:[], reopenLog:[],
    audit:[], remindersSent:0 };
}
function isDuplicate(reg, accDate){
  const d = new Date(accDate).toDateString();
  return db.allCases().find(c => c.vehicle.reg.toUpperCase()===reg.toUpperCase()
    && new Date(c.accident.dt).toDateString()===d && c.status!==ST.CLOSED_REJECTED);
}

/* ---------- actions (each returns {ok, ...} or {error}) ---------- */
const A = {};

A.create = async (user, _c, f) => {
  const need = ['reg','dt','city','hub','fleet','odometer','running','driverName','driverMobile','location','statement'];
  for (const k of need) if (!f[k]) return { error: 'Missing required field: '+k };
  const reg = String(f.reg).trim().toUpperCase();
  const dupe = isDuplicate(reg, f.dt);
  if (dupe && !f.dupeReason) return { error:'DUPLICATE', dupe: dupe.id };
  const vm = (db.master('vehicles')||[]).find(v=>v.reg===reg);
  const v = vm || { reg, hub:f.hub, city:f.city, fleet:f.fleet };
  const c = baseCase(v, new Date().toISOString(), user.name+' ('+ROLES[user.role]+')');
  c.accident = { dt:f.dt, location:f.location, statement:f.statement, parked:f.parked||'No', driverName:f.driverName, driverMobile:f.driverMobile, dlNo:'' };
  Object.assign(c.vehicle, { hub:f.hub, city:f.city, fleet:f.fleet, odometer:Number(f.odometer||0), running:f.running, towing:f.running==='Non-Running' });
  if (!vm) aud(c,user,'RC/Policy auto-fetch FAILED — vehicle not in master. Manual entry flagged.','','','Exception: vehicle details not found');
  else {
    aud(c,user,'RC & Insurance auto-fetched from vehicle master','','','Policy '+v.policyNo+' | Chassis '+v.chassis);
    if (v.policyValid && new Date(v.policyValid) < new Date()) aud(c,user,'WARNING: Insurance policy expired on '+v.policyValid,'','','Exception: policy expired');
  }
  c.status = ST.DOCS_PENDING; c.statusAt = new Date().toISOString();
  aud(c,user,'Case created — unique Case ID generated','',ST.DOCS_PENDING, f.dupeReason ? 'Duplicate override: '+f.dupeReason : (c.vehicle.towing ? 'Non-running vehicle — towing/recovery required' : ''));
  db.saveCase(c);
  return { ok:true, id:c.id };
};

A.docsdone = async (user, c, p) => {
  if (![ST.REPORTED,ST.DOCS_PENDING].includes(c.status)) return { error:'Not in document upload stage.' };
  const override = p && p.overrideReason;
  if (override && !canAct(user.role,'override')) return { error:'Only Admin can override.' };
  if (!docsComplete(c) && !override) return { error:'Mandatory photos missing (4 sides, odometer, chassis, 2 damage). Admin override required.' };
  if (override){ c.overrides.push({at:new Date().toISOString(),by:user.name,type:'Document override',reason:p.overrideReason}); aud(c,user,'ADMIN OVERRIDE: proceeded without all mandatory documents','','',p.overrideReason); }
  setStatus(c,user,ST.DL_PENDING, override?'Via admin override':'All mandatory photos & documents uploaded');
  db.saveCase(c); return { ok:true };
};

A.dl = async (user, c, p) => {
  if (!p.no) return { error:'DL number required.' };
  const override = p.overrideReason;
  if (override && !canAct(user.role,'override')) return { error:'Only Admin can override.' };
  if (!c.dl.file && !override) return { error:'Upload the DL file first.' };
  c.dl.no = p.no; c.dl.status = p.status||'Pending'; c.accident.dlNo = p.no;
  aud(c,user,'Driver Licence uploaded — validation: '+c.dl.status,'','','DL No: '+p.no);
  if (c.dl.status==='Valid' || override){
    if (override){ c.overrides.push({at:new Date().toISOString(),by:user.name,type:'DL override',reason:override}); aud(c,user,'ADMIN OVERRIDE: case moved ahead with DL status '+c.dl.status,'','',override); }
    setStatus(c,user,ST.INSPECTION_PENDING,'DL cleared — DMS inspection triggered');
    const r = await api.dms('inspection-request', c);
    aud(c,user,'API -> BGauss DMS: inspection request sent','','','Ref '+(r.ref||r.status||'live'));
  }
  db.saveCase(c); return { ok:true, held: c.status===ST.DL_PENDING };
};

A.inspect = async (user, c, p) => {
  if (!p.remarks || !p.damage) return { error:'Both inspection and damage remarks are required.' };
  c.inspection = { remarks:p.remarks, damage:p.damage, at:new Date().toISOString(), by:user.name };
  aud(c,user,'Inspection remarks added','','',p.remarks);
  db.saveCase(c); return { ok:true };
};

A.estimate = async (user, c, p) => {
  if (!p.amount || !p.remarks) return { error:'Amount and remarks required.' };
  const v = c.estimates.length + 1;
  c.estimates.push({ v, amount:Number(p.amount), parts:Number(p.parts||0), labour:Number(p.labour||0), remarks:p.remarks, at:new Date().toISOString(), by:user.name });
  await api.dms('estimate-upload', c, { amount:p.amount, version:v });
  if (v===1){
    setStatus(c,user,ST.ESTIMATE_CREATED,'Initial estimate v1: '+inr(p.amount));
    const missing = [];
    if (!docsComplete(c)) missing.push('accident photos');
    if (!c.dl.file && c.dl.status!=='Valid') missing.push('DL');
    if (!c.policy.no) missing.push('policy'); if (!c.rc.owner) missing.push('RC');
    if (missing.length===0 || c.overrides.length) setStatus(c,user,ST.PKG_READY,'Claim package auto-created (case details, KYC, RC, DL, policy, photos, estimate, inspection)');
    else aud(c,user,'Claim package incomplete: '+missing.join(', '),'','','Complete items to reach Claim Package Ready');
  } else {
    setStatus(c,user,ST.REVISED,'Revised estimate v'+v+': '+inr(p.amount)+' (version history retained)');
  }
  db.saveCase(c); return { ok:true, version:v };
};

A.submitclaim = async (user, c, p) => {
  if (c.status!==ST.PKG_READY) return { error:'Claim package is not ready yet.' };
  for (const k of ['claimType','cityOfRepair','pin','lossDesc','damageParts']) if (!p[k]) return { error:'Missing claim form field: '+k };
  const r = await api.tata('claim-submit', c, p);
  const claimNo = r.claimNo || ('PENDING-'+Date.now());
  c.claim = { submittedAt:new Date().toISOString(), tataClaimNo:claimNo, form:p };
  setStatus(c,user,ST.CLAIM_SUBMITTED,'Claim submitted to Tata via API — claim no '+claimNo);
  setStatus(c,user,ST.INIT_APPROVAL_PENDING,'Awaiting initial insurance assessment');
  db.saveCase(c); return { ok:true, claimNo };
};

A.initdec = async (user, c, p) => {
  if (![ST.CLAIM_SUBMITTED,ST.INIT_APPROVAL_PENDING].includes(c.status)) return { error:'No pending initial decision on this case.' };
  const d = p.decision;
  if (['Approved','Partially Approved'].includes(d) && !(Number(p.amount)>0)) return { error:'Approved amount required.' };
  if (['Rejected','Additional Documents Required'].includes(d) && !p.reason) return { error:'Reason is mandatory.' };
  c.approval = { decision:d, amount:Number(p.amount||0), reason:p.reason||'', at:new Date().toISOString(), by:user.name, remarks:p.reason||'' };
  await api.tata('status-update', c, { decision:d, amount:p.amount });
  if (d==='Approved') setStatus(c,user,ST.APPROVED,'Initial approval: '+inr(p.amount));
  else if (d==='Partially Approved') setStatus(c,user,ST.PARTIAL,'Partially approved '+inr(p.amount)+'. Balance auto-approved by Zomato per agreement — insurance pays approved amount, Zomato/Fleet pays balance.');
  else if (d==='Rejected'){ setStatus(c,user,ST.REJECTED,'Claim rejected: '+p.reason); setStatus(c,user,ST.FLEET_APPROVAL_REQ,'Auto-routed to Zomato/Fleet for repair approval'); }
  else { c.addlDocReqs.push({at:new Date().toISOString(),by:user.name,items:p.reason,resolved:false}); setStatus(c,user,ST.ADDL_DOCS,'Insurer requested: '+p.reason); }
  db.saveCase(c); return { ok:true };
};

A.addldocs = async (user, c, p) => {
  if (c.status!==ST.ADDL_DOCS) return { error:'No additional-documents request pending.' };
  if (!p.note) return { error:'Note required.' };
  const req = c.addlDocReqs.find(r=>!r.resolved); if (req) req.resolved = true;
  aud(c,user,'Additional documents uploaded','','',p.note);
  setStatus(c,user,ST.INIT_APPROVAL_PENDING,'Additional documents provided — back to insurer');
  db.saveCase(c); return { ok:true };
};

A.fleetdec = async (user, c, p) => {
  if (c.status!==ST.FLEET_APPROVAL_REQ) return { error:'Case is not awaiting Zomato/Fleet decision.' };
  if (p.decision==='Rejected' && !p.reason) return { error:'Rejection reason is mandatory.' };
  c.fleetApproval = { decision:p.decision, reason:p.reason||'', at:new Date().toISOString(), by:user.name };
  if (p.decision==='Approved') setStatus(c,user,ST.FLEET_APPROVED,'Zomato/Fleet approved repair — full cost payable by '+c.vehicle.fleet);
  else { setStatus(c,user,ST.FLEET_REJECTED,'Zomato/Fleet rejected: '+p.reason); setStatus(c,user,ST.CLOSED_REJECTED,'Case closed as rejected (audit trail stored)'); c.locked = true; c.closure = { closedAt:new Date().toISOString(), by:user.name, checklist:false, rejected:true }; }
  db.saveCase(c); return { ok:true };
};

A.startrepair = async (user, c, p) => {
  const allowed = [ST.APPROVED,ST.PARTIAL,ST.FLEET_APPROVED].includes(c.status);
  const override = p && p.overrideReason;
  if (override && !canAct(user.role,'override')) return { error:'Only Admin can override.' };
  if (!allowed && !override) return { error:'Repair can start only after approval, or Admin override for urgent repair.' };
  if (override){ c.overrides.push({at:new Date().toISOString(),by:user.name,type:'Urgent repair override',reason:override}); aud(c,user,'ADMIN OVERRIDE: urgent repair approved before insurance approval','','',override); }
  c.repair.startedAt = new Date().toISOString();
  const r = await api.dms('repair-start', c);
  setStatus(c,user,ST.REPAIR,'Repair start pushed to BGauss DMS (Ref '+(r.ref||'live')+')');
  db.saveCase(c); return { ok:true };
};

A.hidden = async (user, c, p) => {
  if (c.status!==ST.REPAIR) return { error:'Hidden damage can be reported only during repair.' };
  if (!p.remarks) return { error:'Remarks required.' };
  c.repair.hidden.push({ at:new Date().toISOString(), remarks:p.remarks, by:user.name });
  setStatus(c,user,ST.HIDDEN,'Hidden damage identified after opening vehicle: '+p.remarks);
  db.saveCase(c); return { ok:true };
};

A.completerepair = async (user, c, p) => {
  if (![ST.REPAIR,ST.HIDDEN,ST.REVISED].includes(c.status)) return { error:'Case is not under repair.' };
  if (!finalDocsComplete(c)) return { error:'Upload all 5 final photos and the final invoice before completing repair.' };
  if (!p.remarks || !p.finalCost) return { error:'Final cost and remarks required.' };
  c.repair.completedAt = new Date().toISOString(); c.repair.remarks = p.remarks;
  c.finalRepairCost = Number(p.finalCost);
  await api.dms('repair-completion', c, { finalCost:c.finalRepairCost });
  aud(c,user,'Repair completed. Final photos + invoice uploaded. Final repair cost '+inr(c.finalRepairCost),'','',p.remarks);
  if (isInsurancePath(c)){
    await api.tata('final-claim-submit', c, { finalCost:c.finalRepairCost, estimateVersions:c.estimates.length });
    c.finalClaim = { submittedAt:new Date().toISOString() };
    setStatus(c,user,ST.FINAL_CLAIM,'Final claim submitted to Tata via API (final cost, revised estimate, photos, invoice)');
    setStatus(c,user,ST.FINAL_SETTLE_PENDING,'Awaiting final settlement from Tata');
  } else {
    c.finalClaim = { submittedAt:new Date().toISOString() };
    c.settlement = { initialApproved:0, finalSettlement:0, finalRepairCost:c.finalRepairCost, balance:c.finalRepairCost, payer:c.vehicle.fleet, remarks:'Insurance rejected — full amount payable by fleet', at:new Date().toISOString(), by:'System' };
    setStatus(c,user,ST.PAY_PENDING,'Payment request raised to '+c.vehicle.fleet+' for '+inr(c.finalRepairCost));
  }
  db.saveCase(c); return { ok:true };
};

A.settle = async (user, c, p) => {
  if (![ST.FINAL_CLAIM,ST.FINAL_SETTLE_PENDING].includes(c.status)) return { error:'Case is not awaiting settlement.' };
  if (p.finalSettlement==null || p.finalSettlement==='') return { error:'Settlement amount required.' };
  const frc = Number(c.finalRepairCost || (latestEstimate(c)?latestEstimate(c).amount:0));
  const fs = Number(p.finalSettlement);
  const bal = Math.max(0, frc - fs);
  c.settlement = { initialApproved: c.approval?Number(c.approval.amount||0):0, finalSettlement:fs, finalRepairCost:frc, balance:bal, payer: bal>0?c.vehicle.fleet:'-', remarks:p.remarks||'', at:new Date().toISOString(), by:user.name };
  await api.tata('settlement-update', c, { finalSettlement:fs });
  setStatus(c,user,ST.PAY_PENDING,'Final settlement '+inr(fs)+'. Balance payable = Final Repair Cost - Settlement = '+inr(bal)+(bal>0?' (payer: '+c.vehicle.fleet+')':''));
  db.saveCase(c); return { ok:true, balance:bal };
};

A.payment = async (user, c, p) => {
  if (![ST.PAY_PENDING,ST.PARTIAL_PAY].includes(c.status)) return { error:'Case is not awaiting payment.' };
  if (!(Number(p.amount)>0) || !p.ref || !p.payer) return { error:'Amount, payer and reference number are required.' };
  const exp = expectedPay(c), before = totalPaid(c), after = before + Number(p.amount);
  const type = after===exp ? 'Full' : (Number(p.amount) < exp-before ? 'Partial/Short' : (after>exp ? 'Excess' : 'Full'));
  c.payments.push({ amount:Number(p.amount), date:p.date||new Date().toISOString().slice(0,10), payer:p.payer, ref:p.ref, invoice:p.invoice||'', diff:p.diff||'', type, at:new Date().toISOString(), by:user.name });
  aud(c,user,'Payment recorded: '+inr(p.amount)+' from '+p.payer+' (Ref '+p.ref+', Invoice '+(p.invoice||'-')+') — '+type,'','', p.diff?('Difference: '+p.diff):'');
  if (after>=exp) setStatus(c,user,ST.PAID,'Total received '+inr(after)+' of expected '+inr(exp)+(after>exp?' — EXCESS '+inr(after-exp):''));
  else setStatus(c,user,ST.PARTIAL_PAY,'Received '+inr(after)+' of expected '+inr(exp)+' — SHORT '+inr(exp-after));
  db.saveCase(c); return { ok:true, received:after, expected:exp };
};

A.finclose = async (user, c) => {
  if (c.status!==ST.PAID) return { error:'Payments must be fully received first.' };
  setStatus(c,user,ST.FIN_CLOSED,'Financial closure completed by Accounts — invoices mapped, payments reconciled');
  db.saveCase(c); return { ok:true };
};

function closureChecklist(c){
  return [
    ['Mandatory documents uploaded', docsComplete(c)||c.overrides.some(o=>o.type==='Document override')],
    ['Driver Licence on file / override', !!c.dl.file || c.dl.status==='Valid' || c.overrides.some(o=>o.type==='DL override')],
    ['Claim submitted', !!c.claim],
    ['Approval / rejection path completed', !!(c.approval||c.fleetApproval)],
    ['Repair completed or rejected', !!c.repair.completedAt || (c.fleetApproval&&c.fleetApproval.decision==='Rejected')],
    ['Final photos uploaded', finalDocsComplete(c)],
    ['Final invoice uploaded', !!c.docs.finv],
    ['Payment received / mapped', totalPaid(c)>=expectedPay(c) && c.payments.length>0],
    ['Financial closure completed', c.status===ST.FIN_CLOSED]
  ];
}

A.close = async (user, c) => {
  const cl = closureChecklist(c);
  if (cl.some(([,ok])=>!ok)) return { error:'Closure checklist not passed: '+cl.filter(([,ok])=>!ok).map(([l])=>l).join('; ') };
  c.closure = { closedAt:new Date().toISOString(), by:user.name, checklist:true }; c.locked = true;
  setStatus(c,user,ST.CLOSED,'Closure checklist passed — case closed and LOCKED');
  db.saveCase(c); return { ok:true };
};

A.reopen = async (user, c, p) => {
  if (!c.locked) return { error:'Case is not closed.' };
  if (!p.reason) return { error:'Reopen reason is mandatory.' };
  c.locked = false; c.reopenLog.push({ at:new Date().toISOString(), by:user.name, reason:p.reason });
  const back = c.closure && c.closure.rejected ? ST.FLEET_APPROVAL_REQ : ST.FIN_CLOSED;
  setStatus(c,user,back,'CASE REOPENED with Admin approval. Reason: '+p.reason);
  c.closure = null; db.saveCase(c); return { ok:true };
};

A.manualrc = async (user, c, p) => {
  c.rc = { fetched:false, manual:true, owner:p.owner||'', validTill:p.rcValid||'', chassis:p.chassis||'' };
  c.policy = { fetched:false, manual:true, no:p.policyNo||'', insured:p.insured||'', validTill:p.policyValid||'', insurer:'Tata AIG General Insurance' };
  aud(c,user,'RC/Policy entered manually (manual entry flag set)','','','');
  db.saveCase(c); return { ok:true };
};

/* ---------- reminder engine ---------- */
function approvalReminderCases(){
  const s = sla();
  return db.allCases().filter(c => c.claim && [ST.CLAIM_SUBMITTED,ST.INIT_APPROVAL_PENDING].includes(c.status) && hrsSince(c.claim.submittedAt)>s.approvalHrs);
}
function paymentReminderCases(){
  const s = sla();
  return db.allCases().filter(c => c.finalClaim && [ST.PAY_PENDING,ST.PARTIAL_PAY].includes(c.status) && hrsSince(c.finalClaim.submittedAt)>s.paymentHrs);
}
async function runReminderJob(kind, user, slot){
  const isA = kind==='approval';
  const list = isA ? approvalReminderCases() : paymentReminderCases();
  if (!list.length) return { ok:true, count:0 };
  const s = sla(), tpl = db.master('templates');
  let table = isA
    ? 'Case ID | City | Vehicle | Claim No | Submitted | Initial Estimate | Pending Since | Owner | Required Action\n'
    : 'Case ID | City | Vehicle | Claim No | Final Repair Cost | Settlement | Balance | Payer | Pending Amount | Pending Since | Owner\n';
  for (const c of list){
    if (isA){ const e = latestEstimate(c);
      table += [c.id,c.vehicle.city,c.vehicle.reg,c.claim.tataClaimNo,new Date(c.claim.submittedAt).toLocaleString('en-IN'),inr(e?e.amount:0),agoTxt(c.claim.submittedAt),ownerOf(c),'Give initial approval decision'].join(' | ')+'\n';
    } else { const st = c.settlement||{}; const pend = expectedPay(c)-totalPaid(c);
      table += [c.id,c.vehicle.city,c.vehicle.reg,c.claim?c.claim.tataClaimNo:'-',inr(st.finalRepairCost),inr(st.finalSettlement),inr(st.balance),(st.balance>0?'Insurance + '+st.payer:'Insurance'),inr(pend),agoTxt(c.finalClaim.submittedAt),ownerOf(c)].join(' | ')+'\n';
    }
    c.remindersSent = (c.remindersSent||0)+1;
    aud(c, user||{name:'System Scheduler',role:'ADMIN'}, 'Reminder email sent ('+(isA?'approval':'payment')+' — '+slot+')','','','Consolidated email');
    db.saveCase(c);
  }
  const body = (isA?tpl.approval:tpl.payment).replace('{N}',list.length).replace('{SLA}',isA?s.approvalHrs:s.paymentHrs).replace('{TABLE}',table);
  const to = isA ? (process.env.REMINDER_TO_APPROVAL||'marsh-claims@example.com; tata-claims@example.com')
                 : (process.env.REMINDER_TO_PAYMENT||'payments@example.com; accounts@example.com');
  const subject = '[ACRMS] '+(isA?'Approval':'Payment')+' pending — '+list.length+' case(s) — '+slot;
  db.log('reminder', { at:new Date().toISOString(), kind:isA?'Approval Reminder':'Payment Reminder', slot, to, count:list.length, body });
  await api.email(to, subject, body);
  return { ok:true, count:list.length };
}

module.exports = { ST, ROLES, OWNER_BY_STATUS, CAN, canAct, A, docsComplete, finalDocsComplete,
  latestEstimate, totalPaid, expectedPay, slaInfo, ownerOf, closureChecklist,
  approvalReminderCases, paymentReminderCases, runReminderJob, aud };
