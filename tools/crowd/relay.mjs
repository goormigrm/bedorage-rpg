// 이 PC 안의 작은 Nostr 중계기 (경로마다 다른 중계기로 친다): node tools/crowd/relay.mjs [포트]
import { createRequire } from 'node:module'
const WS = createRequire(import.meta.url)('ws')
const port = +(process.argv[2] ?? 7777), lag = +(process.env.LAG ?? 60)
const rooms = new Map() // 경로 → Set<ws>
let n = 0, out = 0
new (WS.Server ?? WS.WebSocketServer)({ port }).on('connection', (ws, req) => {
  const k = req.url; const set = rooms.get(k) ?? rooms.set(k, new Set()).get(k); set.add(ws); ws.subs = new Map()
  ws.on('error', () => {}); ws.on('close', () => set.delete(ws))
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw))
    if (m[0] === 'REQ') { ws.subs.set(m[1], m[2]); ws.send(JSON.stringify(['EOSE', m[1]])) }
    else if (m[0] === 'CLOSE') ws.subs.delete(m[1])
    else if (m[0] === 'EVENT') { n++; const e = m[1], x = e.tags.find((t) => t[0] === 'x')?.[1]
      ws.send(JSON.stringify(['OK', e.id, true, '']))
      setTimeout(() => { for (const c of set) for (const [id, f] of c.subs) if (f.kinds.includes(e.kind) && f['#x'].includes(x) && c.readyState === 1) { out++; c.send(JSON.stringify(['EVENT', id, e])) } }, lag) }
  })
})
setInterval(() => { console.log(new Date().toISOString().slice(11, 19), '받음/초', n / 10, '보냄/초', out / 10, '접속', [...rooms.values()].reduce((a, s) => a + s.size, 0)); n = out = 0 }, 10000)
