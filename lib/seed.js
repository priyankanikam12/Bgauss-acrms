'use strict';
/* First-run seeding: users (default password Bgauss@123 — change after first login),
   masters (hubs, cities, fleets, vehicle master, SLA rules, email templates). */
const bcrypt = require('bcryptjs');
const db = require('./db');

module.exports = function seedIfEmpty(){
  if (db.meta('seeded')) return false;
  const hash = bcrypt.hashSync(process.env.DEFAULT_PASSWORD || 'Bgauss@123', 10);
  const users = [
    { id:'hub1', name:'Ravi Kumar', role:'HUB', hub:'HYD-Gachibowli', city:'Hyderabad' },
    { id:'fleet1', name:'Priya Sharma', role:'FLEET', partner:'Zomato' },
    { id:'service1', name:'Anil Patil', role:'SERVICE', city:'Pune' },
    { id:'marsh1', name:'Sneha Rao', role:'MARSH' },
    { id:'tata1', name:'Vikram Mehta', role:'TATA' },
    { id:'accounts1', name:'Deepa Nair', role:'ACCOUNTS' },
    { id:'admin1', name:'Suresh Iyer', role:'ADMIN' },
    { id:'super1', name:'Durgesh Guptaa', role:'SUPERADMIN', email:'durgeshg@gmail.com' }
  ];
  users.forEach(u => db.putUser(u, hash));
  db.setMaster('cities', ['Hyderabad','Pune','Mumbai','Bengaluru','Chennai','Delhi NCR']);
  db.setMaster('hubs', [
    { id:'HYD-Gachibowli', city:'Hyderabad' }, { id:'HYD-Kukatpally', city:'Hyderabad' },
    { id:'PUN-Hinjewadi', city:'Pune' }, { id:'PUN-Kharadi', city:'Pune' },
    { id:'MUM-Andheri', city:'Mumbai' }, { id:'MUM-Thane', city:'Mumbai' },
    { id:'BLR-Whitefield', city:'Bengaluru' }, { id:'CHN-Guindy', city:'Chennai' }, { id:'DEL-Gurugram', city:'Delhi NCR' }
  ]);
  db.setMaster('fleets', ['Zomato','MoEVing','Zypp Electric','Yulu Fleet']);
  db.setMaster('vehicles', [
    { reg:'TS09EV1234', chassis:'MD9BG12AXPC10231', model:'BGauss RUV350', variant:'Max', hub:'HYD-Gachibowli', city:'Hyderabad', fleet:'Zomato', policyNo:'TATA/2W/2026/558801', insured:'BGauss Auto Pvt Ltd', policyValid:'2027-03-31', rcOwner:'BGauss Auto Pvt Ltd', rcValid:'2039-04-12' },
    { reg:'TS10EV5678', chassis:'MD9BG12AXPC10480', model:'BGauss C12i EX', variant:'Std', hub:'HYD-Kukatpally', city:'Hyderabad', fleet:'Zomato', policyNo:'TATA/2W/2026/558802', insured:'BGauss Auto Pvt Ltd', policyValid:'2027-03-31', rcOwner:'BGauss Auto Pvt Ltd', rcValid:'2039-06-02' },
    { reg:'MH12EV4455', chassis:'MD9BG12AXPC11205', model:'BGauss RUV350', variant:'Max', hub:'PUN-Hinjewadi', city:'Pune', fleet:'Zomato', policyNo:'TATA/2W/2026/558803', insured:'BGauss Auto Pvt Ltd', policyValid:'2027-03-31', rcOwner:'BGauss Auto Pvt Ltd', rcValid:'2039-01-20' },
    { reg:'MH14EV8899', chassis:'MD9BG12AXPC11390', model:'BGauss D15 Pro', variant:'Pro', hub:'PUN-Kharadi', city:'Pune', fleet:'MoEVing', policyNo:'TATA/2W/2026/558804', insured:'BGauss Auto Pvt Ltd', policyValid:'2027-03-31', rcOwner:'BGauss Auto Pvt Ltd', rcValid:'2038-11-15' },
    { reg:'MH02EV3321', chassis:'MD9BG12AXPC11877', model:'BGauss C12i EX', variant:'Std', hub:'MUM-Andheri', city:'Mumbai', fleet:'Zomato', policyNo:'TATA/2W/2026/558805', insured:'BGauss Auto Pvt Ltd', policyValid:'2027-03-31', rcOwner:'BGauss Auto Pvt Ltd', rcValid:'2039-02-27' },
    { reg:'KA03EV7788', chassis:'MD9BG12AXPC12034', model:'BGauss RUV350', variant:'Max', hub:'BLR-Whitefield', city:'Bengaluru', fleet:'Zypp Electric', policyNo:'TATA/2W/2026/558806', insured:'BGauss Auto Pvt Ltd', policyValid:'2025-12-31', rcOwner:'BGauss Auto Pvt Ltd', rcValid:'2039-05-09' },
    { reg:'TS09EV9012', chassis:'MD9BG12AXPC12299', model:'BGauss D15 Pro', variant:'Pro', hub:'HYD-Gachibowli', city:'Hyderabad', fleet:'Zomato', policyNo:'TATA/2W/2026/558807', insured:'BGauss Auto Pvt Ltd', policyValid:'2027-03-31', rcOwner:'BGauss Auto Pvt Ltd', rcValid:'2039-07-18' }
  ]);
  db.setMaster('sla', { docUploadHrs:4, dlUploadHrs:8, inspectionHrs:24, approvalHrs:12, paymentHrs:48, repairDays:7 });
  db.setMaster('templates', {
    approval: 'Subject: [ACRMS] Initial Approval Pending > {N} case(s) beyond {SLA} hrs — action required\n\nDear Marsh / Tata Team,\nThe following claims are pending initial approval beyond the agreed SLA. Request immediate action.\n\n{TABLE}\nRegards,\nBGauss ACRMS (Automated)',
    payment: 'Subject: [ACRMS] Payment Pending > {N} case(s) beyond {SLA} hrs — action required\n\nDear Team,\nThe following settled claims are pending payment beyond the agreed SLA. Request immediate release.\n\n{TABLE}\nRegards,\nBGauss ACRMS (Automated)'
  });
  db.setMeta('seq', 1);
  db.setMeta('seeded', new Date().toISOString());
  return true;
};
