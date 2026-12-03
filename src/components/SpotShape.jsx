import React from "react";

// v4.001 — the mark of a spot: circle (spot 1), triangle (spot 2), square (spot 3),
// in the colour of the spot. Filled = a fish was landed, hollow = an empty cast.
// v5.001 — spot 4 = diamond, spot 5 = star.
export default function SpotShape({ shape, color, filled = true, size = 18, pulse = false, className = "" }) {
  const common = {
    fill: filled ? color : "none",
    stroke: color,
    strokeWidth: filled ? 1.5 : 3,
    strokeLinejoin: "round",
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`flex-shrink-0 ${pulse ? "animate-pulse" : ""} ${className}`}
    >
      {shape === "triangle" ? (
        <polygon points="12,3 22,21 2,21" {...common} />
      ) : shape === "square" ? (
        <rect x="4" y="4" width="16" height="16" rx="2" {...common} />
      ) : shape === "diamond" ? (
        <polygon points="12,2 22,12 12,22 2,12" {...common} />
      ) : shape === "star" ? (
        <polygon points="12,2.5 14.9,9 22,9.6 16.6,14.3 18.3,21.3 12,17.6 5.7,21.3 7.4,14.3 2,9.6 9.1,9" {...common} />
      ) : (
        <circle cx="12" cy="12" r="9" {...common} />
      )}
    </svg>
  );
}
