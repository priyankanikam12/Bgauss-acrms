// bgauss-acrms\public\app.js
'use strict';
/* BGauss ACRMS client — talks to the server API. All rules are enforced server-side;
   this file only renders state and sends actions. */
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
const STATUS_LIST = Object.values(ST);
const ROLES = {
  HUB:'Hub Operator', FLEET:'Zomato / Fleet Operator', SERVICE:'BGauss Service Team', ADMIN:'BGauss Admin / MIS',
  MARSH:'Marsh / Insurance Broker', TATA:'Tata Insurance', ACCOUNTS:'BGauss Accounts / Finance', SUPERADMIN:'Super Admin'
};
const CLAIM_TYPES = ['Vehicle Damage','Partial Theft','Loss of Key','Damage to Tyres','Theft','Electric Surge Damage'];
const MANDATORY_DOCS = [['front','Front Photo'],['back','Back Photo'],['left','Left Photo'],['right','Right Photo'],['odo','Odometer Photo'],['chassis','Chassis No. Photo']];
const OPTIONAL_DOCS = [['video','Damage Video'],['kyc','KYC Document']];
const FINAL_DOCS = [['ffront','Final Front'],['fback','Final Back'],['fleft','Final Left'],['fright','Final Right'],['frepair','Repaired Area'],['finv','Final Invoice']];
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
const NEXT_ACTION = {
  [ST.REPORTED]:'Upload mandatory accident photos & documents',[ST.DOCS_PENDING]:'Upload mandatory accident photos & documents',
  [ST.DL_PENDING]:'Fleet to upload & validate Driver Licence',[ST.INSPECTION_PENDING]:'BGauss Service to inspect & create estimate',
  [ST.ESTIMATE_CREATED]:'System building claim package',[ST.PKG_READY]:'Submit claim to Tata Insurance',
  [ST.CLAIM_SUBMITTED]:'Awaiting Tata acknowledgement',[ST.INIT_APPROVAL_PENDING]:'Marsh/Tata to give initial approval decision',
  [ST.ADDL_DOCS]:'Upload additional documents requested by insurer',[ST.APPROVED]:'Start repair',[ST.PARTIAL]:'Start repair (balance auto-approved by Fleet)',
  [ST.REJECTED]:'Route to Zomato/Fleet approval',[ST.FLEET_APPROVAL_REQ]:'Zomato/Fleet to approve or reject repair',
  [ST.FLEET_APPROVED]:'Start repair (payer: Zomato/Fleet)',[ST.FLEET_REJECTED]:'Close case as rejected',
  [ST.REPAIR]:'Complete repair / report hidden damage',[ST.HIDDEN]:'Create revised estimate',[ST.REVISED]:'Complete repair & upload final photos/invoice',
  [ST.FINAL_CLAIM]:'Tata to provide final settlement',[ST.FINAL_SETTLE_PENDING]:'Tata to provide final settlement',
  [ST.PAY_PENDING]:'Record payment received',[ST.PARTIAL_PAY]:'Record balance payment',[ST.PAID]:'Complete financial closure',
  [ST.FIN_CLOSED]:'Run closure checklist & close case',[ST.CLOSED]:'—',[ST.CLOSED_REJECTED]:'—'
};
const CAN = {
  HUB:['docs','docsdone','addldocs','manualrc','create'],
  FLEET:['dl','fleetdec'],
  SERVICE:['inspect','estimate','revise','startrepair','hidden','finaldocs','completerepair'],
  MARSH:['initdec','settle'], TATA:['initdec','settle'],
  ACCOUNTS:['payment','finclose'],
  ADMIN:['docs','docsdone','addldocs','manualrc','create','submitclaim','override','close','reopen','remind','export'],
  SUPERADMIN:['docs','docsdone','addldocs','manualrc','create','dl','fleetdec','inspect','estimate','revise','startrepair','hidden','finaldocs','completerepair','initdec','settle','payment','finclose','submitclaim','override','close','reopen','remind','export','users']
};
const canAct = (role, a) => (CAN[role]||[]).includes(a);
/* ---------- helpers ---------- */
const $ = s=>document.querySelector(s);
const esc = s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const initials = name => String(name||'').trim().split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase();
const fmtDT = t=>t? new Date(t).toLocaleString('en-IN',{day:'2-digit',month:'short',year:'2-digit',hour:'2-digit',minute:'2-digit'}) : '—';
const fmtD = t=>t? new Date(t).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'2-digit'}) : '—';
const inr = n=>n==null||isNaN(n)?'—':'₹'+Number(n).toLocaleString('en-IN');
const hrsSince = t=>t? Math.floor((Date.now()-new Date(t).getTime())/36e5) : 0;
const agoTxt = t=>{ const h=hrsSince(t); return h<24? h+' hrs' : Math.floor(h/24)+'d '+(h%24)+'h'; };
let toastTimer=null;
function toast(m){ let t=$('#toast'); if(!t){ t=document.createElement('div'); t.id='toast'; t.className='toast'; document.body.appendChild(t);} t.textContent=m; t.style.display='block'; clearTimeout(toastTimer); toastTimer=setTimeout(()=>t.style.display='none',4200); }
function csvExport(name, headers, rows){ const q=v=>'"'+String(v==null?'':v).replace(/"/g,'""')+'"';
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob(['﻿'+[headers.map(q).join(','),...rows.map(r=>r.map(q).join(','))].join('\r\n')],{type:'text/csv;charset=utf-8'})); a.download=name; a.click(); toast('Exported '+name+' (opens in Excel)'); }
/* ---------- API layer ---------- */
let TOKEN = sessionStorage.getItem('acrms_token') || null;
async function apiFetch(url, opts={}){
  opts.headers = Object.assign({}, opts.headers, TOKEN ? { 'Authorization':'Bearer '+TOKEN } : {});
  const r = await fetch(url, opts);
  const j = await r.json().catch(()=>({ error:'Server error' }));
  if (r.status===401){ S.user=null; render(); throw new Error(j.error||'Login required'); }
  if (!r.ok) throw new Error(j.error||('Error '+r.status));
  return j;
}
async function action(type, caseId, payload){
  try { const out = await apiFetch('/api/action', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ type, caseId, payload }) });
    await refresh(); return out;
  } catch(e){ toast(e.message); return null; }
}
async function refresh(){
  const st = await apiFetch('/api/state');
  DB = st; DB.cases = st.cases||[];
  if (S.user) render();
}
/* ---------- state ---------- */
let DB = null;
const S = { user:null, view:'dashboard', caseId:null, filter:null, statusFilter:'', search:'', report:null };
/* ---------- computed ---------- */
function docsComplete(c){ return MANDATORY_DOCS.every(([k])=>c.docs[k]) && (c.docs.damage||[]).length>=2; }
function finalDocsComplete(c){ return FINAL_DOCS.every(([k])=>c.docs[k]); }
function latestEstimate(c){ return c.estimates.length? c.estimates[c.estimates.length-1] : null; }
function totalPaid(c){ return c.payments.reduce((s,p)=>s+Number(p.amount||0),0); }
function expectedPay(c){ if(c.settlement) return Number(c.settlement.finalRepairCost||0); return latestEstimate(c)? latestEstimate(c).amount:0; }
function slaInfo(c){
  const s=DB.sla, h=hrsSince(c.statusAt);
  const b=(h,limit,label)=>({h,limit,label:label+' SLA '+limit+'h',breach:h>limit});
  if([ST.REPORTED,ST.DOCS_PENDING].includes(c.status))return b(h,s.docUploadHrs,'Doc upload');
  if(c.status===ST.DL_PENDING)return b(h,s.dlUploadHrs,'DL upload');
  if(c.status===ST.INSPECTION_PENDING)return b(h,s.inspectionHrs,'Inspection');
  if([ST.CLAIM_SUBMITTED,ST.INIT_APPROVAL_PENDING,ST.ADDL_DOCS].includes(c.status))return b(hrsSince(c.claim?c.claim.submittedAt:c.statusAt),s.approvalHrs,'Approval');
  if([ST.PAY_PENDING,ST.PARTIAL_PAY].includes(c.status))return b(hrsSince(c.finalClaim?c.finalClaim.submittedAt:c.statusAt),s.paymentHrs,'Payment');
  if(c.status===ST.REPAIR)return b(hrsSince(c.repair.startedAt||c.statusAt),s.repairDays*24,'Repair');
  return {h,limit:null,label:'',breach:false};
}
function ownerOf(c){ const r=OWNER_BY_STATUS[c.status]; return r==='-'?'—':(ROLES[r]||r); }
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
function approvalReminderCases(){ return DB.cases.filter(c=>c.claim&&[ST.CLAIM_SUBMITTED,ST.INIT_APPROVAL_PENDING].includes(c.status)&&hrsSince(c.claim.submittedAt)>DB.sla.approvalHrs); }
function paymentReminderCases(){ return DB.cases.filter(c=>c.finalClaim&&[ST.PAY_PENDING,ST.PARTIAL_PAY].includes(c.status)&&hrsSince(c.finalClaim.submittedAt)>DB.sla.paymentHrs); }
function dashTiles(){
  const cs=DB.cases, f=fn=>cs.filter(fn);
  const open=cs.filter(c=>![ST.CLOSED,ST.CLOSED_REJECTED].includes(c.status));
  return [
    {t:'Total Accident Cases',n:cs.length,k:'all'},
    {t:'Pending Document Upload',n:f(c=>[ST.REPORTED,ST.DOCS_PENDING].includes(c.status)).length,k:ST.DOCS_PENDING,cls:'amber'},
    {t:'Pending DL Upload',n:f(c=>c.status===ST.DL_PENDING).length,k:ST.DL_PENDING,cls:'amber'},
    {t:'Pending Inspection',n:f(c=>c.status===ST.INSPECTION_PENDING).length,k:ST.INSPECTION_PENDING,cls:'amber'},
    {t:'Pending Estimate',n:f(c=>c.status===ST.INSPECTION_PENDING&&c.inspection).length,k:ST.INSPECTION_PENDING,cls:'amber'},
    {t:'Pending Claim Submission',n:f(c=>c.status===ST.PKG_READY).length,k:ST.PKG_READY,cls:'amber'},
    {t:'Pending Initial Approval',n:f(c=>[ST.CLAIM_SUBMITTED,ST.INIT_APPROVAL_PENDING].includes(c.status)).length,k:ST.INIT_APPROVAL_PENDING,cls:'blue'},
    {t:'Pending > '+DB.sla.approvalHrs+' Hrs (Approval)',n:approvalReminderCases().length,k:'appr12',cls:'red'},
    {t:'Approved',n:f(c=>c.approval&&c.approval.decision==='Approved').length,k:'apprv'},
    {t:'Partially Approved',n:f(c=>c.approval&&c.approval.decision==='Partially Approved').length,k:'partial'},
    {t:'Rejected',n:f(c=>c.approval&&c.approval.decision==='Rejected').length,k:'rej',cls:'red'},
    {t:'Pending Zomato/Fleet Approval',n:f(c=>c.status===ST.FLEET_APPROVAL_REQ).length,k:ST.FLEET_APPROVAL_REQ,cls:'amber'},
    {t:'Repair In Progress',n:f(c=>[ST.REPAIR,ST.HIDDEN,ST.REVISED].includes(c.status)).length,k:ST.REPAIR,cls:'blue'},
    {t:'Hidden Damage / Revised Est.',n:f(c=>c.repair.hidden.length>0||c.estimates.length>1).length,k:'hidden'},
    {t:'Final Claim Submitted',n:f(c=>!!c.finalClaim).length,k:'finalclaim'},
    {t:'Payment Pending',n:f(c=>[ST.PAY_PENDING,ST.PARTIAL_PAY].includes(c.status)).length,k:ST.PAY_PENDING,cls:'amber'},
    {t:'Payment Pending > '+DB.sla.paymentHrs+' Hrs',n:paymentReminderCases().length,k:'pay48',cls:'red'},
    {t:'Payment Received',n:f(c=>[ST.PAID,ST.FIN_CLOSED].includes(c.status)||c.payments.length>0).length,k:'paid'},
    {t:'Closed Cases',n:f(c=>[ST.CLOSED,ST.CLOSED_REJECTED].includes(c.status)).length,k:'closed'},
    {t:'SLA Breach Cases',n:open.filter(c=>slaInfo(c).breach).length,k:'sla',cls:'red'}
  ];
}
function tileFilter(k){
  const cs=DB.cases;
  switch(k){
    case 'all': return cs;
    case 'appr12': return approvalReminderCases();
    case 'pay48': return paymentReminderCases();
    case 'apprv': return cs.filter(c=>c.approval&&c.approval.decision==='Approved');
    case 'partial': return cs.filter(c=>c.approval&&c.approval.decision==='Partially Approved');
    case 'rej': return cs.filter(c=>c.approval&&c.approval.decision==='Rejected');
    case 'hidden': return cs.filter(c=>c.repair.hidden.length>0||c.estimates.length>1);
    case 'finalclaim': return cs.filter(c=>!!c.finalClaim);
    case 'paid': return cs.filter(c=>[ST.PAID,ST.FIN_CLOSED].includes(c.status)||c.payments.length>0);
    case 'closed': return cs.filter(c=>[ST.CLOSED,ST.CLOSED_REJECTED].includes(c.status));
    case 'sla': return cs.filter(c=>![ST.CLOSED,ST.CLOSED_REJECTED].includes(c.status)&&slaInfo(c).breach);
    case ST.DOCS_PENDING: return cs.filter(c=>[ST.REPORTED,ST.DOCS_PENDING].includes(c.status));
    case ST.INIT_APPROVAL_PENDING: return cs.filter(c=>[ST.CLAIM_SUBMITTED,ST.INIT_APPROVAL_PENDING].includes(c.status));
    case ST.REPAIR: return cs.filter(c=>[ST.REPAIR,ST.HIDDEN,ST.REVISED].includes(c.status));
    case ST.PAY_PENDING: return cs.filter(c=>[ST.PAY_PENDING,ST.PARTIAL_PAY].includes(c.status));
    default: return cs.filter(c=>c.status===k);
  }
}
const REPORTS = {
  'City-wise Accident Cases': ()=>{ const m={}; DB.cases.forEach(c=>{m[c.vehicle.city]=m[c.vehicle.city]||{n:0,open:0,cost:0}; m[c.vehicle.city].n++; if(![ST.CLOSED,ST.CLOSED_REJECTED].includes(c.status))m[c.vehicle.city].open++; m[c.vehicle.city].cost+=Number(c.finalRepairCost||latestEstimate(c)?.amount||0);});
    return {h:['City','Total Cases','Open','Est./Repair Cost'],r:Object.entries(m).map(([k,v])=>[k,v.n,v.open,inr(v.cost)])}; },
  'Hub-wise Accident Cases': ()=>{ const m={}; DB.cases.forEach(c=>{m[c.vehicle.hub]=(m[c.vehicle.hub]||0)+1;});
    return {h:['Hub','Cases'],r:Object.entries(m).map(([k,v])=>[k,v])}; },
  'Vehicle-wise Repair Cost': ()=>({h:['Vehicle','Cases','Total Repair/Est. Cost','Settled by Insurance','Balance to Fleet'],r:(()=>{const m={};DB.cases.forEach(c=>{const k=c.vehicle.reg;m[k]=m[k]||[0,0,0,0];m[k][0]++;m[k][1]+=Number(c.finalRepairCost||latestEstimate(c)?.amount||0);m[k][2]+=Number(c.settlement?.finalSettlement||0);m[k][3]+=Number(c.settlement?.balance||0);});return Object.entries(m).map(([k,v])=>[k,v[0],inr(v[1]),inr(v[2]),inr(v[3])]);})()}),
  'Repeat Accident Vehicles': ()=>{ const m={}; DB.cases.forEach(c=>{m[c.vehicle.reg]=(m[c.vehicle.reg]||0)+1;});
    return {h:['Vehicle','Accident Count','Flag'],r:Object.entries(m).sort((a,b)=>b[1]-a[1]).map(([k,v])=>[k,v,v>1?'⚠ REPEAT — review rider/route':'—'])}; },
  'Fleet Partner-wise Claim Status': ()=>{ const m={}; DB.cases.forEach(c=>{const k=c.vehicle.fleet;m[k]=m[k]||{n:0,ap:0,rj:0,pend:0};m[k].n++; if(c.approval?.decision==='Approved'||c.approval?.decision==='Partially Approved')m[k].ap++; else if(c.approval?.decision==='Rejected')m[k].rj++; else m[k].pend++;});
    return {h:['Fleet Partner','Cases','Approved/Partial','Rejected','Pending'],r:Object.entries(m).map(([k,v])=>[k,v.n,v.ap,v.rj,v.pend])}; },
  'Insurance Approval/Rejection': ()=>({h:['Case ID','Vehicle','Claim No','Decision','Approved Amt','Decided By','Decided At'],r:DB.cases.filter(c=>c.approval).map(c=>[c.id,c.vehicle.reg,c.claim?.tataClaimNo||'—',c.approval.decision,inr(c.approval.amount),c.approval.by,fmtDT(c.approval.at)])}),
  'Partial Approval Report': ()=>({h:['Case ID','Vehicle','Estimate','Approved','Balance (auto-approved by Fleet)'],r:DB.cases.filter(c=>c.approval?.decision==='Partially Approved').map(c=>{const e=latestEstimate(c)?.amount||0;return [c.id,c.vehicle.reg,inr(e),inr(c.approval.amount),inr(e-c.approval.amount)];})}),
  'Balance Payable by Zomato/Fleet': ()=>({h:['Case ID','Vehicle','Fleet','Final Repair Cost','Insurance Settlement','Balance Payable','Status'],r:DB.cases.filter(c=>c.settlement&&c.settlement.balance>0).map(c=>[c.id,c.vehicle.reg,c.vehicle.fleet,inr(c.settlement.finalRepairCost),inr(c.settlement.finalSettlement),inr(c.settlement.balance),c.status])}),
  'Payment Pending Report': ()=>({h:['Case ID','Vehicle','Claim No','Expected','Received','Pending','Pending Since','Owner'],r:DB.cases.filter(c=>[ST.PAY_PENDING,ST.PARTIAL_PAY].includes(c.status)).map(c=>[c.id,c.vehicle.reg,c.claim?.tataClaimNo||'—',inr(expectedPay(c)),inr(totalPaid(c)),inr(expectedPay(c)-totalPaid(c)),c.finalClaim?agoTxt(c.finalClaim.submittedAt):'—',ownerOf(c)])}),
  'SLA Breach Report': ()=>({h:['Case ID','Status','Owner','Pending','SLA Limit','Breach'],r:DB.cases.filter(c=>![ST.CLOSED,ST.CLOSED_REJECTED].includes(c.status)).map(c=>{const s=slaInfo(c);return [c.id,c.status,ownerOf(c),s.h+' hrs',s.limit?s.limit+' hrs':'—',s.breach?'YES':'No'];})}),
  'Average Approval Time': ()=>{const d=DB.cases.filter(c=>c.claim&&c.approval).map(c=>(new Date(c.approval.at)-new Date(c.claim.submittedAt))/36e5);
    return {h:['Metric','Value'],r:[['Cases with decision',d.length],['Average approval time',d.length?(d.reduce((a,b)=>a+b,0)/d.length).toFixed(1)+' hrs':'—'],['Max',d.length?Math.max(...d).toFixed(1)+' hrs':'—']]};},
  'Average Repair Time': ()=>{const d=DB.cases.filter(c=>c.repair.startedAt&&c.repair.completedAt).map(c=>(new Date(c.repair.completedAt)-new Date(c.repair.startedAt))/864e5);
    return {h:['Metric','Value'],r:[['Repairs completed',d.length],['Average repair time',d.length?(d.reduce((a,b)=>a+b,0)/d.length).toFixed(1)+' days':'—']]};},
  'Open vs Closed Ageing': ()=>({h:['Case ID','Status','Age (days)','Bucket'],r:DB.cases.map(c=>{const d=Math.floor(hrsSince(c.createdAt)/24);return [c.id,c.status,d,d<=3?'0-3d':d<=7?'4-7d':d<=15?'8-15d':'15d+'];})}),
  'Claim vs Settlement Amount': ()=>({h:['Case ID','Initial Estimate','Final Repair Cost','Initial Approved','Final Settlement','Balance (Fleet)'],r:DB.cases.filter(c=>c.claim).map(c=>[c.id,inr(c.estimates[0]?.amount),inr(c.finalRepairCost||c.settlement?.finalRepairCost),inr(c.approval?.amount),inr(c.settlement?.finalSettlement),inr(c.settlement?.balance)])}),
  'Estimate Revision Report': ()=>({h:['Case ID','Vehicle','Versions','Initial','Latest','Change','Hidden Damage Notes'],r:DB.cases.filter(c=>c.estimates.length>0).map(c=>{const i=c.estimates[0].amount,l=latestEstimate(c).amount;return [c.id,c.vehicle.reg,c.estimates.length,inr(i),inr(l),inr(l-i),c.repair.hidden.map(x=>x.remarks).join('; ')||'—'];})})
};
/* ---------- UI ---------- */
function statusBadge(st){
  const red=[ST.REJECTED,ST.FLEET_REJECTED,ST.CLOSED_REJECTED], amb=[ST.DOCS_PENDING,ST.DL_PENDING,ST.INSPECTION_PENDING,ST.ADDL_DOCS,ST.PAY_PENDING,ST.FLEET_APPROVAL_REQ,ST.PARTIAL_PAY,ST.REPORTED],
  blu=[ST.CLAIM_SUBMITTED,ST.INIT_APPROVAL_PENDING,ST.REPAIR,ST.HIDDEN,ST.REVISED,ST.FINAL_CLAIM,ST.FINAL_SETTLE_PENDING];
  const cls=red.includes(st)?'b-red':amb.includes(st)?'b-amber':blu.includes(st)?'b-blue':'b-green';
  return '<span class="badge '+cls+'">'+esc(st)+'</span>';
}
function modal(html){ closeModal(); const d=document.createElement('div'); d.className='mback'; d.id='mback'; d.innerHTML='<div class="modal">'+html+'</div>'; d.onclick=e=>{if(e.target===d)closeModal();}; document.body.appendChild(d); }
function closeModal(){ const d=$('#mback'); if(d)d.remove(); }
function bindUploads(){
  document.querySelectorAll('input[type=file][data-doc]').forEach(inp=>{
    inp.onchange=async ()=>{
      const f=inp.files[0]; if(!f)return;
      const fd=new FormData(); fd.append('file', f);
      try{
        await apiFetch('/api/upload?caseId='+encodeURIComponent(S.caseId)+'&doc='+encodeURIComponent(inp.dataset.doc), { method:'POST', body:fd });
        toast(f.name+' uploaded'); await refresh();
      }catch(e){ toast(e.message); }
    };
  });
}
function fileLink(rec){
  if(!rec)return '';
  const img=/\.(jpe?g|png|gif|webp)$/i.test(rec.name);
  return img? '<img src="'+esc(rec.file||'')+'">' : '';
}
function docCell(c,key,label,rec,canUp){
  const r=rec!==undefined?rec:c.docs[key];
  return '<div class="doc'+(r?' ok':'')+'">'+(r?fileLink(r):'')+'<span class="nm">'+esc(label)+'</span>'+
    (r? '✔ <a href="'+esc(r.file||'#')+'" target="_blank">'+esc(r.name)+'</a><br><small>'+fmtDT(r.at)+'</small>' : (canUp&&!c.locked? '<label class="up">Upload<input type="file" data-doc="'+key+'" accept="image/*,video/*,.pdf" style="display:none"></label>' : '<span style="color:var(--red)">Pending</span>'))+'</div>';
}
function render(){
  const app=$('#app');
  if(!S.user){ app.innerHTML=loginView(); return; }
  const u=S.user;
  const tabs=[['dashboard','Dashboard'],['cases','Cases']];
  if(canAct(u.role,'create')) tabs.push(['newcase','+ New Case']);
  if(['ADMIN','SUPERADMIN'].includes(u.role)) tabs.push(['reports','Reports'],['reminders','Reminders'],['integrations','API Log']);
  if(u.role==='SUPERADMIN') tabs.push(['adminpanel','Setup']);
  tabs.push(['account','My Account']);
  let body='';
  if(S.view==='dashboard')body=dashView();
  else if(S.view==='cases')body=casesView();
  else if(S.view==='case')body=caseView();
  else if(S.view==='newcase')body=newCaseView();
  else if(S.view==='reports')body=reportsView();
  else if(S.view==='reminders')body=remindersView();
  else if(S.view==='integrations')body=integView();
  else if(S.view==='adminpanel')body=adminPanelView();
  else if(S.view==='account')body=accountView();
  app.innerHTML=
  '<header class="app"><span class="logo">⚡ BGauss ACRMS</span><span class="badge" style="background:rgba(255,255,255,.15);color:#fff">LIVE SERVER</span>'+
  '<div class="usermenu-wrap">'+
    '<button class="avatar-btn" onclick="toggleUserMenu(event)">'+esc(initials(u.name))+'</button>'+
    '<div class="usermenu" id="usermenu">'+
      '<div class="um-top"><div class="avatar-lg">'+esc(initials(u.name))+'</div>'+
        '<div><div class="um-name">'+esc(u.name)+'</div><div class="um-email">'+esc(u.email||u.id||'')+'</div></div></div>'+
      '<span class="badge b-green um-role">'+esc(ROLES[u.role]||u.role)+'</span>'+
      '<div class="um-div"></div>'+
      '<a href="#" class="um-signout" onclick="closeUserMenu();logout();return false">Sign out</a>'+
    '</div>'+
  '</div></header>'+
  '<nav class="tabs">'+tabs.map(([k,l])=>'<button class="'+((S.view===k||(k==='cases'&&S.view==='case'))?'on':'')+'" onclick="go(\''+k+'\')">'+l+'</button>').join('')+'</nav>'+
  '<main>'+body+'</main>';
  bindUploads();
}
function go(v){ S.view=v; if(v!=='case')S.caseId=null; if(v==='cases')S.filter=null; render(); window.scrollTo(0,0); }
function openCase(id){ S.caseId=id; S.view='case'; render(); window.scrollTo(0,0); }
function toggleUserMenu(e){
  if(e) e.stopPropagation();
  const m=$('#usermenu');
  if(!m)return;
  m.style.display = m.style.display==='block' ? 'none' : 'block';
}
function closeUserMenu(){ const m=$('#usermenu'); if(m)m.style.display='none'; }
document.addEventListener('click', e=>{
  const wrap = e.target.closest && e.target.closest('.usermenu-wrap');
  if(!wrap) closeUserMenu();
});
async function logout(){ try{await apiFetch('/api/logout',{method:'POST'});}catch(e){} TOKEN=null; sessionStorage.removeItem('acrms_token'); S.user=null; render(); }

/* ---------- login (redesigned: navy split-screen with BGauss branding) ---------- */
function loginView(){
  return '<div id="login">'+
    '<div class="login-left">'+
      '<div class="brand"><img src="/assets/bgauss-logo.png" alt="BGauss"><div><div class="bn">BGauss</div><div class="bs">Electric Mobility</div></div></div>'+
      '<div><h1>Accident Claim &amp; Repair Management System</h1><p class="tag">Centralise. Track. Resolve. Your complete accident-to-settlement platform for fleet operations.</p></div>'+
      '<div class="scoot"><img src="/assets/Bg0-scooty.png" alt="BGauss fleet"></div>'+
    '</div>'+
    '<div class="login-right"><div class="login-box">'+
      '<h2>Welcome back</h2><p class="sub">Sign in to your ACRMS account</p>'+
      '<label>Login ID</label><div class="field-icon"><span class="ic">👤</span><input id="l_id" placeholder="e.g. hub1" autocomplete="username"></div>'+
      '<label>Password</label><div class="field-icon"><span class="ic">🔒</span><input id="l_pw" type="password" autocomplete="current-password" onkeydown="if(event.key===\'Enter\')doLogin()"></div>'+
      '<div class="actbar" style="margin-top:18px"><button class="btn" onclick="doLogin()">Sign In →</button></div>'+
      '<p class="login-foot">Access is role-based. Contact your Super Admin for credentials.<br>© 2026 BGauss · ACRMS</p>'+
    '</div></div>'+
  '</div>';
}
async function doLogin(){
  try{
    const out=await apiFetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:$('#l_id').value.trim(),password:$('#l_pw').value})});
    TOKEN=out.token; sessionStorage.setItem('acrms_token',TOKEN);
    S.user=out.user; await refresh(); S.view='dashboard'; render();
  }catch(e){ toast(e.message); }
}
function accountView(){
  return '<h2>My Account</h2><div class="card" style="max-width:420px"><h3>Change password</h3>'+
  '<label>Current password</label><input id="pw_cur" type="password"><label>New password (8+ chars)</label><input id="pw_new" type="password">'+
  '<div class="actbar"><button class="btn sm" onclick="doChangePw()">Update password</button></div></div>';
}
async function doChangePw(){
  try{ await apiFetch('/api/password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({current:$('#pw_cur').value,newPass:$('#pw_new').value})}); toast('Password updated.'); go('dashboard'); }
  catch(e){ toast(e.message); }
}
function dashView(){
  const tiles=dashTiles();
  const mine=DB.cases.filter(c=>OWNER_BY_STATUS[c.status]===S.user.role && ![ST.CLOSED,ST.CLOSED_REJECTED].includes(c.status));
  return '<h2>Operations Dashboard</h2><div class="tiles">'+tiles.map(t=>'<div class="tile '+(t.cls||'')+'" onclick="S.filter=\''+esc(t.k)+'\';S.view=\'cases\';render()"><div class="n">'+t.n+'</div><div class="t">'+esc(t.t)+'</div></div>').join('')+'</div>'+
  (mine.length? '<div class="card" style="margin-top:16px"><h3>🔔 Action required from you ('+ROLES[S.user.role]+')</h3>'+caseTable(mine)+'</div>':'')+
  '<div class="card" style="margin-top:16px"><h3>Owner-wise pending (open cases)</h3>'+ownerTable()+'</div>';
}
function ownerTable(){
  const m={}; DB.cases.filter(c=>![ST.CLOSED,ST.CLOSED_REJECTED].includes(c.status)).forEach(c=>{const o=ownerOf(c);m[o]=m[o]||{n:0,br:0};m[o].n++;if(slaInfo(c).breach)m[o].br++;});
  return '<div class="scroll-x"><table><tr><th>Current Owner</th><th>Open Cases</th><th>SLA Breached</th></tr>'+Object.entries(m).map(([k,v])=>'<tr><td>'+esc(k)+'</td><td>'+v.n+'</td><td class="'+(v.br?'sla-bad':'sla-ok')+'">'+v.br+'</td></tr>').join('')+'</table></div>';
}
function caseTable(list){
  if(!list.length)return '<p class="note">No cases.</p>';
  return '<div class="scroll-x"><table><tr><th>Case ID</th><th>Vehicle</th><th class="hide-m">City / Hub</th><th>Status</th><th class="hide-m">Owner</th><th>SLA</th><th class="hide-m">Next Action</th></tr>'+
  list.map(c=>{const s=slaInfo(c);return '<tr class="click" onclick="openCase(\''+c.id+'\')"><td><b>'+c.id+'</b><br><small>'+fmtD(c.createdAt)+'</small></td><td>'+esc(c.vehicle.reg)+'<br><small>'+esc(c.vehicle.fleet)+'</small></td><td class="hide-m">'+esc(c.vehicle.city)+'<br><small>'+esc(c.vehicle.hub)+'</small></td><td>'+statusBadge(c.status)+'</td><td class="hide-m">'+esc(ownerOf(c))+'</td><td class="'+(s.breach?'sla-bad':'sla-ok')+'">'+(s.limit?(s.h+'h/'+s.limit+'h'+(s.breach?' ⚠':'')):'—')+'</td><td class="hide-m" style="font-size:12px">'+esc(NEXT_ACTION[c.status]||'')+'</td></tr>';}).join('')+'</table></div>';
}
function casesView(){
  let list=DB.cases;
  if(S.filter){ const set=new Set(tileFilter(S.filter).map(c=>c.id)); list=list.filter(c=>set.has(c.id)); }
  if(S.statusFilter) list=list.filter(c=>c.status===S.statusFilter);
  if(S.search){ const q=S.search.toLowerCase(); list=list.filter(c=>(c.id+c.vehicle.reg+c.vehicle.city+c.vehicle.hub+(c.claim?c.claim.tataClaimNo:'')).toLowerCase().includes(q)); }
  list=[...list].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
  return '<h2>Cases '+(S.filter?'<span class="badge b-blue">filtered: '+esc(S.filter)+' <a href="#" onclick="S.filter=null;render();return false">✕</a></span>':'')+'</h2>'+
  '<div class="flt"><input placeholder="Search case / vehicle / claim no" value="'+esc(S.search)+'" oninput="S.search=this.value;render()">'+
  '<select onchange="S.statusFilter=this.value;render()"><option value="">All statuses</option>'+STATUS_LIST.map(s=>'<option '+(S.statusFilter===s?'selected':'')+'>'+s+'</option>').join('')+'</select>'+
  (canAct(S.user.role,'export')?'<button class="btn sec sm" onclick="exportCases()">⬇ Export to Excel</button>':'')+'</div>'+
  '<div class="card">'+caseTable(list)+'</div>';
}
function exportCases(){
  csvExport('ACRMS-Cases.csv',['Case ID','Created','Vehicle','City','Hub','Fleet','Status','Owner','Claim No','Initial Estimate','Final Repair Cost','Approved Amt','Settlement','Balance','Paid','Pending Hrs','SLA Breach'],
    DB.cases.map(c=>{const s=slaInfo(c);return [c.id,fmtDT(c.createdAt),c.vehicle.reg,c.vehicle.city,c.vehicle.hub,c.vehicle.fleet,c.status,ownerOf(c),c.claim?.tataClaimNo||'',c.estimates[0]?.amount||'',c.finalRepairCost||c.settlement?.finalRepairCost||'',c.approval?.amount||'',c.settlement?.finalSettlement||'',c.settlement?.balance||'',totalPaid(c),s.h,s.breach?'YES':'No'];}));
}
/* ---------- case detail ---------- */
function caseView(){
  const c=DB.cases.find(x=>x.id===S.caseId); if(!c)return '<p>Case not found.</p>';
  const u=S.user, s=slaInfo(c);
  const head='<div class="card"><div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><h2 style="margin:0">'+c.id+'</h2>'+statusBadge(c.status)+(c.locked?'<span class="badge b-grey">🔒 LOCKED</span>':'')+
  '<span style="margin-left:auto;font-size:12.5px;color:var(--mut)">Owner: <b>'+esc(ownerOf(c))+'</b> · '+(s.limit?('<span class="'+(s.breach?'sla-bad':'sla-ok')+'">'+s.label+' — '+s.h+'h elapsed'+(s.breach?' ⚠ BREACH':'')+'</span>'):'')+'</span></div>'+
  '<p style="margin-top:6px;font-size:13px"><b>Next action:</b> '+esc(NEXT_ACTION[c.status]||'—')+'</p>'+actionBar(c)+'</div>';
  const kv=arr=>arr.map(x=>{const[a,b]=x.split(/,(.+)/);return '<b>'+a+'</b><span>'+esc(b)+'</span>';}).join('');
  const det='<div class="card sect"><h3>🛵 Accident & Vehicle Details</h3><div class="grid g2"><div class="kv">'+
  kv(['Vehicle Reg No,'+c.vehicle.reg,'Model,'+(c.vehicle.model||'—')+' '+(c.vehicle.variant||''),'Chassis No,'+(c.rc.chassis||c.vehicle.chassis||'—'),'Hub,'+c.vehicle.hub,'City,'+c.vehicle.city,'Fleet Partner,'+c.vehicle.fleet,'Odometer,'+c.vehicle.odometer+' km','Running Status,'+c.vehicle.running+(c.vehicle.towing?' (towing required)':'')])+'</div><div class="kv">'+
  kv(['Accident Date/Time,'+fmtDT(c.accident.dt),'Location,'+(c.accident.location||'—'),'Parked?,'+c.accident.parked,'Driver,'+(c.accident.driverName||'—'),'Driver Mobile,'+(c.accident.driverMobile||'—'),'Created By,'+c.createdBy,'Created At,'+fmtDT(c.createdAt)])+
  '</div></div><p class="note" style="margin-top:10px"><b>Rider statement:</b> '+esc(c.accident.statement||'—')+'</p></div>';
  const rcp='<div class="card sect"><h3>📄 RC & Insurance '+(c.rc.manual||c.policy.manual?'<span class="badge b-amber">MANUAL ENTRY</span>':'<span class="badge b-green">AUTO-FETCHED</span>')+'</h3><div class="grid g2"><div class="kv">'+
  '<b>RC Owner</b><span>'+esc(c.rc.owner||'—')+'</span><b>RC Valid Till</b><span>'+esc(c.rc.validTill||'—')+'</span><b>Chassis</b><span>'+esc(c.rc.chassis||'—')+'</span></div><div class="kv">'+
  '<b>Insurer</b><span>'+esc(c.policy.insurer||'—')+'</span><b>Policy No</b><span>'+esc(c.policy.no||'—')+'</span><b>Insured</b><span>'+esc(c.policy.insured||'—')+'</span><b>Policy Valid Till</b><span>'+esc(c.policy.validTill||'—')+(c.policy.validTill&&new Date(c.policy.validTill)<new Date()?' <span class="badge b-red">EXPIRED</span>':'')+'</span></div></div>'+
  ((c.rc.manual||c.policy.manual)&&canAct(u.role,'manualrc')&&!c.locked?'<div class="actbar"><button class="btn sec sm" onclick="mManualRC()">✎ Enter RC/Policy manually</button></div>':'')+'</div>';
  const docs='<div class="card sect"><h3>📷 Accident Evidence '+(docsComplete(c)?'<span class="badge b-green">COMPLETE</span>':'<span class="badge b-amber">'+(MANDATORY_DOCS.filter(([k])=>!c.docs[k]).length+Math.max(0,2-(c.docs.damage||[]).length))+' PENDING</span>')+'</h3><div class="docgrid">'+
  MANDATORY_DOCS.map(([k,l])=>docCell(c,k,l,undefined,canAct(u.role,'docs'))).join('')+
  (c.docs.damage||[]).map((d,i)=>docCell(c,'','Damage #'+(i+1),d,false)).join('')+
  '<div class="doc"><span class="nm">Damage Photos (min 2)</span>'+((c.docs.damage||[]).length)+' uploaded'+(canAct(u.role,'docs')&&!c.locked?'<br><label class="up">+ Add<input type="file" data-doc="damage" accept="image/*" style="display:none"></label>':'')+'</div>'+
  OPTIONAL_DOCS.map(([k,l])=>docCell(c,k,l+' (opt)',undefined,canAct(u.role,'docs'))).join('')+'</div>'+
  (c.addlDocReqs.some(r=>!r.resolved)?'<p class="note danger-note"><b>Insurer requested additional documents:</b> '+esc(c.addlDocReqs.filter(r=>!r.resolved).map(r=>r.items).join('; '))+'</p>':'')+
  ((c.docs.addl||[]).length?'<p class="note"><b>Additional docs:</b> '+c.docs.addl.map(d=>'<a href="'+esc(d.file||'#')+'" target="_blank">'+esc(d.name)+'</a>').join(', ')+'</p>':'')+
  (canAct(u.role,'addldocs')&&!c.locked?'<div class="actbar"><label class="up btn sec sm" style="display:inline-block">+ Additional document<input type="file" data-doc="addl" style="display:none" accept="image/*,.pdf"></label></div>':'')+'</div>';
  const dl='<div class="card sect"><h3>🪪 Driver Licence '+(c.dl.file?'<span class="badge '+(c.dl.status==='Valid'?'b-green':c.dl.status==='Invalid'?'b-red':'b-amber')+'">'+c.dl.status+'</span>':'<span class="badge b-amber">NOT UPLOADED</span>')+'</h3>'+
  '<div class="kv"><b>DL Number</b><span>'+esc(c.dl.no||'—')+'</span><b>File</b><span>'+(c.dl.file?'<a href="'+esc(c.dl.file.file||'#')+'" target="_blank">'+esc(c.dl.file.name)+'</a> · '+fmtDT(c.dl.file.at):'—')+'</span></div>'+
  (canAct(u.role,'dl')&&!c.locked&&c.status===ST.DL_PENDING?'<div class="actbar"><label class="up btn sec sm" style="display:inline-block">Upload DL file<input type="file" data-doc="dlfile" style="display:none" accept="image/*,.pdf"></label><button class="btn sm" onclick="mDL()">Validate DL & proceed</button></div>':'')+'</div>';
  const insp='<div class="card sect"><h3>🔧 Inspection & Estimates (DMS)</h3>'+
  (c.inspection?'<div class="kv"><b>Inspection Remarks</b><span>'+esc(c.inspection.remarks)+'</span><b>Damage Remarks</b><span>'+esc(c.inspection.damage)+'</span><b>By / At</b><span>'+esc(c.inspection.by)+' · '+fmtDT(c.inspection.at)+'</span></div>':'<p class="note">Inspection pending.</p>')+
  (c.estimates.length?'<div class="scroll-x" style="margin-top:8px"><table><tr><th>Ver</th><th>Amount</th><th>Parts</th><th>Labour</th><th>Remarks</th><th>By / At</th></tr>'+c.estimates.map(e=>'<tr><td>v'+e.v+(e.v===1?' (Initial)':' (Revised)')+'</td><td><b>'+inr(e.amount)+'</b></td><td>'+inr(e.parts)+'</td><td>'+inr(e.labour)+'</td><td>'+esc(e.remarks)+'</td><td>'+esc(e.by)+'<br><small>'+fmtDT(e.at)+'</small></td></tr>').join('')+'</table></div>':'')+
  (c.repair.hidden.length?'<p class="note danger-note"><b>Hidden damage log:</b><br>'+c.repair.hidden.map(h=>'• '+esc(h.remarks)+' — '+esc(h.by)+', '+fmtDT(h.at)).join('<br>')+'</p>':'')+'</div>';
  const claim='<div class="card sect"><h3>🏦 Claim & Insurance Approval</h3>'+
  (c.claim?'<div class="kv"><b>Tata Claim No</b><span><b>'+esc(c.claim.tataClaimNo)+'</b></span><b>Submitted At</b><span>'+fmtDT(c.claim.submittedAt)+'</span><b>Claim Type</b><span>'+esc(c.claim.form.claimType)+'</span><b>City of Repair / PIN</b><span>'+esc(c.claim.form.cityOfRepair)+' / '+esc(c.claim.form.pin)+'</span><b>Loss Description</b><span>'+esc(c.claim.form.lossDesc)+'</span><b>Damage Parts</b><span>'+esc(c.claim.form.damageParts)+'</span></div>':'<p class="note">Claim not yet submitted. Package status: '+(c.status===ST.PKG_READY?'<b>READY</b> — all documents compiled.':'building — complete docs, DL and estimate first.')+'</p>')+
  (c.approval?'<p class="note"><b>Initial decision:</b> '+esc(c.approval.decision)+(c.approval.amount?' — '+inr(c.approval.amount):'')+(c.approval.reason?' · '+esc(c.approval.reason):'')+'<br><small>'+esc(c.approval.by)+' · '+fmtDT(c.approval.at)+'</small>'+(c.approval.decision==='Partially Approved'?'<br><b>Business rule:</b> balance auto-approved by Zomato — insurance pays approved amount; Zomato/Fleet pays balance.':'')+'</p>':'')+
  (c.fleetApproval?'<p class="note '+(c.fleetApproval.decision==='Rejected'?'danger-note':'')+'"><b>Zomato/Fleet decision:</b> '+esc(c.fleetApproval.decision)+(c.fleetApproval.reason?' — '+esc(c.fleetApproval.reason):'')+'<br><small>'+esc(c.fleetApproval.by)+' · '+fmtDT(c.fleetApproval.at)+'</small></p>':'')+'</div>';
  const repair='<div class="card sect"><h3>🛠 Repair '+(c.repair.completedAt?'<span class="badge b-green">COMPLETED</span>':c.repair.startedAt?'<span class="badge b-blue">IN PROGRESS</span>':'')+'</h3>'+
  '<div class="kv"><b>Started</b><span>'+fmtDT(c.repair.startedAt)+'</span><b>Completed</b><span>'+fmtDT(c.repair.completedAt)+'</span><b>Remarks</b><span>'+esc(c.repair.remarks||'—')+'</span><b>Final Repair Cost</b><span><b>'+inr(c.finalRepairCost||c.settlement?.finalRepairCost)+'</b></span></div>'+
  '<h3 style="margin-top:12px">Final Photos & Invoice</h3><div class="docgrid">'+FINAL_DOCS.map(([k,l])=>docCell(c,k,l,undefined,canAct(u.role,'finaldocs'))).join('')+'</div></div>';
  const money='<div class="card sect"><h3>💰 Settlement & Payments</h3>'+
  (c.settlement?'<div class="grid g3"><div class="tile"><div class="n" style="font-size:18px">'+inr(c.settlement.initialApproved)+'</div><div class="t">Initial Approved</div></div><div class="tile"><div class="n" style="font-size:18px">'+inr(c.settlement.finalSettlement)+'</div><div class="t">Final Settlement</div></div><div class="tile"><div class="n" style="font-size:18px">'+inr(c.settlement.finalRepairCost)+'</div><div class="t">Final Repair Cost</div></div><div class="tile '+(c.settlement.balance>0?'amber':'')+'"><div class="n" style="font-size:18px">'+inr(c.settlement.balance)+'</div><div class="t">Balance Payable ('+esc(c.settlement.payer)+')</div></div><div class="tile"><div class="n" style="font-size:18px">'+inr(totalPaid(c))+'</div><div class="t">Total Received</div></div><div class="tile '+(expectedPay(c)-totalPaid(c)>0?'red':'')+'"><div class="n" style="font-size:18px">'+inr(Math.max(0,expectedPay(c)-totalPaid(c)))+'</div><div class="t">Pending Amount</div></div></div>'+(c.settlement.remarks?'<p class="note">'+esc(c.settlement.remarks)+'</p>':''):'<p class="note">Settlement not yet recorded.</p>')+
  (c.payments.length?'<div class="scroll-x" style="margin-top:8px"><table><tr><th>Amount</th><th>Type</th><th>Payer</th><th>Ref</th><th>Invoice</th><th>Date</th><th>By</th></tr>'+c.payments.map(p=>'<tr><td><b>'+inr(p.amount)+'</b></td><td>'+esc(p.type)+'</td><td>'+esc(p.payer)+'</td><td>'+esc(p.ref)+'</td><td>'+esc(p.invoice||'—')+'</td><td>'+fmtD(p.date)+'</td><td>'+esc(p.by)+'</td></tr>').join('')+'</table></div>':'')+'</div>';
  const closure='<div class="card sect"><h3>✅ Closure Checklist</h3><table>'+closureChecklist(c).map(([l,ok])=>'<tr><td>'+esc(l)+'</td><td class="'+(ok?'sla-ok':'sla-bad')+'">'+(ok?'✔ Pass':'✘ Pending')+'</td></tr>').join('')+'</table>'+
  (c.overrides.length?'<p class="note danger-note"><b>Overrides:</b><br>'+c.overrides.map(o=>'• ['+esc(o.type)+'] '+esc(o.reason)+' — '+esc(o.by)+', '+fmtDT(o.at)).join('<br>')+'</p>':'')+
  (c.reopenLog.length?'<p class="note"><b>Reopen history:</b><br>'+c.reopenLog.map(o=>'• '+esc(o.reason)+' — '+esc(o.by)+', '+fmtDT(o.at)).join('<br>')+'</p>':'')+'</div>';
  const audit='<div class="card sect"><h3>📜 Audit Trail ('+c.audit.length+' entries)</h3><div class="timeline">'+[...c.audit].reverse().map(a=>'<div class="tl"><b>'+esc(a.action)+'</b>'+(a.oldStatus&&a.newStatus?' <span class="w">['+esc(a.oldStatus)+' → '+esc(a.newStatus)+']</span>':'')+(a.remarks?'<br>'+esc(a.remarks):'')+'<br><span class="w">'+esc(a.user)+' · '+esc(a.role)+' · '+fmtDT(a.at)+'</span></div>').join('')+'</div></div>';
  return '<p style="margin-bottom:8px"><a href="#" onclick="go(\'cases\');return false">← Back to cases</a></p>'+head+det+rcp+docs+dl+insp+claim+repair+money+closure+audit;
}
function actionBar(c){
  const u=S.user, A=[];
  if(c.locked){ if(canAct(u.role,'reopen')) A.push('<button class="btn warn sm" onclick="mReopen()">🔓 Reopen (Admin, reason required)</button>'); return A.length?'<div class="actbar">'+A.join('')+'</div>':''; }
  if([ST.REPORTED,ST.DOCS_PENDING].includes(c.status)&&canAct(u.role,'docsdone')) A.push('<button class="btn sm" onclick="doAct(\'docsdone\')">Submit documents → DL stage</button>');
  if([ST.REPORTED,ST.DOCS_PENDING].includes(c.status)&&canAct(u.role,'override')) A.push('<button class="btn warn sm" onclick="mOverride(\'docsdone\')">Admin override: skip mandatory docs</button>');
  if(c.status===ST.DL_PENDING&&canAct(u.role,'dl')) A.push('<button class="btn sm" onclick="mDL()">Upload / Validate DL</button>');
  if(c.status===ST.DL_PENDING&&canAct(u.role,'override')) A.push('<button class="btn warn sm" onclick="mOverride(\'dl\')">Admin override: proceed without valid DL</button>');
  if(c.status===ST.INSPECTION_PENDING&&canAct(u.role,'inspect')) A.push('<button class="btn sm" onclick="mInspect()">Add inspection remarks</button>');
  if([ST.INSPECTION_PENDING,ST.ESTIMATE_CREATED].includes(c.status)&&canAct(u.role,'estimate')&&c.inspection) A.push('<button class="btn sm" onclick="mEstimate(1)">Create initial estimate</button>');
  if(c.status===ST.PKG_READY&&canAct(u.role,'submitclaim')) A.push('<button class="btn blue sm" onclick="mSubmitClaim()">Submit claim to Tata (API)</button>');
  if([ST.CLAIM_SUBMITTED,ST.INIT_APPROVAL_PENDING].includes(c.status)&&canAct(u.role,'initdec')) A.push('<button class="btn blue sm" onclick="mInitDec()">Record initial decision</button>');
  if(c.status===ST.ADDL_DOCS&&canAct(u.role,'addldocs')) A.push('<button class="btn sm" onclick="mAddl()">Mark additional docs provided</button>');
  if(c.status===ST.FLEET_APPROVAL_REQ&&canAct(u.role,'fleetdec')) A.push('<button class="btn blue sm" onclick="mFleetDec()">Zomato/Fleet decision</button>');
  if([ST.APPROVED,ST.PARTIAL,ST.FLEET_APPROVED].includes(c.status)&&canAct(u.role,'startrepair')) A.push('<button class="btn sm" onclick="doAct(\'startrepair\')">▶ Start repair (push to DMS)</button>');
  if(!c.repair.startedAt&&c.estimates.length>0&&canAct(u.role,'override')&&![ST.REPAIR,ST.HIDDEN,ST.REVISED,ST.APPROVED,ST.PARTIAL,ST.FLEET_APPROVED,ST.CLOSED,ST.CLOSED_REJECTED,ST.PAY_PENDING,ST.PAID,ST.FIN_CLOSED,ST.PARTIAL_PAY,ST.FINAL_CLAIM,ST.FINAL_SETTLE_PENDING].includes(c.status)) A.push('<button class="btn warn sm" onclick="mOverride(\'startrepair\')">Admin override: urgent repair</button>');
  if(c.status===ST.REPAIR&&canAct(u.role,'hidden')) A.push('<button class="btn warn sm" onclick="mHidden()">Report hidden damage</button>');
  if([ST.REPAIR,ST.HIDDEN].includes(c.status)&&canAct(u.role,'revise')) A.push('<button class="btn sm" onclick="mEstimate(0)">Create revised estimate</button>');
  if([ST.REPAIR,ST.HIDDEN,ST.REVISED].includes(c.status)&&canAct(u.role,'completerepair')) A.push('<button class="btn sm" onclick="mCompleteRepair()">✔ Complete repair + final claim</button>');
  if([ST.FINAL_CLAIM,ST.FINAL_SETTLE_PENDING].includes(c.status)&&canAct(u.role,'settle')) A.push('<button class="btn blue sm" onclick="mSettle()">Record final settlement</button>');
  if([ST.PAY_PENDING,ST.PARTIAL_PAY].includes(c.status)&&canAct(u.role,'payment')) A.push('<button class="btn sm" onclick="mPayment()">Record payment received</button>');
  if(c.status===ST.PAID&&canAct(u.role,'finclose')) A.push('<button class="btn sm" onclick="doAct(\'finclose\')">Complete financial closure</button>');
  if(c.status===ST.FIN_CLOSED&&canAct(u.role,'close')) A.push('<button class="btn sm" onclick="doAct(\'close\')">🔒 Close case (checklist)</button>');
  return A.length?'<div class="actbar">'+A.join('')+'</div>':'';
}
/* ---------- action handlers ---------- */
const cur=()=>DB.cases.find(x=>x.id===S.caseId);
async function doAct(type,payload){ const out=await action(type,S.caseId,payload||{}); if(out)toast('Done.'); }
function mOverride(kind){
  const t=kind==='docsdone'?'proceed without all mandatory documents':kind==='dl'?'proceed without valid DL':'urgent repair before approval';
  modal('<h3>⚠ Admin Override</h3><p class="note danger-note">Override: '+t+'. Reason is mandatory and stored in the audit trail.</p><label>Override reason *</label><textarea id="ov" rows="3"></textarea><div class="actbar"><button class="btn warn" onclick="doOverride(\''+kind+'\')">Confirm override</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>');
}
async function doOverride(kind){
  const r=$('#ov').value.trim(); if(!r){toast('Reason is mandatory.');return;}
  const c=cur();
  const payload = kind==='dl' ? {no:c.dl.no||'PENDING-OVERRIDE',status:c.dl.status,overrideReason:r} : {overrideReason:r};
  const out=await action(kind,S.caseId,payload);
  if(out){ closeModal(); toast('Override applied & logged.'); }
}
function mDL(){
  const c=cur();
  modal('<h3>🪪 Validate Driver Licence</h3><label>DL Number *</label><input id="dlno" value="'+esc(c.dl.no)+'"><label>Validation status *</label><select id="dlst"><option>Valid</option><option>Pending</option><option>Invalid</option></select><p class="note">'+(c.dl.file?'File on record: '+esc(c.dl.file.name):'⚠ Upload the DL file first (button in the Driver Licence section).')+'<br>Case moves to Inspection only when DL is uploaded & Valid (or Admin override). DMS inspection API fires automatically.</p><div class="actbar"><button class="btn" onclick="doDL()">Save DL</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>');
}
async function doDL(){
  const out=await action('dl',S.caseId,{no:$('#dlno').value.trim(),status:$('#dlst').value});
  if(out){ closeModal(); if(out.held)toast('DL saved but not Valid — case stays in DL Upload Pending.'); }
}
function mInspect(){ modal('<h3>🔧 DMS Inspection</h3><label>Inspection remarks *</label><textarea id="ir" rows="2"></textarea><label>Damage remarks *</label><textarea id="dr" rows="2"></textarea><div class="actbar"><button class="btn" onclick="doInspect()">Save inspection</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>'); }
async function doInspect(){ const out=await action('inspect',S.caseId,{remarks:$('#ir').value.trim(),damage:$('#dr').value.trim()}); if(out){closeModal();toast('Inspection saved. Now create the estimate.');} }
function mEstimate(first){
  modal('<h3>'+(first?'💵 Initial Estimate':'💵 Revised Estimate (new version)')+'</h3><label>Total amount (₹) *</label><input id="ea" type="number" min="1"><div class="grid g2"><div><label>Parts (₹)</label><input id="ep" type="number"></div><div><label>Labour (₹)</label><input id="el" type="number"></div></div><label>Remarks *</label><textarea id="er" rows="2"></textarea><div class="actbar"><button class="btn" onclick="doEstimate()">Save estimate</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>');
}
async function doEstimate(){ const out=await action('estimate',S.caseId,{amount:$('#ea').value,parts:$('#ep').value,labour:$('#el').value,remarks:$('#er').value.trim()}); if(out)closeModal(); }
function mSubmitClaim(){
  const c=cur(),e=latestEstimate(c);
  modal('<h3>🏦 Submit Claim to Tata Insurance (API)</h3><p class="note">Pre-filled from case. Submits via the Tata adapter ('+(DB.integrationModes?DB.integrationModes.tata:'SIMULATED')+' mode).</p><div class="grid g2">'+
  '<div><label>Policy number</label><input id="f_pol" value="'+esc(c.policy.no)+'"></div><div><label>Loss date & time</label><input value="'+esc(fmtDT(c.accident.dt))+'" disabled></div>'+
  '<div><label>Insured name</label><input id="f_ins" value="'+esc(c.policy.insured)+'"></div><div><label>Mobile</label><input id="f_mob" value="'+esc(c.accident.driverMobile)+'"></div>'+
  '<div><label>Email</label><input id="f_em" value="claims@bgauss.com"></div><div><label>Claim type *</label><select id="f_ct">'+CLAIM_TYPES.map(t=>'<option>'+t+'</option>').join('')+'</select></div>'+
  '<div><label>City of repair *</label><input id="f_city" value="'+esc(c.vehicle.city)+'"></div><div><label>PIN code *</label><input id="f_pin"></div>'+
  '<div><label>Relationship with insured</label><input id="f_rel" value="Owner - Corporate"></div><div><label>Vehicle parked?</label><select id="f_park"><option '+(c.accident.parked==='Yes'?'selected':'')+'>Yes</option><option '+(c.accident.parked!=='Yes'?'selected':'')+'>No</option></select></div>'+
  '<div><label>Driver name</label><input id="f_dn" value="'+esc(c.accident.driverName)+'"></div><div><label>Driver licence no</label><input id="f_dl" value="'+esc(c.dl.no)+'"></div></div>'+
  '<label>Loss description *</label><textarea id="f_ld" rows="2">'+esc(c.accident.statement)+'</textarea><label>Damage parts *</label><input id="f_dp" value="'+esc(c.inspection?c.inspection.damage:'')+'">'+
  '<p class="note">Attached package: KYC, RC, DL, policy, photos, estimate '+inr(e?e.amount:0)+', inspection remarks.</p>'+
  '<div class="actbar"><button class="btn blue" onclick="doSubmitClaim()">Submit to Tata API</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>');
}
async function doSubmitClaim(){
  const g=id=>$(id).value.trim();
  const out=await action('submitclaim',S.caseId,{claimType:$('#f_ct').value,cityOfRepair:g('#f_city'),pin:g('#f_pin'),lossDesc:g('#f_ld'),damageParts:g('#f_dp'),relationship:g('#f_rel'),parked:$('#f_park').value,driverName:g('#f_dn'),dlNo:g('#f_dl'),mobile:g('#f_mob'),email:g('#f_em'),policyNo:g('#f_pol'),insured:g('#f_ins')});
  if(out){ closeModal(); toast('Claim submitted. Tata claim no: '+out.claimNo); }
}
function mInitDec(){
  const c=cur(),e=latestEstimate(c);
  modal('<h3>🏦 Initial Insurance Assessment</h3><p class="note">Estimate on file: <b>'+inr(e?e.amount:0)+'</b> · Claim '+esc(c.claim.tataClaimNo)+'</p><label>Decision *</label><select id="d_dec" onchange="$(\'#d_amt_w\').style.display=[\'Approved\',\'Partially Approved\'].includes(this.value)?\'block\':\'none\';$(\'#d_rsn_w\').style.display=[\'Rejected\',\'Additional Documents Required\'].includes(this.value)?\'block\':\'none\'"><option>Approved</option><option>Partially Approved</option><option>Rejected</option><option>Additional Documents Required</option></select>'+
  '<div id="d_amt_w"><label>Approved amount (₹) *</label><input id="d_amt" type="number" value="'+(e?e.amount:'')+'"></div>'+
  '<div id="d_rsn_w" style="display:none"><label>Reason / documents required *</label><textarea id="d_rsn" rows="2"></textarea></div>'+
  '<p class="note">Rules: Approved/Partial → repair can start. Partial → balance auto-approved by Zomato. Rejected → routes to Zomato/Fleet approval.</p>'+
  '<div class="actbar"><button class="btn blue" onclick="doInitDec()">Record decision</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>');
}
async function doInitDec(){
  const out=await action('initdec',S.caseId,{decision:$('#d_dec').value,amount:$('#d_amt')?$('#d_amt').value:0,reason:$('#d_rsn')?$('#d_rsn').value.trim():''});
  if(out)closeModal();
}
function mAddl(){ modal('<h3>Additional documents provided</h3><label>Note (what was uploaded) *</label><textarea id="an" rows="2"></textarea><p class="note">Upload the files via "+ Additional document" in the Evidence section first.</p><div class="actbar"><button class="btn" onclick="doAddl()">Send back to insurer</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>'); }
async function doAddl(){ const out=await action('addldocs',S.caseId,{note:$('#an').value.trim()}); if(out)closeModal(); }
function mFleetDec(){
  const c=cur(),e=latestEstimate(c);
  modal('<h3>🛵 Zomato/Fleet Decision — insurance rejected this claim</h3><p class="note danger-note">Insurer reason: '+esc(c.approval?c.approval.reason:'—')+'<br>Repair estimate: <b>'+inr(e?e.amount:0)+'</b> — if approved, full amount payable by '+esc(c.vehicle.fleet)+'.</p><label>Decision *</label><select id="fd"><option>Approved</option><option>Rejected</option></select><label>Reason (mandatory if rejected)</label><textarea id="fr" rows="2"></textarea><div class="actbar"><button class="btn blue" onclick="doFleetDec()">Record decision</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>');
}
async function doFleetDec(){ const out=await action('fleetdec',S.caseId,{decision:$('#fd').value,reason:$('#fr').value.trim()}); if(out)closeModal(); }
function mHidden(){ modal('<h3>⚠ Hidden Damage Identified</h3><label>Hidden damage remarks *</label><textarea id="hr" rows="3" placeholder="Damage found after opening the vehicle..."></textarea><p class="note">Add photos via "+ Additional document". Then create a revised estimate.</p><div class="actbar"><button class="btn warn" onclick="doHidden()">Log hidden damage</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>'); }
async function doHidden(){ const out=await action('hidden',S.caseId,{remarks:$('#hr').value.trim()}); if(out)closeModal(); }
function mCompleteRepair(){
  const c=cur(),e=latestEstimate(c);
  if(!finalDocsComplete(c)){ toast('Upload all 5 final photos + final invoice first (Repair section).'); return; }
  modal('<h3>✔ Complete Repair & Submit Final Claim</h3><label>Final repair cost (₹) *</label><input id="cr_cost" type="number" value="'+(e?e.amount:'')+'"><label>Repair completion remarks *</label><textarea id="cr_rem" rows="2"></textarea><div class="actbar"><button class="btn" onclick="doCompleteRepair()">Complete & submit</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>');
}
async function doCompleteRepair(){ const out=await action('completerepair',S.caseId,{finalCost:$('#cr_cost').value,remarks:$('#cr_rem').value.trim()}); if(out)closeModal(); }
function mSettle(){
  const c=cur();
  modal('<h3>💰 Final Insurance Settlement</h3><p class="note">Final repair cost: <b>'+inr(c.finalRepairCost)+'</b> · Initial approved: '+inr(c.approval?c.approval.amount:0)+'<br>Formula: <b>Balance Payable = Final Repair Cost − Final Settlement</b>. Balance payable by '+esc(c.vehicle.fleet)+'.</p><label>Final settlement amount (₹) *</label><input id="st_amt" type="number"><label>Settlement remarks</label><textarea id="st_rem" rows="2"></textarea><div class="actbar"><button class="btn blue" onclick="doSettle()">Record settlement</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>');
}
async function doSettle(){ const out=await action('settle',S.caseId,{finalSettlement:$('#st_amt').value,remarks:$('#st_rem').value.trim()}); if(out)closeModal(); }
function mPayment(){
  const c=cur(),pend=expectedPay(c)-totalPaid(c);
  modal('<h3>💳 Record Payment Received</h3><p class="note">Pending: <b>'+inr(pend)+'</b>. Multiple parties supported. Full / partial / short / excess handled automatically.</p><div class="grid g2">'+
  '<div><label>Amount (₹) *</label><input id="p_amt" type="number"></div><div><label>Payment date *</label><input id="p_dt" type="date" value="'+new Date().toISOString().slice(0,10)+'"></div>'+
  '<div><label>Payer *</label><select id="p_payer"><option>Tata AIG</option><option>'+esc(c.vehicle.fleet)+'</option><option>Other</option></select></div><div><label>Reference no *</label><input id="p_ref"></div>'+
  '<div><label>Tax invoice mapping</label><input id="p_inv" placeholder="INV-BG-XXXX"></div><div><label>Difference remarks</label><input id="p_diff" placeholder="If short/excess"></div></div>'+
  '<div class="actbar"><button class="btn" onclick="doPayment()">Save payment</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>');
}
async function doPayment(){
  const out=await action('payment',S.caseId,{amount:$('#p_amt').value,date:$('#p_dt').value,payer:$('#p_payer').value,ref:$('#p_ref').value.trim(),invoice:$('#p_inv').value.trim(),diff:$('#p_diff').value.trim()});
  if(out)closeModal();
}
function mReopen(){ modal('<h3>🔓 Reopen Closed Case</h3><p class="note danger-note">Reopening requires Admin approval. Reason is mandatory and stored permanently.</p><label>Reason *</label><textarea id="ro" rows="3"></textarea><div class="actbar"><button class="btn warn" onclick="doReopen()">Reopen case</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>'); }
async function doReopen(){ const out=await action('reopen',S.caseId,{reason:$('#ro').value.trim()}); if(out)closeModal(); }
function mManualRC(){
  const c=cur();
  modal('<h3>✎ Manual RC / Policy Entry</h3><p class="note danger-note">Auto-fetch failed — entries carry a MANUAL ENTRY flag.</p><div class="grid g2"><div><label>RC owner</label><input id="m_own" value="'+esc(c.rc.owner)+'"></div><div><label>RC valid till</label><input id="m_rcv" type="date"></div><div><label>Chassis no</label><input id="m_ch" value="'+esc(c.rc.chassis)+'"></div><div><label>Policy no</label><input id="m_pol" value="'+esc(c.policy.no)+'"></div><div><label>Insured</label><input id="m_ins" value="'+esc(c.policy.insured)+'"></div><div><label>Policy valid till</label><input id="m_pv" type="date"></div></div><div class="actbar"><button class="btn" onclick="doManualRC()">Save (manual flag)</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>');
}
async function doManualRC(){
  const out=await action('manualrc',S.caseId,{owner:$('#m_own').value,rcValid:$('#m_rcv').value,chassis:$('#m_ch').value,policyNo:$('#m_pol').value,insured:$('#m_ins').value,policyValid:$('#m_pv').value});
  if(out)closeModal();
}
/* ---------- new case ---------- */
function newCaseView(){
  const M=DB.masters;
  return '<h2>🚨 Report New Accident</h2><div class="card"><p class="note">One accident = one Case ID. Duplicate check runs on vehicle + date. RC & insurance auto-fetch from vehicle master.</p><div class="grid g2">'+
  '<div><label>Vehicle registration no *</label><input id="n_reg" placeholder="e.g. TS09EV1234" list="regs"><datalist id="regs">'+(M.vehicles||[]).map(v=>'<option>'+v.reg+'</option>').join('')+'</datalist></div>'+
  '<div><label>Accident date & time *</label><input id="n_dt" type="datetime-local" value="'+new Date(Date.now()-new Date().getTimezoneOffset()*6e4).toISOString().slice(0,16)+'"></div>'+
  '<div><label>City *</label><select id="n_city">'+M.cities.map(x=>'<option>'+x+'</option>').join('')+'</select></div>'+
  '<div><label>Hub *</label><select id="n_hub">'+M.hubs.map(h=>'<option>'+h.id+'</option>').join('')+'</select></div>'+
  '<div><label>Fleet partner *</label><select id="n_fleet">'+M.fleets.map(x=>'<option>'+x+'</option>').join('')+'</select></div>'+
  '<div><label>Odometer reading (km) *</label><input id="n_odo" type="number"></div>'+
  '<div><label>Vehicle status *</label><select id="n_run"><option>Running</option><option>Non-Running</option></select></div>'+
  '<div><label>Driver name *</label><input id="n_dn"></div>'+
  '<div><label>Driver mobile *</label><input id="n_dm"></div>'+
  '<div><label>Vehicle parked at time?</label><select id="n_park"><option>No</option><option>Yes</option></select></div></div>'+
  '<label>Accident location *</label><input id="n_loc"><label>Rider accident statement *</label><textarea id="n_st" rows="3"></textarea>'+
  '<div class="actbar"><button class="btn" onclick="doCreate()">Create case → get Case ID</button></div></div>';
}
async function doCreate(){
  const g=id=>$(id).value.trim();
  const f={reg:g('#n_reg'),dt:$('#n_dt').value,city:$('#n_city').value,hub:$('#n_hub').value,fleet:$('#n_fleet').value,odometer:g('#n_odo'),running:$('#n_run').value,driverName:g('#n_dn'),driverMobile:g('#n_dm'),parked:$('#n_park').value,location:g('#n_loc'),statement:g('#n_st')};
  try{
    let out=await apiFetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'create',payload:f})});
    await refresh(); toast('Case created: '+out.id+'. Now upload the mandatory photos.'); openCase(out.id);
  }catch(e){
    if(String(e.message).startsWith('DUPLICATE')){
      const reason=prompt('⚠ DUPLICATE: a case already exists for this vehicle on this date.\nTo proceed anyway, enter an override reason (or Cancel):');
      if(!reason)return;
      f.dupeReason=reason;
      try{ const out=await apiFetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'create',payload:f})});
        await refresh(); toast('Case created: '+out.id); openCase(out.id); }catch(e2){ toast(e2.message); }
    } else toast(e.message);
  }
}
/* ---------- reports / reminders / integrations / setup ---------- */
function reportsView(){
  if(!S.report)S.report=Object.keys(REPORTS)[0];
  const rep=REPORTS[S.report]();
  return '<h2>MIS Reports</h2><div class="flt"><select onchange="S.report=this.value;render()" style="min-width:280px">'+Object.keys(REPORTS).map(k=>'<option '+(k===S.report?'selected':'')+'>'+k+'</option>').join('')+'</select>'+
  '<button class="btn sec sm" onclick="exportReport()">⬇ Export to Excel</button><button class="btn sec sm" onclick="exportCases()">⬇ Export all cases</button></div>'+
  '<div class="card scroll-x"><h3>'+esc(S.report)+'</h3><table><tr>'+rep.h.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr>'+(rep.r.length?rep.r.map(r=>'<tr>'+r.map(x=>'<td>'+(typeof x==='string'&&x.startsWith('₹')?x:esc(x))+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="'+rep.h.length+'">No data</td></tr>')+'</table></div>';
}
function exportReport(){ const rep=REPORTS[S.report](); csvExport(S.report.replace(/[^a-z0-9]+/gi,'-')+'.csv',rep.h,rep.r); }
function remindersView(){
  const a=approvalReminderCases(),p=paymentReminderCases(),log=DB.reminderLog||[];
  return '<h2>SLA Reminder Engine</h2><div class="card"><p class="note">The server runs these automatically every day at 11:00 AM (approval + payment) and 5:00 PM (approval), India time — even when nobody is logged in. Email mode: <b>'+(DB.integrationModes?DB.integrationModes.email:'SIMULATED')+'</b>'+(DB.integrationModes&&DB.integrationModes.email==='SIMULATED'?' (emails are recorded below; connect SMTP in settings to send real mail)':'')+'.</p>'+
  '<div class="actbar"><button class="btn sm" onclick="runRem(\'approval\')">▶ Run approval reminder now ('+a.length+' eligible)</button><button class="btn sm" onclick="runRem(\'payment\')">▶ Run payment reminder now ('+p.length+' eligible)</button></div></div>'+
  '<div class="card"><h3>Sent reminders ('+log.length+')</h3>'+(log.map(r=>'<div class="email"><b>'+esc(r.kind)+'</b> · '+esc(r.slot)+' · '+fmtDT(r.at)+' · To: '+esc(r.to)+' · '+r.count+' case(s)\n\n'+esc(r.body)+'</div>').join('')||'<p class="note">No reminders sent yet.</p>')+'</div>';
}
async function runRem(kind){
  try{ const out=await apiFetch('/api/reminders/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind})});
    toast(out.count?('Reminder sent for '+out.count+' case(s).'):'No cases qualify right now.'); await refresh();
  }catch(e){ toast(e.message); }
}
function integView(){
  const log=DB.integrationLog||[];
  return '<h2>Integration Log</h2><div class="card"><p class="note">Every outbound call to BGauss DMS, Tata Insurance and the Email Gateway is logged here. Adapters switch from SIMULATED to LIVE the moment API URLs + keys are set in the server settings — no code changes.</p><div class="scroll-x"><table><tr><th>Time</th><th>System</th><th>Mode</th><th>Endpoint</th><th>Payload</th><th>Response</th></tr>'+
  log.slice(0,100).map(l=>'<tr><td>'+fmtDT(l.at)+'</td><td>'+esc(l.system)+'</td><td>'+esc(l.mode||'')+'</td><td>'+esc(l.endpoint)+'</td><td style="font-size:11px">'+esc(JSON.stringify(l.payload))+'</td><td style="font-size:11px">'+esc(JSON.stringify(l.response))+'</td></tr>').join('')+'</table></div></div>';
}
function adminPanelView(){
  const s=DB.sla, users=DB.users||[], modes=DB.integrationModes||{};
  return '<h2>Super Admin — Setup</h2>'+
  '<div class="card"><h3>👥 Users & Roles</h3><div class="scroll-x"><table><tr><th>User</th><th>Login ID</th><th>Role</th><th>Scope</th><th>Status</th><th>Actions</th></tr>'+users.map(u=>'<tr><td>'+esc(u.name)+'</td><td>'+esc(u.id)+'</td><td>'+esc(ROLES[u.role]||u.role)+'</td><td>'+esc(u.hub||u.partner||u.city||'All')+'</td><td>'+(u.active?'<span class="badge b-green">Active</span>':'<span class="badge b-red">Disabled</span>')+'</td><td><button class="btn sec sm" onclick="mUser(\''+esc(u.id)+'\')">Edit</button> <button class="btn warn sm" onclick="userOp(\''+(u.active?'disable':'enable')+'\',\''+esc(u.id)+'\')">'+(u.active?'Disable':'Enable')+'</button></td></tr>').join('')+'</table></div><div class="actbar"><button class="btn sm" onclick="mUser()">+ Add user</button></div></div>'+
  '<div class="card"><h3>⏱ SLA Rules</h3><div class="grid g3">'+
  [['docUploadHrs','Doc upload (hrs)'],['dlUploadHrs','DL upload (hrs)'],['inspectionHrs','Inspection (hrs)'],['approvalHrs','Initial approval (hrs)'],['paymentHrs','Payment (hrs)'],['repairDays','Repair (days)']].map(([k,l])=>'<div><label>'+l+'</label><input type="number" id="sla_'+k+'" value="'+s[k]+'"></div>').join('')+
  '</div><div class="actbar"><button class="btn sm" onclick="saveSLA()">Save SLA rules</button></div></div>'+
  '<div class="card"><h3>🚗 Vehicle Master ('+(DB.masters.vehicles||[]).length+')</h3><div class="scroll-x"><table><tr><th>Reg</th><th>Model</th><th>Hub</th><th>Fleet</th><th>Policy</th><th>Policy Valid</th></tr>'+(DB.masters.vehicles||[]).map(v=>'<tr><td>'+esc(v.reg)+'</td><td>'+esc(v.model||'')+'</td><td>'+esc(v.hub||'')+'</td><td>'+esc(v.fleet||'')+'</td><td>'+esc(v.policyNo||'')+'</td><td>'+esc(v.policyValid||'')+(v.policyValid&&new Date(v.policyValid)<new Date()?' ⚠':'')+'</td></tr>').join('')+'</table></div><p class="note">To bulk-load your real vehicle list, ask Claude to convert your Excel into this master and update it via the API.</p></div>'+
  '<div class="card"><h3>✉ Notification Templates</h3><label>Approval reminder</label><textarea id="tpl_a" rows="4">'+esc(DB.templates.approval)+'</textarea><label>Payment reminder</label><textarea id="tpl_p" rows="4">'+esc(DB.templates.payment)+'</textarea><div class="actbar"><button class="btn sm" onclick="saveTpl()">Save templates</button></div></div>'+
  '<div class="card"><h3>🔌 Integrations</h3><table><tr><th>System</th><th>Mode</th><th>How to go LIVE</th></tr>'+
  '<tr><td>Tata Insurance</td><td><span class="badge '+(modes.tata==='LIVE'?'b-green':'b-amber')+'">'+(modes.tata||'SIMULATED')+'</span></td><td>Set TATA_API_URL + TATA_API_KEY in server settings</td></tr>'+
  '<tr><td>BGauss DMS</td><td><span class="badge '+(modes.dms==='LIVE'?'b-green':'b-amber')+'">'+(modes.dms||'SIMULATED')+'</span></td><td>Set DMS_API_URL + DMS_API_KEY</td></tr>'+
  '<tr><td>Email Gateway</td><td><span class="badge '+(modes.email==='LIVE'?'b-green':'b-amber')+'">'+(modes.email||'SIMULATED')+'</span></td><td>Set SMTP_HOST/PORT/USER/PASS/FROM</td></tr>'+
  '<tr><td>Zomato/Fleet API</td><td><span class="badge b-grey">PHASE 3</span></td><td>Pending API availability from fleet partner</td></tr></table></div>';
}
function mUser(id){
  const u=(DB.users||[]).find(x=>x.id===id)||{};
  modal('<h3>'+(id?'Edit user':'Add user')+'</h3><div class="grid g2">'+
  '<div><label>Login ID *</label><input id="u_id" value="'+esc(u.id||'')+'" '+(id?'disabled':'')+'></div>'+
  '<div><label>Full name *</label><input id="u_name" value="'+esc(u.name||'')+'"></div>'+
  '<div><label>Role *</label><select id="u_role">'+Object.entries(ROLES).map(([k,v])=>'<option value="'+k+'" '+(u.role===k?'selected':'')+'>'+v+'</option>').join('')+'</select></div>'+
  '<div><label>Email</label><input id="u_email" value="'+esc(u.email||'')+'"></div>'+
  '<div><label>Hub (for Hub Operators)</label><input id="u_hub" value="'+esc(u.hub||'')+'"></div>'+
  '<div><label>Fleet partner (for Fleet users)</label><input id="u_partner" value="'+esc(u.partner||'')+'"></div>'+
  '<div><label>City</label><input id="u_city" value="'+esc(u.city||'')+'"></div>'+
  '<div><label>'+(id?'Reset password (blank = keep)':'Password (blank = default)')+'</label><input id="u_pw" type="password"></div></div>'+
  '<div class="actbar"><button class="btn" onclick="saveUser()">Save user</button><button class="btn sec" onclick="closeModal()">Cancel</button></div>');
}
async function saveUser(){
  try{
    await apiFetch('/api/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'save',password:$('#u_pw').value||undefined,user:{id:$('#u_id').value.trim(),name:$('#u_name').value.trim(),role:$('#u_role').value,email:$('#u_email').value.trim(),hub:$('#u_hub').value.trim(),partner:$('#u_partner').value.trim(),city:$('#u_city').value.trim()}})});
    closeModal(); toast('User saved.'); await refresh();
  }catch(e){ toast(e.message); }
}
async function userOp(op,id){ try{ await apiFetch('/api/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,id})}); toast('Done.'); await refresh(); }catch(e){ toast(e.message); } }
async function saveSLA(){
  const v={}; ['docUploadHrs','dlUploadHrs','inspectionHrs','approvalHrs','paymentHrs','repairDays'].forEach(k=>v[k]=Number($('#sla_'+k).value)||DB.sla[k]);
  try{ await apiFetch('/api/masters',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'sla',value:v})}); toast('SLA rules saved.'); await refresh(); }catch(e){ toast(e.message); }
}
async function saveTpl(){
  try{ await apiFetch('/api/masters',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'templates',value:{approval:$('#tpl_a').value,payment:$('#tpl_p').value}})}); toast('Templates saved.'); await refresh(); }catch(e){ toast(e.message); }
}
/* ---------- boot ---------- */
(async ()=>{
  if(TOKEN){ try{ const st=await apiFetch('/api/state'); DB=st; DB.cases=st.cases||[]; S.user=st.user; }catch(e){ TOKEN=null; } }
  render();
  setInterval(async ()=>{ if(S.user && S.view!=='case'){ try{ await refresh(); }catch(e){} } }, 60000);
})();