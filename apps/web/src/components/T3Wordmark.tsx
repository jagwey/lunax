import type { SVGProps } from "react";

/** Crisp geometric Lunax crescent-arc mark sharing T3Wordmark export for clean imports. */
export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M 26.22 10.5 A 23 23 0 1 0 52.78 40.38 A 20 20 0 0 1 26.22 10.5 Z"
        fill="currentColor"
      />
      <circle cx="43" cy="22" r="5.5" fill="currentColor" />
    </svg>
  );
}
