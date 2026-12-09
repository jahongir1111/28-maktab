/**
 * Brand artwork shared by web and mobile (rendered with innerHTML on the web and
 * react-native-svg's SvgXml on mobile). Original artwork for 28-Global maktab.
 *
 * "Ziyo" — the AI assistant mascot: a friendly owl-bot (owls = knowledge) with glowing
 * cyan eye-screens and a gold graduation cap. `mascot-eyes` is animated (blink) on the web.
 */
export const MASCOT_SVG = `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<defs>
<linearGradient id="zyb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1A6BFF"/><stop offset="1" stop-color="#0A2045"/></linearGradient>
<radialGradient id="zye" cx="0.35" cy="0.35" r="0.8"><stop offset="0" stop-color="#B8F5FF"/><stop offset="0.45" stop-color="#35D5FF"/><stop offset="1" stop-color="#168BFF"/></radialGradient>
<linearGradient id="zyg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFE29A"/><stop offset="1" stop-color="#E0A21C"/></linearGradient>
</defs>
<ellipse cx="60" cy="113" rx="26" ry="3.5" fill="#06152E" opacity="0.22"/>
<path d="M31 42 L24 19 L45 33 Z" fill="#115CEB"/>
<path d="M89 42 L96 19 L75 33 Z" fill="#115CEB"/>
<path d="M60 23 C86 23 98 45 98 68 C98 92 82 108 60 108 C38 108 22 92 22 68 C22 45 34 23 60 23 Z" fill="url(#zyb)" stroke="#35D5FF" stroke-opacity="0.55" stroke-width="1.5"/>
<path d="M25 62 C14 70 16 88 29 94 C26 82 26 72 31 64 Z" fill="#0E4FCC"/>
<path d="M95 62 C106 70 104 88 91 94 C94 82 94 72 89 64 Z" fill="#0E4FCC"/>
<path d="M60 37 C80 37 88 47 88 59 C88 73 76 81 60 81 C44 81 32 73 32 59 C32 47 40 37 60 37 Z" fill="#06152E" opacity="0.9"/>
<g class="mascot-eyes">
<circle cx="47" cy="58" r="11" fill="url(#zye)"/><circle cx="73" cy="58" r="11" fill="url(#zye)"/>
<circle cx="48.5" cy="59.5" r="4.6" fill="#06152E"/><circle cx="74.5" cy="59.5" r="4.6" fill="#06152E"/>
<circle cx="44.2" cy="54.2" r="2.6" fill="#FFFFFF"/><circle cx="70.2" cy="54.2" r="2.6" fill="#FFFFFF"/>
</g>
<path d="M60 67 L65 72 L60 78 L55 72 Z" fill="url(#zyg)"/>
<path d="M48 89 Q54 85 60 89 Q66 85 72 89 M51 97 Q55.5 93 60 97 Q64.5 93 69 97" stroke="#35D5FF" stroke-opacity="0.5" stroke-width="2" fill="none" stroke-linecap="round"/>
<ellipse cx="50" cy="108.5" rx="6" ry="3" fill="url(#zyg)"/><ellipse cx="70" cy="108.5" rx="6" ry="3" fill="url(#zyg)"/>
<path d="M46 21 V27.5 C46 31.5 53 33.5 60 33.5 C67 33.5 74 31.5 74 27.5 V21 L60 26 Z" fill="#C8891A"/>
<path d="M60 8 L87 17 L60 26 L33 17 Z" fill="url(#zyg)"/>
<path d="M60 17 L81 21 V33" stroke="#FFE29A" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="81" cy="35" r="2.8" fill="url(#zyg)"/>
</svg>`;
