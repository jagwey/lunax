import type { SVGProps } from "react";

/** Crisp geometric Lunax crimson-crescent + four-point star mark. */
export function LunaxWordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M 47.6 17.2 A 23 23 0 1 0 47.6 46.8 A 18.5 18.5 0 1 1 47.6 17.2 Z"
        fill="currentColor"
      />
      <path
        d="M 38.5 13.8 A 20.5 20.5 0 0 1 50.8 45.2 A 23 23 0 0 0 38.5 13.8 Z"
        fill="currentColor"
        opacity="0.88"
      />
      <path
        d="M 35 18.5 Q 35.9 30.7 45.5 32 Q 35.9 33.3 35 45.5 Q 34.1 33.3 24.5 32 Q 34.1 30.7 35 18.5 Z"
        fill="currentColor"
      />
    </svg>
  );
}
