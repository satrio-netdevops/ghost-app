import express, { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import cors from 'cors';
import http from 'http';
import { Pool } from 'pg';
import { InfluxDB, Point } from '@influxdata/influxdb-client';
import aedes from 'aedes';
import ws from 'websocket-stream';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

// --- Configuration ---
const PORT = 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'GHOST_ULTRA_SECRET_2024';
let DB_MODE: 'PRODUCTION' | 'SANDBOX' = 'PRODUCTION';

// --- (A) Relational Fallback (SQLite) ---
const sqlite = new Database(':memory:');
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS fallback_nodes (id TEXT PRIMARY KEY, status TEXT);
  INSERT OR IGNORE INTO fallback_nodes (id, status) VALUES ('GHOST-01-AF', 'ONLINE');
`);

// --- (B) PostgreSQL Setup ---
const pgPool = new Pool({
  host: process.env.POSTGRES_HOST || 'localhost',
  user: process.env.POSTGRES_USER || 'ghost_admin',
  password: process.env.POSTGRES_PASSWORD || 'ghost_pass',
  database: process.env.POSTGRES_DB || 'ghost_relational',
  port: 5432,
  connectionTimeoutMillis: 2000,
});

// --- (C) Authentication & RBAC Middleware ---
interface AuthRequest extends Request {
  user?: { id: number; role: 'ADMIN' | 'FARMER'; email: string };
}

const authenticateJWT = (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (authHeader) {
    const token = authHeader.split(' ')[1];
    jwt.verify(token, JWT_SECRET, (err: any, user: any) => {
      if (err) return res.sendStatus(403);
      req.user = user;
      next();
    });
  } else {
    res.sendStatus(401);
  }
};

const requireRole = (allowedRoles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: Insufficient Permissions' });
    }
    next();
  };
};

// --- (D) Storage Interface ---
const Storage = {
  influxConfig: {
    url: process.env.INFLUX_URL || 'http://localhost:8086',
    token: process.env.INFLUX_TOKEN || 'ghost_token',
    org: process.env.INFLUX_ORG || 'ghost_org',
    bucket: process.env.INFLUX_BUCKET || 'telemetry'
  },

  async init() {
    try {
      const client = await pgPool.connect();
      console.log('✅ GHOST: Connected to PostgreSQL');
      
      await client.query(`
        CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          role TEXT CHECK(role IN ('ADMIN', 'FARMER')) NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS greenhouses (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          location TEXT,
          owner_id INTEGER REFERENCES users(id)
        );

        CREATE TABLE IF NOT EXISTS nodes (
          id TEXT PRIMARY KEY,
          greenhouse_id INTEGER REFERENCES greenhouses(id),
          status TEXT DEFAULT 'OFFLINE',
          last_seen TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS actuators (
          id SERIAL PRIMARY KEY,
          node_id TEXT REFERENCES nodes(id),
          type TEXT,
          state TEXT DEFAULT 'OFF'
        );
      `);

      const userCount = await client.query('SELECT COUNT(*) FROM users');
      if (parseInt(userCount.rows[0].count) === 0) {
        const adminPass = await bcrypt.hash('admin123', 10);
        const farmerPass = await bcrypt.hash('farmer123', 10);
        await client.query('INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3)', ['admin@ghost.io', adminPass, 'ADMIN']);
        await client.query('INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3)', ['farmer@ghost.io', farmerPass, 'FARMER']);
        console.log('🌱 GHOST: Database seeded with default users');
      }

      client.release();
    } catch (e) {
      DB_MODE = 'SANDBOX';
      console.warn('⚠️ GHOST: PostgreSQL unreachable. Using Sandbox Mode.');
    }
  },

  async recordTelemetry(data: any) {
    if (DB_MODE === 'PRODUCTION') {
      try {
        const client = new InfluxDB({ url: this.influxConfig.url, token: this.influxConfig.token });
        const writeApi = client.getWriteApi(this.influxConfig.org, this.influxConfig.bucket);
        
        const point = new Point('sensor_data')
          .tag('node_id', data.node_id)
          .floatField('temp', data.temp)
          .floatField('humidity', data.humidity)
          .floatField('soil_moisture', data.soil_moisture)
          .floatField('light', data.light);
        
        writeApi.writePoint(point);
        await writeApi.close();
      } catch (e) {
        console.error('InfluxDB Ingestion Error:', e.message);
      }
    }
  },

  async getHistoricalTelemetry(nodeId: string, range: string = '24h') {
    if (DB_MODE === 'SANDBOX') {
      // Mock historical data for sandbox
      return Array.from({ length: 20 }, (_, i) => ({
        timestamp: new Date(Date.now() - (20 - i) * 3600000).toISOString(),
        temp: 24 + Math.random() * 5,
        humidity: 60 + Math.random() * 20,
        soil_moisture: 30 + Math.random() * 10,
        light: 400 + Math.random() * 200
      }));
    }

    const client = new InfluxDB({ url: this.influxConfig.url, token: this.influxConfig.token });
    const queryApi = client.getQueryApi(this.influxConfig.org);

    // Flux query with pivot to return objects formatted for Recharts
    const fluxQuery = `
      from(bucket: "${this.influxConfig.bucket}")
        |> range(start: -${range})
        |> filter(fn: (r) => r["_measurement"] == "sensor_data")
        |> filter(fn: (r) => r["node_id"] == "${nodeId}")
        |> pivot(rowKey:["_time"], columnKey: ["_field"], valueColumn: "_value")
        |> keep(columns: ["_time", "temp", "humidity", "soil_moisture", "light"])
        |> sort(columns: ["_time"], desc: false)
    `;

    const results: any[] = [];
    return new Promise((resolve, reject) => {
      queryApi.queryRows(fluxQuery, {
        next(row, tableMeta) {
          const o = tableMeta.toObject(row);
          results.push({
            timestamp: o._time,
            temp: o.temp,
            humidity: o.humidity,
            soil_moisture: o.soil_moisture,
            light: o.light
          });
        },
        error(error) { reject(error); },
        complete() { resolve(results); },
      });
    });
  }
};

// --- (E) MQTT Broker ---
const broker = aedes();
const server = http.createServer();
ws.createServer({ server }, broker.handle);

broker.on('publish', (packet, client) => {
  if (client) {
    const topic = packet.topic;
    if (topic.includes('telemetry')) {
      try {
        const data = JSON.parse(packet.payload.toString());
        Storage.recordTelemetry(data);
      } catch (e) {}
    }
  }
});

// --- (F) Express API ---
const app = express();
app.use(cors());
app.use(express.json());

// Auth Routes
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  
  if (DB_MODE === 'SANDBOX') {
    // Sandbox Bypass/Simulated Login
    if (email === 'admin@ghost.io' && password === 'admin123') {
      const token = jwt.sign({ id: 1, email, role: 'ADMIN' }, JWT_SECRET);
      return res.json({ token, role: 'ADMIN' });
    }
    if (email === 'farmer@ghost.io' && password === 'farmer123') {
      const token = jwt.sign({ id: 2, email, role: 'FARMER' }, JWT_SECRET);
      return res.json({ token, role: 'FARMER' });
    }
    return res.status(401).json({ error: 'Invalid credentials (Sandbox)' });
  }

  try {
    const result = await pgPool.query('SELECT * FROM users WHERE email = $1', [email]);
    if (result.rows.length === 0) return res.status(401).json({ error: 'User not found' });

    const user = result.rows[0];
    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) return res.status(401).json({ error: 'Invalid password' });

    const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, JWT_SECRET);
    res.json({ token, role: user.role });
  } catch (err) {
    res.status(500).json({ error: 'Auth system failure' });
  }
});

// Protected Control Route (ADMIN & FARMER)
app.post('/api/control/actuator', authenticateJWT, requireRole(['ADMIN', 'FARMER']), (req: AuthRequest, res: Response) => {
  const { node_id, actuator_id, command } = req.body;
  const topic = `ghost/${node_id}/command/${actuator_id}`;
  
  broker.publish({
    topic,
    payload: Buffer.from(JSON.stringify({ status: command, sender: req.user?.email })),
    qos: 1,
    retain: false
  }, () => {
    res.json({ status: 'Command Dispatched', topic, state: 'PENDING' });
  });
});

// Admin-Only Route: Provision New Node
app.post('/api/nodes', authenticateJWT, requireRole(['ADMIN']), async (req: AuthRequest, res: Response) => {
  const { node_id, greenhouse_id } = req.body;
  
  if (DB_MODE === 'PRODUCTION') {
    try {
      await pgPool.query('INSERT INTO nodes (id, greenhouse_id) VALUES ($1, $2)', [node_id, greenhouse_id]);
      res.status(201).json({ message: 'Node provisioned successfully' });
    } catch (err) {
      res.status(500).json({ error: 'Database error' });
    }
  } else {
    res.json({ message: 'Node provisioned (Sandbox Mock)' });
  }
});

// Analytics Route - Historical Data from InfluxDB
app.get('/api/analytics/telemetry/:node_id', authenticateJWT, async (req: AuthRequest, res: Response) => {
  const { node_id } = req.params;
  const { range } = req.query; // e.g., 24h, 7d, 1h
  
  try {
    const data = await Storage.getHistoricalTelemetry(node_id, range as string);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch historical telemetry' });
  }
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'GHOST System Active', env: DB_MODE });
});

async function startServer() {
  await Storage.init();

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }

  server.on('request', app);

  // Virtual Simulator for Sandbox (stays unchanged)
  setInterval(() => {
    const virtualData = {
      node_id: 'GHOST-01-AF',
      temp: Math.floor(Math.random() * (32 - 24 + 1) + 24),
      humidity: Math.floor(Math.random() * (85 - 60 + 1) + 60),
      soil_moisture: Math.floor(Math.random() * (45 - 20 + 1) + 20),
      light: Math.floor(Math.random() * (800 - 300 + 1) + 300),
      timestamp: new Date().toLocaleTimeString()
    };
    broker.publish({ topic: 'ghost/GHOST-01-AF/telemetry', payload: Buffer.from(JSON.stringify(virtualData)), qos: 0, retain: false }, () => {});
  }, 4000);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`\n🚀 GHOST PLATFORM SECURED`);
    console.log(`- Mode: ${DB_MODE}`);
    console.log(`- Auth: JWT + RBAC Active`);
  });
}

startServer();
