'use strict';

function restorePosition(position, displays, primaryWorkArea, size) {
  if (position && Number.isInteger(position.x) && Number.isInteger(position.y)) {
    const visible = displays.some(({ workArea }) => {
      const overlapX = Math.min(position.x + size.width, workArea.x + workArea.width) -
        Math.max(position.x, workArea.x);
      const overlapY = Math.min(position.y + size.height, workArea.y + workArea.height) -
        Math.max(position.y, workArea.y);
      return overlapX >= 48 && overlapY >= 32;
    });
    if (visible) return position;
  }
  return {
    x: primaryWorkArea.x + Math.max(0, primaryWorkArea.width - size.width - 16),
    y: primaryWorkArea.y + 16
  };
}

module.exports = { restorePosition };
