# Arayüz envanteri

> Bu belge `scripts/ui-inventory.mjs` ile üretilir; elle düzenleme. Yeniden üretmek için: `npm run ui:inventory` (= `node scripts/ui-inventory.mjs`).
> Salt okurdur: kodu, CSS'i ya da tasarımı değiştirmez. Sayımlar yorumları dışarıda bırakır.

## 1. CSS dosyaları: özet sayılar

| Dosya | Satır | Kural | `#hex` (toplam / benzersiz) | `rgb()/rgba()` | `hsl()/oklch()` | `!important` | `@media` |
|---|---:|---:|---:|---:|---:|---:|---:|
| `src/index.css` | 123 | 23 | 28 / 27 | 0 | 0 | 0 | 1 |
| `src/product.css` | 3424 | 1118 | 71 / 60 | 16 | 0 | 14 | 39 |
| `src/board.css` | 272 | 70 | 7 / 7 | 0 | 0 | 0 | 1 |
| `src/fonts.css` | 84 | 0 | 0 / 0 | 0 | 0 | 0 | 0 |

## 2. Birden çok kez tanımlanan seçiciler

Aynı seçici metni (boşluklar normalize, `@media` bağlamı ayrı sayılır) birden çok kuralda geçiyorsa listelenir. Biçim: `dosya:satır`.

Tekrarlanan seçici sayısı: **102** (fazladan tanım: **136**). Dosya içi / dosyalar arası ayrımı için her satır konumları gösterir.

| Tanım | Seçici | Medya bağlamı | Konumlar |
|---:|---|---|---|
| 7 | `:root` | — | product.css:2, product.css:2127, product.css:2146, product.css:2303, product.css:2331, product.css:2506, product.css:2606 |
| 5 | `.course-card` | — | product.css:342, product.css:2211, product.css:2316, product.css:2356, product.css:2616 |
| 5 | `.viewer-top` | — | product.css:2783, product.css:2797, product.css:2811, product.css:2816, product.css:2960 |
| 4 | `.learning-assistant > header` | — | product.css:946, product.css:2900, product.css:2925, product.css:2954 |
| 4 | `.followup-actions button` | — | product.css:1158, product.css:2430, product.css:2480, product.css:2991 |
| 4 | `.material-choice > .material-item` | — | product.css:1413, product.css:2197, product.css:2306, product.css:2437 |
| 4 | `.board-scroll` | — | product.css:2259, board.css:14, board.css:33, board.css:266 |
| 3 | `.metric-strip` | — | product.css:128, product.css:2171, product.css:2521 |
| 3 | `.continue-panel h3` | — | product.css:189, product.css:2194, product.css:2205 |
| 3 | `.continue-panel` | — | product.css:200, product.css:2185, product.css:2204 |
| 3 | `.workspace-heading :is(h1, h2)` | — | product.css:622, product.css:2168, product.css:2730 |
| 3 | `.material-viewer` | — | product.css:768, product.css:2766, product.css:2956 |
| 3 | `.learning-assistant` | — | product.css:937, product.css:2262, product.css:2953 |
| 3 | `.user-message` | — | product.css:1027, product.css:2271, product.css:2320 |
| 3 | `.answer-source` | — | product.css:1110, product.css:2473, product.css:3001 |
| 3 | `.followup-actions` | — | product.css:1152, product.css:2429, product.css:2434 |
| 3 | `.workspace-grid` | `@media (min-width: 1700px)` | product.css:1217, product.css:2251, product.css:2666 |
| 3 | `.document-view > .document-toolbar` | — | product.css:2777, product.css:3133, product.css:3383 |
| 3 | `.viewer-top > header` | — | product.css:2784, product.css:2798, product.css:2812 |
| 3 | `.active-question` | — | product.css:2901, product.css:2944, product.css:2984 |
| 3 | `.active-question > span` | — | product.css:2907, product.css:2945, product.css:2986 |
| 3 | `.board-aside` | — | board.css:24, board.css:35, board.css:88 |
| 2 | `:root[data-theme='dark']` | — | product.css:36, product.css:2611 |
| 2 | `.product-eyebrow` | — | product.css:84, product.css:2338 |
| 2 | `.product-error` | — | product.css:120, product.css:2103 |
| 2 | `.product-metric` | — | product.css:136, product.css:2182 |
| 2 | `.product-metric > strong` | — | product.css:147, product.css:2283 |
| 2 | `.section-heading h2` | — | product.css:173, product.css:2344 |
| 2 | `.course-glyph` | — | product.css:241, product.css:2350 |
| 2 | `.product-empty h2` | — | product.css:279, product.css:2229 |
| 2 | `.course-card:hover` | — | product.css:348, product.css:2222 |
| 2 | `.course-card-main` | — | product.css:351, product.css:2224 |
| 2 | `.course-card-actions` | — | product.css:365, product.css:2225 |
| 2 | `.source-badge` | — | product.css:598, product.css:2353 |
| 2 | `.workspace-heading` | — | product.css:614, product.css:2727 |
| 2 | `.workspace-heading p` | — | product.css:628, product.css:2732 |
| 2 | `.workspace-grid` | — | product.css:645, product.css:2249 |
| 2 | `.workspace-grid.assistant-closed` | — | product.css:652, product.css:2250 |
| 2 | `.material-rail .section-heading` | — | product.css:663, product.css:2735 |
| 2 | `.material-rail .section-heading > span` | — | product.css:666, product.css:2742 |
| 2 | `.material-viewer > header` | — | product.css:776, product.css:2767 |
| 2 | `.document-toolbar` | — | product.css:806, product.css:2789 |
| 2 | `.document-toolbar > div` | — | product.css:819, product.css:3384 |
| 2 | `.document-toolbar button` | — | product.css:824, product.css:3386 |
| 2 | `.document-toolbar label` | — | product.css:831, product.css:3385 |
| 2 | `.learning-assistant h2` | — | product.css:953, product.css:2269 |
| 2 | `.chat-history-label` | — | product.css:962, product.css:2270 |
| 2 | `.user-message > span` | — | product.css:1034, product.css:2278 |
| 2 | `.user-message > p` | — | product.css:1038, product.css:2279 |
| 2 | `.message-tools` | — | product.css:1068, product.css:2860 |
| 2 | `.message-tools > div > span` | — | product.css:1085, product.css:2862 |
| 2 | `.answer-text` | — | product.css:1091, product.css:2458 |
| 2 | `.answer-status` | — | product.css:1097, product.css:2471 |
| 2 | `.answer-source:hover` | — | product.css:1122, product.css:3002 |
| 2 | `.answer-source > .source-badge` | — | product.css:1125, product.css:2478 |
| 2 | `.followup-actions button:hover` | — | product.css:1164, product.css:2488 |
| 2 | `.chat-composer` | — | product.css:1173, product.css:2490 |
| 2 | `.chat-composer textarea` | — | product.css:1180, product.css:2491 |
| 2 | `.workspace-start` | — | product.css:1996, product.css:2499 |
| 2 | `.catalog-stamp` | — | product.css:2086, product.css:2232 |
| 2 | `.product-title :is(h1, h2), .workspace-heading :is(h1, h2)` | — | product.css:2148, product.css:2337 |
| 2 | `.title-note` | — | product.css:2159, product.css:2336 |
| 2 | `.metric-strip::before` | — | product.css:2172, product.css:2341 |
| 2 | `.material-list > .material-choice:nth-child(even) > .material-item` | — | product.css:2199, product.css:2307 |
| 2 | `.workspace-heading .product-link` | — | product.css:2206, product.css:2729 |
| 2 | `.course-card::before` | — | product.css:2212, product.css:2617 |
| 2 | `.assistant-message` | — | product.css:2321, product.css:2444 |
| 2 | `.viewer-tabs` | — | product.css:2420, product.css:2770 |
| 2 | `.viewer-tabs button` | — | product.css:2421, product.css:2771 |
| 2 | `.viewer-more > summary` | — | product.css:2424, product.css:2818 |
| 2 | `.material-list > .material-choice:nth-of-type(4n+1) > .material-item[data-kind='PDF']:not([data-type='sinav']):not([data-type='past_exam'])` | — | product.css:2438, product.css:2508 |
| 2 | `.material-list > .material-choice:nth-of-type(4n+2) > .material-item[data-kind='PDF']:not([data-type='sinav']):not([data-type='past_exam'])` | — | product.css:2439, product.css:2509 |
| 2 | `.material-list > .material-choice:nth-of-type(4n+3) > .material-item[data-kind='PDF']:not([data-type='sinav']):not([data-type='past_exam'])` | — | product.css:2440, product.css:2510 |
| 2 | `.material-list > .material-choice:nth-of-type(4n+4) > .material-item[data-kind='PDF']:not([data-type='sinav']):not([data-type='past_exam'])` | — | product.css:2441, product.css:2511 |
| 2 | `.assistant-message[data-tone='ok']` | — | product.css:2452, product.css:2513 |
| 2 | `.answer-source[data-kind='PDF']` | — | product.css:2474, product.css:2512 |
| 2 | `.bookmark-rail` | — | product.css:2524, product.css:2772 |
| 2 | `.ask-panel` | — | product.css:2675, product.css:2961 |
| 2 | `.ask-head` | — | product.css:2686, product.css:2842 |
| 2 | `.ask-head .chat-history-label` | — | product.css:2687, product.css:2843 |
| 2 | `.ask-head .chat-history-label select` | — | product.css:2688, product.css:2844 |
| 2 | `.ask-head .product-link` | — | product.css:2689, product.css:2845 |
| 2 | `.ask-panel .chat-composer` | — | product.css:2690, product.css:2837 |
| 2 | `.workspace-grid.rail-collapsed > .material-rail` | — | product.css:2757, product.css:3309 |
| 2 | `.viewer-top .viewer-tabs` | — | product.css:2785, product.css:2799 |
| 2 | `.viewer-top .viewer-tabs button` | — | product.css:2786, product.css:2968 |
| 2 | `.viewer-top .viewer-tabs button:hover` | — | product.css:2787, product.css:2969 |
| 2 | `.viewer-top .viewer-tabs button[data-on='true']` | — | product.css:2788, product.css:2970 |
| 2 | `.viewer-top > header h2` | — | product.css:2808, product.css:2813 |
| 2 | `.active-question > p` | — | product.css:2908, product.css:2943 |
| 2 | `.assistant-tools > .tool-btn` | — | product.css:2922, product.css:2977 |
| 2 | `.learning-assistant > header > .assistant-tools` | — | product.css:2926, product.css:2932 |
| 2 | `.self-check-panel` | — | product.css:3165, product.css:3365 |
| 2 | `.assistant-pane` | — | product.css:3350, product.css:3419 |
| 2 | `.learning-page .material-item` | — | product.css:3393, product.css:3415 |
| 2 | `.learning-page .material-item strong` | — | product.css:3394, product.css:3416 |
| 2 | `.board-surface` | — | board.css:6, board.css:260 |
| 2 | `.board-scroll.has-aside` | — | board.css:23, board.css:34 |
| 2 | `.board-hand` | — | board.css:70, board.css:85 |
| 2 | `.board-layout` | — | board.css:100, board.css:102 |
| 2 | `.teacher` | — | board.css:226, board.css:271 |
| 2 | `.teacher .t-marker-tip` | — | board.css:252, board.css:272 |

## 3. `@media` listesi

Benzersiz koşul: **14**, toplam blok: **41**.

| Koşul | Blok | Konumlar |
|---|---:|---|
| `(prefers-reduced-motion: reduce)` | 15 | index.css:120, product.css:2123, product.css:2201, product.css:2243, product.css:2280, product.css:2328, product.css:2368, product.css:2398, product.css:2402, product.css:2532, product.css:3138, product.css:3228, product.css:3288, product.css:3380, board.css:255 |
| `(max-width: 640px)` | 5 | product.css:495, product.css:1278, product.css:1512, product.css:2893, product.css:3422 |
| `(max-width: 900px)` | 5 | product.css:1242, product.css:2392, product.css:2708, product.css:2758, product.css:2780 |
| `(min-width: 1700px)` | 3 | product.css:1216, product.css:2251, product.css:2665 |
| `(max-width: 480px)` | 3 | product.css:3161, product.css:3224, product.css:3287 |
| `(prefers-reduced-motion: no-preference)` | 2 | product.css:2556, product.css:3017 |
| `(max-width: 1199px)` | 1 | product.css:1221 |
| `print` | 1 | product.css:1793 |
| `(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)` | 1 | product.css:2637 |
| `(min-width: 901px)` | 1 | product.css:2644 |
| `(max-width: 620px)` | 1 | product.css:2794 |
| `(max-width: 600px)` | 1 | product.css:3134 |
| `(max-width: 1279px)` | 1 | product.css:3398 |
| `(max-width: 1023px)` | 1 | product.css:3401 |

## 4. `!important` kullanımı

Toplam: **14**

| Konum | Seçici | Özellik |
|---|---|---|
| `product.css:763` | `.link-import p` | `font-size` |
| `product.css:1795` | `#root` | `display` |
| `product.css:1795` | `.exam-print-root` | `display` |
| `product.css:2202` | `.continue-panel, .material-choice > .material-item, .title-note` | `transform` |
| `product.css:2359` | `.nav-tab` | `border-radius` |
| `product.css:2359` | `.nav-tab` | `background` |
| `product.css:2359` | `.nav-tab` | `color` |
| `product.css:2361` | `.nav-tab[aria-current='page']` | `background` |
| `product.css:2361` | `.nav-tab[aria-current='page']` | `color` |
| `product.css:2362` | `:root[data-theme='dark'] .nav-tab[aria-current='page']` | `background` |
| `product.css:2362` | `:root[data-theme='dark'] .nav-tab[aria-current='page']` | `color` |
| `product.css:2365` | `.nav-tab.nav-tab-row` | `border-radius` |
| `product.css:2566` | `.theme-fade, .theme-fade *, .theme-fade *::before, .theme-fade *::after` | `transition` |
| `product.css:2708` | `.ask-panel` | `height` |

## 5. Sabit renk değerleri (token dışı)

Token tanımı sayılan satırlar (`--color-…:` / `--…:` ile başlayan custom property) hariç tutulur; kalanlar kural gövdesinde sabit yazılmış renklerdir.

| Dosya | Token tanımında | Kural gövdesinde sabit `#hex` | Kural gövdesinde `rgb()/rgba()` |
|---|---:|---:|---:|
| `src/index.css` | 0 | 0 | 0 |
| `src/product.css` | 57 | 14 | 16 |
| `src/board.css` | 6 | 1 | 0 |
| `src/fonts.css` | 0 | 0 | 0 |

<details><summary><code>src/product.css</code>: sabit renk değerleri (14 benzersiz)</summary>

| Değer | Kullanım |
|---|---:|
| `#000` | 6 |
| `rgb(474338/0.45)` | 6 |
| `rgb(000/0.6)` | 4 |
| `#1e1b18` | 2 |
| `#fffdf8` | 2 |
| `rgb(000/0.7)` | 2 |
| `#14213d20` | 1 |
| `#14213d66` | 1 |
| `#18254216` | 1 |
| `rgba(0,0,0,0.03)` | 1 |
| `rgba(0,0,0,0.12)` | 1 |
| `rgb(255214140/0.08)` | 1 |
| `#fff` | 1 |
| `rgb(000/0.12)` | 1 |

</details>

<details><summary><code>src/board.css</code>: sabit renk değerleri (1 benzersiz)</summary>

| Değer | Kullanım |
|---|---:|
| `#f0c419` | 1 |

</details>

## 6. JSX'te keyfi Tailwind değerleri

`className` içinde köşeli parantezli değerler (`text-[15px]`, `w-[420px]`, `bg-[#fff]`, `shadow-[0_0_0_1px_var(--x)]` …). Biçim: `dosya:satır`.

Toplam: **198** kullanım, **68** benzersiz değer, **26** dosya.

| Dosya | Kullanım |
|---|---:|
| `src/components/SourceViewer.jsx` | 35 |
| `src/pages/CourseDetail.jsx` | 31 |
| `src/components/KnotStrength.jsx` | 14 |
| `src/pages/Login.jsx` | 13 |
| `src/pages/CourseShell.jsx` | 10 |
| `src/components/ClaimRow.jsx` | 9 |
| `src/components/Header.jsx` | 9 |
| `src/components/Turn.jsx` | 9 |
| `src/pages/Workspace.jsx` | 7 |
| `src/components/ui.jsx` | 6 |
| `src/pages/Courses.jsx` | 6 |
| `src/pages/Videos.jsx` | 6 |
| `src/components/board/BoardControls.jsx` | 5 |
| `src/components/Citation.jsx` | 5 |
| `src/pages/BoardDemo.jsx` | 5 |
| `src/components/AskBox.jsx` | 4 |
| `src/components/NavRail.jsx` | 4 |
| `src/components/StatusTrack.jsx` | 4 |
| `src/App.jsx` | 3 |
| `src/components/PageBits.jsx` | 3 |
| `src/components/board/BoardStep.jsx` | 2 |
| `src/components/ClaimMark.jsx` | 2 |
| `src/components/Sheet.jsx` | 2 |
| `src/pages/workspace/WorkspacePage.jsx` | 2 |
| `src/components/board/BoardSources.jsx` | 1 |
| `src/components/MaterialSummary.jsx` | 1 |

| Tür | Kullanım |
|---|---:|
| font-size (`text-[…px]`) | 120 |
| renk/token (`#hex`, `var(--…)`) | 18 |
| boyut/aralık | 51 |
| diğer | 9 |

<details><summary>Tüm kullanımlar (198)</summary>

| Konum | Değer |
|---|---|
| `src/App.jsx:27` | `tracking-[-0.03em]` |
| `src/App.jsx:29` | `shadow-[0_0_0_1px_var(--color-line-strong)]` |
| `src/App.jsx:87` | `shadow-[8px_0_32px_-12px_rgba(22,24,30,0.3)]` |
| `src/components/AskBox.jsx:17` | `max-w-[42rem]` |
| `src/components/AskBox.jsx:18` | `shadow-[0_1px_2px_rgba(22,24,30,0.06),0_0_0_1px_var(--color-line-strong)]` |
| `src/components/AskBox.jsx:18` | `focus-within:shadow-[0_0_0_2px_var(--color-accent),0_6px_20px_-10px_rgba(36,64,166,0.4)]` |
| `src/components/AskBox.jsx:28` | `text-[16px]` |
| `src/components/board/BoardControls.jsx:18` | `text-[14px]` |
| `src/components/board/BoardControls.jsx:43` | `text-[12px]` |
| `src/components/board/BoardControls.jsx:44` | `text-[14px]` |
| `src/components/board/BoardControls.jsx:47` | `text-[14px]` |
| `src/components/board/BoardControls.jsx:57` | `h-[2px]` |
| `src/components/board/BoardSources.jsx:41` | `text-[14px]` |
| `src/components/board/BoardStep.jsx:50` | `size-[18px]` |
| `src/components/board/BoardStep.jsx:132` | `text-[14px]` |
| `src/components/Citation.jsx:9` | `hover:bg-[#f6e4b5]` |
| `src/components/Citation.jsx:18` | `h-[22px]` |
| `src/components/Citation.jsx:18` | `translate-y-[-1px]` |
| `src/components/Citation.jsx:18` | `rounded-[5px]` |
| `src/components/Citation.jsx:18` | `text-[12px]` |
| `src/components/ClaimMark.jsx:8` | `text-[12px]` |
| `src/components/ClaimMark.jsx:8` | `transition-[background-color,color,transform]` |
| `src/components/ClaimRow.jsx:14` | `grid-cols-[22px_1fr]` |
| `src/components/ClaimRow.jsx:18` | `pt-[3px]` |
| `src/components/ClaimRow.jsx:22` | `text-[17px]` |
| `src/components/ClaimRow.jsx:22` | `leading-[1.62]` |
| `src/components/ClaimRow.jsx:32` | `max-w-[34rem]` |
| `src/components/ClaimRow.jsx:32` | `text-[16px]` |
| `src/components/ClaimRow.jsx:34` | `h-[22px]` |
| `src/components/ClaimRow.jsx:34` | `rounded-[5px]` |
| `src/components/ClaimRow.jsx:34` | `text-[12px]` |
| `src/components/Header.jsx:34` | `text-[14px]` |
| `src/components/Header.jsx:47` | `text-[14px]` |
| `src/components/Header.jsx:62` | `w-[min(22rem,calc(100vw-2rem))]` |
| `src/components/Header.jsx:62` | `shadow-[0_12px_32px_-12px_rgba(22,24,30,0.28)]` |
| `src/components/Header.jsx:64` | `text-[14px]` |
| `src/components/Header.jsx:70` | `w-[4.2rem]` |
| `src/components/Header.jsx:70` | `text-[12px]` |
| `src/components/Header.jsx:71` | `text-[12px]` |
| `src/components/Header.jsx:72` | `text-[12px]` |
| `src/components/KnotStrength.jsx:118` | `text-[14px]` |
| `src/components/KnotStrength.jsx:125` | `text-[14px]` |
| `src/components/KnotStrength.jsx:125` | `tracking-[0.04em]` |
| `src/components/KnotStrength.jsx:133` | `text-[14px]` |
| `src/components/KnotStrength.jsx:134` | `text-[14px]` |
| `src/components/KnotStrength.jsx:137` | `text-[14px]` |
| `src/components/KnotStrength.jsx:143` | `text-[14px]` |
| `src/components/KnotStrength.jsx:166` | `w-[calc(100%+1rem)]` |
| `src/components/KnotStrength.jsx:166` | `grid-cols-[1.25rem_minmax(0,1fr)_auto]` |
| `src/components/KnotStrength.jsx:167` | `text-[14px]` |
| `src/components/KnotStrength.jsx:168` | `text-[14px]` |
| `src/components/KnotStrength.jsx:169` | `text-[12px]` |
| `src/components/KnotStrength.jsx:175` | `text-[14px]` |
| `src/components/KnotStrength.jsx:184` | `text-[14px]` |
| `src/components/MaterialSummary.jsx:67` | `border-[var(--line,#d4d4d8)]` |
| `src/components/NavRail.jsx:36` | `text-[12px]` |
| `src/components/NavRail.jsx:36` | `text-[14px]` |
| `src/components/NavRail.jsx:58` | `w-[72px]` |
| `src/components/NavRail.jsx:81` | `text-[12px]` |
| `src/components/PageBits.jsx:16` | `text-[14px]` |
| `src/components/PageBits.jsx:24` | `text-[14px]` |
| `src/components/PageBits.jsx:25` | `text-[12px]` |
| `src/components/Sheet.jsx:35` | `h-[84dvh]` |
| `src/components/Sheet.jsx:35` | `shadow-[0_-16px_40px_-16px_rgba(22,24,30,0.35)]` |
| `src/components/SourceViewer.jsx:38` | `text-[14px]` |
| `src/components/SourceViewer.jsx:43` | `size-[22px]` |
| `src/components/SourceViewer.jsx:47` | `text-[12px]` |
| `src/components/SourceViewer.jsx:51` | `text-[16px]` |
| `src/components/SourceViewer.jsx:53` | `text-[14px]` |
| `src/components/SourceViewer.jsx:71` | `max-w-[36rem]` |
| `src/components/SourceViewer.jsx:71` | `rounded-[3px]` |
| `src/components/SourceViewer.jsx:71` | `shadow-[0_1px_2px_rgba(22,24,30,0.08),0_12px_28px_-14px_rgba(22,24,30,0.28)]` |
| `src/components/SourceViewer.jsx:72` | `text-[16px]` |
| `src/components/SourceViewer.jsx:72` | `leading-[1.6]` |
| `src/components/SourceViewer.jsx:72` | `text-[16px]` |
| `src/components/SourceViewer.jsx:72` | `leading-[1.65]` |
| `src/components/SourceViewer.jsx:78` | `text-[12px]` |
| `src/components/SourceViewer.jsx:130` | `text-[14px]` |
| `src/components/SourceViewer.jsx:136` | `text-[12px]` |
| `src/components/SourceViewer.jsx:138` | `max-w-[55%]` |
| `src/components/SourceViewer.jsx:144` | `max-w-[9rem]` |
| `src/components/SourceViewer.jsx:144` | `text-[12px]` |
| `src/components/SourceViewer.jsx:144` | `shadow-[0_1px_2px_rgba(22,24,30,0.1)]` |
| `src/components/SourceViewer.jsx:162` | `text-[12px]` |
| `src/components/SourceViewer.jsx:165` | `size-[5px]` |
| `src/components/SourceViewer.jsx:172` | `text-[12px]` |
| `src/components/SourceViewer.jsx:178` | `max-w-[36rem]` |
| `src/components/SourceViewer.jsx:178` | `shadow-[0_1px_2px_rgba(22,24,30,0.05)]` |
| `src/components/SourceViewer.jsx:179` | `text-[12px]` |
| `src/components/SourceViewer.jsx:180` | `text-[14px]` |
| `src/components/SourceViewer.jsx:190` | `text-[14px]` |
| `src/components/SourceViewer.jsx:192` | `text-[14px]` |
| `src/components/SourceViewer.jsx:210` | `text-[14px]` |
| `src/components/SourceViewer.jsx:210` | `shadow-[0_8px_20px_-8px_rgba(22,24,30,0.55)]` |
| `src/components/SourceViewer.jsx:230` | `max-w-[24rem]` |
| `src/components/SourceViewer.jsx:239` | `text-[30px]` |
| `src/components/SourceViewer.jsx:240` | `text-[16px]` |
| `src/components/SourceViewer.jsx:245` | `text-[12px]` |
| `src/components/SourceViewer.jsx:247` | `text-[14px]` |
| `src/components/StatusTrack.jsx:14` | `text-[14px]` |
| `src/components/StatusTrack.jsx:20` | `gap-[3px]` |
| `src/components/StatusTrack.jsx:24` | `h-[3px]` |
| `src/components/StatusTrack.jsx:30` | `text-[14px]` |
| `src/components/Turn.jsx:11` | `text-[16px]` |
| `src/components/Turn.jsx:26` | `text-[16px]` |
| `src/components/Turn.jsx:27` | `text-[14px]` |
| `src/components/Turn.jsx:55` | `text-[30px]` |
| `src/components/Turn.jsx:55` | `sm:text-[36px]` |
| `src/components/Turn.jsx:56` | `text-[14px]` |
| `src/components/Turn.jsx:61` | `text-[16px]` |
| `src/components/Turn.jsx:77` | `text-[14px]` |
| `src/components/Turn.jsx:89` | `text-[14px]` |
| `src/components/ui.jsx:3` | `rounded-[10px]` |
| `src/components/ui.jsx:4` | `text-[14px]` |
| `src/components/ui.jsx:4` | `text-[14px]` |
| `src/components/ui.jsx:22` | `underline-offset-[5px]` |
| `src/components/ui.jsx:29` | `max-w-[68rem]` |
| `src/components/ui.jsx:40` | `text-[14px]` |
| `src/pages/BoardDemo.jsx:21` | `max-w-[76rem]` |
| `src/pages/BoardDemo.jsx:23` | `text-[12px]` |
| `src/pages/BoardDemo.jsx:23` | `tracking-[0.08em]` |
| `src/pages/BoardDemo.jsx:24` | `tracking-[-0.03em]` |
| `src/pages/BoardDemo.jsx:25` | `max-w-[48rem]` |
| `src/pages/CourseDetail.jsx:76` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:126` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:127` | `text-[36px]` |
| `src/pages/CourseDetail.jsx:128` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:128` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:131` | `text-[16px]` |
| `src/pages/CourseDetail.jsx:136` | `max-w-[36rem]` |
| `src/pages/CourseDetail.jsx:136` | `text-[16px]` |
| `src/pages/CourseDetail.jsx:144` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:162` | `text-[16px]` |
| `src/pages/CourseDetail.jsx:163` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:165` | `rounded-[10px]` |
| `src/pages/CourseDetail.jsx:165` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:165` | `shadow-[0_0_0_1px_var(--color-line)]` |
| `src/pages/CourseDetail.jsx:170` | `rounded-[10px]` |
| `src/pages/CourseDetail.jsx:170` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:170` | `shadow-[0_0_0_1px_var(--color-line)]` |
| `src/pages/CourseDetail.jsx:186` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:196` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:198` | `text-[12px]` |
| `src/pages/CourseDetail.jsx:206` | `text-[16px]` |
| `src/pages/CourseDetail.jsx:214` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:215` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:229` | `grid-cols-[minmax(0,1fr)_auto]` |
| `src/pages/CourseDetail.jsx:229` | `md:grid-cols-[minmax(0,2.2fr)_5.5rem_4rem_minmax(0,1.5fr)_auto]` |
| `src/pages/CourseDetail.jsx:234` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:239` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:242` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:243` | `text-[12px]` |
| `src/pages/CourseDetail.jsx:247` | `text-[14px]` |
| `src/pages/CourseDetail.jsx:255` | `text-[14px]` |
| `src/pages/Courses.jsx:34` | `text-[16px]` |
| `src/pages/Courses.jsx:53` | `text-[16px]` |
| `src/pages/Courses.jsx:63` | `text-[16px]` |
| `src/pages/Courses.jsx:166` | `text-[14px]` |
| `src/pages/Courses.jsx:172` | `text-[14px]` |
| `src/pages/Courses.jsx:200` | `text-[14px]` |
| `src/pages/CourseShell.jsx:24` | `text-[24px]` |
| `src/pages/CourseShell.jsx:24` | `tracking-[-0.03em]` |
| `src/pages/CourseShell.jsx:82` | `text-[14px]` |
| `src/pages/CourseShell.jsx:104` | `max-w-[110rem]` |
| `src/pages/CourseShell.jsx:105` | `text-[14px]` |
| `src/pages/CourseShell.jsx:108` | `text-[24px]` |
| `src/pages/CourseShell.jsx:108` | `tracking-[-0.03em]` |
| `src/pages/CourseShell.jsx:111` | `text-[14px]` |
| `src/pages/CourseShell.jsx:111` | `text-[14px]` |
| `src/pages/CourseShell.jsx:120` | `text-[14px]` |
| `src/pages/Login.jsx:48` | `max-w-[24rem]` |
| `src/pages/Login.jsx:51` | `text-[40px]` |
| `src/pages/Login.jsx:52` | `text-[16px]` |
| `src/pages/Login.jsx:55` | `text-[14px]` |
| `src/pages/Login.jsx:60` | `text-[14px]` |
| `src/pages/Login.jsx:63` | `text-[16px]` |
| `src/pages/Login.jsx:63` | `shadow-[0_0_0_1px_var(--color-line-strong)]` |
| `src/pages/Login.jsx:63` | `focus:shadow-[0_0_0_2px_var(--color-accent)]` |
| `src/pages/Login.jsx:67` | `text-[14px]` |
| `src/pages/Login.jsx:70` | `text-[16px]` |
| `src/pages/Login.jsx:70` | `shadow-[0_0_0_1px_var(--color-line-strong)]` |
| `src/pages/Login.jsx:70` | `focus:shadow-[0_0_0_2px_var(--color-accent)]` |
| `src/pages/Login.jsx:73` | `text-[14px]` |
| `src/pages/Videos.jsx:162` | `max-w-[90rem]` |
| `src/pages/Videos.jsx:165` | `text-[14px]` |
| `src/pages/Videos.jsx:171` | `xl:grid-cols-[16rem_minmax(0,1fr)]` |
| `src/pages/Videos.jsx:215` | `lg:grid-cols-[minmax(0,1fr)_20rem]` |
| `src/pages/Videos.jsx:241` | `max-h-[30rem]` |
| `src/pages/Videos.jsx:253` | `tracking-[-0.03em]` |
| `src/pages/workspace/WorkspacePage.jsx:136` | `max-w-[110rem]` |
| `src/pages/workspace/WorkspacePage.jsx:151` | `max-w-[110rem]` |
| `src/pages/Workspace.jsx:144` | `max-w-[42rem]` |
| `src/pages/Workspace.jsx:144` | `pb-[32dvh]` |
| `src/pages/Workspace.jsx:147` | `text-[30px]` |
| `src/pages/Workspace.jsx:147` | `sm:text-[36px]` |
| `src/pages/Workspace.jsx:148` | `max-w-[34rem]` |
| `src/pages/Workspace.jsx:148` | `text-[16px]` |
| `src/pages/Workspace.jsx:166` | `w-[clamp(400px,38vw,560px)]` |

</details>

## 7. `src` içinde hiç geçmeyen CSS sınıfları

Yöntem: CSS dosyalarındaki `.sınıf` seçicileri ile `src/**/*.{js,jsx}` ile `index.html` içindeki tüm sözcük-benzeri belirteçler karşılaştırılır. Bir sınıf adı JS/JSX/HTML'de belirteç olarak hiç geçmiyorsa "geçmeyen" sayılır. **Sınırlar:** `` `tone-${x}` `` gibi dinamik birleştirmeler sözcük olarak görünmez; bu yüzden önek taşıyan adlar ayrıca "dinamik olabilir" işaretlenir. Tailwind `@apply`/token sınıfları (`index.css` `@theme`) sınıf sayılmaz. `.katex-*` sınıflarını KaTeX kütüphanesi üretir (gerçekte kullanılır).

Tanımlı benzersiz sınıf: **391**. JS/JSX/HTML'de geçmeyen: **12**. Ek olarak dinamik önekle eşleşen (kullanılıyor olabilir): **0**.

| Sınıf | Tanım konumları |
|---|---|
| `.ask-head` | product.css:2686, product.css:2687, product.css:2688, product.css:2689, product.css:2842, product.css:2843, product.css:2844, product.css:2845 |
| `.ask-panel` | product.css:2675, product.css:2685, product.css:2690, product.css:2708, product.css:2837, product.css:2841, product.css:2961 |
| `.assistant-spacer` | product.css:2927 |
| `.assistant-top` | product.css:2931, product.css:2933 |
| `.empty-mark` | product.css:291 |
| `.katex-display` | board.css:93 |
| `.message-actions` | product.css:2861 |
| `.message-tools` | product.css:1068, product.css:1075, product.css:1078, product.css:1081, product.css:1085, product.css:1088, product.css:2860, product.css:2861, product.css:2862, product.css:2915 |
| `.row-resizer` | product.css:2700, product.css:2702, product.css:2703, product.css:2705, product.css:2706, product.css:2707, product.css:2708 |
| `.source-card` | product.css:2121 |
| `.tool-btn--accent` | product.css:2873, product.css:2876, product.css:2877 |
| `.workspace-side` | product.css:2650, product.css:2653, product.css:2669, product.css:2670, product.css:3020 |

## 8. Yazı aileleri ve kullanıldıkları yerler

### 8.1 Yüklenen aileler (`src/fonts.css` `@font-face`)

| Aile | Yüz sayısı | Ağırlıklar |
|---|---:|---|
| Geist | 2 | 400 700, 400 700 |
| Newsreader | 4 | 400 600, 400 600, 400 500, 400 500 |
| JetBrains Mono | 2 | 400 600, 400 600 |
| Courier Prime | 2 | 700, 700 |

### 8.2 CSS `font-family` bildirimleri

Benzersiz değer: **7**, toplam bildirim: **68**.

| Değer | Adet | Nerede |
|---|---:|---|
| `var(--font-mono)` | 27 | product.css:81 (`.product-eyebrow`); product.css:426 (`.product-field > .product-counter`); product.css:595 (`.source-badge`); product.css:666 (`.material-rail .section-heading > span`); product.css:836 (`.document-toolbar input`); product.css:1093 (`.answer-status`); product.css:2016 (`.rich-code`); product.css:2036 (`.rich-inline-code`); product.css:2082 (`.catalog-stamp`); product.css:2132 (`.metro-badge`); product.css:2141 (`.metro-state`); product.css:2548 (`.exam-post`); … (+15) |
| `var(--font-sans)` | 24 | index.css:48 (`body`); product.css:2048 (`.math`); product.css:2147 (`.product-eyebrow, .eyebrow`); product.css:2155 (`.title-note`); product.css:2168 (`.metric-strip::before`); product.css:2194 (`.continue-panel h3`); product.css:2223 (`.course-name`); product.css:2229 (`.product-empty h2`); product.css:2269 (`.learning-assistant h2`); product.css:2278 (`.user-message > span`); product.css:2279 (`.user-message > p`); product.css:2375 (`.week-day`); … (+12) |
| `var(--font-serif)` | 8 | index.css:69 (`.display`); product.css:2141 (`.product-title :is(h1, h2), .workspace-heading …`); product.css:2208 (`.page-h1`); product.css:2278 (`.product-metric > strong`); product.css:2376 (`.week-stamp`); product.css:2385 (`.login-logo`); product.css:3247 (`.material-problem h3`); board.css:178 (`.board-quote`) |
| `"JetBrains Mono", ui-monospace, monospace` | 4 | product.css:1055 (`.answer-status-detail code`); product.css:1056 (`.answer-mode`); product.css:1563 (`.exam-style-pick legend small`); product.css:1620 (`.exam-style-count`) |
| `var(--font-mono, 'JetBrains Mono', monospace)` | 2 | product.css:515 (`.quiz-verdict`); product.css:551 (`.quiz-status`) |
| `600 12px/1 var(--font-sans, inherit)` | 2 | product.css:2703 (`.board-show`); product.css:2861 (`.tool-btn`) |
| `'Newsreader', Georgia, serif` | 1 | product.css:2549 (`.exam-big`) |

Not: `var(--font-sans|mono|serif)` değerleri `src/index.css` içindeki `@theme` tanımlarına çözülür.

### 8.3 JSX'te yazı ailesi sınıfları

| Sınıf | JSX kullanımı | Dosyalar (adet) |
|---|---:|---|
| `font-sans` | 0 | — |
| `font-mono` | 37 | components/SourceViewer.jsx (6), pages/CourseDetail.jsx (5), pages/Videos.jsx (5), components/KnotStrength.jsx (4), components/Header.jsx (3), components/Voice.jsx (2), pages/BoardDemo.jsx (2), components/board/BoardControls.jsx (1), components/board/BoardSources.jsx (1), components/Citation.jsx (1) |
| `font-serif` | 1 | components/SourceViewer.jsx (1) |
| `font-hand` | 3 | components/board/BoardStep.jsx (3) |
| `display` | 5 | components/board/Formula.jsx (1), components/SourceViewer.jsx (1), components/Turn.jsx (1), pages/Login.jsx (1), pages/Workspace.jsx (1) |
| `font-[…] (keyfi)` | 0 | — |

`display` sınıfı `src/index.css` içinde serif ailesine (Newsreader) bağlıdır; `font-hand` `src/board.css` içinde sans'a yönlendirilmiştir.

