// Zero-backend peer-to-peer multiplayer by Team Code using PeerJS (WebRTC)
// Host creates peer ID "apex-roads-team-<CODE>" and relays state to all teammates.

const PEER_PREFIX = 'apex-roads-team-';
const SEND_INTERVAL_MS = 55; // ~18 Hz lightweight state updates

export function generateTeamCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function sanitizeTeamCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12);
}

export class TeamMultiplayer {
  constructor(callbacks = {}) {
    this.cb = callbacks; // onStatus, onPlayersChange, onWorldSync, onToast
    this.peer = null;
    this.role = null; // 'host' | 'client' | null
    this.teamCode = '';
    this.playerName = 'Driver';
    this.myId = null;

    // Host: Map<peerId, DataConnection>
    this.connections = new Map();
    // Client: single DataConnection to host
    this.hostConn = null;

    // All remote player states: Map<peerId, stateObj>
    this.remotePlayers = new Map();
    this.lastSendTime = 0;
  }

  isActive() {
    return this.role !== null && this.peer !== null && !this.peer.destroyed;
  }

  emitStatus(status, message = '') {
    if (this.cb.onStatus) this.cb.onStatus({ status, message, teamCode: this.teamCode, role: this.role });
  }

  emitPlayers() {
    if (this.cb.onPlayersChange) {
      const list = Array.from(this.remotePlayers.values());
      this.cb.onPlayersChange(list);
    }
  }

  leave() {
    if (this.hostConn) {
      try { this.hostConn.close(); } catch {}
      this.hostConn = null;
    }
    for (const conn of this.connections.values()) {
      try { conn.close(); } catch {}
    }
    this.connections.clear();
    this.remotePlayers.clear();

    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
    this.role = null;
    this.teamCode = '';
    this.myId = null;
    this.emitPlayers();
    this.emitStatus('offline', 'Disconnected');
  }

  hostTeam(code, playerName, worldConfig) {
    this.leave();
    if (typeof window.Peer !== 'function') {
      this.emitStatus('error', 'Multiplayer library failed to load. Check your internet connection.');
      return;
    }

    const clean = sanitizeTeamCode(code) || generateTeamCode();
    this.teamCode = clean;
    this.playerName = (playerName || 'Host').trim().slice(0, 18) || 'Host';
    this.role = 'host';
    this.emitStatus('connecting', `Creating team ${clean}...`);

    const hostPeerId = PEER_PREFIX + clean;
    this.peer = new window.Peer(hostPeerId, { debug: 0 });

    this.peer.on('open', (id) => {
      this.myId = id;
      this.emitStatus('connected', `Hosting team ${clean}`);
      if (this.cb.onToast) this.cb.onToast(`TEAM ${clean} CREATED`, 'perfect');
    });

    this.peer.on('connection', (conn) => {
      this.setupHostConnection(conn, worldConfig);
    });

    this.peer.on('error', (err) => {
      if (err.type === 'unavailable-id') {
        this.emitStatus('error', `Team code "${clean}" is already in use. Click Join Team or pick another code.`);
      } else {
        this.emitStatus('error', `Connection error: ${err.type || err.message}`);
      }
    });
  }

  setupHostConnection(conn, worldConfig) {
    conn.on('open', () => {
      this.connections.set(conn.peer, conn);
      // Sync world seed & biome to the newly joined teammate
      try {
        conn.send({
          type: 'welcome',
          teamCode: this.teamCode,
          world: worldConfig
        });
      } catch {}
    });

    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'state') {
        const prevExists = this.remotePlayers.has(conn.peer);
        this.remotePlayers.set(conn.peer, {
          id: conn.peer,
          ...msg.data,
          lastSeen: performance.now()
        });
        if (!prevExists) {
          this.emitPlayers();
          if (this.cb.onToast) this.cb.onToast(`${msg.data.name || 'DRIVER'} JOINED`, 'info');
        }
      }
    });

    const handleClose = () => {
      const removed = this.remotePlayers.get(conn.peer);
      this.connections.delete(conn.peer);
      this.remotePlayers.delete(conn.peer);
      this.emitPlayers();
      if (removed && this.cb.onToast) {
        this.cb.onToast(`${removed.name || 'DRIVER'} LEFT`, 'info');
      }
      // Inform remaining peers
      this.broadcastFromHost({ type: 'peer_left', id: conn.peer });
    };

    conn.on('close', handleClose);
    conn.on('error', handleClose);
  }

  joinTeam(code, playerName) {
    this.leave();
    if (typeof window.Peer !== 'function') {
      this.emitStatus('error', 'Multiplayer library failed to load. Check your internet connection.');
      return;
    }

    const clean = sanitizeTeamCode(code);
    if (!clean) {
      this.emitStatus('error', 'Please enter a valid team code.');
      return;
    }

    this.teamCode = clean;
    this.playerName = (playerName || 'Driver').trim().slice(0, 18) || 'Driver';
    this.role = 'client';
    this.emitStatus('connecting', `Joining team ${clean}...`);

    this.peer = new window.Peer(undefined, { debug: 0 });

    this.peer.on('open', (id) => {
      this.myId = id;
      const hostPeerId = PEER_PREFIX + clean;
      const conn = this.peer.connect(hostPeerId, { reliable: false });
      this.hostConn = conn;

      const connectTimeout = setTimeout(() => {
        if (this.role === 'client' && (!this.hostConn || !this.hostConn.open)) {
          this.emitStatus('error', `Could not find team "${clean}". Make sure the host created it first.`);
        }
      }, 9000);

      conn.on('open', () => {
        clearTimeout(connectTimeout);
        this.emitStatus('connected', `Joined team ${clean}`);
        if (this.cb.onToast) this.cb.onToast(`JOINED TEAM ${clean}`, 'perfect');
      });

      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'welcome' && msg.world) {
          if (this.cb.onWorldSync) this.cb.onWorldSync(msg.world);
        } else if (msg.type === 'snapshot' && Array.isArray(msg.players)) {
          let changed = false;
          const seen = new Set();
          for (const p of msg.players) {
            if (!p || p.id === this.myId) continue;
            seen.add(p.id);
            if (!this.remotePlayers.has(p.id)) changed = true;
            this.remotePlayers.set(p.id, { ...p, lastSeen: performance.now() });
          }
          for (const key of this.remotePlayers.keys()) {
            if (!seen.has(key)) {
              this.remotePlayers.delete(key);
              changed = true;
            }
          }
          if (changed) this.emitPlayers();
        } else if (msg.type === 'peer_left' && msg.id) {
          if (this.remotePlayers.delete(msg.id)) this.emitPlayers();
        }
      });

      conn.on('close', () => {
        clearTimeout(connectTimeout);
        this.remotePlayers.clear();
        this.emitPlayers();
        this.emitStatus('error', `Host disconnected from team ${clean}.`);
      });

      conn.on('error', () => {
        clearTimeout(connectTimeout);
        this.emitStatus('error', `Connection lost to team ${clean}.`);
      });
    });

    this.peer.on('error', (err) => {
      if (err.type === 'peer-unavailable') {
        this.emitStatus('error', `Team "${clean}" not found. Ask the host to create it first.`);
      } else {
        this.emitStatus('error', `Connection error: ${err.type || err.message}`);
      }
    });
  }

  broadcastFromHost(msg) {
    for (const conn of this.connections.values()) {
      if (conn.open) {
        try { conn.send(msg); } catch {}
      }
    }
  }

  sendLocalState(now, state) {
    if (!this.isActive()) return;
    if (now - this.lastSendTime < SEND_INTERVAL_MS) return;
    this.lastSendTime = now;

    // Clean up stale peers (> 8s without update)
    let staleRemoved = false;
    for (const [id, p] of this.remotePlayers.entries()) {
      if (now - p.lastSeen > 8000) {
        this.remotePlayers.delete(id);
        staleRemoved = true;
      }
    }
    if (staleRemoved) this.emitPlayers();

    const myPayload = {
      id: this.myId,
      name: this.playerName,
      ...state
    };

    if (this.role === 'host') {
      // Broadcast host + all clients to every connected client
      const players = [myPayload, ...Array.from(this.remotePlayers.values())];
      this.broadcastFromHost({ type: 'snapshot', players });
    } else if (this.role === 'client' && this.hostConn && this.hostConn.open) {
      try {
        this.hostConn.send({ type: 'state', data: myPayload });
      } catch {}
    }
  }
}
