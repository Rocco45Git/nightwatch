/* Browser adapter between NightwatchNetwork, the menu, and the existing canvas engine. */
(() => {
  'use strict';
  const UI = window.NightwatchUI;
  const $ = id => document.getElementById(id);
  if (!UI || typeof window.NightwatchNetwork !== 'function') return;

  let network = null;
  let started = false;
  let handlingRemoteAction = false;
  let guestPosition = { x: 690, y: 420, facingX: 0, facingY: 1 };
  let guestPositionReady = false;
  let guestMove = { x: 0, y: 0 };
  let lastTick = 0;
  let terminalShown = false;
  const poses = new Map();
  let activeRoster = [];
  const pressedKeys = new Set();
  const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
  const game = () => UI.getGame();
  const profileName = () => ($('playerName')?.value || 'Player').trim().slice(0, 20) || 'Player';
  const snapshot = () => {
    const g = game();
    return { started, raw: g?.state ? clone(g.state) : null, view: g?.snapshot?.() || {} };
  };
  const online = () => !!network?.isOnline();
  const isGuest = () => !!network?.isGuest();
  const isHost = () => !!network?.isHost();

  function updateStatus(status, bad = false) {
    UI.setNetworkStatus({ status, connected: online(), code: network?.roomCode || '' });
    if (bad) $('multiStatusText').dataset.error = 'true';
    else delete $('multiStatusText').dataset.error;
  }
  function poseOf(x, y, facingX = 0, facingY = 1) {
    return { position: { x, y: 0, z: y }, yaw: Math.atan2(facingY, facingX), pitch: 0 };
  }
  function posePoint(pose) {
    return pose?.position ? { x: Number(pose.position.x) || 0, y: Number(pose.position.z) || 0 } : null;
  }
  function playerList() {
    const roster = activeRoster.length ? activeRoster : (network?.roster || []);
    const g = game();
    const out = [];
    for (const player of roster) {
      if (isGuest() && player.id === network.myId) continue;
      let point = posePoint(poses.get(player.id));
      if (!point && player.id === 'host' && isHost() && g?.state?.player) point = { x: g.state.player.x, y: g.state.player.y };
      if (!point) continue;
      out.push({ id: player.id, x: point.x, y: point.y, name: player.name, avatar: null });
    }
    return out;
  }
  function redrawPeers() {
    const g = game();
    if (!g) return;
    if (typeof g.setPeers === 'function') g.setPeers(playerList());
    if (isGuest() && guestPositionReady && g.state?.player) {
      g.state.player.x = guestPosition.x;
      g.state.player.y = guestPosition.y;
      g.state.player.facingX = guestPosition.facingX;
      g.state.player.facingY = guestPosition.facingY;
    }
    if (typeof g.render === 'function') g.render();
  }
  function updateRoster(roster = []) {
    activeRoster = Array.isArray(roster) ? roster.slice() : [];
    const list = $('roomRoster');
    if (list) list.textContent = roster.length ? roster.map(p => `${p.name || 'Player'}${p.role === 'host' ? ' (host)' : ''}`).join(' · ') : 'Not in a room yet.';
    $('startTogether').hidden = !isHost();
    $('createRoom').disabled = online();
    $('joinRoom').disabled = online();
    if (roster.length) redrawPeers();
  }
  function guestStart() {
    if (started) return;
    started = true;
    terminalShown = false;
    guestPositionReady = true;
    guestPosition = { x: 690, y: 420, facingX: 0, facingY: 1 };
    UI.startGame();
    const g = game();
    if (g?.stop) g.stop(); // guests render the host's state and never run a competing simulation
    redrawPeers();
  }
  function applyAuthoritativeState(envelope = {}) {
    if (!envelope || !envelope.started || !envelope.raw) return;
    if (isGuest() && !started) guestStart();
    const g = game();
    if (!g || !isGuest()) return;
    const local = guestPositionReady ? { ...guestPosition } : { x: 690, y: 420, facingX: 0, facingY: 1 };
    g.state = clone(envelope.raw);
    guestPosition = local;
    guestPositionReady = true;
    redrawPeers();
    window.dispatchEvent(new CustomEvent('nightwatch:network-state', { detail: g.snapshot?.() || {} }));
    if (!terminalShown && g.state?.won && g.hooks?.onWin) {
      terminalShown = true; g.hooks.onWin({ message: g.state.message || 'The host survived all five nights.' });
    } else if (!terminalShown && g.state?.dead && g.hooks?.onLose) {
      terminalShown = true; g.hooks.onLose({ message: g.state.message || 'The host was caught.' });
    }
  }
  function hostAction(playerId, action = {}) {
    const g = game();
    if (!isHost() || !started || !g?.running || !['interact', 'attack'].includes(action.kind)) return false;
    const p = g.state?.player;
    if (!p) return false;
    const old = { x: p.x, y: p.y, facingX: p.facingX, facingY: p.facingY };
    const remote = posePoint(action.pose);
    if (remote) {
      p.x = remote.x; p.y = remote.y;
      const yaw = Number(action.pose?.yaw) || 0;
      p.facingX = Math.cos(yaw); p.facingY = Math.sin(yaw);
    }
    handlingRemoteAction = true;
    try { g[action.kind](); }
    finally {
      p.x = old.x; p.y = old.y; p.facingX = old.facingX; p.facingY = old.facingY;
      handlingRemoteAction = false;
    }
    return { event: { kind: action.kind, playerId }, state: snapshot() };
  }
  function setupNetwork() {
    network = new window.NightwatchNetwork({
      maxPlayers: 5,
      stateIntervalMs: 120,
      getState: snapshot,
      applyState: applyAuthoritativeState,
      onAction: hostAction,
      onPose: (id, pose) => { poses.set(id, pose); redrawPeers(); },
      onRoster: updateRoster,
      onStatus: updateStatus,
      onEvent: event => {
        if (event?.kind === 'start' && isGuest()) guestStart();
      },
      onPlayerLeft: id => { poses.delete(id); redrawPeers(); }
    });
  }
  setupNetwork();

  window.addEventListener('nightwatch:room-action', async event => {
    const { action, visibility, code } = event.detail || {};
    if (action === 'leave') {
      const wasGuest = isGuest();
      network.destroy(); started = false; poses.clear(); activeRoster = []; guestPositionReady = false; guestMove = { x: 0, y: 0 };
      const g = game();
      if (g && wasGuest) g.start({ reset: false });
      UI.setNetworkStatus({ status: 'Not connected', connected: false });
      updateRoster([]); return;
    }
    if (!['create', 'join'].includes(action)) return;
    network.destroy(); started = false; poses.clear(); terminalShown = false;
    try {
      const options = { name: profileName() };
      const room = action === 'create'
        ? (visibility === 'private' ? await network.hostPrivate(options) : await network.hostPublic(options))
        : (visibility === 'private' ? await network.joinPrivate(code, options) : await network.joinPublic(options));
      UI.setNetworkStatus({ status: action === 'create' ? `Room ready · ${room.code}` : `Joined room · ${room.code}`, connected: true, code: room.code });
      updateRoster(room.roster || (network.isHost() ? [{ id: 'host', name: options.name, role: 'host' }] : []));
    } catch (error) {
      UI.setNetworkStatus({ status: error?.message || 'Could not connect to room', connected: false });
      UI.showToast(error?.message || 'Could not connect to room.');
    }
  });

  window.addEventListener('nightwatch:start-together', () => {
    if (!isHost()) { UI.showToast('Create a room first; only the host can start it.'); return; }
    if (started) { UI.showToast('The room game is already running.'); return; }
    UI.startGame();
    started = true;
    terminalShown = false;
    network.hostBroadcast({ kind: 'start' }, snapshot());
    network.publishState(snapshot());
    updateStatus('Game started · host is authoritative');
  });

  window.addEventListener('nightwatch:game-action', event => {
    const action = event.detail?.kind;
    const g = game();
    if (!['interact', 'attack'].includes(action) || !g) return;
    if (isGuest() && started) {
      network.requestAction({ kind: action, pose: poseOf(guestPosition.x, guestPosition.y, guestPosition.facingX, guestPosition.facingY) });
    } else if (isHost() && started) g[action]();
    else g[action]();
  });

  window.addEventListener('nightwatch:game-state', event => {
    if (!online() || handlingRemoteAction) return;
    const g = game();
    if (isHost()) {
      const p = event.detail?.player;
      if (p) network.setLocalPose(poseOf(p.x, p.y, p.facingX, p.facingY));
      redrawPeers();
      if (started) network.publishState(snapshot());
    }
  });
  window.addEventListener('nightwatch:network-state', event => {
    const renderState = window.NightwatchUI?.setNetworkStatus;
    // The UI listens to this event for its normal HUD refresh.
  });
  window.addEventListener('nightwatch:move', event => {
    if (isGuest() && started) guestMove = { x: Number(event.detail?.x) || 0, y: Number(event.detail?.y) || 0 };
  });

  document.addEventListener('keydown', event => {
    if (!isGuest() || !started || event.target?.matches?.('input,textarea,select')) return;
    const key = event.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      event.preventDefault(); event.stopImmediatePropagation(); pressedKeys.add(key);
      guestMove = {
        x: (pressedKeys.has('d') || pressedKeys.has('arrowright') ? 1 : 0) - (pressedKeys.has('a') || pressedKeys.has('arrowleft') ? 1 : 0),
        y: (pressedKeys.has('s') || pressedKeys.has('arrowdown') ? 1 : 0) - (pressedKeys.has('w') || pressedKeys.has('arrowup') ? 1 : 0)
      };
    } else if ((key === 'e' || key === ' ') && !event.repeat) {
      event.preventDefault(); event.stopImmediatePropagation();
      network.requestAction({ kind: key === 'e' ? 'interact' : 'attack', pose: poseOf(guestPosition.x, guestPosition.y, guestPosition.facingX, guestPosition.facingY) });
    }
  }, true);
  document.addEventListener('keyup', event => {
    if (!isGuest() || !started) return;
    const key = event.key.toLowerCase();
    if (pressedKeys.delete(key)) {
      guestMove = {
        x: (pressedKeys.has('d') || pressedKeys.has('arrowright') ? 1 : 0) - (pressedKeys.has('a') || pressedKeys.has('arrowleft') ? 1 : 0),
        y: (pressedKeys.has('s') || pressedKeys.has('arrowdown') ? 1 : 0) - (pressedKeys.has('w') || pressedKeys.has('arrowup') ? 1 : 0)
      };
      event.preventDefault(); event.stopImmediatePropagation();
    }
  }, true);

  window.addEventListener('blur', () => { pressedKeys.clear(); guestMove = { x: 0, y: 0 }; });
  setInterval(() => {
    if (!isGuest() || !started || !guestPositionReady) return;
    const now = performance.now();
    const dt = lastTick ? Math.min((now - lastTick) / 1000, 0.08) : 0;
    lastTick = now;
    let x = guestMove.x, y = guestMove.y;
    const magnitude = Math.hypot(x, y);
    if (magnitude > 1) { x /= magnitude; y /= magnitude; }
    if (magnitude > 0.01) {
      guestPosition.x = Math.max(110, Math.min(925, guestPosition.x + x * 172 * dt));
      guestPosition.y = Math.max(82, Math.min(478, guestPosition.y + y * 172 * dt));
      guestPosition.facingX = x; guestPosition.facingY = y;
      redrawPeers();
    }
    network.setLocalPose(poseOf(guestPosition.x, guestPosition.y, guestPosition.facingX, guestPosition.facingY));
  }, 40);
})();
