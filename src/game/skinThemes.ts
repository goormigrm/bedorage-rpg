// 밝은 분위기 맵 테마 (2026-10-06 — docs/밝은-분위기-개편-계획.md 4 · 5장). 맵 모양 · 길은 그대로, 색만 — 3D 모습은 render3d/hd/lookBright.ts.
// 1막 무궁화 운동장 · 2막 달고나 숲 · 3막 구슬 골목 · 물놀이장 · 4막 불꽃 축제 · 파스텔 계단. 마을은 파스텔 대기실.

import type { MapTheme } from '../core/maps'
import { registerBrightTheme } from './skin'

/** 바닥 · 벽 · 상자 (지도 · 부스러기 · 땅에서 튄 빛) */
const theme = (floor: number, wall: number, crate: number): MapTheme => ({ floor, wall, crate, ambientColor: 0xe6f2ff, dark: { hemi: 1.25, lantern: 0.5 } }) // 낮이라 등불은 거의 끈다

const T: Record<string, MapTheme> = {
  // ---- 1막 무궁화 운동장
  town1: theme(0xe9d3a8, 0x8fd6c4, 0xf5a3bd), // 1번 대기실
  fields: theme(0xe6c98f, 0xa8dcc9, 0xf7b0c6), // 무궁화 운동장 · 줄넘기 길
  cave: theme(0xf0d49a, 0xffb98a, 0x9fd3ff), // 모래 놀이터
  cathedral: theme(0xd9a86c, 0x9ec2f2, 0xffd56e), // 체육관
  crypt: theme(0xd5c6ee, 0xf3a9c3, 0x8fd0ff), // 공 창고
  butchery: theme(0xebc98e, 0xff9eb6, 0xfff0a0), // 술래의 마당
  // ---- 2막 달고나 숲
  town2: theme(0xf0d6e6, 0xc6a8f0, 0xfff0a8), // 2번 대기실
  forest: theme(0xb9e3a0, 0xffb3d6, 0xc9b2ff), // 솜사탕 숲 · 꽃길
  swamp: theme(0xcdb8f5, 0x9fe3c8, 0xffc2e0), // 젤리 늪
  hollow: theme(0xf2d2a2, 0xd9a37a, 0xff8fa8), // 공룡 굴 · 버섯 과자 동굴
  nest: theme(0xffe08c, 0xffc04a, 0xfff3c4), // 벌집 궁전
  // ---- 3막 구슬 골목 · 물놀이장
  town3: theme(0xd8eef7, 0x9fd2f0, 0xffd36e), // 3번 대기실
  sewer: theme(0xbfe6f7, 0xffcf6e, 0xff9fb6), // 미끄럼틀 수로 · 분수 광장
  cistern: theme(0x8fd4ee, 0xf6e2b8, 0xff8fa8), // 파도 풀
  ruins: theme(0xead2b0, 0xa9dba0, 0xff9f8f), // 구슬치기 골목
  rite: theme(0xcfeefa, 0xcab4ff, 0xffe58f), // 유리 징검다리
  archive: theme(0xf2dfc6, 0xa8c9f0, 0xffc2d4),
  wardroom: theme(0xffdbe6, 0xff8fb0, 0x9fe0cf), // 반장실
  // ---- 투기장 (벽이 키 높이로 보이게 — 낮은 덤불이면 모래주머니처럼 넘겨 쏠 수 있어 보인다: crypt · cave 의 벽 높이)
  studio: theme(0xd8e6f8, 0xffb3c8, 0xffd56e), // 키즈카페
  yard: theme(0xbfe3a0, 0xa8dcc9, 0xffb3c6), // 소풍 마당
  garage: theme(0xdcd7ef, 0xffd36e, 0x8fd0ff), // 장난감 주차장
  // ---- 4막 불꽃 축제 · 파스텔 계단
  town4: theme(0xfde0c8, 0xffa98a, 0xc8b2ff), // 마지막 대기실
  rift: theme(0xffd9bd, 0xff9f84, 0xffe58f), // 불꽃놀이 언덕
  ashen: theme(0xfff0b8, 0xffb2cf, 0x9fd3ff), // 폭죽 들판
  pit: theme(0xc4e6ff, 0xffd36e, 0xff8fa8), // 볼풀 구덩이
  maze: theme(0xe6e0fb, 0xbfe3ff, 0xffb6d2), // 거울 미로
  stair: theme(0xffd8e8, 0xaee4ff, 0xfff09f), // 파스텔 계단
  throne: theme(0xf3dcb4, 0xff9fc2, 0x9fe0cf), // 결승 마당
}

for (const [id, t] of Object.entries(T)) registerBrightTheme(id, t)
