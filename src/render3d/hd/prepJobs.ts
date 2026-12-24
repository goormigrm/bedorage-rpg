// 모형 · 땅을 받을 때 드는 셈 둘 — 본 화면과 일꾼(prep.worker.ts)이 같이 쓴다. three 를 들이지 않는다(일꾼이 가볍게).

/** 가벼운 판 둘의 색인: [절반쯤 줄인 것(tris 면) , 그 1/3] (hd/lod.ts addLod) */
export async function lodIndex(hi: Uint32Array, pos: Float32Array, uv: Float32Array, tris: number, error: number): Promise<[Uint32Array, Uint32Array]> {
  const { MeshoptSimplifier: S } = await import('meshoptimizer/simplifier')
  await S.ready
  const [lo] = S.simplify(hi, pos, 3, tris * 3, error, ['Prune'])
  // 그림 조각의 경계를 넘어 합친다(Permissive) — 안 그러면 조각이 많은 모형은 3,500면에서 더 줄지 않는다. 그림이 덜 밀리게 uv 를 같이 본다
  const [min] = S.simplifyWithAttributes(lo, pos, 3, uv, 2, [1, 1], null, tris, 0.25, ['Prune', 'Permissive'])
  return [lo, min]
}

/** 세로로 이어 붙인 땅 그림을 점(RGBA)으로 */
export async function stripPixels(url: string, w: number, h: number): Promise<Uint8Array> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${r.status} ${url}`)
  const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' })
  const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
  g.drawImage(bmp, 0, 0)
  bmp.close()
  return new Uint8Array(g.getImageData(0, 0, w, h).data.buffer)
}
