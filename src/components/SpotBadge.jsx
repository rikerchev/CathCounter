import React from "react";
import { ROD_COLORS, spotColorIndex, spotShape } from "@/lib/rodColors";
import SpotShape from "@/components/SpotShape";

// v6.035 — the mark of the spot of a catch (list rows): the number of the spot on the colour of the spot.
// v7.063 — and in the shape of the spot, as during the session: circle (1), triangle (2), square (3), diamond (4), star (5).
export default function SpotBadge({ rod, className = "w-9 h-9" }) {
  const id = Number(rod) || 1;
  const shape = spotShape(id);
  const hex = ROD_COLORS[spotColorIndex({ id })].hex;
  return (
    <div className={`relative flex items-center justify-center flex-shrink-0 ${className}`} aria-hidden="true" data-testid="spot-badge" data-spot={id} data-shape={shape} data-color={hex}>
      <SpotShape shape={shape} color={hex} size="100%" className="absolute inset-0" />
      {/* the triangle is widest at the bottom - its number sits lower; the star and the diamond are smaller inside */}
      <span className={`relative text-white font-bold leading-none ${shape === "star" || shape === "diamond" ? "text-[10px]" : "text-xs"} ${shape === "triangle" ? "mt-2" : ""}`}>{id}</span>
    </div>
  );
}
