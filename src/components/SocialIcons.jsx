import React, { useId } from "react";

// v6.059 — the two familiar social-media icons in their own colours (Facebook: the blue circle with the white "f";
// Instagram: the rounded square with the yellow-pink-purple gradient and the white camera). Plain inline SVG, so they stay
// sharp at any size and need no image file. Used next to the Facebook and Instagram pages of CatchCount in the contact page.
export function FacebookIcon({ className = "w-5 h-5", ...rest }) {
  const id = "ccfb" + useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false" {...rest}>
      <defs>
        <clipPath id={id}><circle cx="12" cy="12" r="12" /></clipPath>
      </defs>
      <circle cx="12" cy="12" r="12" fill="#1877F2" />
      <path
        clipPath={`url(#${id})`}
        fill="#fff"
        d="M13.4 25v-9.7h3l.5-3.6h-3.5V9.4c0-1 .3-1.8 1.8-1.8h1.9V4.4c-.3 0-1.4-.1-2.7-.1-2.7 0-4.5 1.6-4.5 4.6v2.8H6.9v3.6h3.1V25h3.4z"
      />
    </svg>
  );
}

export function InstagramIcon({ className = "w-5 h-5", ...rest }) {
  const id = "ccig" + useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false" {...rest}>
      <defs>
        <radialGradient id={id} gradientUnits="userSpaceOnUse" cx="7.2" cy="25.7" r="27.6">
          <stop offset="0" stopColor="#fdf497" />
          <stop offset="0.1" stopColor="#fdf497" />
          <stop offset="0.45" stopColor="#fd5949" />
          <stop offset="0.6" stopColor="#d6249f" />
          <stop offset="0.9" stopColor="#285aeb" />
        </radialGradient>
      </defs>
      <rect width="24" height="24" rx="6.2" fill={`url(#${id})`} />
      <rect x="4.3" y="4.3" width="15.4" height="15.4" rx="4.8" fill="none" stroke="#fff" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="3.6" fill="none" stroke="#fff" strokeWidth="1.8" />
      <circle cx="16.8" cy="7.2" r="1.2" fill="#fff" />
    </svg>
  );
}
