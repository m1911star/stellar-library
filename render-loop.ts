export type RenderLoop = { invalidate(): void; setActive(value: boolean): void; dispose(): void };

/** Demand-driven scheduler from the 3Dviz scaffold: paused scenes really stop drawing. */
export function createRenderLoop({ draw, fps = 60 }: { draw: (dt: number) => boolean; fps?: number }): RenderLoop {
  let pending: number | null = null, previous: number | null = null, lastRender: number | null = null;
  let active = true, drawing = false, dirty = false;
  const step = 1000 / fps;
  function frame(timestamp: number) {
    pending = null; if (!active) return;
    const elapsed = previous === null ? step : timestamp - previous;
    if (lastRender !== null && timestamp - lastRender < step) { pending = requestAnimationFrame(frame); return; }
    previous = timestamp; lastRender = timestamp; dirty = false; drawing = true;
    let moving = false;
    try { moving = draw(Math.min(elapsed / 1000, 0.05)); } finally { drawing = false; }
    if (active && (moving || dirty)) pending = requestAnimationFrame(frame); else previous = null;
  }
  const api: RenderLoop = {
    invalidate() { dirty = true; if (active && !drawing && pending === null) pending = requestAnimationFrame(frame); },
    setActive(value) { active = value; if (active) return api.invalidate(); if (pending !== null) cancelAnimationFrame(pending); pending = previous = lastRender = null; },
    dispose() { active = false; if (pending !== null) cancelAnimationFrame(pending); pending = null; },
  };
  return api;
}
