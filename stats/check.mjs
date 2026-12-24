// 운영 기록 워커 점검: npx wrangler dev --port 8799 --var ADMIN_KEY:test-key 를 띄운 채  node check.mjs
import assert from 'node:assert/strict'
const at = 'http://localhost:8799', game = 'https://goormigrm.github.io'
const hit = async (body, Origin = game) => (await fetch(at + '/hit', { method: 'POST', body, headers: { Origin } })).status
const open = (key) => fetch(at, { headers: key ? { Authorization: 'Basic ' + Buffer.from('me:' + key).toString('base64') } : {} })
const row = async () => (await (await open('test-key')).text()).match(/<tbody><tr><th>[\d-]+<\/th>(.*?)<\/tr>/)?.[1].replace(/<\/?td>/g, ' ').trim().split(/\s{2,}/)

assert.equal((await open()).status, 401)
const wrong = await open('nope')
assert.equal(wrong.status, 401)
assert.ok(!(await wrong.text()).includes('<table'))
const [p0 = 0, , g0 = 0] = ((await row()) ?? []).map((x) => parseInt(x))
const a = crypto.randomUUID(), b = crypto.randomUUID()
assert.equal(await hit(`visit ${a}`), 204)
assert.equal(await hit(`visit ${a}`), 204) // 같은 사람은 한 번
assert.equal(await hit(`play ${a}`), 204)
assert.equal(await hit(`min ${a}`), 204)
assert.equal(await hit(`min ${a}`), 204) // 45초 안의 두 번째 1분은 안 센다
assert.equal(await hit(`play ${b}`), 204) // 접속 신호를 놓쳐도 사람은 센다
assert.equal(await hit(`visit ${a}`, 'https://example.com'), 403)
assert.equal(await hit(`visit '; DROP TABLE seen`), 400)
assert.equal(await hit('visit ' + 'x'.repeat(500)), 403)
const r = await row()
assert.deepEqual([parseInt(r[0]) - p0, parseInt(r[2]) - g0], [2, 2])
for (let i = 0; i < 20; i++) await open('nope')
assert.equal((await open('test-key')).status, 401) // 많이 틀린 주소는 그날 막힌다
console.log('모두 통과', r.join(' · '))
