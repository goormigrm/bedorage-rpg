# 출처 (CREDITS)

배도라지 알PG 는 비공식 · **비상업** 팬 게임입니다. 상업 전환은 하지 않습니다.

2026-12-23(v2.0.0)부터 화면과 소리를 새로 만들었습니다. 그림 · 입체 모형 · 음악 · 효과음은 아래 "만드는 데 쓴 것"의 공개 모델을 만든 이의 PC 에서 돌려 만들었고, 괴물은 아래 작가들이 공개한 모델의 **뼈대와 동작**에 새 몸을 입혔습니다. 고마운 분들입니다.

## 만드는 데 쓴 것 (v2.0.0)

| 쓰임 | 이름 | 라이선스 |
|---|---|---|
| 그림 (캐릭터 · 괴물 · 소품 원화 · 지역 그림 · 이야기 그림 · 아이콘 · 이펙트) | [FLUX.2 klein 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) (Black Forest Labs) | Apache-2.0 |
| 그림 → 입체 모형 | [TRELLIS.2](https://github.com/microsoft/TRELLIS.2) (Microsoft) | MIT |
| 배경 지우기 | [BiRefNet](https://github.com/ZhengPeng7/BiRefNet) | MIT |
| 음악 21곡 | [ACE-Step 1.5](https://github.com/ace-step/ACE-Step-1.5) | MIT |
| 효과음 · 바람 소리 | [Stable Audio 3](https://stability.ai) (Stability AI) — **Powered by Stability AI** | Stability AI Community License |
| 소리 고르기 | [CLAP](https://huggingface.co/laion/larger_clap_general) (LAION) | Apache-2.0 |
| 돌리는 도구 | [ComfyUI](https://github.com/comfyanonymous/ComfyUI) (GPL-3.0 — 도구만 쓰고 게임에 넣지 않음) · [Blender](https://www.blender.org) (제목 글자) | |
| 멀리 있는 모형 줄이기 (게임에 들어 있음) | [meshoptimizer](https://github.com/zeux/meshoptimizer) (Arseny Kapoulkine) | MIT |
| 땅 · 벽 · 하늘 재질 | [Poly Haven](https://polyhaven.com) | CC0 1.0 |
| 제목 글자 글꼴 | 나눔명조 · 나눔스퀘어라운드 (네이버) | SIL OFL 1.1 |

This Stability AI Model is licensed under the Stability AI Community License, Copyright © Stability AI Ltd. All Rights Reserved.

## 괴물 뼈대 · 동작 (CC BY 4.0 — 출처 표기)

게임에 넣을 때 고친 것: 원본의 뼈대와 동작만 쓰고, 겉모습(면 · 재질)은 새로 만든 몸으로 바꿨습니다(`tools/art/monster.py` · `rig.mjs`). 동작 키프레임은 줄였습니다.

| 게임 속 괴물 | 원본 | 만든 이 | 라이선스 |
|---|---|---|---|
| 구울 · 부푼 시체 | ["Zombie (Rigged & Animated)"](https://sketchfab.com/3d-models/zombie-rigged-animated-131688807ad444609ed9b2ed572dc4aa) | [Aiden Studios](https://sketchfab.com/aidenstudios) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| 해골 궁수 | ["Skeleton animated"](https://sketchfab.com/3d-models/skeleton-animated-9210377c7a514cf6b48a31b9d3991ff3) | [danielmclogan](https://sketchfab.com/danielmclogan) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| 굶주린 늑대 | ["Grey Wolf (Rigged and Animated)"](https://sketchfab.com/3d-models/grey-wolf-rigged-and-animated-56de4df672654ed599777d2980bf0f53) | [rhcreations](https://sketchfab.com/rhcreations) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| 독거미 | ["Wolf Spider (Rigged) - (Rabidosa rabida)"](https://sketchfab.com/3d-models/wolf-spider-rigged-rabidosa-rabida-6392e4cfb64d407182fdad2cea9e0abe) | [Dreaming In Alternation 27](https://sketchfab.com/DreamingInAlternation27) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| 거미 여왕 | ["Amethystine Blight Queen"](https://sketchfab.com/3d-models/amethystine-blight-queen-1a9caad333b049c3a94c7648001d2b57) | [HighPolyDensity](https://sketchfab.com/HighPolyDensity) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| 도살자 (1막 보스) | ["Pig Demon"](https://sketchfab.com/3d-models/pig-demon-bba636efaee04b3ea988b2ae4487cfc1) | [Lexington Dath](https://sketchfab.com/Lexinator117) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| 관리인 (3막 보스) | ["Overlord"](https://sketchfab.com/3d-models/overlord-4e61da8bb7f3440db3df42ee26c4b797) | [DJMaesen](https://sketchfab.com/bumstrum) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| 심연의 군주 (4막 보스) | ["balrog demon rig"](https://sketchfab.com/3d-models/balrog-demon-rig-4a7f90a1f2b64d4cb404dbfce6bfcc78) | [KrazyKaijus](https://sketchfab.com/pincers60) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| 보물 고블린 (2026-09-24) | ["Minion"](https://sketchfab.com/3d-models/minion-8b24f1d553f643ee8f5f48197cb2f375) | [DJMaesen](https://sketchfab.com/bumstrum) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| 방패병 (2026-09-24) | ["Cursed Undead Soldier Rig"](https://sketchfab.com/3d-models/cursed-undead-soldier-rig-b2e39de76b834d978adee5716aec814d) | [DM-913](https://sketchfab.com/SuperKapoo913) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| 버섯 주술사 (2026-09-24) | ["Witch"](https://sketchfab.com/3d-models/witch-fd9a39890fc64ae8bb3cad97e4a2d4f3) | [LxNazarov](https://sketchfab.com/LxNazarov) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| 산성 토사꾼 (2026-09-24) | ["Crawling mutated human"](https://sketchfab.com/3d-models/crawling-mutated-human-a87532a3e89947159cc1303008c06eaf) | [Elisey](https://sketchfab.com/dwelfster) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| 그림자 (2026-09-24) | ["Terrifying Hooded Horror Woman"](https://sketchfab.com/3d-models/terrifying-hooded-horror-woman-f59d17be392f4494a5b85d927df48ffd) | [PurplePoint](https://sketchfab.com/tyajik) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| 강령술사 (2026-09-24) | ["PBR Shadowkin Mage (Rigged)"](https://sketchfab.com/3d-models/pbr-shadowkin-mage-rigged-7aab96637055455297d158584b1602cd) | [Ferocious Industries](https://sketchfab.com/ferociousindustries.matthias) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |

원문 표기 (Sketchfab 이 권하는 형식):

- This work is based on "Zombie (Rigged & Animated)" (https://sketchfab.com/3d-models/zombie-rigged-animated-131688807ad444609ed9b2ed572dc4aa) by Aiden Studios (https://sketchfab.com/aidenstudios) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "Skeleton animated" (https://sketchfab.com/3d-models/skeleton-animated-9210377c7a514cf6b48a31b9d3991ff3) by danielmclogan (https://sketchfab.com/danielmclogan) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "Grey Wolf (Rigged and Animated)" (https://sketchfab.com/3d-models/grey-wolf-rigged-and-animated-56de4df672654ed599777d2980bf0f53) by rhcreations (https://sketchfab.com/rhcreations) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "Wolf Spider (Rigged) - (Rabidosa rabida)" (https://sketchfab.com/3d-models/wolf-spider-rigged-rabidosa-rabida-6392e4cfb64d407182fdad2cea9e0abe) by Dreaming In Alternation 27 (https://sketchfab.com/DreamingInAlternation27) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "Amethystine Blight Queen" (https://sketchfab.com/3d-models/amethystine-blight-queen-1a9caad333b049c3a94c7648001d2b57) by HighPolyDensity (https://sketchfab.com/HighPolyDensity) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "Pig Demon" (https://sketchfab.com/3d-models/pig-demon-bba636efaee04b3ea988b2ae4487cfc1) by Lexington Dath (https://sketchfab.com/Lexinator117) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "Overlord" (https://sketchfab.com/3d-models/overlord-4e61da8bb7f3440db3df42ee26c4b797) by DJMaesen (https://sketchfab.com/bumstrum) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "balrog demon rig" (https://sketchfab.com/3d-models/balrog-demon-rig-4a7f90a1f2b64d4cb404dbfce6bfcc78) by KrazyKaijus (https://sketchfab.com/pincers60) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "Minion" (https://sketchfab.com/3d-models/minion-8b24f1d553f643ee8f5f48197cb2f375) by DJMaesen (https://sketchfab.com/bumstrum) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "Cursed Undead Soldier Rig" (https://sketchfab.com/3d-models/cursed-undead-soldier-rig-b2e39de76b834d978adee5716aec814d) by DM-913 (https://sketchfab.com/SuperKapoo913) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "Witch" (https://sketchfab.com/3d-models/witch-fd9a39890fc64ae8bb3cad97e4a2d4f3) by LxNazarov (https://sketchfab.com/LxNazarov) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "Crawling mutated human" (https://sketchfab.com/3d-models/crawling-mutated-human-a87532a3e89947159cc1303008c06eaf) by Elisey (https://sketchfab.com/dwelfster) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "Terrifying Hooded Horror Woman" (https://sketchfab.com/3d-models/terrifying-hooded-horror-woman-f59d17be392f4494a5b85d927df48ffd) by PurplePoint (https://sketchfab.com/tyajik) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "PBR Shadowkin Mage (Rigged)" (https://sketchfab.com/3d-models/pbr-shadowkin-mage-rigged-7aab96637055455297d158584b1602cd) by Ferocious Industries (https://sketchfab.com/ferociousindustries.matthias) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)

## 밝은 분위기 괴물 뼈대 · 동작 (CC0 — 2026-10-06)

- Quaternius **"Ultimate Monsters"** — CC0 1.0. https://quaternius.com/packs/ultimatemonsters.html
  - "☀ 철면수심전용" 분위기의 괴물 16종(말랑 슬라임 · 가시 선인장 · 술래 버섯왕 · 여왕벌 · 파티 드래곤 …). 뼈대 원본은 `art-src/rig/`(저장소 밖).

## 효과음 일부 (CC0 — 2026-10-08)

- Kenney **"Impact Sounds"** · **"RPG Audio"** · **"Interface Sounds"** — CC0 1.0 (www.kenney.nl). 표기 의무는 없지만 적어 둔다.
  - 근접 타격(퍽 · 베기 · 쇠판) · 내 총알이 박히는 소리 · 발소리(돌바닥 · 풀) · 금화 · 가죽 주머니 · 장착 · 떨어뜨리기 · 상자 삐걱 · 항아리 · 책 펴고 덮기(창) · 단추 · 막기 · 보스 경직 종 · 부서지는 나무.
  - `public/sfx/` 45개 435 KB (묶음 이름_번호.ogg). 2026-12-23 부터 총 · 폭발 · 괴물 소리와 음악은 위 "만드는 데 쓴 것"으로 새로 만들었다. 원본 묶음은 저장소 밖.

## 보스 대사 목소리 (2026-12-30)

- `public/voice/boss_*.ogg` 16개 — 한국어 음성 합성 **Qwen3-TTS 1.7B VoiceDesign**(Apache-2.0 · https://github.com/QwenLM/Qwen3-TTS)과 **VoxCPM2**(Apache-2.0 · https://huggingface.co/openbmb/VoxCPM2)로 만들었다. 목소리는 글로 적은 설명("동굴 같은 저음의 도살자" …)에서 새로 지어낸 것 — 실제 사람의 목소리를 넣거나 따라 하지 않았다.
- 겹소리 · 메아리 · 잔향은 `tools/art/voice.py` 가 파일에 구워 넣는다.

## 동작 (CC0 — 표기 의무는 없지만 적어 둔다)

- Quaternius "Universal Animation Library" (Standard) — CC0 1.0. https://quaternius.itch.io/universal-animation-library
  - 좀비 · 해골 모델에 없던 동작을 옮겨 붙였다(2026-09-19).
  - 좀비: 죽음 · 맞음 · 공격 셋(검 휘두르기 · 마법 쏘기 · 겨누기). 해골: 대기 · 걷기 · 맞음 · 죽음 · 공격 넷(검 휘두르기 · 마법 쏘기 · 겨누기 · 주먹).
  - 도살자 · 관리인(2026-09-23): 대기 · 걷기 · 맞음 · 검 휘두르기 · 죽음(도살자는 주먹도). 심연의 군주는 네발이라 옮기지 않고 원본의 동작 하나를 걷기 · 공격으로 나눠 쓴다.
  - 2차 졸개(2026-09-24): 고블린(대기 · 뛰기 · 맞음 · 죽음) · 방패병(대기 · 걷기 · 맞음 · 죽음 — 칼 휘두르기는 원본 Slash) · 강령술사(대기 · 걷기 · 주문 · 맞음 · 죽음) · 그림자(대기 · 할퀴기 · 맞음 · 죽음 — 달리기는 원본). 마녀(주술사)는 원본 동작 그대로 · 산성 토사꾼은 원본의 기어가기(Mixamo 동작 — 모델에 들어 있던 것을 게임 안에서만 쓴다).
  - 원본은 `art-src/`(저장소 밖)에 있다.

## 코드 라이브러리 (MIT)

- [three.js](https://github.com/mrdoob/three.js) — 3D 그리기 (MIT · © three.js authors)
- [three.quarks](https://github.com/Alchemist0823/three.quarks) · quarks.core 0.17.1 — 입자 이펙트 (MIT · © Alchemist0823) · 2026-10-17 그래픽 개편 E

## 넣는 법 (개발자)

1. 화면에 넣을 것은 `tools/art/` 의 순서대로 만든다(HANDOVER.md 맨 위 절): 글(json) → 그림 → 입체 → 묶기.
2. 남의 자료를 새로 쓰면 이 파일에 적는다. 게임은 비상업이지만 유료 · ND 자료는 쓰지 않는다.
