import type { ReactNode } from "react";

/** Line drawings of the parts on a 32 by 32 grid, in the stroke of the text around them. */
const GLYPHS: Record<string, ReactNode> = {
  led: (
    <>
      <path d="M11 20V13a5 5 0 0 1 10 0v7" />
      <path d="M9 20h14M13 20v7M19 20v5" />
      <path d="m24 8 3-3M25 13h3M8 8 5 5" />
    </>
  ),
  "rgb-led": (
    <>
      <path d="M11 19V12a5 5 0 0 1 10 0v7M9 19h14" />
      <path d="M11 19v6M14.3 19v8M17.6 19v8M21 19v6" />
    </>
  ),
  button: (
    <>
      <rect x="7" y="9" width="18" height="16" rx="2.5" />
      <circle cx="16" cy="17" r="4.5" />
      <path d="M11 9V5M21 9V5M11 25v3M21 25v3" />
    </>
  ),
  potentiometer: (
    <>
      <circle cx="16" cy="13" r="8.5" />
      <path d="m16 13 4-5M10 21v7M16 22v6M22 21v7" />
    </>
  ),
  resistor: <path d="M3 16h4l2-5 3.5 10L16 11l3.5 10L23 11l2 5h4" />,
  ldr: (
    <>
      <circle cx="16" cy="13" r="8.5" />
      <path d="M12 9.5h8v3.5h-8v3.5h8M12.5 21.5V28M19.5 21.5V28" />
    </>
  ),
  buzzer: (
    <>
      <circle cx="14" cy="16" r="8.5" />
      <circle cx="14" cy="16" r="1.6" />
      <path d="M25 11.5a7 7 0 0 1 0 9M28 9a11 11 0 0 1 0 14" />
    </>
  ),
  servo: (
    <>
      <rect x="8" y="13" width="16" height="13" rx="1.5" />
      <path d="M4 17h4M24 17h4M12 13v-2h6v2" />
      <path d="m15 9.5 8-4.5" />
      <circle cx="15" cy="9.5" r="1.8" />
    </>
  ),
  motor: (
    <>
      <circle cx="16" cy="16" r="9.5" />
      <path d="M12.5 20v-8l3.5 5 3.5-5v8M3 16h3.5M25.5 16H29" />
    </>
  ),
  relay: (
    <>
      <rect x="4" y="8" width="24" height="16" rx="2" />
      <path d="M8 19v-6h5v6zM17 18h3l5-5M25 18h-1" />
    </>
  ),
  ultrasonic: (
    <>
      <rect x="3" y="9" width="26" height="14" rx="2" />
      <circle cx="10" cy="16" r="4.5" />
      <circle cx="22" cy="16" r="4.5" />
      <path d="M12 23v4M15 23v4M18 23v4M21 23v4" />
    </>
  ),
  temperature: (
    <>
      <path d="M13 18V7a3 3 0 0 1 6 0v11a5.5 5.5 0 1 1-6 0z" />
      <path d="M16 12v9M23 8h3M23 12h3M23 16h3" />
    </>
  ),
  motion: (
    <>
      <path d="M8 19a8 8 0 0 1 16 0z" />
      <path d="M6 19h20v4H6zM12 23v4M16 23v4M20 23v4M16 11v8M11.5 13.5 14 19M20.5 13.5 18 19" />
    </>
  ),
  display: (
    <>
      <rect x="4" y="7" width="24" height="16" rx="2" />
      <path d="M8 12h9M8 16h13M10 23v4M14 23v4M18 23v4M22 23v4" />
    </>
  ),
  rfid: (
    <>
      <rect x="4" y="7" width="16" height="18" rx="2" />
      <path d="M8 21v-9h8v9h-5v-6M23 12a6 6 0 0 1 0 8M26 9.5a10 10 0 0 1 0 13" />
    </>
  ),
  ir: (
    <>
      <path d="M9 21V12a7 7 0 0 1 14 0v9z" />
      <circle cx="16" cy="13" r="3" />
      <path d="M12 21v6M16 21v6M20 21v6" />
    </>
  ),
  module: (
    <>
      <rect x="5" y="8" width="22" height="15" rx="2" />
      <rect x="12" y="12" width="8" height="7" rx="1" />
      <path d="M9 23v4M13 23v4M19 23v4M23 23v4" />
    </>
  ),
};

/** For use inside an SVG; 32 units wide and high. */
export function PartGlyph({ type }: { readonly type: string }) {
  return (
    <g
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {GLYPHS[type] ?? GLYPHS.module}
    </g>
  );
}
