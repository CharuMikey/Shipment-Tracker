// ============================================================
//  SHIPMENT TRACKING — Real-Time Data Processing Server
//  Tech Stack: Node.js + Express + Socket.io (WebSockets)
// ============================================================

const express  = require('express');
const http     = require('http');
const { Server } = require('socket.io');
const cors     = require('cors');
const { v4: uuidv4 } = require('uuid');
const path     = require('path');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─────────────────────────────────────────────
//  DATA STORE  (in-memory — acts like a database)
// ─────────────────────────────────────────────
const CARRIERS  = ['sakthi masala', 'henry-', 'DHL', 'USPS', 'Amazon Logistics'];
const SERVICES  = ['fire process', 'Express', '2-Day', 'Overnight', 'Economy'];
const STATUSES  = ['processing', 'in_transit', 'out_for_delivery', 'delivered', 'delayed'];
const CITIES    = [
  'tamil Nadu, TN', 'karuppu kotai, CA', 'Chennai, IL', 'Houston, TX',
  'Pondicherry, AZ', 'Philoor, PA', 'kunjoor, TX', 'San Diego, CA',
  'Kerala, TX', 'Sandhana kattai, CA', 'Salem, WA', 'Miami, FL',
  'karnataka, MA', 'Anna nagar, GA', 'Dindugual, CO', 'Pollachi, OR'
];
const EVENT_TYPES = [
  { msg: 'Package picked up by carrier', type: 'pickup'  },
  { msg: 'Departed origin facility',     type: 'depart'  },
  { msg: 'Arrived at sorting hub',       type: 'arrive'  },
  { msg: 'Package scanned at facility',  type: 'scan'    },
  { msg: 'In transit to next hub',       type: 'transit' },
  { msg: 'Arrived at destination city',  type: 'arrive'  },
  { msg: 'Out for delivery',             type: 'delivery'},
  { msg: 'Delivery attempted',           type: 'attempt' },
  { msg: 'Package delivered',            type: 'deliver' },
  { msg: 'Weather delay reported',       type: 'delay'   },
  { msg: 'Customs clearance in progress',type: 'customs' },
  { msg: 'Rerouted due to high volume',  type: 'reroute' }
];

// Generate a random tracking ID
function genTrackingId() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const prefix  = Array.from({length:3}, () => letters[Math.floor(Math.random()*letters.length)]).join('');
  const nums    = String(Math.floor(Math.random() * 900000) + 100000);
  return `${prefix}-${nums}`;
}

// Generate a random date string (past N days)
function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString();
}

function futureDate(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-US', { month:'short', day:'numeric' });
}

// Create one shipment object
function createShipment(overrides = {}) {
  const origin  = CITIES[Math.floor(Math.random() * CITIES.length)];
  let   dest    = CITIES[Math.floor(Math.random() * CITIES.length)];
  while (dest === origin) dest = CITIES[Math.floor(Math.random() * CITIES.length)];

  const statusIdx = Math.floor(Math.random() * STATUSES.length);
  const status    = STATUSES[statusIdx];
  const progress  = status === 'delivered' ? 100
                  : status === 'out_for_delivery' ? Math.floor(Math.random()*15)+83
                  : status === 'in_transit'       ? Math.floor(Math.random()*55)+20
                  : status === 'processing'       ? Math.floor(Math.random()*10)
                  : Math.floor(Math.random()*40)+10; // delayed

  return {
    id:          genTrackingId(),
    origin,
    destination: dest,
    carrier:     CARRIERS[Math.floor(Math.random()*CARRIERS.length)],
    service:     SERVICES[Math.floor(Math.random()*SERVICES.length)],
    status,
    progress,
    weight:      (Math.random()*29+0.5).toFixed(1) + ' kg',
    dimensions:  `${Math.floor(Math.random()*50+10)}×${Math.floor(Math.random()*40+10)}×${Math.floor(Math.random()*30+5)} cm`,
    eta:         status === 'delivered' ? 'Delivered' : futureDate(Math.floor(Math.random()*5)+1),
    lastUpdate:  new Date().toISOString(),
    events:      generateEvents(status),
    priority:    Math.random() > 0.7 ? 'high' : Math.random() > 0.4 ? 'medium' : 'low',
    ...overrides
  };
}

// Build a realistic event history for a shipment
function generateEvents(status) {
  const base = [
    { description: 'Order created and label printed', location: 'Sender facility', timestamp: daysAgo(5), status: 'done'    },
    { description: 'Package picked up by carrier',    location: 'Origin hub',      timestamp: daysAgo(4), status: 'done'    },
    { description: 'Departed origin facility',        location: 'Origin hub',      timestamp: daysAgo(4), status: 'done'    },
  ];

  if (['in_transit','out_for_delivery','delivered','delayed'].includes(status)) {
    base.push({ description: 'Arrived at regional sorting hub', location: 'Regional hub',  timestamp: daysAgo(3), status: 'done' });
    base.push({ description: 'In transit to destination city',  location: 'En route',       timestamp: daysAgo(2), status: 'done' });
  }
  if (status === 'delayed') {
    base.push({ description: 'Delay: weather conditions',       location: 'En route',       timestamp: daysAgo(1), status: 'current', type:'delay' });
    base.push({ description: 'Rerouted — estimated +2 days',   location: 'Regional hub',   timestamp: '',         status: 'pending' });
  }
  if (['out_for_delivery','delivered'].includes(status)) {
    base.push({ description: 'Arrived at local delivery hub',   location: 'Destination hub',timestamp: daysAgo(1), status: 'done'    });
    base.push({ description: 'Out for delivery',                location: 'Delivery vehicle', timestamp: daysAgo(0), status: status === 'delivered' ? 'done' : 'current' });
  }
  if (status === 'delivered') {
    base.push({ description: '✓ Package delivered — signed',   location: 'Front door',     timestamp: new Date().toISOString(), status: 'done' });
  }
  if (status === 'in_transit') {
    const last = base[base.length - 1];
    last.status = 'current';
    base.push({ description: 'Arriving at destination hub',    location: 'Destination hub', timestamp: '',         status: 'pending' });
    base.push({ description: 'Out for delivery',               location: 'Delivery vehicle',timestamp: '',         status: 'pending' });
    base.push({ description: 'Delivered',                      location: 'Recipient address',timestamp: '',        status: 'pending' });
  }
  if (status === 'processing') {
    base[base.length - 1].status = 'current';
    base.push({ description: 'In transit', location: 'En route', timestamp: '', status: 'pending' });
    base.push({ description: 'Delivered',  location: 'Recipient',timestamp: '', status: 'pending' });
  }

  return base;
}

// Seed initial shipments
let shipments = Array.from({ length: 12 }, () => createShipment());

// Live feed log
let liveFeed = [];

function addFeedEvent(shipmentId, message, type = 'info') {
  const entry = {
    id:          uuidv4(),
    shipmentId,
    message,
    type,        // info | success | warning | error
    timestamp:   new Date().toISOString()
  };
  liveFeed.unshift(entry);
  if (liveFeed.length > 50) liveFeed.pop();
  return entry;
}

// ─────────────────────────────────────────────
//  REST API ROUTES
// ─────────────────────────────────────────────

// GET  /api/shipments           → list all
app.get('/api/shipments', (req, res) => {
  res.json({ success: true, count: shipments.length, data: shipments });
});

// GET  /api/shipments/:id       → single shipment
app.get('/api/shipments/:id', (req, res) => {
  const s = shipments.find(x => x.id === req.params.id);
  if (!s) return res.status(404).json({ success: false, error: 'Shipment not found' });
  res.json({ success: true, data: s });
});

// POST /api/shipments           → create new
app.post('/api/shipments', (req, res) => {
  const { origin, destination, carrier, service } = req.body;
  if (!origin || !destination) {
    return res.status(400).json({ success: false, error: 'origin and destination required' });
  }
  const s = createShipment({
    origin, destination,
    carrier:  carrier  || CARRIERS[0],
    service:  service  || 'Standard',
    status:   'processing',
    progress: 0,
    events:   generateEvents('processing')
  });
  shipments.unshift(s);

  const event = addFeedEvent(s.id, `New shipment created: ${s.id}`, 'info');
  io.emit('new_shipment',  { shipment: s });
  io.emit('feed_update',   { event });
  io.emit('stats_update',  computeStats());

  res.status(201).json({ success: true, data: s });
});

// DELETE /api/shipments/:id
app.delete('/api/shipments/:id', (req, res) => {
  const idx = shipments.findIndex(x => x.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, error: 'Not found' });
  shipments.splice(idx, 1);
  io.emit('stats_update', computeStats());
  res.json({ success: true });
});

// GET  /api/stats
app.get('/api/stats', (req, res) => {
  res.json({ success: true, data: computeStats() });
});

// GET  /api/feed
app.get('/api/feed', (req, res) => {
  res.json({ success: true, data: liveFeed.slice(0, 20) });
});

// ─────────────────────────────────────────────
//  STATS CALCULATOR
// ─────────────────────────────────────────────
function computeStats() {
  const total     = shipments.length;
  const delivered = shipments.filter(s => s.status === 'delivered').length;
  const inTransit = shipments.filter(s => s.status === 'in_transit').length;
  const delayed   = shipments.filter(s => s.status === 'delayed').length;
  const outDel    = shipments.filter(s => s.status === 'out_for_delivery').length;
  const onTime    = total ? (((total - delayed) / total) * 100).toFixed(1) : 0;

  return { total, delivered, inTransit, delayed, outForDelivery: outDel, onTimeRate: onTime };
}

// ─────────────────────────────────────────────
//  SOCKET.IO — WebSocket real-time events
// ─────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`[WS] Client connected: ${socket.id}`);

  // Send full state on connect
  socket.emit('initial_data', {
    shipments,
    stats: computeStats(),
    feed:  liveFeed.slice(0, 20)
  });

  socket.on('subscribe_shipment', (id) => {
    socket.join(`shipment:${id}`);
  });

  socket.on('disconnect', () => {
    console.log(`[WS] Client disconnected: ${socket.id}`);
  });
});

// ─────────────────────────────────────────────
//  REAL-TIME DATA SIMULATION ENGINE
//  Every few seconds, random shipments update
// ─────────────────────────────────────────────

const SIMULATION_INTERVAL = 3500; // ms between updates

setInterval(() => {
  if (shipments.length === 0) return;

  // Pick 1-2 random shipments to update
  const count    = Math.random() > 0.6 ? 2 : 1;
  const shuffled = [...shipments].sort(() => Math.random() - 0.5).slice(0, count);

  shuffled.forEach(s => {
    const idx = shipments.findIndex(x => x.id === s.id);
    if (idx === -1) return;

    let eventMsg  = '';
    let eventType = 'info';

    // Advance progress
    if (s.status !== 'delivered' && s.status !== 'delayed') {
      s.progress = Math.min(100, s.progress + Math.random() * 4 + 0.5);
    }

    // Status transitions
    if (s.status === 'processing' && s.progress >= 10) {
      s.status  = 'in_transit';
      eventMsg  = `${s.id} departed origin — now in transit`;
      eventType = 'info';
      s.events.push({ description:'Departed origin facility', location:'Origin hub', timestamp: new Date().toISOString(), status:'done' });
    } else if (s.status === 'in_transit' && s.progress >= 85) {
      s.status  = 'out_for_delivery';
      eventMsg  = `${s.id} is out for delivery`;
      eventType = 'success';
      s.events.push({ description:'Out for delivery', location:'Delivery vehicle', timestamp: new Date().toISOString(), status:'current' });
    } else if (s.status === 'out_for_delivery' && s.progress >= 98) {
      s.status   = 'delivered';
      s.progress = 100;
      s.eta      = 'Delivered';
      eventMsg   = `${s.id} successfully delivered ✓`;
      eventType  = 'success';
      s.events.push({ description:'Package delivered — signed', location:'Recipient address', timestamp: new Date().toISOString(), status:'done' });
    } else if (s.status === 'in_transit' && Math.random() < 0.04) {
      // Random delay
      s.status  = 'delayed';
      eventMsg  = `${s.id} delayed — weather conditions`;
      eventType = 'warning';
      s.events.push({ description:'Delay: weather conditions', location:'En route', timestamp: new Date().toISOString(), status:'current', type:'delay' });
    } else if (s.status === 'delayed' && Math.random() < 0.15) {
      // Recover from delay
      s.status  = 'in_transit';
      eventMsg  = `${s.id} back in transit after delay`;
      eventType = 'info';
      s.events.push({ description:'Package resumed transit', location:'En route', timestamp: new Date().toISOString(), status:'current' });
    } else {
      // Random scan event
      if (Math.random() < 0.4) {
        const ev  = EVENT_TYPES[Math.floor(Math.random() * EVENT_TYPES.length)];
        eventMsg  = `[${s.id}] ${ev.msg}`;
        eventType = ev.type === 'delay' ? 'warning' : ev.type === 'deliver' ? 'success' : 'info';
      }
    }

    s.lastUpdate = new Date().toISOString();
    shipments[idx] = s;

    // Broadcast update
    io.emit('shipment_update', { shipment: s });
    io.to(`shipment:${s.id}`).emit('shipment_detail_update', { shipment: s });

    if (eventMsg) {
      const feedEntry = addFeedEvent(s.id, eventMsg, eventType);
      io.emit('feed_update', { event: feedEntry });
    }
  });

  // Occasionally add a brand-new shipment (when total < 20)
  if (shipments.length < 20 && Math.random() < 0.05) {
    const ns = createShipment();
    shipments.unshift(ns);
    const feedEntry = addFeedEvent(ns.id, `New shipment registered: ${ns.id}`, 'info');
    io.emit('new_shipment',  { shipment: ns });
    io.emit('feed_update',   { event: feedEntry });
  }

  io.emit('stats_update', computeStats());

}, SIMULATION_INTERVAL);

// ─────────────────────────────────────────────
//  START SERVER
// ─────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log('');
  console.log('  ╔══════════════════════════════════════════╗');
  console.log('  ║   🚛 CHARU SHIPMENT TRACKER — SERVER UP       ║');
  console.log(`  ║   http://localhost:${PORT}                    ║`);
  console.log('  ║   Real-Time WebSocket engine running      ║');
  console.log('  ╚══════════════════════════════════════════╝');
  console.log('');
});
