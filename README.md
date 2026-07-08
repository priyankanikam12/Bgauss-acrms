# BGauss ACRMS — Accident Claim & Repair Management System

Real multi-user software: Node.js server + SQLite database + role-based logins + file uploads + automatic SLA reminder emails (11 AM / 5 PM IST) + API-ready Tata/DMS/Email adapters.

## Run locally
Requires Node.js 22.5 or newer (nodejs.org → download LTS).
```
npm install
npm start
```
Open http://localhost:3000 — login `super1` / password `Bgauss@123` (change it immediately in My Account).

## Deploy on Render.com (recommended, ~$7/month)
See the accompanying guide: **ACRMS-Do-It-Yourself-Launch-Guide.docx** — written for non-technical users, every click explained.
Short version: push this folder to GitHub → Render "New Web Service" → attach a 1 GB disk at `/data` → set `DATA_DIR=/data` and `JWT_SECRET` → deploy.

## Going live with partner APIs
The software runs fully in SIMULATED mode today. When Tata / DMS / your email provider share credentials, paste them into the environment settings (see `.env.example`) and restart. The Setup screen shows each integration flip from SIMULATED to LIVE.

## Default users (all password `Bgauss@123` — change on day one)
hub1, fleet1, service1, marsh1, tata1, accounts1, admin1, super1
Super Admin (`super1`) can add real users, disable demo ones, edit SLA rules and templates.
