
'use strict';
let shipments    = [];
let selectedId   = null;
let feedEvents   = [];


const socket = io();   

socket.on('connect', () => {
  console.log('[WS] Connected:', socket.id);
  setConnectionStatus('live');
});

socket.on('disconnect', () => {
  console.log('[WS] Disconnected');
  setConnectionStatus('error');
});

socket.on('connect_error', () => {
  setConnectionStatus('error');
});

// ── Receive initial full dataset on connect ─────────────────
socket.on('initial_data', ({ shipments: s, stats, feed }) => {
  shipments  = s;
  feedEvents = feed;
  renderShipmentList();
  renderStats(stats);
  renderFeed(feedEvents);
});

// ── Real-time: single shipment updated ─────────────────────
socket.on('shipment_update', ({ shipment }) => {
  const idx = shipments.findIndex(x => x.id === shipment.id);
  if (idx !== -1) {
    shipments[idx] = shipment;
  } else {
    shipments.unshift(shipment);
  }

  // Update list item without full re-render (for performance)
  updateListItem(shipment);

  // If this shipment is currently selected → update detail panel
  if (selectedId === shipment.id) {
    renderDetailPanel(shipment);
  }
});

// ── Real-time: brand-new shipment arrived ──────────────────
socket.on('new_shipment', ({ shipment }) => {
  shipments.unshift(shipment);
  renderShipmentList();
  showToast(`New shipment: ${shipment.id}`, 'info');
});

// ── Real-time: live feed event ─────────────────────────────
socket.on('feed_update', ({ event }) => {
  feedEvents.unshift(event);
  if (feedEvents.length > 50) feedEvents.pop();
  prependFeedItem(event);
});

// ── Real-time: stats update ────────────────────────────────
socket.on('stats_update', (stats) => {
  renderStats(stats);
});

// ── Live detail updates for the currently open shipment ────
socket.on('shipment_detail_update', ({ shipment }) => {
  if (selectedId === shipment.id) {
    renderDetailPanel(shipment);
  }
});

// ══════════════════════════════════════════════════════════
//  RENDER — Shipment List (sidebar)
// ══════════════════════════════════════════════════════════
function renderShipmentList() {
  const query      = document.getElementById('search-box').value.toLowerCase();
  const statusFilt = document.getElementById('filter-status').value;

  const filtered = shipments.filter(s => {
    const matchSearch = !query ||
      s.id.toLowerCase().includes(query) ||
      s.origin.toLowerCase().includes(query) ||
      s.destination.toLowerCase().includes(query) ||
      s.carrier.toLowerCase().includes(query);
    const matchStatus = !statusFilt || s.status === statusFilt;
    return matchSearch && matchStatus;
  });

  const container = document.getElementById('shipment-list');
  if (filtered.length === 0) {
    container.innerHTML = '<div class="loading-msg">No shipments match your filter.</div>';
    return;
  }

  container.innerHTML = filtered.map(s => shipmentItemHTML(s)).join('');
}

function shipmentItemHTML(s) {
  const pct   = Math.min(s.progress, 100);
  const color = progressColor(s.status);
  const etaClass = s.status === 'delivered' ? 'item-eta delivered-ok' : 'item-eta';
  const activeClass = selectedId === s.id ? ' active' : '';
  return `
    <div class="shipment-item${activeClass}" id="item-${s.id}" onclick="selectShipment('${s.id}')">
      <div class="item-top">
        <span class="item-id">${s.id}</span>
        <span class="status-badge badge-${s.status}">${statusLabel(s.status)}</span>
      </div>
      <div class="item-route">${s.origin}<span>→</span>${s.destination}</div>
      <div class="item-bottom">
        <span>${s.carrier} · ${s.service}</span>
        <span class="${etaClass}">${s.status === 'delivered' ? '✓ Delivered' : 'ETA: ' + s.eta}</span>
      </div>
      <div class="progress-bar">
        <div class="progress-bar-fill" style="width:${pct}%;background:${color}"></div>
      </div>
    </div>`;
}

// Efficient single-item update (avoids re-rendering whole list)
function updateListItem(s) {
  const el = document.getElementById(`item-${s.id}`);
  if (!el) {
    // New item or filtered out — do a full re-render
    renderShipmentList();
    return;
  }
  const pct   = Math.min(s.progress, 100);
  const color = progressColor(s.status);
  el.querySelector('.status-badge').className = `status-badge badge-${s.status}`;
  el.querySelector('.status-badge').textContent = statusLabel(s.status);
  el.querySelector('.progress-bar-fill').style.width  = pct + '%';
  el.querySelector('.progress-bar-fill').style.background = color;
  el.querySelector('.item-eta') && (el.querySelector('.item-eta').textContent =
    s.status === 'delivered' ? '✓ Delivered' : 'ETA: ' + s.eta);

  // Flash animation on update
  el.classList.add('updated');
  setTimeout(() => el.classList.remove('updated'), 700);
}

// ══════════════════════════════════════════════════════════
//  SELECT SHIPMENT → show detail panel
// ══════════════════════════════════════════════════════════
function selectShipment(id) {
  selectedId = id;

  // Mark active in sidebar
  document.querySelectorAll('.shipment-item').forEach(el => el.classList.remove('active'));
  const el = document.getElementById(`item-${id}`);
  if (el) el.classList.add('active');

  // Tell server we want live updates for this shipment
  socket.emit('subscribe_shipment', id);

  const s = shipments.find(x => x.id === id);
  if (s) renderDetailPanel(s);
}

function renderDetailPanel(s) {
  document.getElementById('empty-state').style.display   = 'none';
  document.getElementById('detail-content').style.display = 'block';

  document.getElementById('d-id').textContent    = s.id;
  document.getElementById('d-route').textContent = `${s.origin}  →  ${s.destination}`;

  // Status badge
  const sb = document.getElementById('d-status-badge');
  sb.className  = `status-badge badge-${s.status}`;
  sb.textContent = statusLabel(s.status);

  // Priority
  const pb = document.getElementById('d-priority');
  pb.className  = `priority-badge priority-${s.priority}`;
  pb.textContent = s.priority + ' priority';

  // Route bar
  const pct = Math.min(s.progress, 100);
  document.getElementById('d-origin').textContent = s.origin;
  document.getElementById('d-dest').textContent   = s.destination;
  document.getElementById('d-eta-label').textContent = s.status === 'delivered' ? '✓ Delivered' : 'ETA: ' + s.eta;

  const bar   = document.getElementById('d-progress-bar');
  bar.style.width      = pct + '%';
  bar.style.background = progressGradient(s.status);

  const truck = document.getElementById('d-truck');
  const tPct  = Math.min(pct, 94);
  truck.style.left = `calc(${tPct}% - 12px)`;

  // Info grid
  document.getElementById('d-carrier').textContent = s.carrier;
  document.getElementById('d-service').textContent = s.service;
  document.getElementById('d-weight').textContent  = s.weight;
  document.getElementById('d-dims').textContent    = s.dimensions;
  document.getElementById('d-eta').textContent     = s.eta;
  document.getElementById('d-updated').textContent = formatTime(s.lastUpdate);

  // Timeline
  renderTimeline(s.events);
}

function renderTimeline(events) {
  const container = document.getElementById('d-timeline');
  container.innerHTML = events.map(e => {
    let dotClass = 'tl-pending';
    let dotIcon  = '○';
    if (e.status === 'done')    { dotClass = 'tl-done';    dotIcon = '✓'; }
    if (e.status === 'current') { dotClass = e.type === 'delay' ? 'tl-delay' : 'tl-current'; dotIcon = e.type === 'delay' ? '!' : '●'; }

    const timeStr = e.timestamp ? formatTime(e.timestamp) : '—';
    const eventColor = e.status === 'done' ? '#94a3b8' : e.status === 'current' ? '#e2e8f0' : '#64748b';

    return `
      <div class="tl-item">
        <div class="tl-dot ${dotClass}">${dotIcon}</div>
        <div class="tl-body">
          <div class="tl-event" style="color:${eventColor}">${e.description}</div>
          <div class="tl-meta">
            <span class="tl-loc">${e.location}</span>
            <span class="tl-time">${timeStr}</span>
          </div>
        </div>
      </div>`;
  }).join('');
}

// ══════════════════════════════════════════════════════════
//  STATS BAR
// ══════════════════════════════════════════════════════════
function renderStats(stats) {
  setVal('stat-total',    stats.total);
  setVal('stat-delivered',stats.delivered);
  setVal('stat-transit',  stats.inTransit);
  setVal('stat-outDel',   stats.outForDelivery);
  setVal('stat-delayed',  stats.delayed);
  setVal('stat-ontime',   stats.onTimeRate + '%');
}

// ══════════════════════════════════════════════════════════
//  LIVE FEED
// ══════════════════════════════════════════════════════════
function renderFeed(events) {
  const container = document.getElementById('feed-list');
  container.innerHTML = events.map(feedItemHTML).join('');
}

function prependFeedItem(event) {
  const container = document.getElementById('feed-list');

  // Remove "waiting…" placeholder
  const placeholder = container.querySelector('.loading-msg');
  if (placeholder) placeholder.remove();

  const div = document.createElement('div');
  div.innerHTML = feedItemHTML(event);
  container.insertBefore(div.firstElementChild, container.firstChild);

  // Trim old events
  while (container.children.length > 30) {
    container.removeChild(container.lastChild);
  }
}

function feedItemHTML(ev) {
  return `
    <div class="feed-item">
      <div class="feed-item-top">
        <span class="feed-msg ${ev.type}">${ev.message}</span>
        <span class="feed-ship">${ev.shipmentId}</span>
      </div>
      <div class="feed-time">${formatTime(ev.timestamp)}</div>
    </div>`;
}

// ══════════════════════════════════════════════════════════
//  FILTER / SEARCH
// ══════════════════════════════════════════════════════════
function filterShipments() {
  renderShipmentList();
}

// ══════════════════════════════════════════════════════════
//  ADD SHIPMENT MODAL
// ══════════════════════════════════════════════════════════
function openAddModal() {
  document.getElementById('modal-overlay').classList.add('open');
}

function closeAddModal() {
  document.getElementById('modal-overlay').classList.remove('open');
}

function closeModal(e) {
  if (e.target === document.getElementById('modal-overlay')) closeAddModal();
}

async function submitNewShipment() {
  const origin = document.getElementById('inp-origin').value.trim();
  const dest   = document.getElementById('inp-dest').value.trim();
  const carrier= document.getElementById('inp-carrier').value;
  const service= document.getElementById('inp-service').value;

  if (!origin || !dest) {
    showToast('Please fill in origin and destination.', 'error');
    return;
  }

  try {
    const res  = await fetch('/api/shipments', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ origin, destination: dest, carrier, service })
    });
    const data = await res.json();

    if (data.success) {
      closeAddModal();
      showToast(`Shipment ${data.data.id} created!`, 'success');
      // Clear inputs
      document.getElementById('inp-origin').value = '';
      document.getElementById('inp-dest').value   = '';
    } else {
      showToast('Failed to create shipment.', 'error');
    }
  } catch (err) {
    showToast('Server error. Is the server running?', 'error');
  }
}

// ══════════════════════════════════════════════════════════
//  CLOCK
// ══════════════════════════════════════════════════════════
function updateClock() {
  const now = new Date();
  document.getElementById('clock').textContent =
    now.toTimeString().slice(0, 8);
}
setInterval(updateClock, 1000);
updateClock();

// ══════════════════════════════════════════════════════════
//  CONNECTION STATUS
// ══════════════════════════════════════════════════════════
function setConnectionStatus(state) {
  const dot   = document.querySelector('.dot-connecting, .dot-live, .dot-error');
  const label = document.getElementById('conn-label');
  if (!dot || !label) return;

  if (state === 'live') {
    dot.className = 'dot dot-live';
    label.textContent = 'Live — WebSocket Connected';
  } else if (state === 'error') {
    dot.className = 'dot dot-error';
    label.textContent = 'Disconnected';
  }
}

// ══════════════════════════════════════════════════════════
//  TOAST
// ══════════════════════════════════════════════════════════
function showToast(message, type = 'info') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className   = `toast ${type} show`;
  setTimeout(() => { toast.classList.remove('show'); }, 3000);
}

// ══════════════════════════════════════════════════════════
//  HELPERS
// ══════════════════════════════════════════════════════════
function statusLabel(s) {
  const map = {
    processing:       'Processing',
    in_transit:       'In Transit',
    out_for_delivery: 'Out for Delivery',
    delivered:        'Delivered',
    delayed:          'Delayed'
  };
  return map[s] || s;
}

function progressColor(status) {
  const c = {
    processing:       '#8b5cf6',
    in_transit:       '#3b82f6',
    out_for_delivery: '#f97316',
    delivered:        '#10b981',
    delayed:          '#ef4444'
  };
  return c[status] || '#64748b';
}

function progressGradient(status) {
  const c = {
    processing:       'linear-gradient(90deg,#6d28d9,#8b5cf6)',
    in_transit:       'linear-gradient(90deg,#1d4ed8,#3b82f6)',
    out_for_delivery: 'linear-gradient(90deg,#c2410c,#f97316)',
    delivered:        'linear-gradient(90deg,#047857,#10b981)',
    delayed:          'linear-gradient(90deg,#b91c1c,#ef4444)'
  };
  return c[status] || '#64748b';
}

function formatTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return d.toLocaleString('en-US', {
    month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

function setVal(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}
