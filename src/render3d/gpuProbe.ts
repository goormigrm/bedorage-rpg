// 이 PC 의 그래픽이 얼마나 빠른가 (2026-12-23 저사양 노트북): 판을 만들기 전에 작은 화면 밖 그림에 판과 비슷한 셈(그림 읽기 · 빛 여럿)을 시키고 걸린 시간을 잰다.
// 그래픽 카드 이름은 믿지 않는다 — 브라우저가 가리기도 하고, 같은 이름도 전원 · 발열에 따라 몇 배 다르다.

const SIZE = 1024
const FRAG = `#version 300 es
precision highp float; uniform sampler2D t; in vec2 v; out vec4 o; uniform int n; uniform float s;
void main() {
  vec3 N = normalize( texture( t, v * 9.0 + s ).xyz - 0.5 ), V = normalize( vec3( v, 1.0 ) ), c = vec3( 0.0 );
  for ( int i = 0; i < n; i ++ ) {
    float k = float( i ) + s; vec3 L = vec3( sin( k ), cos( k * 1.7 ), 1.2 ) - vec3( v, 0.0 ); float d = dot( L, L ); L *= inversesqrt( d );
    vec3 H = normalize( L + V ); float a = max( dot( N, H ), 0.0 ), q = a * a * ( 0.2 - 1.0 ) + 1.0;
    c += max( dot( N, L ), 0.0 ) / ( d + 0.1 ) * ( vec3( 0.3 ) + 0.2 / ( q * q ) );
  }
  o = vec4( c, 1.0 );
}`

let last: number | null = null
/** 브라우저가 그래픽 카드를 안 쓰고 CPU 로 그린다 (하드웨어 가속이 꺼짐 · 드라이버 차단) — gpuProbe 가 같이 본다 */
export let softwareGl = false
/** 100만 화소 × 빛 32개를 셈하는 데 걸리는 ms (여러 번 가운데 가장 빠른 것). 못 재면 0. 한 번 재면 새로고침할 때까지 그 값 */
export function gpuProbe(): number {
  return (last ??= measure())
}

function measure(): number {
  const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance', antialias: false, depth: false })
  if (!gl) return 0
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    softwareGl = /swiftshader|llvmpipe|basic render/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))
    const p = gl.createProgram()
    for (const [type, src] of [
      [gl.VERTEX_SHADER, '#version 300 es\nout vec2 v; void main() { v = vec2( gl_VertexID & 1, gl_VertexID >> 1 ) * 4.0 - 1.0; gl_Position = vec4( v, 0.0, 1.0 ); }'],
      [gl.FRAGMENT_SHADER, FRAG],
    ] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      gl.attachShader(p, s)
    }
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return 0
    gl.useProgram(p)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.from({ length: 64 * 64 * 4 }, (_, i) => (i * 7919) & 255))
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    const rb = gl.createRenderbuffer()
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, SIZE, SIZE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer())
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb)
    gl.uniform1i(gl.getUniformLocation(p, 'n'), 32)
    const s = gl.getUniformLocation(p, 's')
    const px = new Uint8Array(4)
    // 쉬던 GPU 는 처음 몇 십 ms 가 느리다(클럭이 오르는 중) — 0.15초 동안 되풀이해 가장 빠른 값. 한 번에 8ms 넘게 걸리도록 그림 크기 · 장수를 키워 간다(오가는 시간이 묻히게)
    let best = Infinity
    let div = 8
    let n = 1
    for (const end = performance.now() + 150; performance.now() < end; ) {
      gl.viewport(0, 0, SIZE / div, SIZE / div)
      const t = performance.now()
      for (let i = 0; i < n; i++) {
        gl.uniform1f(s, i * 0.1)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) // 정말 끝날 때까지 기다린다
      const ms = performance.now() - t
      best = Math.min(best, (ms * div * div) / n)
      if (ms > 8) continue
      if (div > 1) div /= 2
      else if (n < 256) n *= 2
    }
    return best
  } catch {
    return 0
  } finally {
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
