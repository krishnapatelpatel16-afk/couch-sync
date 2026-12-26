const http = require('http');
const { WebSocketServer } = require('ws');

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Couch for two</title>
<style>body{background:#1b1228;color:#fff;font:16px sans-serif;text-align:center;margin:12px}
#player{aspect-ratio:16/9;width:100%}.yt{max-width:800px;margin:8px auto}#log{max-height:150px;overflow:auto}video{width:100%;max-width:480px;background:#000;border-radius:12px}#me{max-width:160px}
input,button{font:inherit;padding:9px;border-radius:10px;border:0;margin:4px}button{background:#ffc15e}</style>
<p id="status">Type your room code, then press Start call.</p>
<input id="code" placeholder="Room code"><button id="start">Start call</button><button id="float">Float video</button><br>
<div class="yt"><input id="url" placeholder="Paste a YouTube link"><button id="load">Play for both</button><div id="player"></div></div>
<div id="log"></div><input id="msg" placeholder="Chat, then press Enter" maxlength="500"><br>
<video id="them" autoplay playsinline></video><br><video id="me" autoplay muted playsinline></video>
<script>
const $ = id => document.getElementById(id), say = t => $('status').textContent = t;
let ws, pc, stream, queue = Promise.resolve();
const send = m => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
let player, ready = false, current = '', pending, quiet = 0;
$('code').value = decodeURIComponent(location.hash.slice(1));
window.onYouTubeIframeAPIReady = () => {
  player = new YT.Player('player', { width: '100%', height: '100%', playerVars: { playsinline: 1 }, events: {
    onReady: () => { ready = true; if (pending) show(pending); },
    onStateChange: e => { if (Date.now() > quiet && (e.data === 1 || e.data === 2)) send({ type: 'yt', play: e.data === 1, time: player.getCurrentTime() }); }
  } });
};
function show(m) {
  if (!ready) { pending = m; return; }
  quiet = Date.now() + 1500; current = m.id;
  player.cueVideoById(m.id, m.time || 0);
  if (m.play) player.playVideo();
}
function line(text) { const p = document.createElement('p'); p.textContent = text; $('log').append(p); $('log').scrollTop = 1e6; }
$('load').onclick = () => {
  const found = $('url').value.match(/(?:v=|youtu[.]be[/]|shorts[/]|live[/])([A-Za-z0-9_-]{11})/);
  if (!found) return say('That does not look like a YouTube link.');
  if (!ws || ws.readyState !== 1) return say('Press Start call first.');
  show({ id: found[1] }); send({ type: 'video', id: found[1] });
};
$('msg').onkeydown = e => {
  const text = $('msg').value.trim();
  if (e.key !== 'Enter' || !text || !ws || ws.readyState !== 1) return;
  send({ type: 'chat', text }); line('You: ' + text); $('msg').value = '';
};
function peer() {
  if (pc) pc.close();
  pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  stream.getTracks().forEach(t => pc.addTrack(t, stream));
  pc.ontrack = e => $('them').srcObject = e.streams[0];
  pc.onicecandidate = e => e.candidate && send({ type: 'ice', ice: e.candidate });
  pc.onconnectionstatechange = () => say(pc.connectionState === 'connected' ? 'You are together.' : pc.connectionState === 'failed' ? 'Could not connect. Try another Wi-Fi, then reload.' : 'Call: ' + pc.connectionState);
}
async function handle(m) {
  if (m.type === 'info') line(m.text);
  if (m.type === 'chat') line('Them: ' + m.text);
  if (m.type === 'video') show(m);
  if (m.type === 'yt' && ready) {
    quiet = Date.now() + 1500;
    if (Math.abs(player.getCurrentTime() - m.time) > 1) player.seekTo(m.time, true);
    m.play ? player.playVideo() : player.pauseVideo();
  }
  if (m.type === 'hello') { if (current && ready) send({ type: 'video', id: current, time: player.getCurrentTime(), play: player.getPlayerState() === 1 }); peer(); await pc.setLocalDescription(await pc.createOffer()); send({ type: 'sdp', sdp: pc.localDescription }); }
  if (m.type === 'sdp') {
    if (m.sdp.type === 'offer') { peer(); await pc.setRemoteDescription(m.sdp); await pc.setLocalDescription(await pc.createAnswer()); send({ type: 'sdp', sdp: pc.localDescription }); }
    else await pc.setRemoteDescription(m.sdp);
  }
  if (m.type === 'ice' && pc) await pc.addIceCandidate(m.ice);
}
$('start').onclick = async () => {
  const code = $('code').value.trim();
  if (!code) return say('Type your room code first.');
  try { stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }); }
  catch { return say('Please allow the camera and microphone, then try again.'); }
  $('me').srcObject = stream; $('start').disabled = true;
  say('Connecting… this can take a minute.');
  ws = new WebSocket(location.origin.replace(/^http/, 'ws'));
  ws.onopen = () => { send({ type: 'join', code: 'call:' + code }); send({ type: 'hello' }); say('Waiting for your person…'); setInterval(() => send({ type: 'ping' }), 20000); };
  ws.onmessage = e => queue = queue.then(() => handle(JSON.parse(e.data))).catch(() => say('Call problem. Both reload and try again.'));
  ws.onclose = () => say('Disconnected. Reload to call again.');
};
$('float').onclick = () => $('them').requestPictureInPicture().catch(() => say('Float works after you can see each other.'));
</script>
<script src="https://www.youtube.com/iframe_api"></script>`;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(page);
});
const wss = new WebSocketServer({ server, maxPayload: 65536 });
setInterval(() => {
  for (const c of wss.clients) {
    if (c.dead) { c.terminate(); continue; }
    c.dead = true; c.ping();
  }
}, 30000);
wss.on('connection', socket => {
  socket.on('pong', () => socket.dead = false);
  socket.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m?.type === 'join') {
      const code = String(m.code);
      if ([...wss.clients].filter(c => c !== socket && c.code === code && c.readyState === 1).length >= 2) {
        socket.send(JSON.stringify({ type: 'info', text: 'This room already has two people.' }));
        return socket.close();
      }
      socket.code = code; return;
    }
    if (!socket.code || m?.type === 'ping') return;
    for (const c of wss.clients)
      if (c !== socket && c.code === socket.code && c.readyState === 1) c.send(JSON.stringify(m));
  });
});
server.listen(process.env.PORT || 8080);
