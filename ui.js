/* Nightwatch menu + UI adapter. Depends only on #game and the optional NightGame(canvas, hooks) engine. */
(() => {
  'use strict';
  const STORE_KEY = 'nightwatch-ui-v1';
  const TOOLS = [
    { index: 0, name: 'Flashlight', price: 0, icon: '🔦', desc: 'Free starter tool. It can slow the monster, not defeat it.', canDefeatMonster: false },
    { index: 1, name: 'Broom', price: 75, icon: '🧹', desc: 'A little more reach when it gets close.', canDefeatMonster: false },
    { index: 2, name: 'Kitchen Knife', price: 175, icon: '🔪', desc: 'A quick strike, but it cannot finish the monster.', canDefeatMonster: false },
    { index: 3, name: 'Baseball Bat', price: 350, icon: '🏏', desc: 'A heavier hit buys you some breathing room.', canDefeatMonster: false },
    { index: 4, name: 'Fire Axe', price: 650, icon: '🪓', desc: 'Powerful, but still not enough to defeat it.', canDefeatMonster: false },
    { index: 5, name: 'Silver Flare', price: 1200, icon: '✨', desc: 'The only tool strong enough to defeat the monster.', canDefeatMonster: true }
  ];
  const SWEATERS = [
    { id: 'green', label: 'Green', color: '#5b9c53' },
    { id: 'yellow', label: 'Yellow', color: '#e5c24e' },
    { id: 'pink', label: 'Pink', color: '#e781a9' },
    { id: 'blue', label: 'Blue', color: '#5786c9' }
  ];
  const JEANS = [
    { id: 'black', label: 'Black', color: '#252a32' },
    { id: 'blue', label: 'Blue', color: '#3b6c9b' },
    { id: 'grey', label: 'Grey', color: '#858c91' }
  ];
  const HAIR = [
    { id: 'short', label: 'Short', icon: '✂️' },
    { id: 'spiky', label: 'Spiky', icon: '⚡' },
    { id: 'long', label: 'Long', icon: '〰️' },
    { id: 'curly', label: 'Curly', icon: '〽️' }
  ];
  const BEDROOMS = [
    { id: 'reinforced', name: 'Bigger Bedroom', price: 600, icon: '🚪', desc: 'Expand your bedroom for more floor space.' }
  ];
  const DEFAULT = {
    coins: 0, ownedTools: [0], tool: 0, ownedBedrooms: [],
    avatar: { body: 'boy', sweater: 'green', jeans: 'black', hair: 'short' }
  };
  const clone = value => JSON.parse(JSON.stringify(value));
  function loadSave() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      return {
        ...clone(DEFAULT), ...saved,
        coins: Number.isFinite(+saved.coins) ? Math.max(0, Math.floor(+saved.coins)) : 0,
        ownedTools: Array.isArray(saved.ownedTools) ? [...new Set([0, ...saved.ownedTools.map(Number).filter(n => n >= 0 && n < TOOLS.length)])] : [0],
        ownedBedrooms: Array.isArray(saved.ownedBedrooms) ? [...new Set(saved.ownedBedrooms.filter(id => BEDROOMS.some(b => b.id === id)))] : [],
        avatar: { ...DEFAULT.avatar, ...(saved.avatar || {}) }
      };
    } catch (_) { return clone(DEFAULT); }
  }
  const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(profile)); } catch (_) { showToast('Could not save on this device.'); } };
  let profile = loadSave();
  if (!profile.ownedTools.includes(profile.tool)) profile.tool = 0;
  let currentPanel = 'menuPanel';
  let roomVisibility = 'public';
  let game = null;
  const activeMoves = new Set();
  let runActive = false;
  let runSettled = false;
  let toastTimer;
  const $ = id => document.getElementById(id);
  const panels = ['menuPanel', 'customPanel', 'shopPanel', 'multiPanel', 'gamePanel'];

  function showToast(message) {
    const el = $('toast'); if (!el) return;
    el.textContent = message; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2300);
  }
  function setPanel(id) {
    if (!panels.includes(id)) return;
    panels.forEach(name => $(name).classList.toggle('active', name === id));
    currentPanel = id;
    if (id === 'shopPanel') renderShop();
    if (id === 'customPanel') renderAvatar();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function syncCoins() {
    $('coinCount').textContent = String(profile.coins);
    if ($('shopCoins')) $('shopCoins').textContent = String(profile.coins);
  }
  function renderAvatar() {
    const { avatar } = profile;
    const bodyGroup = document.querySelectorAll('[data-avatar="body"]');
    bodyGroup.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.value === avatar.body)));
    renderColorChoices('sweaterChoices', SWEATERS, 'sweater', avatar.sweater);
    renderColorChoices('jeansChoices', JEANS, 'jeans', avatar.jeans);
    const hairRoot = $('hairChoices'); hairRoot.replaceChildren();
    HAIR.forEach(item => {
      const button = document.createElement('button'); button.type = 'button'; button.className = `choice-card${avatar.hair === item.id ? ' selected' : ''}`;
      button.setAttribute('aria-pressed', String(avatar.hair === item.id)); button.dataset.avatar = 'hair'; button.dataset.value = item.id;
      button.innerHTML = `<span class="choice-icon" aria-hidden="true">${item.icon}</span><span><span class="choice-title">${item.label}</span><span class="choice-desc">Hairstyle</span></span>`;
      hairRoot.append(button);
    });
    const sweater = SWEATERS.find(x => x.id === avatar.sweater) || SWEATERS[0];
    const jeans = JEANS.find(x => x.id === avatar.jeans) || JEANS[0];
    $('avatarPreview').textContent = avatar.body === 'girl' ? '👧' : '🧒';
    $('avatarPreview').style.filter = `drop-shadow(0 4px 8px #0008) drop-shadow(0 0 5px ${sweater.color}66)`;
    $('avatarCaption').textContent = `${cap(avatar.body)} · ${sweater.label} sweater · ${jeans.label} jeans · ${cap(avatar.hair)} hair`;
  }
  function renderColorChoices(rootId, items, category, current) {
    const root = $(rootId); root.replaceChildren();
    items.forEach(item => {
      const button = document.createElement('button'); button.type = 'button'; button.className = `choice-card${current === item.id ? ' selected' : ''}`;
      button.setAttribute('aria-pressed', String(current === item.id)); button.dataset.avatar = category; button.dataset.value = item.id;
      button.innerHTML = `<span class="swatch" style="background:${item.color}" aria-hidden="true"></span><span><span class="choice-title">${item.label}</span><span class="choice-desc">${category === 'sweater' ? 'Sweater color' : 'Jeans color'}</span></span>`;
      root.append(button);
    });
  }
  function cap(word) { return word ? word[0].toUpperCase() + word.slice(1) : ''; }
  function renderShop() {
    syncCoins();
    const root = $('toolList'); root.replaceChildren();
    TOOLS.forEach(tool => {
      const owned = profile.ownedTools.includes(tool.index), equipped = profile.tool === tool.index;
      const row = document.createElement('div'); row.className = `shop-item${equipped ? ' equipped' : ''}`;
      const action = owned
        ? `<button type="button" class="btn ${equipped ? 'btn-primary' : 'btn-secondary'} buy-btn" data-equip-tool="${tool.index}" ${equipped ? 'disabled' : ''}>${equipped ? 'EQUIPPED' : 'EQUIP'}</button>`
        : `<button type="button" class="btn btn-secondary buy-btn" data-buy-tool="${tool.index}" ${profile.coins < tool.price ? 'disabled' : ''}>BUY · ${tool.price} ✦</button>`;
      row.innerHTML = `<span class="shop-icon" aria-hidden="true">${tool.icon}</span><span><span class="shop-name">${tool.name}${tool.canDefeatMonster ? ' · ONLY WINNING TOOL' : ''}</span><span class="shop-desc">${tool.desc}</span></span><span>${owned ? `<span class="shop-price">${equipped ? 'READY' : 'OWNED'}</span><br>${action}` : action}</span>`;
      root.append(row);
    });
    const bedroomRoot = $('bedroomList'); bedroomRoot.replaceChildren();
    BEDROOMS.forEach(item => {
      const owned = profile.ownedBedrooms.includes(item.id);
      const row = document.createElement('div'); row.className = 'upgrade-card';
      row.innerHTML = `<span class="shop-icon" aria-hidden="true">${item.icon}</span><div class="info"><h3>${item.name}</h3><p>${item.desc}</p><div class="upgrade-level">${owned ? 'INSTALLED' : `${item.price} ✦`}</div></div><button type="button" class="btn ${owned ? 'btn-quiet' : 'btn-secondary'} buy-btn" data-buy-bedroom="${item.id}" ${owned || profile.coins < item.price ? 'disabled' : ''}>${owned ? 'DONE' : 'BUY'}</button>`;
      bedroomRoot.append(row);
    });
  }
  function setNetworkStatus(text, online) {
    $('netLabel').textContent = text; $('netDot').classList.toggle('online', !!online);
    $('multiStatusText').textContent = text; $('multiStatusDot').classList.toggle('online', !!online);
  }
  function roomAction(action) {
    const codeField = $('roomCode');
    const code = codeField.value.trim().toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, '').slice(0, 4);
    codeField.value = code;
    if (action === 'join' && roomVisibility === 'private' && code.length !== 4) { codeField.focus(); showToast('Enter the four-character private room code.'); return; }
    const payload = { action, visibility: roomVisibility, code: codeField.value, mode: roomVisibility };
    window.dispatchEvent(new CustomEvent('nightwatch:room-action', { detail: payload }));
    setNetworkStatus(action === 'join' ? 'Connecting to room…' : `Creating ${roomVisibility} room…`, false);
  }
  function randomCode() { return Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join(''); }
  function updateRoomUI(data = {}) {
    const status = data.status || data.message || (data.connected ? 'Room connected' : 'Not connected');
    setNetworkStatus(status, !!data.connected);
    $('roomBadge').textContent = data.code ? `${data.connected ? 'Connected · ' : ''}${data.code}` : (data.connected ? 'Connected' : 'Not connected');
    $('leaveRoom').disabled = !data.connected;
    if (data.code) $('roomCode').value = String(data.code).toUpperCase();
  }
  function cleanState(state) { return state && typeof state === 'object' ? state : {}; }
  function renderState(raw = {}) {
    const state = cleanState(raw);
    const night = state.night ?? state.day ?? state.currentNight ?? state.dayNumber ?? 1;
    const nightNum = Number(night) || 1;
    const nightLabel = `${Math.min(5, nightNum)} / 5`;
    const phaseLabel = String(state.phase || 'night').toUpperCase();
    $('hudPhaseLabel').textContent = phaseLabel;
    $('gameTitle').childNodes[0].textContent = `${phaseLabel === 'DAY' ? 'Day' : 'Night'} `;
    $('hudNight').textContent = nightLabel; $('hudNightTitle').textContent = String(Math.min(5, nightNum));
    const lives = state.lives ?? state.health ?? state.remainingLives;
    if (lives !== undefined) {
      const count = Math.max(0, Math.min(3, Number(lives) || 0));
      $('hudLives').textContent = `${'♥ '.repeat(count)}${'♡ '.repeat(3 - count)}`.trim();
    }
    const clock = state.time ?? state.clock ?? state.timeLabel;
    if (clock !== undefined) $('hudTime').textContent = typeof clock === 'number' ? formatClock(clock) : String(clock);
    const curtain = state.curtains ?? state.curtainClosed ?? state.curtainsClosed;
    if (curtain !== undefined) $('hudCurtains').textContent = curtain === true || curtain === 'closed' ? 'CLOSED' : curtain === false || curtain === 'open' ? 'OPEN' : String(curtain).toUpperCase();
    const tool = state.toolName || state.tool?.name || (Number.isInteger(state.tool) ? TOOLS[state.tool]?.name : null) || TOOLS[profile.tool]?.name;
    if (tool) $('hudTool').textContent = tool;
    if (state.phase !== undefined || state.phaseTime !== undefined) {
      const phase = String(state.phase || 'day').toUpperCase();
      const left = Math.max(0, Math.ceil((Number(state.phaseLength) || 0) - (Number(state.phaseTime) || 0)));
      $('hudTime').textContent = `${phase} 0:${String(left).padStart(2, '0')}`;
    }
    if (Number.isFinite(Number(state.coins)) && Number(state.coins) >= 0 && Math.floor(Number(state.coins)) !== profile.coins) {
      profile.coins = Math.floor(Number(state.coins)); save(); syncCoins();
    }
    if (state.message || state.notice) $('gameNotice').textContent = String(state.message || state.notice);
  }
  function formatClock(minutes) {
    const total = ((Math.floor(Number(minutes) || 0) % 1440) + 1440) % 1440;
    const hour24 = Math.floor(total / 60), minute = total % 60, suffix = hour24 >= 12 ? 'PM' : 'AM';
    const hour12 = hour24 % 12 || 12;
    return `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`;
  }
  function finishRound(kind, payload) {
    if (!runActive || runSettled) return;
    runSettled = true; runActive = false;
    const win = kind === 'win';
    if (win) { profile.coins += 200; save(); syncCoins(); }
    $('gameOverlay').hidden = false;
    $('overlayTitle').textContent = win ? 'Morning came.' : 'The night got you.';
    $('overlayText').textContent = win ? `You made it through. +200 coins${payload?.message ? ` · ${payload.message}` : ''}` : (payload?.message || 'Three lives are gone. Take a breath, then try again.');
    $('restartGame').textContent = win ? 'PLAY AGAIN' : 'TRY AGAIN';
    showToast(win ? 'Night survived · +200 coins' : 'Run over. Your coins are safe.');
  }
  function startGame() {
    if (!game) { showToast('Game engine is not loaded yet. Solo mode is ready when game.js is added.'); return; }
    runActive = true; runSettled = false;
    $('gameOverlay').hidden = true; $('gameNotice').textContent = ''; setPanel('gamePanel');
    $('hudTool').textContent = TOOLS[profile.tool]?.name || TOOLS[0].name;
    try {
      const sweater = SWEATERS.find(item => item.id === profile.avatar.sweater) || SWEATERS[0];
      const jeans = JEANS.find(item => item.id === profile.avatar.jeans) || JEANS[0];
      game.start({
        avatar: { ...clone(profile.avatar), sweater: sweater.color, jeans: jeans.color, body: '#d99e79', hair: '#332a2a', bodyStyle: profile.avatar.body === 'girl' ? 'slim' : 'average', hairstyle: profile.avatar.hair },
        tool: profile.tool,
        bedroom: { upgrades: [...profile.ownedBedrooms], reinforcedDoor: profile.ownedBedrooms.includes('reinforced') },
        bedroomUpgrade: profile.ownedBedrooms.includes('reinforced'),
        ownedTools: TOOLS.map(item => profile.ownedTools.includes(item.index)),
        coins: profile.coins
      });
    } catch (error) {
      runActive = false; $('gameOverlay').hidden = false;
      $('overlayTitle').textContent = 'Could not start';
      $('overlayText').textContent = error?.message || 'The game engine could not start. Check that game.js is loaded.';
      $('restartGame').textContent = 'TRY AGAIN';
    }
  }
  function setMove(direction, active) {
    if (active) activeMoves.add(direction); else activeMoves.delete(direction);
    const x = (activeMoves.has('right') ? 1 : 0) - (activeMoves.has('left') ? 1 : 0);
    const y = (activeMoves.has('down') ? 1 : 0) - (activeMoves.has('up') ? 1 : 0);
    window.dispatchEvent(new CustomEvent('nightwatch:move', { detail: { x, y } }));
    if (!game || typeof game.setMove !== 'function') return;
    try { game.setMove(x, y); } catch (_) { /* isolate engine input errors from menu controls */ }
  }
  function releaseMoves() {
    activeMoves.clear();
    window.dispatchEvent(new CustomEvent('nightwatch:move', { detail: { x: 0, y: 0 } }));
    document.querySelectorAll('[data-move].pressed').forEach(button => button.classList.remove('pressed'));
    if (game && typeof game.setMove === 'function') { try { game.setMove(0, 0); } catch (_) {} }
  }
  function bindMoveButton(button) {
    const down = event => { event.preventDefault(); button.classList.add('pressed'); try { button.setPointerCapture(event.pointerId); } catch (_) {} setMove(button.dataset.move, true); };
    const up = event => { if (event) event.preventDefault(); button.classList.remove('pressed'); setMove(button.dataset.move, false); };
    button.addEventListener('pointerdown', down); button.addEventListener('pointerup', up); button.addEventListener('pointercancel', up); button.addEventListener('lostpointercapture', up);
    button.addEventListener('contextmenu', event => event.preventDefault());
  }
  function callEngine(method) { if (game && typeof game[method] === 'function') { try { game[method](); } catch (error) { showToast(error?.message || `${method} failed`); } } }
  function requestGameAction(kind) {
    window.dispatchEvent(new CustomEvent('nightwatch:game-action', { detail: { kind } }));
  }
  function leaveRoom() {
    window.dispatchEvent(new CustomEvent('nightwatch:room-action', { detail: { action: 'leave', visibility: roomVisibility } }));
    updateRoomUI({ connected: false, status: 'Not connected' });
  }
  function init() {
    syncCoins(); renderAvatar(); renderShop();
    document.body.addEventListener('click', event => {
      const nav = event.target.closest('[data-open]');
      if (nav) setPanel(nav.dataset.open);
    });
    document.body.addEventListener('click', event => {
      const target = event.target.closest('[data-avatar]');
      if (target) { const { avatar } = profile; avatar[target.dataset.avatar] = target.dataset.value; save(); renderAvatar(); }
    });
    document.body.addEventListener('click', event => {
      const buy = event.target.closest('[data-buy-tool]');
      if (buy) {
        const tool = TOOLS[Number(buy.dataset.buyTool)];
        if (!tool || profile.ownedTools.includes(tool.index)) return;
        if (profile.coins < tool.price) { showToast('Not enough coins yet.'); return; }
        profile.coins -= tool.price; profile.ownedTools.push(tool.index); profile.tool = tool.index; save(); renderShop(); syncCoins(); showToast(`${tool.name} bought and equipped.`); return;
      }
      const equip = event.target.closest('[data-equip-tool]');
      if (equip) { const index = Number(equip.dataset.equipTool); if (!profile.ownedTools.includes(index)) return; profile.tool = index; save(); renderShop(); syncCoins(); showToast(`${TOOLS[index].name} equipped.`); return; }
      const bedroom = event.target.closest('[data-buy-bedroom]');
      if (bedroom) {
        const upgrade = BEDROOMS.find(item => item.id === bedroom.dataset.buyBedroom);
        if (!upgrade || profile.ownedBedrooms.includes(upgrade.id)) return;
        if (profile.coins < upgrade.price) { showToast('Not enough coins yet.'); return; }
        profile.coins -= upgrade.price; profile.ownedBedrooms.push(upgrade.id); save(); renderShop(); syncCoins(); showToast(`${upgrade.name} installed.`);
      }
    });
    document.querySelectorAll('[data-move]').forEach(bindMoveButton);
    $('startSolo').addEventListener('click', startGame);
    $('restartGame').addEventListener('click', startGame);
    $('gameMenu').addEventListener('click', () => { releaseMoves(); callEngine('stop'); runActive = false; $('gameOverlay').hidden = true; setPanel('menuPanel'); });
    $('overlayMenu').addEventListener('click', () => { releaseMoves(); callEngine('stop'); runActive = false; $('gameOverlay').hidden = true; setPanel('menuPanel'); });
    $('interactBtn').addEventListener('click', () => requestGameAction('interact'));
    $('attackBtn').addEventListener('click', () => requestGameAction('attack'));
    $('startTogether').addEventListener('click', () => window.dispatchEvent(new CustomEvent('nightwatch:start-together')));
    $('createRoom').addEventListener('click', () => roomAction('create'));
    $('joinRoom').addEventListener('click', () => roomAction('join'));
    $('leaveRoom').addEventListener('click', leaveRoom);
    $('roomCode').addEventListener('input', event => { const start = event.target.selectionStart; const value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); event.target.value = value; try { event.target.setSelectionRange(start, start); } catch (_) {} });
    $('copyCode').addEventListener('click', async () => { const code = $('roomCode').value.trim(); if (!code) { showToast('No room code to copy.'); return; } try { await navigator.clipboard.writeText(code); showToast('Room code copied.'); } catch (_) { $('roomCode').select(); showToast('Select the code and copy it.'); } });
    document.querySelectorAll('[data-room]').forEach(button => button.addEventListener('click', () => {
      roomVisibility = button.dataset.room;
      document.querySelectorAll('[data-room]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    }));
    window.addEventListener('blur', releaseMoves);
    document.addEventListener('visibilitychange', () => { if (document.hidden) releaseMoves(); });
    const canvas = $('game');
    if (typeof window.NightGame === 'function') {
      const hooks = {
        onState: state => { renderState(state); window.dispatchEvent(new CustomEvent('nightwatch:game-state', { detail: state })); },
        onWin: payload => finishRound('win', payload),
        onLose: payload => finishRound('lose', payload),
        onNetworkStatus: updateRoomUI
      };
      try { game = new window.NightGame(canvas, hooks) || null; }
      catch (error) { game = null; console.error('NightGame initialization failed:', error); }
    }
    if (!game) setNetworkStatus('Network service not connected. Solo play still works.', false);
    else if (typeof game.setNetworkStatus === 'function') game.setNetworkStatus(updateRoomUI);
  }
  window.NightwatchUI = Object.freeze({
    setNetworkStatus: updateRoomUI,
    getProfile: () => clone(profile),
    getGame: () => game,
    startGame,
    showToast
  });
  window.addEventListener('nightwatch:network-status', event => updateRoomUI(event.detail || {}));
  window.addEventListener('nightwatch:network-state', event => renderState(event.detail || {}));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
