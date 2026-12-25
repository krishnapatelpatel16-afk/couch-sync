const http = require('http');
const { WebSocketServer } = require('ws');

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Couch call</title>
<style>body{background:#1b1228;color:#fff;font:16px sans-serif;text-align:center;margin:12px}
video{width:100%;max-width:480px;background:#000;border-radius:12px}#me{max-width:160px}
input,button{font:inherit;padding:9px;border-radius:10px;border:0;margin:4px}button{background:#ffc15e}</style>
<p id="status">Type your room code, then press Start call.</p>
<input id="code" placeholder="Room code"><button id="start">Start call</button><button id="float">Float video</button><br>
<video id="them" autoplay playsinline></video><br><video id="me" autoplay muted playsinline></video>
<script>
const $ = id => document.getElementById(id), say = t => $('status').textContent = t;
let ws, pc, stream, queue = Promise.resolve();
const send = m => ws.send(JSON.stringify(m));
function peer() {
  if (pc) pc.close();
  pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  stream.getTracks().forEach(t => pc.addTrack(t, stream));
  pc.ontrack = e => $('them').srcObject = e.streams[0];
  pc.onicecandidate = e => e.candidate && send({ type: 'ice', ice: e.candidate });
  pc.onconnectionstatechange = () => say(pc.connectionState === 'connected' ? 'You are together.' : pc.connectionState === 'failed' ? 'Could not connect. Try another Wi-Fi, then reload.' : 'Call: ' + pc.connectionState);
}
async function handle(m) {
  if (m.type === 'hello') { peer(); await pc.setLocalDescription(await pc.createOffer()); send({ type: 'sdp', sdp: pc.localDescription }); }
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
</script>`;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(page);
});
const wss = new WebSocketServer({ server, maxPayload: 65536 });
wss.on('connection', socket => {
  socket.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m?.type === 'join') { socket.code = String(m.code); return; }
    if (!socket.code || m?.type === 'ping') return;
    for (const c of wss.clients)
      if (c !== socket && c.code === socket.code && c.readyState === 1) c.send(JSON.stringify(m));
  });
});
server.listen(process.env.PORT || 8080);
