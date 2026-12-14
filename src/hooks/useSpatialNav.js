/**
 * Bounding-box 2D spatial focus finder for keyboard & gamepad D-Pad navigation.
 * Finds the nearest visible focusable target strictly in direction `dir` ('up'|'down'|'left'|'right').
 */
export function findNextSpatialTarget(
  rootEl,
  currentEl,
  dir,
  selector = '[data-nav-item]:not([disabled])'
) {
  if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return null;

  const candidates = Array.from(rootEl.querySelectorAll(selector)).filter((el) => {
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
  });

  if (candidates.length === 0) return null;
  if (!currentEl || !rootEl.contains(currentEl)) return candidates[0];

  const curRect = currentEl.getBoundingClientRect();
  const cx = curRect.left + curRect.width / 2;
  const cy = curRect.top + curRect.height / 2;

  let best = null;
  let bestScore = Infinity;

  for (const el of candidates) {
    if (el === currentEl) continue;
    const r = el.getBoundingClientRect();
    const tx = r.left + r.width / 2;
    const ty = r.top + r.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    let primaryDelta = 0;
    let crossDelta = 0;
    let overlapsCross = false;

    if (dir === 'up') {
      if (dy >= -4) continue;
      primaryDelta = -dy;
      crossDelta = Math.abs(dx);
      overlapsCross = r.right > curRect.left + 2 && r.left < curRect.right - 2;
    } else if (dir === 'down') {
      if (dy <= 4) continue;
      primaryDelta = dy;
      crossDelta = Math.abs(dx);
      overlapsCross = r.right > curRect.left + 2 && r.left < curRect.right - 2;
    } else if (dir === 'left') {
      if (dx >= -4) continue;
      primaryDelta = -dx;
      crossDelta = Math.abs(dy);
      overlapsCross = r.bottom > curRect.top + 2 && r.top < curRect.bottom - 2;
    } else if (dir === 'right') {
      if (dx <= 4) continue;
      primaryDelta = dx;
      crossDelta = Math.abs(dy);
      overlapsCross = r.bottom > curRect.top + 2 && r.top < curRect.bottom - 2;
    } else {
      continue;
    }

    const crossPenalty = overlapsCross ? crossDelta * 0.45 : crossDelta * 2.35;
    const score = primaryDelta + crossPenalty;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}
