const { WebSocketServer } = require('ws');
const wss = new WebSocketServer({ port: process.env.PORT || 8080, maxPayload: 4096 });
wss.on('connection', socket => {
  socket.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m?.type === 'join') { socket.code = String(m.code); return; }
    if (!socket.code || m?.type === 'ping') return;
    for (const c of wss.clients)
      if (c !== socket && c.code === socket.code && c.readyState === 1) c.send(JSON.stringify(m));
  });
});
