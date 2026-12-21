# FreshGuard AI (MERN Stack)

Clean, connected full-stack rebuild using **MongoDB, Express.js, React (Vite), and Node.js**.

Instead of 13 scattered pages, everything connects through a **7-item navigation** and a **single Batch Workspace** (tabs for Risk, Temperatures, Inspections, Journey, and QR Passport).

## Structure

```
freshguard-mern/
├── backend/
│   ├── config/db.js          # Mongoose connection
│   ├── middleware/auth.js    # JWT auth + role guards
│   ├── models/               # 8 Mongoose schemas
│   ├── routes/               # Auth, Batches, Inspections, Alerts, Dashboard, Tools, Settings, IoT, Public
│   ├── utils/
│   │   ├── riskEngine.js     # Explainable 0–100 rule-based risk engine
│   │   ├── batchService.js   # Shared logic (reassess, alerts, economics, cascade delete)
│   │   └── assistant.js      # Bilingual English + Telugu assistant (rule-based + optional Claude API)
│   ├── seed.js               # Demo accounts & 12 demo batches
│   └── server.js             # Express entry point
└── frontend/
    └── src/
        ├── api.js
        ├── context/AuthContext.jsx
        ├── components/       # Layout, RiskBadge, ProtectedRoute
        └── pages/            # Login, Register, Dashboard, Batches, NewBatch, BatchDetail,
                              # Inspections, Alerts, Tools, Assistant, Settings, Passport
```

## Setup

### 1. MongoDB
Use either **local MongoDB** (`mongodb://127.0.0.1:27017/freshguard`) or a free **MongoDB Atlas** cluster URI.

### 2. Backend
```bash
cd backend
cp .env.example .env    # Set MONGO_URI and JWT_SECRET
npm install
npm run dev             # Starts on http://localhost:5000 and auto-seeds if DB is empty
```
Manual demo reset anytime:
```bash
npm run seed
```

### 3. Frontend
```bash
cd frontend
npm install
npm run dev             # Starts on http://localhost:5173 (proxies /api to :5000)
```

## Demo Accounts (password: `freshguard`)
- **Admin:** `admin` — full access + Indian region selector, Settings, IoT key, Demo controls, Team Users panel
- **Inspector:** `inspector` — inspection queue, direct AI alerts, batch workspace

## Public QR Passport
Each batch generates a QR code pointing to `/passport/:code` — no login required; hides private supplier name, price, and internal notes.

## IoT Endpoint (ESP32)
Generate a device key under **Settings → Operations & IoT Configuration**, then POST:
```
POST /api/iot/readings
Header: X-Device-Key: <your-key>
Body: { "batch_id": "FG-...", "temperature_c": 3.4, "device_id": "ESP32-01" }
```
(The original ESP32 Arduino sketch works directly with this endpoint.)

## Windows Note (Smart App Control)
If `npm run dev` or `npm run build` reports that `rollup.win32-x64-msvc.node` is blocked by Windows Application Control, install Rollup's official WASM fallback in `frontend/`:
```bash
npm install --save-dev rollup@npm:@rollup/wasm-node
```

