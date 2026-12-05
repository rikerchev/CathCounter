import React from "react";
import { ROD_COLORS, spotColorIndex } from "@/lib/rodColors";

// v6.035 — the round mark of the spot of a catch (list rows): the number of the spot on the colour of the spot.
// Replaces the old "R1/R2" label of the rod (the place of a catch is a spot - "Петно" - since 5.001).
export default function SpotBadge({ rod, className = "w-9 h-9" }) {
  const id = Number(rod) || 1;
  const hex = ROD_COLORS[spotColorIndex({ id })].hex;
  return (
    <div
      className={`rounded-full flex items-center justify-center text-white font-bold text-xs flex-shrink-0 ${className}`}
      style={{ backgroundColor: hex }}
      aria-hidden="true"
    >
      {id}
    </div>
  );
}
