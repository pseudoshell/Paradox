import type { SVGProps } from 'react';

export function IncognitoIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      {/* Hat crown */}
      <path d="M7.5 10.5L9.2 4.8C9.4 4.3 9.9 4 10.5 4h3c.6 0 1.1.3 1.3.8l1.7 5.7" />
      {/* Hat brim */}
      <path d="M3.5 11h17c.8 0 1.5-.7 1.5-1.5s-.7-1.5-1.5-1.5H3.5C2.7 8 2 8.7 2 9.5S2.7 11 3.5 11z" />
      {/* Glasses left lens */}
      <circle cx="7.75" cy="16" r="2.75" />
      {/* Glasses right lens */}
      <circle cx="16.25" cy="16" r="2.75" />
      {/* Glasses bridge */}
      <path d="M10.5 16h3" />
    </svg>
  );
}
