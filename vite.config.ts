import { defineConfig, Plugin } from 'vite'
import { fileURLToPath } from 'node:url'
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'

const root = fileURLToPath(new URL('.', import.meta.url))

/**
 * 개발 서버 전용 스크린샷 저장 엔드포인트.
 * 페이지에서 캔버스를 합쳐 POST /__shot {name, data} 하면 **.frames/shots/<name>.png** 로 떨어진다(확인용 — git 밖).
 * {dir: 'img'} 를 붙이면 docs/img/<name> — **공지에 올릴 것만** (2026-09-23 사용자: "img 에는 공지글에 올라갈 것만").
 * {dir: 'frames'} 를 붙이면 .frames/<name>.png 로 떨어진다 — GIF 재료(tools/gif.py 가 모아 붙인다, git 에는 안 올린다).
 * POST /__save?name=<이름>&ext=webm 에 날것(바이너리)을 보내면 docs/img/<이름>.<ext> — 소개 영상(tools/trailer.js).
 * &dir=patch-<날짜> · release-<날짜> 를 붙이면 docs/img/<그 폴더>/ 에 (패치 영상 — 그날 스크린샷과 같은 폴더 · 2026-10-22) · &append=1 이면 이어 붙인다(큰 영상을 조각으로)
 * 빌드 결과물에는 포함되지 않는다(apply: 'serve').
 */
function shotEndpoint(): Plugin {
  return {
    name: 'bd-shot',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__shot', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405
          res.end('POST only')
          return
        }
        const chunks: Buffer[] = []
        req.on('data', (c) => chunks.push(c as Buffer))
        req.on('end', () => {
          try {
            const { name, data, dir: which } = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
              name: string
              data: string
              dir?: 'frames' | 'img'
            }
            // 프레임은 한 단계 하위 폴더(장면 이름)까지 허용한다: frames/scope/000
            const safe = name.replace(which === 'frames' ? /[^a-z0-9_\/-]/gi : /[^a-z0-9_-]/gi, '').replace(/\.\./g, '')
            const dir = root + (which === 'frames' ? '.frames' : which === 'img' ? 'docs/img' : '.frames/shots')
            mkdirSync(dir + '/' + safe.split('/').slice(0, -1).join('/'), { recursive: true })
            const buf = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64')
            const ext = data.startsWith('data:image/jpeg') ? 'jpg' : 'png'
            writeFileSync(`${dir}/${safe}.${ext}`, buf)
            res.end(`${safe}.${ext} ${buf.length}`)
          } catch (e) {
            res.statusCode = 500
            res.end(String(e))
          }
        })
      })
      server.middlewares.use('/__save', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405
          res.end('POST only')
          return
        }
        const q = new URL(req.url ?? '', 'http://x').searchParams
        const name = (q.get('name') ?? 'video').replace(/[^a-z0-9_-]/gi, '')
        const ext = (q.get('ext') ?? 'webm').replace(/[^a-z0-9]/gi, '')
        const sub = /^(patch|release)-[0-9-]+$/.test(q.get('dir') ?? '') ? `${q.get('dir')}/` : ''
        const chunks: Buffer[] = []
        req.on('data', (c) => chunks.push(c as Buffer))
        req.on('end', () => {
          try {
            mkdirSync(root + 'docs/img/' + sub, { recursive: true })
            const buf = Buffer.concat(chunks)
            const file = `${root}docs/img/${sub}${name}.${ext}`
            if (q.get('append') === '1') appendFileSync(file, buf)
            else writeFileSync(file, buf)
            res.end(`${name}.${ext} ${buf.length}`)
          } catch (e) {
            res.statusCode = 500
            res.end(String(e))
          }
        })
      })
    },
  }
}

/** 판 번호 (오류 보고에 적는다 — ui/errorReport.ts · 로비 구석 · 새 판 알림 ui/update.ts) */
const version = (JSON.parse(readFileSync(root + 'package.json', 'utf8')) as { version: string }).version

/** 배포본에 version.json 을 같이 낸다 — 열어 둔 탭이 "새 판이 나왔다" 를 알아챈다 (ui/update.ts · 2026-10-09) */
function versionFile(): Plugin {
  return {
    name: 'bd-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) })
    },
  }
}

export default defineConfig({
  base: '/bedorage-rpg/',
  plugins: [shotEndpoint(), versionFile()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  // 준비 일꾼(hd/prep.worker.ts)이 모형 줄이개를 필요할 때 받는다 — 나눠 받기는 es 만 된다
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: { main: root + 'index.html' },
      // three(3D 엔진)는 따로 묶는다 (2026-10-08 퀄리티 7단계): 게임 코드만 바뀐 업데이트에서는 브라우저가 이 큰 묶음을
      // 다시 받지 않는다(캐시). 모델 로더(examples)는 처음 괴물을 만날 때 받는 그대로 둔다
      output: {
        manualChunks(id) {
          if (/node_modules[\/]three[\/]build[\/]/.test(id)) return 'three'
          // three.quarks(이펙트 — 그래픽 개편 E)도 따로: 판마다 바뀌는 main 에 넣으면 업데이트마다 150 KB 를 다시 받는다
          if (/node_modules[\/](three\.quarks|quarks\.core)[\/]/.test(id)) return 'quarks'
        },
      },
    },
  },
  // 실사 괴물 로더는 처음 괴물을 만날 때 동적으로 불러온다 — 개발 서버가 그때 의존성을 다시 묶으며 페이지를 통째로
  // 새로 고쳐 판이 날아갔다(2026-09-19) → 미리 묶어 둔다 (배포본과는 상관없다)
  optimizeDeps: { include: ['three/examples/jsm/loaders/GLTFLoader.js'] },
  server: {
    port: 5173,
    // GIF 프레임(.frames/)이 수십 장씩 떨어질 때 감시기가 페이지를 새로고침해 녹화 중인 판이 날아갔다 → 감시에서 뺀다
    watch: { ignored: ['**/.frames/**', '**/docs/img/**'] },
    // 원격 개발 PC 에서는 docs/img 가 D: 보관 폴더로 가는 링크다(2026-12-04 — 끝난 큰 파일은 C: 에 두지 않는다).
    // 개발 서버는 작업 폴더 밖 파일을 막으므로 링크 너머(영상 장면 확인 tools/sheet.js · 패치 영상의 스크린샷)를 열어 준다
    fs: { allow: [root, existsSync(root + 'docs/img') ? realpathSync(root + 'docs/img') : root + 'docs/img'] },
  },
})
