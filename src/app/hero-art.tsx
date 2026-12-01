"use client";

import { useEffect, useRef } from "react";

/**
 * Original illustration: a glass serum dropper above an apothecary bottle. A drop forms,
 * falls and ripples the surface; small "creator" lights orbit the bottle and connect to it.
 * Pointer movement steers the warm light (CSS variables on the hero section).
 */
export default function HeroArt() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = ref.current?.closest<HTMLElement>(".hero");
    if (!host || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = host.getBoundingClientRect();
        host.style.setProperty("--mx", `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
        host.style.setProperty("--my", `${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`);
      });
    };
    host.addEventListener("pointermove", move);
    return () => {
      host.removeEventListener("pointermove", move);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={ref} className="hero-art" aria-hidden="true">
      <svg viewBox="0 0 420 460" className="serum">
        <defs>
          <radialGradient id="ha-halo" cx="50%" cy="62%" r="50%">
            <stop offset="0" stopColor="#F0B85A" stopOpacity="0.55" />
            <stop offset="0.45" stopColor="#E39B3B" stopOpacity="0.16" />
            <stop offset="1" stopColor="#E39B3B" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="ha-glass" x1="0" x2="1">
            <stop offset="0" stopColor="#F6F1E7" stopOpacity="0.16" />
            <stop offset="0.18" stopColor="#F6F1E7" stopOpacity="0.04" />
            <stop offset="0.8" stopColor="#F6F1E7" stopOpacity="0.03" />
            <stop offset="1" stopColor="#F6F1E7" stopOpacity="0.14" />
          </linearGradient>
          <linearGradient id="ha-liquid" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#F7D58F" />
            <stop offset="0.55" stopColor="#F0B85A" />
            <stop offset="1" stopColor="#B86F22" />
          </linearGradient>
          <linearGradient id="ha-cap" x1="0" x2="1">
            <stop offset="0" stopColor="#1B4436" />
            <stop offset="0.5" stopColor="#2E6A55" />
            <stop offset="1" stopColor="#16382D" />
          </linearGradient>
          <radialGradient id="ha-drop" cx="40%" cy="35%" r="70%">
            <stop offset="0" stopColor="#FFF3D6" />
            <stop offset="0.5" stopColor="#F0B85A" />
            <stop offset="1" stopColor="#C77F2C" />
          </radialGradient>
          <clipPath id="ha-bottle">
            <path d="M150 238 C 150 222, 160 214, 176 212 L 244 212 C 260 214, 270 222, 270 238 L 270 398 C 270 414, 258 424, 242 424 L 178 424 C 162 424, 150 414, 150 398 Z" />
          </clipPath>
        </defs>

        <circle cx="210" cy="300" r="200" fill="url(#ha-halo)" className="halo" />

        {/* Botanical sprig behind the bottle */}
        <g className="sprig" fill="none" stroke="#9CC5B3" strokeOpacity="0.35" strokeWidth="1.4" strokeLinecap="round">
          <path d="M300 430 C 320 360, 330 300, 360 230" />
          <path d="M322 360 C 350 350, 370 330, 380 300 C 352 306, 332 326, 322 360 Z" fill="#285747" fillOpacity="0.35" />
          <path d="M334 300 C 312 284, 304 262, 306 236 C 326 250, 338 272, 334 300 Z" fill="#285747" fillOpacity="0.35" />
          <path d="M348 258 C 372 248, 388 228, 392 204 C 368 212, 352 232, 348 258 Z" fill="#285747" fillOpacity="0.3" />
        </g>

        {/* Orbit of creators: each light is an invitation reaching out */}
        <g className="orbit">
          <ellipse cx="210" cy="320" rx="178" ry="58" fill="none" stroke="#F6F1E7" strokeOpacity="0.1" strokeDasharray="2 7" />
          {[0, 1, 2, 3, 4, 5, 6].map((i) => {
            const a = (i / 7) * Math.PI * 2;
            const x = Math.round((210 + Math.cos(a) * 178) * 10) / 10;
            const y = Math.round((320 + Math.sin(a) * 58) * 10) / 10;
            return <circle key={i} cx={x} cy={y} r="4.2" className={`orb orb-${i}`} />;
          })}
        </g>

        {/* Bottle */}
        <g>
          <rect x="186" y="190" width="48" height="26" rx="5" fill="url(#ha-cap)" />
          <g clipPath="url(#ha-bottle)">
            <rect x="150" y="212" width="120" height="212" fill="#0E2A22" fillOpacity="0.55" />
            <g className="liquid">
              <path d="M140 300 C 175 292, 205 308, 240 300 C 262 295, 275 298, 290 300 L 290 440 L 140 440 Z" fill="url(#ha-liquid)" />
              <path d="M140 300 C 175 292, 205 308, 240 300 C 262 295, 275 298, 290 300" fill="none" stroke="#FFF3D6" strokeOpacity="0.7" strokeWidth="1.5" />
            </g>
            <ellipse className="ripple ripple-1" cx="210" cy="300" rx="10" ry="2.6" fill="none" stroke="#FFF3D6" strokeWidth="1.2" />
            <ellipse className="ripple ripple-2" cx="210" cy="300" rx="10" ry="2.6" fill="none" stroke="#FFF3D6" strokeWidth="1" />
          </g>
          <path
            d="M150 238 C 150 222, 160 214, 176 212 L 244 212 C 260 214, 270 222, 270 238 L 270 398 C 270 414, 258 424, 242 424 L 178 424 C 162 424, 150 414, 150 398 Z"
            fill="url(#ha-glass)"
            stroke="#F6F1E7"
            strokeOpacity="0.32"
            strokeWidth="1.4"
          />
          <path d="M162 246 C 162 236, 166 230, 172 228 L 172 396" fill="none" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="3" strokeLinecap="round" />
          {/* Label */}
          <rect x="172" y="330" width="76" height="52" rx="4" fill="#FBF7EF" fillOpacity="0.92" />
          <text x="210" y="352" textAnchor="middle" className="label-serif">
            Glowleaf
          </text>
          <text x="210" y="368" textAnchor="middle" className="label-mono">
            SERUM · N°1
          </text>
        </g>

        {/* Dropper and drop */}
        <g>
          <rect x="200" y="56" width="20" height="40" rx="9" fill="url(#ha-cap)" />
          <path d="M204 96 L 216 96 L 214 150 C 214 156, 206 156, 206 150 Z" fill="url(#ha-glass)" stroke="#F6F1E7" strokeOpacity="0.35" strokeWidth="1.2" />
          <path d="M207 120 L 213 120 L 212.4 148 C 212 152, 208 152, 207.6 148 Z" fill="url(#ha-liquid)" />
          <path className="drop" d="M210 152 C 206 160, 203 165, 203 169 C 203 173.5, 206.2 176.5, 210 176.5 C 213.8 176.5, 217 173.5, 217 169 C 217 165, 214 160, 210 152 Z" fill="url(#ha-drop)" />
        </g>
      </svg>
    </div>
  );
}
