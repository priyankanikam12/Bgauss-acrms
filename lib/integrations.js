'use strict';
/* Integration adapters — API-ready.
   Each adapter runs in SIMULATION mode until its environment variables are set.
   When Tata / BGauss DMS / Zomato share endpoints + keys, paste them into the
   environment settings (see .env.example) and restart. No code changes needed. */
const db = require('./db');
const nodemailer = require('nodemailer');

const uid = () => Math.random().toString(36).slice(2, 9).toUpperCase();

async function callExternal(name, baseUrl, key, pathName, payload){
  try {
    const res = await fetch(baseUrl.replace(/\/$/, '') + pathName, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000)
    });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, ...body };
  } catch (e) {
    return { ok: false, error: e.message, note: name + ' API unreachable — logged for manual retry' };
  }
}

module.exports = {
  async dms(action, c, extra){
    const url = process.env.DMS_API_URL, key = process.env.DMS_API_KEY;
    const payload = { caseId: c.id, vehicle: c.vehicle.reg, hub: c.vehicle.hub, ...(extra||{}) };
    let resp;
    if (url && key) resp = await callExternal('DMS', url, key, '/' + action, payload);
    else resp = { ok: true, simulated: true, ref: 'DMS-' + uid(), ack: new Date().toISOString() };
    db.log('integration', { at: new Date().toISOString(), system: 'BGauss DMS', mode: url?'LIVE':'SIMULATED', endpoint: 'POST /' + action, payload, response: resp });
    return resp;
  },
  async tata(action, c, payload){
    const url = process.env.TATA_API_URL, key = process.env.TATA_API_KEY;
    const body = { caseId: c.id, policyNo: c.policy.no, ...(payload||{}) };
    let resp;
    if (url && key) resp = await callExternal('Tata', url, key, '/' + action, body);
    else {
      resp = { ok: true, simulated: true, ack: new Date().toISOString() };
      if (action === 'claim-submit') resp.claimNo = 'TATA-CLM-' + (90300 + Math.floor(Math.random()*600));
    }
    db.log('integration', { at: new Date().toISOString(), system: 'Tata Insurance', mode: url?'LIVE':'SIMULATED', endpoint: 'POST /' + action, payload: body, response: resp });
    return resp;
  },
  async email(to, subject, body){
    const host = process.env.SMTP_HOST;
    let resp;
    if (host) {
      try {
        const t = nodemailer.createTransport({
          host, port: Number(process.env.SMTP_PORT || 587),
          secure: Number(process.env.SMTP_PORT) === 465,
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        });
        const info = await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, subject, text: body });
        resp = { ok: true, messageId: info.messageId };
      } catch (e) { resp = { ok: false, error: e.message }; }
    } else resp = { ok: true, simulated: true, note: 'SMTP not configured — email recorded in Reminders log only' };
    db.log('integration', { at: new Date().toISOString(), system: 'Email Gateway', mode: host?'LIVE':'SIMULATED', endpoint: 'send', payload: { to, subject }, response: resp });
    return resp;
  }
};
