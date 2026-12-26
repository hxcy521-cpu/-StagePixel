// Pure pixel operations. Neither calculator reads the other page's fields.
const pixelMath = (() => {
  const even = value => 2 * Math.round(value / 2);
  function crop(width, height, ratio) {
    const sw = Math.floor(width), sh = Math.floor(height);
    if (!(sw > 0 && sh > 0 && ratio > 0 && Number.isFinite(ratio))) {
      return { x: 0, y: 0, w: 0, h: 0, note: '等待有效尺寸' };
    }
    // A one-pixel axis has no positive even size. Never enlarge the source.
    const bounded = (value, limit) => limit === 1 ? 1 :
      Math.min(limit - limit % 2, Math.max(2, even(value)));
    const w = bounded(sh * ratio, sw), h = bounded(sw / ratio, sh);
    const x = Math.floor((sw - w) / 2), y = Math.floor((sh - h) / 2);
    const right = sw - w - x, bottom = sh - h - y;
    const notes = [];
    if (right) notes.push(x === right ? `左右各裁 ${x}` : `左裁 ${x}、右裁 ${right}`);
    if (bottom) notes.push(y === bottom ? `上下各裁 ${y}` : `上裁 ${y}、下裁 ${bottom}`);
    return { x, y, w, h, note: notes.join('；') || '无需裁切' };
  }
  return { even, crop };
})();
