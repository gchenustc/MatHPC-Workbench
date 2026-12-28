// Original lattice illustration. The app permits images from data and blob URLs only.
export const potentialLattice='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 320 208" fill="none">
  <defs>
    <radialGradient id="blue" cx=".32" cy=".2" r=".81">
      <stop stop-color="#eafcff"/><stop offset=".18" stop-color="#83efff"/><stop offset=".49" stop-color="#1acaff"/><stop offset=".84" stop-color="#0579e1"/><stop offset="1" stop-color="#014aaa"/>
    </radialGradient>
    <radialGradient id="mint" cx=".31" cy=".23" r=".82">
      <stop stop-color="#eafffc"/><stop offset=".25" stop-color="#8cffe3"/><stop offset=".59" stop-color="#27e8bf"/><stop offset=".88" stop-color="#02acb3"/><stop offset="1" stop-color="#047e9f"/>
    </radialGradient>
    <radialGradient id="gold" cx=".34" cy=".2" r=".83">
      <stop stop-color="white"/><stop offset=".2" stop-color="#fff6a5"/><stop offset=".54" stop-color="#ffde43"/><stop offset=".82" stop-color="#ffad15"/><stop offset="1" stop-color="#f17d12"/>
    </radialGradient>
    <linearGradient id="beam" x2=".3" y2="1">
      <stop stop-color="white"/><stop offset=".45" stop-color="#b0f6ff"/><stop offset="1" stop-color="#49b6f4"/>
    </linearGradient>
    <linearGradient id="glass" x2=".6" y2="1">
      <stop stop-color="white" stop-opacity=".88"/><stop offset=".65" stop-color="#7deaff" stop-opacity=".17"/><stop offset="1" stop-color="#32a3ff" stop-opacity=".38"/>
    </linearGradient>
    <radialGradient id="shadow">
      <stop stop-color="#058fc8" stop-opacity=".3"/><stop offset="1" stop-color="#049dc0" stop-opacity="0"/>
    </radialGradient>
    <g id="ball">
      <circle r="15" stroke="#ecffff" stroke-width="1.6"/>
      <path d="M-8 -6q3 -5 8 -5" stroke="white" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M-3 11q9 1 14 -8" stroke="white" stroke-opacity=".51" stroke-width="1.6" stroke-linecap="round"/>
    </g>
    <g id="spark"><path d="M0 -10Q1 0 8 0Q1 1 0 10Q-1 1 -8 0Q-1 -1 0 -10Z" fill="currentColor"/></g>
    <path id="back" d="M82 78l67 -43 85 31-68 45ZM149 35v68l-55 40M149 103l71 34M82 78l12 65 75 29 51-35 14-71"/>
    <path id="front" d="M82 78l84 33 68-45M166 111l3 61M94 143l75 29 51-35"/>
  </defs>
  <ellipse cx="160" cy="187" rx="94" ry="12" fill="url(#shadow)"/>
  <g transform="rotate(-16 157 104)">
    <ellipse cx="157" cy="104" rx="142" ry="47" stroke="#4dcced" opacity=".72" stroke-width="1" stroke-dasharray="3 6"/>
    <path d="M36 125C-5 84 75 65 153 65c50 0 137 18 127 47" stroke="white" stroke-width="3" stroke-linecap="round"/>
  </g>
  <path d="M82 78l67-43 85 31-14 71-51 35-75-29Z" fill="url(#glass)"/>
  <g stroke-linejoin="round" stroke-linecap="round">
    <use xlink:href="#back" stroke="#1489bb" stroke-width="6.5"/>
    <use xlink:href="#back" stroke="url(#beam)" stroke-width="4.6"/>
    <path d="M94 143l70-55 56 49M149 35l15 53 70-22M164 88l2 23" stroke="#1b95bb" stroke-width="6"/>
    <path d="M94 143l70-55 56 49M149 35l15 53 70-22M164 88l2 23" stroke="#d9fff8" stroke-width="3.4"/>
  </g>
  <use xlink:href="#ball" transform="translate(149 35) scale(.93)" fill="url(#blue)"/>
  <use xlink:href="#ball" transform="translate(149 103) scale(.72)" fill="url(#mint)"/>
  <use xlink:href="#ball" transform="translate(164 87) scale(1.3)" fill="url(#gold)"/>
  <path d="M82 78l84 33 3 61-75-29Z" fill="url(#glass)" opacity=".6"/>
  <path d="M166 111l68-45-14 71-51 35Z" fill="#098ccc" opacity=".18"/>
  <g stroke-linecap="round" stroke-linejoin="round">
    <use xlink:href="#front" stroke="#137faf" stroke-width="8"/>
    <use xlink:href="#front" stroke="url(#beam)" stroke-width="5.6"/>
    <use xlink:href="#front" stroke="white" transform="translate(0 -1.1)" stroke-width="1.6"/>
  </g>
  <use xlink:href="#ball" x="82" y="78" fill="url(#mint)"/>
  <use xlink:href="#ball" transform="translate(234 66) scale(1.08)" fill="url(#blue)"/>
  <use xlink:href="#ball" transform="translate(220 137) scale(.91)" fill="url(#mint)"/>
  <use xlink:href="#ball" transform="translate(94 143) scale(.92)" fill="url(#blue)"/>
  <use xlink:href="#ball" transform="translate(169 172) scale(.84)" fill="url(#gold)"/>
  <use xlink:href="#ball" transform="translate(166 111) scale(1.42)" fill="url(#blue)"/>
  <path d="M34 143C61 177 281 115 287 66" stroke="white" stroke-opacity=".86" stroke-width="2.6" stroke-linecap="round"/>
  <use xlink:href="#ball" transform="translate(262 92) scale(.43)" fill="url(#gold)"/>
  <use xlink:href="#ball" transform="translate(53 117) scale(.33)" fill="url(#blue)"/>
  <use xlink:href="#spark" x="89" y="33" color="white"/>
  <use xlink:href="#spark" x="268" y="129" color="white"/>
  <use xlink:href="#spark" x="263" y="39" color="#ffd155"/>
  <use xlink:href="#spark" transform="translate(40 91) scale(.7)" color="#fbb52d"/>
  <use xlink:href="#spark" transform="translate(238 161) scale(.6)" color="#26b6f3"/>
</svg>`);
