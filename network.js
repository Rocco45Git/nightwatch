/* NightwatchNetwork: UI/renderer-independent, host-authoritative browser multiplayer.
 * PeerJS is loaded on demand from jsDelivr. Browser global: NightwatchNetwork.
 * CommonJS export is also available for testing/build tooling.
 *
 * Example:
 * const net = new NightwatchNetwork({getState, applyState, onAction, onEvent, onRoster});
 * const room = await net.hostPrivate({name:'Host'}); // room.code is 4 characters
 * await net.joinPrivate(room.code, {name:'Guest'});  // or hostPublic/joinPublic
 * net.requestAction({kind:'interact', id:3}); net.setLocalPose(pose); net.destroy();
 */
(function(root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.NightwatchNetwork = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(root) {
  'use strict';
  const VERSION = 1, PEERJS_URL = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
  const PUBLIC_ROOM_ID = 'nightwatch-public-v1', ROOM_PREFIX = 'nightwatch-';
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', MAX_PLAYERS = 5;
  let loadingPeer;
  function loadPeer(url) {
    if (root.Peer) return Promise.resolve(root.Peer);
    if (loadingPeer) return loadingPeer;
    if (!root.document?.head) return Promise.reject(new Error('PeerJS requires a browser document'));
    loadingPeer = new Promise((resolve, reject) => {
      const script = root.document.createElement('script'); script.src = url; script.async = true;
      script.onload = () => root.Peer ? resolve(root.Peer) : reject(new Error('PeerJS failed to initialise'));
      script.onerror = () => reject(new Error('Could not load PeerJS from jsDelivr'));
      root.document.head.appendChild(script);
    }).catch(e => { loadingPeer = null; throw e; });
    return loadingPeer;
  }
  const nameSafe = x => String(x || 'Player').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0,20) || 'Player';
  const num = x => Number.isFinite(Number(x));
  const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
  const vec = p => ({x:num(p?.x)?clamp(Number(p.x),-1000,1000):0,y:num(p?.y)?clamp(Number(p.y),-100,100):0,z:num(p?.z)?clamp(Number(p.z),-1000,1000):0});

  class NightwatchNetwork {
    constructor(o={}) {
      this.o=o; this.getState=o.getState||(()=>({})); this.applyState=o.applyState||(()=>{});
      this.onAction=o.onAction||(()=>null); this.onEvent=o.onEvent||(()=>{}); this.onPose=o.onPose||(()=>{});
      this.onStatus=o.onStatus||(()=>{}); this.onRoster=o.onRoster||(()=>{});
      this.onPlayerJoined=o.onPlayerJoined||(()=>{}); this.onPlayerLeft=o.onPlayerLeft||(()=>{});
      this.peerJsUrl=o.peerJsUrl||PEERJS_URL; this.publicRoomId=o.publicRoomId||PUBLIC_ROOM_ID;
      this.roomPrefix=o.roomPrefix||ROOM_PREFIX; this.maxPlayers=clamp(Number(o.maxPlayers)||MAX_PLAYERS,2,MAX_PLAYERS);
      this.stateIntervalMs=Math.max(0,Number(o.stateIntervalMs??120));
      this.peer=null; this.role='offline'; this.roomKind=''; this.roomCode=''; this.localName='Player';
      this.connections=new Map(); this.players=new Map(); this.roster=[]; this.guestConn=null;
      this.localPose=null; this.lastPoseAt=0; this.lastActionAt=new Map(); this.timer=0; this.closed=true;
      this.joinResolve=null; this.joinReject=null; this.joinTimer=0;
    }
    isHost(){return this.role==='host';} isGuest(){return this.role==='guest';} isOnline(){return this.isHost()||this.isGuest();}
    status(s,bad=false){try{this.onStatus(s,bad);}catch(e){console.error(e);}}
    _code(){const bytes=new Uint8Array(4);root.crypto.getRandomValues(bytes);return Array.from(bytes,b=>ALPHABET[b%ALPHABET.length]).join('');}
    _id(code){return this.roomPrefix+code.toLowerCase();}
    _roster(){const list=this.isHost()? [{id:'host',name:this.localName,role:'host'},...this.players.values()] : this.roster;try{this.onRoster(list.slice());}catch(e){console.error(e);}}
    async hostPrivate({name='Player'}={}){return this._host('private',name);}
    async hostPublic({name='Player'}={}){return this._host('public',name);}
    async _host(kind,name){
      this.destroy();this.closed=false;this.role='host';this.roomKind=kind;this.localName=nameSafe(name);this.roomCode=kind==='public'?'PUBLIC':this._code();
      try{const Peer=await loadPeer(this.peerJsUrl);if(this.closed)throw Error('Hosting cancelled');this.peer=new Peer(kind==='public'?this.publicRoomId:this._id(this.roomCode),{debug:1});
        return await new Promise((resolve,reject)=>{let settled=false;const timer=setTimeout(()=>{if(!settled){settled=true;reject(Error('Timed out opening room'));this.destroy();}},20000);
          this.peer.on('open',id=>{if(settled||this.closed)return;settled=true;clearTimeout(timer);this.status(`Hosting ${kind} room`);this._heartbeat();resolve({code:this.roomCode,peerId:id,kind});});
          this.peer.on('connection',c=>this._accept(c));this.peer.on('error',e=>{this._peerError(e);if(!settled){settled=true;clearTimeout(timer);reject(e);}});
          this.peer.on('disconnected',()=>this.status('Signalling disconnected; room may be unreachable',true));this.peer.on('close',()=>{if(!this.closed)this._hostEnded('Host connection closed');});
        });
      }catch(e){if(!this.closed)this._fail(`Could not start host: ${e.message||e}`);throw e;}
    }
    async joinPublic({name='Player'}={}){return this._join(this.publicRoomId,'PUBLIC',name);}
    async joinPrivate(code,{name='Player'}={}){const c=String(code||'').toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g,'');if(c.length!==4)throw Error('Enter the four-character code (I, O, 0 and 1 are excluded)');return this._join(this._id(c),c,name);}
    async _join(id,code,name){
      this.destroy();this.closed=false;this.role='guest';this.roomKind=code==='PUBLIC'?'public':'private';this.roomCode=code;this.localName=nameSafe(name);this.status('Connecting to host…');
      try{const Peer=await loadPeer(this.peerJsUrl);if(this.closed)throw Error('Join cancelled');this.peer=new Peer(undefined,{debug:1});
        return await new Promise((resolve,reject)=>{this.joinResolve=resolve;this.joinReject=reject;this.joinTimer=setTimeout(()=>this._failJoin(Error('Timed out waiting for room welcome')),25000);
          this.peer.on('open',()=>{if(!this.closed)this._watch(this.peer.connect(id,{reliable:true,serialization:'json',metadata:{name:this.localName}}));});
          this.peer.on('error',e=>{this._peerError(e);this._failJoin(e);});this.peer.on('disconnected',()=>this.status('Signalling disconnected; data connection may continue',true));
          this.peer.on('close',()=>{if(!this.closed)this._hostEnded('Connection closed');});
        });
      }catch(e){if(!this.closed)this._fail(`Could not join: ${e.message||e}`);throw e;}
    }
    _accept(c){
      if(!this.isHost()||this.closed){c.close();return;}
      if(this.connections.size>=this.maxPlayers-1){c.on('open',()=>{try{c.send({v:VERSION,type:'reject',reason:`Room is full (${this.maxPlayers} players maximum).`});}catch(_){}setTimeout(()=>c.close(),100);});return;}
      c.on('open',()=>{if(this.closed||this.connections.has(c.peer))return;const p={id:c.peer,name:nameSafe(c.metadata?.name)};this.connections.set(c.peer,c);this.players.set(c.peer,p);this._wire(c);this._welcome(c);this.onPlayerJoined(p);this._roster();this._broadcast({type:'player-joined',player:p});this.status(`Hosting · ${this.connections.size+1}/${this.maxPlayers} players`);});
    }
    _watch(c){c.on('open',()=>this.status('Connected; waiting for host welcome…'));c.on('data',m=>this._guestMessage(m));c.on('close',()=>this._hostEnded('Host session ended or connection lost'));c.on('error',e=>this.status(`Connection error: ${e.message||e}`,true));this.guestConn=c;}
    _wire(c){c.on('data',m=>this._hostMessage(c,m));c.on('close',()=>this._remove(c.peer,'disconnected'));c.on('error',()=>this._remove(c.peer,'connection error'));}
    _snapshot(){try{const s=this.getState();return s&&typeof s==='object'?s:{};}catch(e){console.error('getState failed',e);return{};}}
    _welcome(c){const roster=[{id:'host',name:this.localName,role:'host'},...this.players.values()];const poses=Object.fromEntries([...this.players].filter(([,p])=>p.pose).map(([id,p])=>[id,p.pose]));if(this.localPose)poses.host=this.localPose;c.send({v:VERSION,type:'welcome',id:c.peer,hostId:this.peer?.id,roster,state:this._snapshot(),poses});}
    _hostMessage(c,m){if(!m||m.v!==VERSION||typeof m.type!=='string')return;const id=c.peer,p=this.players.get(id);if(!p)return;
      if(m.type==='pose'){const now=Date.now();if(now-(p.lastPoseAt||0)<35)return;p.lastPoseAt=now;const pose=this._cleanPose(m.pose);if(!pose)return;p.pose=pose;this._broadcast({type:'pose',id,pose},id);this.onPose(id,pose);}
      else if(m.type==='action'){const now=Date.now(),prev=this.lastActionAt.get(id)||0;if(now-prev<100)return;this.lastActionAt.set(id,now);Promise.resolve().then(()=>this.onAction(id,m.action)).then(r=>{if(r===false||r?.accepted===false){c.send({v:VERSION,type:'action-result',actionId:m.actionId,accepted:false,reason:r?.reason||'Action rejected'});return;}const q=r&&typeof r==='object'?r:{};this._broadcast({type:'event',event:q.event||{kind:'action',action:m.action},state:q.state||this._snapshot(),actionId:m.actionId});}).catch(e=>{console.error(e);c.send({v:VERSION,type:'action-result',actionId:m.actionId,accepted:false,reason:'Host rejected action'});});}
      else if(m.type==='leave')c.close();
    }
    _guestMessage(m){if(!m||m.v!==VERSION||typeof m.type!=='string')return;if(m.type==='reject'){this._failJoin(Error(m.reason||'Room rejected connection'));return;}
      if(m.type==='welcome'){this.myId=m.id;this.hostId=m.hostId;this.roster=Array.isArray(m.roster)?m.roster:[];this.applyState(m.state||{},{initial:true});for(const [id,p] of Object.entries(m.poses||{}))if(id!==this.myId)this.onPose(id,p);this._roster();this.onEvent({kind:'welcome',data:m});this.status(`Joined room · ${this.roster.length}/${this.maxPlayers} players`);clearTimeout(this.joinTimer);this.joinTimer=0;const done=this.joinResolve;this.joinResolve=this.joinReject=null;if(done)done({code:this.roomCode,hostId:this.hostId,myId:this.myId,roster:this.roster.slice()});}
      else if(m.type==='pose')this.onPose(m.id,m.pose);
      else if(m.type==='player-joined'){this.roster=this.roster.filter(p=>p.id!==m.player?.id).concat(m.player||[]);this._roster();this.onPlayerJoined(m.player);}
      else if(m.type==='player-left'){this.roster=this.roster.filter(p=>p.id!==m.id);this._roster();this.onPlayerLeft(m.id,m.reason);}
      else if(m.type==='state')this.applyState(m.state||{},{initial:false});
      else if(m.type==='event'){if(m.state)this.applyState(m.state,{initial:false,event:m.event});this.onEvent(m.event,{actionId:m.actionId});}
      else if(m.type==='action-result')this.status(m.accepted?'Action accepted':(m.reason||'Action rejected'),!m.accepted);
    }
    _cleanPose(p){if(!p||typeof p!=='object')return null;return{position:vec(p.position),yaw:num(p.yaw)?clamp(Number(p.yaw),-100,100):0,pitch:num(p.pitch)?clamp(Number(p.pitch),-1.6,1.6):0,head:p.head?vec(p.head):null,hands:Array.isArray(p.hands)?[p.hands[0]?vec(p.hands[0]):null,p.hands[1]?vec(p.hands[1]):null]:[null,null],at:Date.now()};}
    setLocalPose(p){const pose=this._cleanPose(p);if(!pose||!this.isOnline())return false;this.localPose=pose;const now=Date.now();if(now-this.lastPoseAt<80)return true;this.lastPoseAt=now;if(this.isGuest()){if(this.guestConn?.open)this.guestConn.send({v:VERSION,type:'pose',pose});}else this._broadcast({type:'pose',id:'host',pose});return true;}
    requestAction(action){if(!this.isOnline())return false;if(this.isHost()){Promise.resolve(this.onAction('host',action)).then(r=>{if(r!==false&&r?.accepted!==false){const q=r&&typeof r==='object'?r:{};this._broadcast({type:'event',event:q.event||{kind:'action',action},state:q.state||this._snapshot()});}}).catch(console.error);return true;}if(!this.guestConn?.open)return false;this.guestConn.send({v:VERSION,type:'action',action,actionId:`${Date.now()}-${Math.random().toString(36).slice(2,7)}`});return true;}
    hostBroadcast(event,state=this._snapshot()){if(!this.isHost())return false;this._broadcast({type:'event',event,state});return true;}
    publishState(state=this._snapshot()){if(!this.isHost())return false;this._broadcast({type:'state',state});return true;}
    _heartbeat(){clearInterval(this.timer);if(this.stateIntervalMs>0)this.timer=setInterval(()=>{if(this.isHost())this.publishState();},this.stateIntervalMs);}
    _broadcast(m,except){for(const[id,c]of this.connections)if(id!==except&&c.open)try{c.send({v:VERSION,...m});}catch(e){console.error('Peer send failed',e);}}
    _remove(id,reason){if(!this.players.has(id))return;this.connections.delete(id);this.players.delete(id);this._broadcast({type:'player-left',id,reason});this._roster();this.onPlayerLeft(id,reason);if(this.isHost())this.status(`Hosting · ${this.connections.size+1}/${this.maxPlayers} players`);}
    _peerError(e){const t=e?.type;if(t==='unavailable-id')this.status('Room already hosted; choose another code or join the public room',true);else if(t==='peer-unavailable')this.status('Room not found or host offline; check the code',true);else this.status(`Network error: ${e?.message||e}`,true);}
    _failJoin(e){if(this.joinReject){const reject=this.joinReject;this.joinResolve=this.joinReject=null;clearTimeout(this.joinTimer);this.joinTimer=0;reject(e);}this._fail(`Could not join: ${e.message||e}`);}
    _fail(s){this.status(`${s} · Offline`,true);this.destroy();}
    _hostEnded(s){this.status(`${s}; host migration is not supported`,true);this.destroy();}
    destroy(){if(this.closed&&!this.peer)return;this.closed=true;clearInterval(this.timer);this.timer=0;clearTimeout(this.joinTimer);this.joinTimer=0;if(this.isGuest()&&this.guestConn?.open)try{this.guestConn.send({v:VERSION,type:'leave'});}catch(_){}for(const c of this.connections.values())try{c.close();}catch(_){}this.connections.clear();this.players.clear();this.guestConn=null;this.roster=[];this.localPose=null;if(this.peer){try{this.peer.destroy();}catch(_){}this.peer=null;}this.role='offline';this.roomKind='';this.roomCode='';this._roster();}
  }
  NightwatchNetwork.VERSION=VERSION;NightwatchNetwork.PEERJS_URL=PEERJS_URL;NightwatchNetwork.PUBLIC_ROOM_ID=PUBLIC_ROOM_ID;NightwatchNetwork.MAX_PLAYERS=MAX_PLAYERS;
  return NightwatchNetwork;
});
