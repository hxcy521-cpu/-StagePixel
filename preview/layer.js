(() => {
  const $ = (id) => document.getElementById(id);
  const SPECS = { 'p3.9': { label: 'P3.9 LED', modulePixels: 128 }, 'p2.9': { label: 'P2.9 LED', modulePixels: 168 }, 'p2.6': { label: 'P2.6 LED', modulePixels: 192 } };
  const FIELD_IDS = ['layer-cols', 'layer-rows', 'layer-route-width', 'layer-route-height', 'layer-source-width', 'layer-source-height'];
  const STORAGE_KEY = 'stagepixel-a-led-layer-canvas-presets-v2';
  const PREVIEW_SETTINGS_KEY = 'stagepixel-a-led-layer-preview-settings-v1';
  let leds = [], routeOverrides = {}, routesExpanded = false;
  let activeLayerId = null, previewMode = 'crop', testCardEnabled = true;
  let backgroundFit = 'contain', backgroundOpacity = 45;
  let backgroundImage = { url: '', name: '', width: 0, height: 0, visible: true, error: '' };
  let quickPreviewOpen = false, quickPreviewScrollY = 0, quickZoom = 1, quickPanX = 0, quickPanY = 0;
  const n = (id) => Math.max(0, Number($(id).value) || 0);
  const fmt = (v, d = 0) => Number(v || 0).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
  const even = pixelMath.even;
  const esc = (v) => { const x = document.createElement('div'); x.textContent = v; return x.innerHTML; };
  const uid = () => crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  try { const saved = JSON.parse(localStorage.getItem(PREVIEW_SETTINGS_KEY) || '{}'); backgroundFit = saved.fit === 'cover' ? 'cover' : 'contain'; backgroundOpacity = Math.max(10, Math.min(100, Number(saved.opacity) || 45)); } catch {}
  function savePreviewSettings() { localStorage.setItem(PREVIEW_SETTINGS_KEY, JSON.stringify({ fit: backgroundFit, opacity: backgroundOpacity })); }

  function canvasConfig() { return { cols: Math.max(1, Math.round(n('layer-cols'))), rows: Math.max(1, Math.round(n('layer-rows'))), routeW: Math.max(1, n('layer-route-width')), routeH: Math.max(1, n('layer-route-height')) }; }
  function source() { return { w: Math.max(1, n('layer-source-width')), h: Math.max(1, n('layer-source-height')) }; }
  function routes(c) { return Array.from({ length: c.cols * c.rows }, (_, i) => ({ index: i, w: Math.max(1, Number(routeOverrides[i]?.w) || c.routeW), h: Math.max(1, Number(routeOverrides[i]?.h) || c.routeH) })); }
  function geometry(c, list) { const cw = Array.from({ length: c.cols }, (_, col) => Math.max(...list.filter((_, i) => i % c.cols === col).map(r => r.w))); const rh = Array.from({ length: c.rows }, (_, row) => Math.max(...list.slice(row * c.cols, (row + 1) * c.cols).map(r => r.h))); return { w: cw.reduce((a, b) => a + b, 0), h: rh.reduce((a, b) => a + b, 0), cw, rh }; }
  function basePixels(led) { const ppm = (SPECS[led.spec] || SPECS['p3.9']).modulePixels * 2; return { ppm, w: Math.round(led.width * ppm), h: Math.round(led.height * ppm) }; }
  function pixelSize(led) { const base = basePixels(led); if (led.customPixels) return { ...base, w: Math.max(1, Number(led.pixelW) || base.w), h: Math.max(1, Number(led.pixelH) || base.h) }; const rate = Number(led.scale) || 100; return { ...base, w: Math.round(base.w * rate / 100), h: Math.round(base.h * rate / 100) }; }
  function placement(led) { const px = pixelSize(led); const ppmX = px.w / Math.max(.001, led.width), ppmY = px.h / Math.max(.001, led.height); return { ...px, x: Math.round(led.x), y: Math.round(led.y), ppmX, ppmY }; }
  function relativeLayerSize(led, layer) { const p = placement(led), src = source(); if (layer.mode === 'height') { const h = even(p.h); return { w: even(h * src.w / src.h), h }; } const w = even(p.w); return { w, h: even(w * src.h / src.w) }; }
  function layerPixels(led, layer) {
    const p = placement(led);
    const {w,h} = layer.mode === 'custom'
      ? {w: Math.max(0, even(layer.pixelW)), h: Math.max(0, even(layer.pixelH))}
      : relativeLayerSize(led, layer);
    // Snap the absolute center-derived origin only once, then recover the local offset.
    return {x: even(p.x + (p.w-w)/2) - p.x, y: even(p.y + (p.h-h)/2) - p.y, w, h};
  }
  function syncRelativeLayerDisplay(led, layer) { const p = placement(led), px = layerPixels(led, layer); layer.x = p.ppmX > 0 ? Number((px.x / p.ppmX).toFixed(1)) : 0; layer.y = p.ppmY > 0 ? Number((px.y / p.ppmY).toFixed(1)) : 0; layer.w = p.ppmX > 0 ? Number((px.w / p.ppmX).toFixed(1)) : 0; layer.h = p.ppmY > 0 ? Number((px.h / p.ppmY).toFixed(1)) : 0; }
  function centerLayerPosition(led, layer) { if (layer.mode === 'custom') { const px = layerPixels(led, layer); layer.pixelX = px.x; layer.pixelY = px.y; layer.pixelW = px.w; layer.pixelH = px.h; return; } syncRelativeLayerDisplay(led, layer); }
  function refreshLayer(led, layer) { if (layer.mode === 'custom') centerLayerPosition(led, layer); else syncRelativeLayerDisplay(led, layer); }
  function centerLayer(led, layer) { if (layer.mode === 'custom') centerLayerPosition(led, layer); else refreshLayer(led, layer); }
  function layerOutput(led, layer, src) {
    const p = placement(led), ledPx = layerPixels(led,layer);
    const {x,y,w,h} = ledPx;
    const raw = {x:p.x+x, y:p.y+y, w, h};
    const visible = {x:Math.max(0,x), y:Math.max(0,y)};
    visible.w = Math.max(0, Math.min(p.w,x+w) - visible.x);
    visible.h = Math.max(0, Math.min(p.h,y+h) - visible.y);
    const invalid = !w || !h || !visible.w || !visible.h ||
      (layer.mode==='custom' && (visible.w<w || visible.h<h));
    const crop = pixelMath.crop(src.w,src.h,visible.h ? visible.w/visible.h : 0);
    if (crop.w && crop.h && (crop.w<src.w || crop.h<src.h)) crop.note += ' px';
    // Fit the source to the full layer, independent of the selected sizing mode.
    const scale = w && h ? Math.max(w/src.w,h/src.h) : 0;
    // Multiply before division so exact odd-pixel ties round consistently.
    const adjustedW = scale ? Math.max(w, even(h * src.w / src.h)) : w;
    const adjustedH = scale ? Math.max(h, even(w * src.h / src.w)) : h;
    const sourceDisplay = {x:(w-adjustedW)/2, y:(h-adjustedH)/2, w:adjustedW, h:adjustedH, scale};
    return {led,layer,p,ledPx,raw,visible,...raw,invalid,crop,sourceDisplay};
  }


  function defaultLayer(led) { const layer = { id: uid(), name: `Layer ${led.layers.length + 1}`, mode: 'width', testCard: 'card1', x: 0, y: 0, w: 0, h: 0, pixelX: 0, pixelY: 0, pixelW: 1, pixelH: 1, collapsed: false }; refreshLayer(led, layer); return layer; }
  function nextLedName() { const used = leds.map(led => /^LED\s+(\d+)$/i.exec(String(led.name).trim())).filter(Boolean).map(match => Number(match[1])); return `LED ${Math.max(0, ...used) + 1}`; }
  function defaultLed() { return { id: uid(), name: nextLedName(), x: 0, y: 0, width: 0, height: 0, spec: 'p3.9', customPixels: false, pixelW: 0, pixelH: 0, scale: 100, collapsed: false, layers: [] }; }
  function allOutputs() { const src = source(); return leds.flatMap(led => led.layers.map(layer => layerOutput(led, layer, src))); }

  function renderRoutes(c) { const el = $('layer-route-overrides'), button = $('layer-toggle-routes'); el.hidden = !routesExpanded; button.textContent = routesExpanded ? '收起设置' : '展开设置'; button.setAttribute('aria-expanded', String(routesExpanded)); if (!routesExpanded) return; el.innerHTML = routes(c).map(r => `<div class="layer-route-row" data-route="${r.index}"><strong>OUT ${r.index + 1}</strong><input data-r="w" type="number" min="1" value="${r.w}" /><input data-r="h" type="number" min="1" value="${r.h}" /></div>`).join(''); el.querySelectorAll('input').forEach(input => input.addEventListener('change', () => { const row = input.closest('[data-route]'), i = Number(row.dataset.route); routeOverrides[i] = { w: Number(row.querySelector('[data-r="w"]').value) || c.routeW, h: Number(row.querySelector('[data-r="h"]').value) || c.routeH }; render(); })); }

  function renderLeds() {
    const el = $('led-list');
    leds.forEach(led => led.layers.forEach(layer => { if (layer.mode !== 'custom') syncRelativeLayerDisplay(led, layer); }));
    el.innerHTML = leds.map((led) => { const px = pixelSize(led), p = placement(led); return `<article class="led-item${led.collapsed ? ' is-collapsed' : ''}" data-led="${led.id}">
      <div class="led-item-title"><input class="layer-name" data-led-field="name" value="${esc(led.name)}" /><div><button class="text-button led-collapse" data-led-action="toggle" type="button" title="${led.collapsed ? '展开' : '收起'} ${esc(led.name)}" aria-label="${led.collapsed ? '展开' : '收起'} ${esc(led.name)}">${led.collapsed ? '⌄' : '⌃'}</button><button class="text-button layer-delete" data-led-action="delete" type="button">删除</button></div></div><div class="led-item-content">
      <div class="led-physical-fields led-parameter"><label>实际宽度 <span>m</span><input data-led-field="width" type="number" min=".1" step=".1" value="${led.width}" /></label><label>实际高度 <span>m</span><input data-led-field="height" type="number" min=".1" step=".1" value="${led.height}" /></label><label>LED 点间距规格 <span>0.5 × 0.5 m 单元</span><select data-led-field="spec"><option value="p3.9"${led.spec === 'p3.9' ? ' selected' : ''}>P3.9 LED · 128 × 128 px</option><option value="p2.9"${led.spec === 'p2.9' ? ' selected' : ''}>P2.9 LED · 168 × 168 px</option><option value="p2.6"${led.spec === 'p2.6' ? ' selected' : ''}>P2.6 LED · 192 × 192 px</option></select></label></div>
      <div class="led-layout-fields led-parameter"><label>总像素宽 <span>px</span><input data-led-field="pixelW" type="number" min="1" value="${led.customPixels ? led.pixelW : px.w}"${led.customPixels ? '' : ' disabled'} /></label><label>总像素高 <span>px</span><input data-led-field="pixelH" type="number" min="1" value="${led.customPixels ? led.pixelH : px.h}"${led.customPixels ? '' : ' disabled'} /></label><label>起始 X <span>px</span><input data-led-field="x" type="number" step="1" value="${led.x}" /></label><label>起始 Y <span>px</span><input data-led-field="y" type="number" step="1" value="${led.y}" /></label><label class="led-custom-pixel-toggle"><input data-led-field="customPixels" type="checkbox"${led.customPixels ? ' checked' : ''} /> 自定义总像素</label></div>
      <div class="led-scale-row led-parameter${led.customPixels ? ' is-disabled' : ''}"><span>等比缩放</span><button data-led-scale="100" type="button"${led.customPixels ? ' disabled' : ''}>100%</button><button data-led-scale="80" type="button"${led.customPixels ? ' disabled' : ''}>80%</button><button data-led-scale="60" type="button"${led.customPixels ? ' disabled' : ''}>60%</button><button data-led-scale="50" type="button"${led.customPixels ? ' disabled' : ''}>50%</button><label>自定义 <input data-led-field="scale" type="number" min="1" max="1000" step="1" value="${led.scale}"${led.customPixels ? ' disabled' : ''} />%</label></div>
      <div class="led-pixel-row led-parameter"><span>当前像素 <strong>${fmt(px.w)} × ${fmt(px.h)} px</strong></span><span>原点 ${fmt(p.x)} / ${fmt(p.y)} px</span></div>
      <div class="led-layer-head"><strong>${esc(led.name)} 内的 Layer</strong><button class="button button-secondary small" data-led-action="add-layer" type="button">+ 添加 Layer</button></div>
      <div class="led-layer-list">${led.layers.map(layer => { const output = layerOutput(led, layer, source()); return `<div class="led-layer${layer.collapsed ? ' is-collapsed' : ''}" data-layer="${layer.id}"><div><input data-layer-field="name" value="${esc(layer.name)}" /><button class="text-button" data-layer-action="refresh" type="button">刷新</button><button class="text-button led-collapse" data-layer-action="toggle" type="button" title="${layer.collapsed ? '展开' : '收起'} ${esc(layer.name)}" aria-label="${layer.collapsed ? '展开' : '收起'} ${esc(layer.name)}">${layer.collapsed ? '⌄' : '⌃'}</button><button class="text-button layer-delete" data-layer-action="delete" type="button">删除</button></div><div class="led-layer-content"><div class="layer-mode-row"><label><input data-layer-field="mode" type="radio" name="layer-mode-${layer.id}" value="width"${layer.mode === 'width' ? ' checked' : ''} /> 相对 LED 宽度</label><label><input data-layer-field="mode" type="radio" name="layer-mode-${layer.id}" value="height"${layer.mode === 'height' ? ' checked' : ''} /> 相对 LED 高度</label><label><input data-layer-field="mode" type="radio" name="layer-mode-${layer.id}" value="custom"${layer.mode === 'custom' ? ' checked' : ''} /> 自定义 Layer 大小</label></div><label class="layer-testcard-select">测试图卡 <select data-layer-field="testCard"><option value="card1"${layer.testCard === 'card1' ? ' selected' : ''}>图卡 1 · 网格色条</option><option value="card2"${layer.testCard === 'card2' ? ' selected' : ''}>图卡 2 · 安全框</option><option value="card3"${layer.testCard === 'card3' ? ' selected' : ''}>图卡 3 · 灰阶圆环</option><option value="card4"${layer.testCard === 'card4' ? ' selected' : ''}>图卡 4 · 彩色棋盘</option></select></label><div class="layer-quad-fields"><label>相对 X <span>m</span><input data-layer-field="x" type="number" step=".1" value="${layer.x}" readonly /></label><label>相对 Y <span>m</span><input data-layer-field="y" type="number" step=".1" value="${layer.y}" readonly /></label><label>Layer 宽 <span>m</span><input data-layer-field="w" type="number" min=".1" step=".1" value="${layer.w}" /></label><label>Layer 高 <span>m</span><input data-layer-field="h" type="number" min=".1" step=".1" value="${layer.h}" /></label></div><div class="layer-quad-fields layer-output-fields"><label>起始 X <span>px</span><input type="number" value="${output.x}" readonly /></label><label>起始 Y <span>px</span><input type="number" value="${output.y}" readonly /></label><label>显示宽 <span>px</span><input type="number" value="${output.w}" readonly /></label><label>显示高 <span>px</span><input type="number" value="${output.h}" readonly /></label></div><p class="layer-mode-note">${layer.mode === 'width' ? '以 LED 全宽和输入源比例计算尺寸，按所属 LED 中心对齐。' : layer.mode === 'height' ? '以 LED 全高和输入源比例计算尺寸，按所属 LED 中心对齐。' : '自定义 Layer 像素宽高，起始位置自动按所属 LED 中心对齐。'}</p></div></div>`; }).join('')}</div></div>
    </article>`; }).join('') || '<p class="empty-state">请添加 LED。</p>';
    el.querySelectorAll('[data-layer]').forEach(card => { const led = leds.find(v => v.id === card.closest('[data-led]').dataset.led), layer = led.layers.find(v => v.id === card.dataset.layer), custom = layer.mode === 'custom', groups = card.querySelectorAll('.layer-quad-fields'), meterPositionInputs = card.querySelectorAll('[data-layer-field="x"],[data-layer-field="y"]'), meterSizeInputs = card.querySelectorAll('[data-layer-field="w"],[data-layer-field="h"]'), pixelInputs = card.querySelectorAll('.layer-output-fields input'); groups[0]?.classList.toggle('is-disabled', custom); groups[1]?.classList.toggle('is-disabled', !custom); meterPositionInputs.forEach(input => { input.readOnly = true; input.disabled = true; }); meterSizeInputs.forEach(input => { input.readOnly = true; input.disabled = true; }); pixelInputs.forEach((input, i) => { const sizeField = i >= 2; input.readOnly = !custom || !sizeField; input.disabled = !custom || !sizeField; if (custom && sizeField) input.dataset.layerField = i === 2 ? 'pixelW' : 'pixelH'; }); });
    el.querySelectorAll('[data-layer]').forEach(card => { const led = leds.find(v => v.id === card.closest('[data-led]').dataset.led), layer = led.layers.find(v => v.id === card.dataset.layer), note = card.querySelector('.layer-mode-note'); note.textContent = layer.mode === 'custom' ? '直接使用下方 Layer 像素起始位置与像素尺寸计算最终数值。' : layer.mode === 'width' ? '点击刷新后以 LED 全宽为基准，按输入源比例反算 Layer 高度。' : '点击刷新后以 LED 全高为基准，按输入源比例反算 Layer 宽度。'; });
    el.querySelectorAll('[data-led-field]').forEach(input => input.addEventListener('change', () => { const led = leds.find(v => v.id === input.closest('[data-led]').dataset.led), field = input.dataset.ledField; led[field] = input.type === 'checkbox' ? input.checked : (field === 'name' || field === 'spec') ? input.value : Number(input.value) || 0; if (field === 'width' || field === 'height' || field === 'spec') { const base = basePixels(led); if (!led.customPixels) { led.pixelW = base.w; led.pixelH = base.h; } } if (['width', 'height', 'spec', 'pixelW', 'pixelH', 'scale', 'customPixels'].includes(field)) led.layers.forEach(layer => centerLayer(led, layer)); render(); }));
    el.querySelectorAll('[data-led-scale]').forEach(btn => btn.addEventListener('click', () => { const led = leds.find(v => v.id === btn.closest('[data-led]').dataset.led); led.scale = Number(btn.dataset.ledScale); render(); }));
    el.querySelectorAll('[data-led-action]').forEach(btn => btn.addEventListener('click', () => { const led = leds.find(v => v.id === btn.closest('[data-led]').dataset.led), i = leds.indexOf(led), action = btn.dataset.ledAction; if (action === 'toggle') led.collapsed = !led.collapsed; if (action === 'delete') leds.splice(i, 1); if (action === 'add-layer') led.layers.push(defaultLayer(led)); render(); }));
    el.querySelectorAll('[data-layer-field]').forEach(input => input.addEventListener('change', () => { const led = leds.find(v => v.id === input.closest('[data-led]').dataset.led), layer = led.layers.find(v => v.id === input.closest('[data-layer]').dataset.layer), field = input.dataset.layerField; if (input.dataset.layerAction === 'delete') return; if (field === 'mode') { const previousPixels = layerPixels(led, layer); layer.mode = input.value; if (layer.mode === 'custom') { layer.pixelW = Math.max(1, previousPixels.w); layer.pixelH = Math.max(1, previousPixels.h); centerLayerPosition(led, layer); } else refreshLayer(led, layer); } else { layer[field] = field === 'name' || field === 'testCard' ? input.value : Number(input.value) || 0; if (['w', 'h', 'pixelW', 'pixelH'].includes(field)) centerLayerPosition(led, layer); } render(); }));
    el.querySelectorAll('[data-layer-action]').forEach(btn => btn.addEventListener('click', () => { const led = leds.find(v => v.id === btn.closest('[data-led]').dataset.led), id = btn.closest('[data-layer]').dataset.layer, layer = led.layers.find(v => v.id === id); if (btn.dataset.layerAction === 'toggle') layer.collapsed = !layer.collapsed; if (btn.dataset.layerAction === 'refresh') refreshLayer(led, layer); if (btn.dataset.layerAction === 'delete') led.layers = led.layers.filter(v => v.id !== id); render(); }));
  }

  const fmtMask = (v) => Number(v || 0).toLocaleString('zh-CN', { minimumFractionDigits: Number.isInteger(Number(v)) ? 0 : 1, maximumFractionDigits: 1 });
  const maskPct = (v, total) => `${total > 0 ? (v / total * 100).toFixed(1) : '0.0'}%`;
  function layerMask({sourceDisplay: display, ledPx, visible}) {
    const adjustedW = display.w, adjustedH = display.h;
    if (!visible.w || !visible.h) {
      return {left:0,right:0,top:0,bottom:0,adjustedW,adjustedH};
    }
    // Measure from the scaled source to the intersection in LED-local pixels.
    // Snapping the controller origin to even pixels can make opposite sides unequal.
    const left = visible.x - ledPx.x - display.x;
    const top = visible.y - ledPx.y - display.y;
    const right = adjustedW - visible.w - left;
    const bottom = adjustedH - visible.h - top;
    return {left,right,top,bottom,adjustedW,adjustedH};
  }
  function outputName(output) { return `${output.led.name} · ${output.layer.name}`; }
  const maskGuidance = '按设备的坐标基准选用一组，不要叠加三组或重复应用 05 Crop。';
  function maskGroups(output, src) {
    const {ledPx, visible, w, h} = output;
    if (!visible.w || !visible.h) return [];
    const scaled = layerMask(output);
    const {adjustedW: sw, adjustedH: sh} = scaled;
    const total = [scaled.left, scaled.right, scaled.top, scaled.bottom];
    const x = visible.x - ledPx.x, y = visible.y - ledPx.y;
    const edges = [x, w - visible.w - x, y, h - visible.h - y];
    // Map the two boundaries, not two independently rounded margins.
    // Percentages use the original fractions, not the rounded source pixels.
    const sourceMargins = (a,b,size,pixels) => [
      Math.round(a*pixels/size), pixels-Math.round((size-b)*pixels/size)
    ];
    const original = [...sourceMargins(scaled.left,scaled.right,sw,src.w),
      ...sourceMargins(scaled.top,scaled.bottom,sh,src.h)];
    function group(title, basis, width, height, values, fractions=values, fw=width, fh=height) {
      return {title, basis:`${basis} · ${fmt(width)} × ${fmt(height)} px`,
        sides:['左','右','上','下'].map((label,i)=>({
          label, px:fmtMask(values[i]), pct:maskPct(fractions[i],i<2 ? fw : fh)
        }))};
    }
    return [
      group('Scaled Source MASK','缩放后画面',sw,sh,total),
      group('Source MASK','原始输入源',src.w,src.h,original,total,sw,sh),
      group('Layer MASK','仅窗口越界',w,h,edges)
    ];
  }
  function maskCard(output,src) {
    const groups = maskGroups(output,src);
    const rows = groups.map(({title,basis,sides})=>`
      <section class="layer-mask-basis">
        <h4>${title}</h4> <small class="fixed-source-meta">${basis}</small>
        <div class="fixed-source-values">${sides.map(({label,px,pct})=>
          `<div class="mask-value"><span>mask ${label}</span><b>${px} px</b><small>${pct}</small></div>`
        ).join('')}</div>
      </section>`).join('');
    return `<article class="fixed-source-card"><div class="fixed-source-heading"><strong>${esc(outputName(output))}</strong></div>
      ${rows || '<small class="fixed-source-meta">暂无有效可见区域</small>'}</article>`;
  }
  function outputCopyText(output) {
    const groups = maskGroups(output,source());
    const rows = groups.map(({title,basis,sides})=>
      `${title}（${basis}）\n` + sides.map(({label,px,pct})=>`${label} ${px} px (${pct})`).join(' / '));
    return [`${output.led.name} / ${output.layer.name}`,
      `控台 X ${output.x} / Y ${output.y} / W ${output.w} / H ${output.h}`,
      `Layer 裁切输入源 X ${output.crop.x} / Y ${output.crop.y} / W ${output.crop.w} / H ${output.crop.h} · ${output.crop.note}`,
      groups.length ? maskGuidance : '暂无有效可见区域', ...rows].join('\n');
  }
  function copyLayerText(text) { navigator.clipboard?.writeText(text).catch(() => prompt('请复制以下内容：', text)); }
  function renderResults() {
    const src = source(), outputs = allOutputs(), empty = '<p class="empty-state">添加 LED 和 Layer 后将在这里显示结果。</p>';
    const consoleMarkup = outputs.map((o, i) => `<article class="console-result-card${o.invalid ? ' is-invalid' : ''}"><div class="console-result-heading"><strong>${esc(outputName(o))}</strong><button class="layer-copy-row" data-layer-copy-index="${i}" type="button">复制</button></div><div class="console-result-values"><span>X <b>${fmt(o.x)}</b></span><span>Y <b>${fmt(o.y)}</b></span><span>W <b>${fmt(o.w)}</b></span><span>H <b>${fmt(o.h)}</b></span></div><small>完整 Layer ${fmt(o.raw.w)} × ${fmt(o.raw.h)} px · ${o.invalid ? '超出所属 LED' : '正常'}</small></article>`).join('') || empty;
    $('layer-crop-console-results').innerHTML = consoleMarkup;
    $('layer-mask-console-results').innerHTML = consoleMarkup;
    $('layer-crop-results').innerHTML = outputs.map(o => `<article class="crop-result-card"><div class="crop-result-heading"><strong>${esc(outputName(o))}</strong><span>${o.crop.note}</span></div><div class="crop-result-values"><div><span>X</span><b>${fmt(o.crop.x)}</b></div><div><span>Y</span><b>${fmt(o.crop.y)}</b></div><div><span>W</span><b>${fmt(o.crop.w)}</b></div><div><span>H</span><b>${fmt(o.crop.h)}</b></div></div><small>输入源 ${fmt(src.w)} × ${fmt(src.h)} px · LED 可视区域 ${fmt(o.visible.w)} × ${fmt(o.visible.h)} px</small></article>`).join('') || empty;
    $('layer-mask-results').innerHTML = outputs.map(o => maskCard(o,src)).join('') || empty;
    $('layer-result-count').textContent = `${outputs.length} 个 Layer`;
    document.querySelectorAll('.layer-copy-row').forEach(button => button.addEventListener('click', () => copyLayerText(outputCopyText(outputs[Number(button.dataset.layerCopyIndex)]))));
  }

  function snap(value, size, total, others) { const candidates = [0, total - size, (total - size) / 2]; others.forEach(o => candidates.push(o.x, o.x + o.w, o.x - size, o.x + o.w - size, o.x + o.w / 2 - size / 2)); let best = value, diff = 30; candidates.forEach(v => { if (Math.abs(value - v) < diff) { best = v; diff = Math.abs(value - v); } }); return best; }
  function renderScreen(c, g) { const el = $('layer-screen-canvas'), s = Math.min(700 / g.w, 390 / g.h), w = Math.max(250, g.w * s), h = Math.max(150, g.h * s); el.style.width = `${w}px`; el.style.height = `${h}px`; const cx = [0]; g.cw.reduce((a, v) => { cx.push(a + v); return a + v; }, 0); const ry = [0]; g.rh.reduce((a, v) => { ry.push(a + v); return a + v; }, 0); let html = ''; routes(c).forEach((r, i) => { const col = i % c.cols, row = Math.floor(i / c.cols); html += `<div class="layer-route-box" style="left:${cx[col] / g.w * 100}%;top:${ry[row] / g.h * 100}%;width:${r.w / g.w * 100}%;height:${r.h / g.h * 100}%"><span>OUT ${i + 1}</span></div>`; }); leds.forEach(led => { const p = placement(led); html += `<div class="layer-led-area" data-canvas-led="${led.id}" style="left:${p.x / g.w * 100}%;top:${p.y / g.h * 100}%;width:${p.w / g.w * 100}%;height:${p.h / g.h * 100}%"><span>${esc(led.name)}</span>${(p.w && p.h ? led.layers : []).map(layer => { const o = layerOutput(led, layer, source()), localX = o.x - p.x, localY = o.y - p.y; return `<div class="layer-box${o.invalid ? ' is-invalid' : ''}" data-canvas-layer="${layer.id}" style="left:${localX / p.w * 100}%;top:${localY / p.h * 100}%;width:${o.w / p.w * 100}%;height:${o.h / p.h * 100}%"><span>${esc(layer.name)}</span></div>`; }).join('')}</div>`; }); el.innerHTML = html; el.querySelectorAll('[data-canvas-led]').forEach(box => box.addEventListener('pointerdown', e => { if (e.target.closest('[data-canvas-layer]') || matchMedia('(max-width:640px)').matches) return; const led = leds.find(v => v.id === box.dataset.canvasLed), p = placement(led), rect = el.getBoundingClientRect(); box.setPointerCapture(e.pointerId); const move = ev => { let px = p.x + (ev.clientX - e.clientX) * g.w / rect.width, py = p.y + (ev.clientY - e.clientY) * g.h / rect.height; const others = leds.filter(v => v !== led).map(v => placement(v)); px = snap(px, p.w, g.w, others); py = snap(py, p.h, g.h, others.map(v => ({ x: v.y, w: v.h }))); led.x = Math.round(px); led.y = Math.round(py); box.style.left = `${px / g.w * 100}%`; box.style.top = `${py / g.h * 100}%`; }; const end = () => { box.removeEventListener('pointermove', move); render(); }; box.addEventListener('pointermove', move); box.addEventListener('pointerup', end, { once: true }); box.addEventListener('pointercancel', end, { once: true }); })); }

  function render() { const c = canvasConfig(), g = geometry(c, routes(c)); $('layer-canvas-size').textContent = `${fmt(g.w)} × ${fmt(g.h)} px`; $('layer-fit-info').textContent = `${leds.length} 块 LED · 画布外部分隐藏`; renderRoutes(c); renderLeds(); renderResults(); renderScreen(c, g); }
  function snapshot() { return { name: `LED 排布 ${leds.length} 块`, fields: Object.fromEntries(FIELD_IDS.map(id => [id, $(id).value])), routes: routeOverrides, leds, preview: { backgroundFit, backgroundOpacity } }; }
  function presets() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; } }
  function normalizeLeds(value) { const normalized = (value || []).map(led => ({ ...led, collapsed: !!led.collapsed, layers: (led.layers || []).map(layer => ({ pixelX: 0, pixelY: 0, pixelW: 1, pixelH: 1, collapsed: false, testCard: ['card1', 'card2', 'card3', 'card4'].includes(layer.testCard) ? layer.testCard : 'card1', ...layer, mode: ['width', 'height', 'custom'].includes(layer.mode) ? layer.mode : 'custom' })) })); normalized.forEach(led => led.layers.forEach(layer => { if (!['card1', 'card2', 'card3', 'card4'].includes(layer.testCard)) layer.testCard = 'card1'; centerLayerPosition(led, layer); })); return normalized; }
  function renderPresets() { const all = presets(), el = $('layer-preset-list'); el.innerHTML = all.length ? all.map((p, i) => `<div class="layer-preset-item"><strong>${esc(p.name)}</strong><button class="text-button" data-load="${i}">载入</button><button class="text-button layer-delete" data-del="${i}">删除</button></div>`).join('') : '<p class="empty-state">尚未保存 LED 排布方案。</p>'; el.querySelectorAll('[data-load]').forEach(b => b.addEventListener('click', () => { const p = all[Number(b.dataset.load)]; Object.entries(p.fields || {}).forEach(([id, v]) => { if ($(id)) $(id).value = v; }); routeOverrides = p.routes || {}; leds = normalizeLeds(p.leds); if (p.preview) { backgroundFit = p.preview.backgroundFit === 'cover' ? 'cover' : 'contain'; backgroundOpacity = Math.max(10, Math.min(100, Number(p.preview.backgroundOpacity) || 45)); savePreviewSettings(); } render(); })); el.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => { all.splice(Number(b.dataset.del), 1); localStorage.setItem(STORAGE_KEY, JSON.stringify(all)); renderPresets(); })); }
  function save() { const p = snapshot(), name = prompt('LED 排布方案名称：', p.name); if (!name) return; const all = presets(); all.push({ ...p, name }); localStorage.setItem(STORAGE_KEY, JSON.stringify(all)); renderPresets(); }
  function copy() { copyLayerText(allOutputs().map(outputCopyText).join('\n\n')); }
  FIELD_IDS.forEach(id => $(id).addEventListener('change', () => { if (id === 'layer-source-width' || id === 'layer-source-height') leds.forEach(led => led.layers.forEach(layer => { if (layer.mode !== 'custom') refreshLayer(led, layer); })); render(); })); $('layer-toggle-routes').addEventListener('click', () => { routesExpanded = !routesExpanded; render(); }); $('led-add').addEventListener('click', () => { leds.push(defaultLed()); render(); }); $('layer-copy-all').addEventListener('click', copy); $('layer-save-preset').addEventListener('click', save); $('layer-restore').addEventListener('click', () => { if (!confirm('确定还原第二页全部排布数据吗？已保存方案不会受影响。')) return; FIELD_IDS.forEach(id => { $(id).value = $(id).defaultValue; }); routeOverrides = {}; routesExpanded = false; leds = []; backgroundFit = 'contain'; backgroundOpacity = 45; savePreviewSettings(); clearBackground(false); render(); });
  document.querySelectorAll('[data-layer-panel]').forEach((panel) => { const button = panel.querySelector('.layer-toggle-panel'), content = panel.querySelector(':scope > .layer-panel-content'); const setCollapsed = (collapsed) => { content.hidden = collapsed; panel.classList.toggle('is-collapsed', collapsed); button.textContent = collapsed ? '展开' : '收起'; button.setAttribute('aria-expanded', String(!collapsed)); }; setCollapsed(window.matchMedia('(max-width:640px)').matches); button.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); setCollapsed(!content.hidden); if (!content.hidden && panel.querySelector('#layer-screen-canvas')) requestAnimationFrame(() => { const c = canvasConfig(); renderScreen(c, geometry(c, routes(c))); }); }); });
  const baseRenderScreen = renderScreen;
  function fitLayerScreenOnMobile(c, g) { const el = $('layer-screen-canvas'), preview = el.parentElement; if (!matchMedia('(max-width:640px)').matches) { preview.style.minHeight = ''; return; } if ($('layer-page').hidden) return; const availableW = Math.max(1, preview.clientWidth - 20), scale = availableW / Math.max(1, g.w), displayH = Math.max(1, g.h * scale); el.style.width = `${availableW}px`; el.style.height = `${displayH}px`; preview.style.minHeight = `${displayH + 20}px`; }

  function ensureActiveLayer() {
    const outputs = allOutputs();
    if (!outputs.some(output => output.layer.id === activeLayerId)) activeLayerId = outputs[0]?.layer.id || null;
    return outputs.find(output => output.layer.id === activeLayerId) || null;
  }
  function testCardSvg(src, type = 'card1') {
    const w = Math.max(1, src.w), h = Math.max(1, src.h), m = Math.min(w, h), r = m * .22, cornerR = m * .055;
    const label = `<text x="${w / 2}" y="${h * .965}" text-anchor="middle">${fmt(src.w)} × ${fmt(src.h)} · ${type.toUpperCase()}</text>`;
    const edge = `<g class="tc-edge"><rect x="2" y="2" width="${w - 4}" height="${h - 4}"/>${Array.from({ length: 11 }, (_, i) => `<path d="M${w * i / 10} 0v${h * .025}M${w * i / 10} ${h}v-${h * .025}"/>`).join('')}${Array.from({ length: 11 }, (_, i) => `<path d="M0 ${h * i / 10}h${w * .015}M${w} ${h * i / 10}h-${w * .015}"/>`).join('')}</g>`;
    if (type === 'card2') return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><rect width="${w}" height="${h}" fill="#16243d"/><rect x="${w * .05}" y="${h * .06}" width="${w * .9}" height="${h * .88}" fill="none" stroke="#ffcf48" stroke-width="4" vector-effect="non-scaling-stroke"/><rect x="${w * .1}" y="${h * .12}" width="${w * .8}" height="${h * .76}" fill="none" stroke="#57ddff" stroke-width="3" stroke-dasharray="10 7" vector-effect="non-scaling-stroke"/><g class="tc-circles"><circle cx="${w / 2}" cy="${h / 2}" r="${r}"/><circle cx="${w * .18}" cy="${h * .25}" r="${cornerR}"/><circle cx="${w * .82}" cy="${h * .25}" r="${cornerR}"/><circle cx="${w * .18}" cy="${h * .75}" r="${cornerR}"/><circle cx="${w * .82}" cy="${h * .75}" r="${cornerR}"/></g><g class="tc-cross"><path d="M${w / 2} 0V${h}M0 ${h / 2}H${w}"/></g>${edge}${label}</svg>`;
    if (type === 'card3') { const gray = Array.from({ length: 10 }, (_, i) => { const value = Math.round(i * 255 / 9); return `<rect x="${w * i / 10}" y="0" width="${w / 10 + 1}" height="${h * .13}" fill="rgb(${value},${value},${value})"/>`; }).join(''); return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><rect width="${w}" height="${h}" fill="#101010"/>${gray}<g class="tc-rings">${[.08,.14,.2,.26,.32].map(v => `<circle cx="${w / 2}" cy="${h / 2}" r="${m * v}"/>`).join('')}</g><g class="tc-circles"><circle cx="${w * .14}" cy="${h * .72}" r="${cornerR * 1.2}"/><circle cx="${w * .86}" cy="${h * .72}" r="${cornerR * 1.2}"/></g><g class="tc-cross"><path d="M${w / 2} ${h * .15}V${h * .88}M${w * .25} ${h / 2}H${w * .75}"/></g>${edge}${label}</svg>`; }
    if (type === 'card4') { const colors = ['#ff3f45','#20c878','#2d7fff','#ffd43b','#aa56e8','#22cbd2']; const tiles = Array.from({ length: 24 }, (_, i) => { const col = i % 6, row = Math.floor(i / 6); return `<rect x="${w * col / 6}" y="${h * row / 4}" width="${w / 6 + 1}" height="${h / 4 + 1}" fill="${(row + col) % 2 ? colors[col] : '#15231e'}" opacity=".9"/>`; }).join(''); return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${tiles}<rect x="${w * .22}" y="${h * .18}" width="${w * .56}" height="${h * .64}" rx="${m * .04}" fill="#101716dd" stroke="#fff" stroke-width="3" vector-effect="non-scaling-stroke"/><g class="tc-circles"><circle cx="${w / 2}" cy="${h / 2}" r="${r}"/><circle cx="${w * .11}" cy="${h * .12}" r="${cornerR}"/><circle cx="${w * .89}" cy="${h * .88}" r="${cornerR}"/></g><g class="tc-cross"><path d="M${w / 2} ${h * .18}V${h * .82}M${w * .32} ${h / 2}H${w * .68}"/></g>${edge}${label}</svg>`; }
    let grid = '';
    for (let i = 1; i < 10; i += 1) grid += `<path d="M ${w * i / 10} 0 V ${h} M 0 ${h * i / 10} H ${w}"/>`;
    const bars = ['#fff', '#f4e54b', '#27d1dd', '#38d477', '#d64cdd', '#e24a43', '#315be8', '#111'];
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><rect width="${w}" height="${h}" fill="#25282c"/><g class="tc-grid">${grid}</g><g class="tc-diagonal"><path d="M0 0L${w} ${h}M${w} 0L0 ${h}"/></g><g class="tc-bars">${bars.map((color, i) => `<rect x="${w * i / bars.length}" y="0" width="${w / bars.length + 1}" height="${h * .095}" fill="${color}"/>`).join('')}</g><g class="tc-circles"><circle cx="${w / 2}" cy="${h / 2}" r="${r}"/><circle cx="${w * .1}" cy="${h * .16}" r="${cornerR}"/><circle cx="${w * .9}" cy="${h * .16}" r="${cornerR}"/><circle cx="${w * .1}" cy="${h * .84}" r="${cornerR}"/><circle cx="${w * .9}" cy="${h * .84}" r="${cornerR}"/></g><g class="tc-cross"><path d="M${w / 2} ${h * .18}V${h * .82}M${w * .32} ${h / 2}H${w * .68}"/><circle cx="${w / 2}" cy="${h / 2}" r="${m * .018}"/></g>${edge}${label}</svg>`;
  }
  function testCardMarkup(output) {
    if (!testCardEnabled || !output || output.raw.w <= 0 || output.raw.h <= 0) return '';
    const src = source();
    if (previewMode === 'mask') {
      const {visible, ledPx, raw} = output;
      if (!visible.w || !visible.h) return '';
      const mask = layerMask(output);
      const vx = visible.x - ledPx.x, vy = visible.y - ledPx.y;
      return `<div class="layer-testcard-window is-mask" style="left:${vx / raw.w * 100}%;top:${vy / raw.h * 100}%;width:${visible.w / raw.w * 100}%;height:${visible.h / raw.h * 100}%"><div class="layer-testcard-source" style="left:${-mask.left / visible.w * 100}%;top:${-mask.top / visible.h * 100}%;width:${mask.adjustedW / visible.w * 100}%;height:${mask.adjustedH / visible.h * 100}%">${testCardSvg(src, output.layer.testCard)}</div></div>`;
    }
    if (output.visible.w <= 0 || output.visible.h <= 0 || output.crop.w <= 0 || output.crop.h <= 0) return '';
    const vx = output.visible.x - output.ledPx.x, vy = output.visible.y - output.ledPx.y;
    return `<div class="layer-testcard-window is-crop" style="left:${vx / output.raw.w * 100}%;top:${vy / output.raw.h * 100}%;width:${output.visible.w / output.raw.w * 100}%;height:${output.visible.h / output.raw.h * 100}%"><div class="layer-testcard-source" style="left:${-output.crop.x / output.crop.w * 100}%;top:${-output.crop.y / output.crop.h * 100}%;width:${src.w / output.crop.w * 100}%;height:${src.h / output.crop.h * 100}%">${testCardSvg(src, output.layer.testCard)}</div></div>`;
  }
  function decorateScreen(el) {
    ensureActiveLayer();
    const outputs = new Map(allOutputs().map(output => [output.layer.id, output]));
    el.querySelectorAll('[data-canvas-layer]').forEach(box => {
      const isCurrent = box.dataset.canvasLayer === activeLayerId;
      box.classList.toggle('is-current', isCurrent);
      box.querySelectorAll('.layer-testcard-window').forEach(node => node.remove());
      const output = outputs.get(box.dataset.canvasLayer);
      if (output) box.insertAdjacentHTML('afterbegin', testCardMarkup(output));
    });
  }
  function decorateBackground(el) {
    el.querySelectorAll('.layer-canvas-background').forEach(node => node.remove());
    if (!backgroundImage.url || !backgroundImage.visible) return;
    el.insertAdjacentHTML('afterbegin', `<div class="layer-canvas-background" style="opacity:${backgroundOpacity / 100}"><img src="${esc(backgroundImage.url)}" alt="" style="object-fit:${backgroundFit}" /></div>`);
  }
  function decorateResultCards() {
    const outputs = allOutputs();
    ['layer-crop-console-results', 'layer-crop-results', 'layer-mask-console-results', 'layer-mask-results'].forEach(id => {
      $(id)?.querySelectorAll('article').forEach((card, index) => {
        const output = outputs[index];
        if (!output) return;
        card.dataset.resultLayerId = output.layer.id;
        card.classList.toggle('is-current', output.layer.id === activeLayerId);
      });
    });
    document.querySelectorAll('#led-list [data-layer]').forEach(card => card.classList.toggle('is-current', card.dataset.layer === activeLayerId));
  }
  function syncPreviewControls() {
    document.querySelectorAll('[data-layer-preview-mode]').forEach(button => {
      const active = button.dataset.layerPreviewMode === previewMode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    const toggle = $('layer-testcard-enabled');
    if (toggle) toggle.checked = testCardEnabled;
    const output = ensureActiveLayer();
    $('layer-quick-current-name').textContent = output ? outputName(output) : '尚未选择 Layer';
    document.querySelectorAll('[data-background-fit]').forEach(button => button.classList.toggle('is-active', button.dataset.backgroundFit === backgroundFit));
    $('layer-background-opacity').value = backgroundOpacity;
    $('layer-background-opacity-value').textContent = `${backgroundOpacity}%`;
    $('layer-background-visible').textContent = backgroundImage.visible ? '隐藏背景' : '显示背景';
    $('layer-background-visible').disabled = !backgroundImage.url;
    $('layer-background-clear').disabled = !backgroundImage.url;
    const status = $('layer-background-status');
    status.classList.toggle('is-error', !!backgroundImage.error);
    status.textContent = backgroundImage.error || (backgroundImage.url ? `${backgroundImage.name} · ${fmt(backgroundImage.width)} × ${fmt(backgroundImage.height)} px` : '尚未导入图片');
  }
  function renderQuickCanvas() {
    if (!quickPreviewOpen) return;
    const normal = $('layer-screen-canvas'), quick = $('layer-quick-screen-canvas');
    quick.innerHTML = normal.innerHTML;
    decorateScreen(quick);
    syncPreviewControls();
  }
  renderScreen = (c, g) => { baseRenderScreen(c, g); fitLayerScreenOnMobile(c, g); decorateBackground($('layer-screen-canvas')); decorateScreen($('layer-screen-canvas')); decorateResultCards(); syncPreviewControls(); renderQuickCanvas(); };

  function applyQuickTransform() { $('layer-quick-preview-transform').style.transform = `translate(${quickPanX}px,${quickPanY}px) scale(${quickZoom})`; }
  function fitQuickPreview() {
    if (!quickPreviewOpen) return;
    const viewport = $('layer-quick-preview-viewport'), quick = $('layer-quick-screen-canvas'), transform = $('layer-quick-preview-transform');
    const c = canvasConfig(), g = geometry(c, routes(c)), vw = Math.max(1, viewport.clientWidth), vh = Math.max(1, viewport.clientHeight), scale = Math.min((vw - 20) / g.w, (vh - 20) / g.h);
    const w = Math.max(1, g.w * scale), h = Math.max(1, g.h * scale);
    quick.style.width = `${w}px`; quick.style.height = `${h}px`; transform.style.width = `${w}px`; transform.style.height = `${h}px`;
    quickZoom = 1; quickPanX = (vw - w) / 2; quickPanY = (vh - h) / 2; applyQuickTransform(); renderQuickCanvas();
  }
  function focusQuickLayer() {
    const output = ensureActiveLayer(); if (!output || !quickPreviewOpen) return;
    const viewport = $('layer-quick-preview-viewport'), quick = $('layer-quick-screen-canvas'), c = canvasConfig(), g = geometry(c, routes(c));
    const baseScale = quick.clientWidth / g.w, targetW = Math.max(1, output.raw.w * baseScale), targetH = Math.max(1, output.raw.h * baseScale);
    quickZoom = Math.max(1, Math.min(8, Math.min(viewport.clientWidth * .78 / targetW, viewport.clientHeight * .68 / targetH)));
    const cx = (output.raw.x + output.raw.w / 2) * baseScale, cy = (output.raw.y + output.raw.h / 2) * baseScale;
    quickPanX = viewport.clientWidth / 2 - cx * quickZoom; quickPanY = viewport.clientHeight / 2 - cy * quickZoom; applyQuickTransform();
  }
  function openQuickPreview(mode = 'current') {
    document.activeElement?.blur();
    if (mode === 'crop' || mode === 'mask') previewMode = mode;
    quickPreviewScrollY = window.scrollY; quickPreviewOpen = true;
    $('layer-quick-preview').hidden = false; document.body.classList.add('layer-quick-preview-open');
    render(); requestAnimationFrame(fitQuickPreview);
  }
  function closeQuickPreview() {
    if (!quickPreviewOpen) return;
    quickPreviewOpen = false; $('layer-quick-preview').hidden = true; document.body.classList.remove('layer-quick-preview-open');
    window.scrollTo(0, quickPreviewScrollY);
  }
  function clearBackground(shouldRender = true) {
    if (backgroundImage.url) URL.revokeObjectURL(backgroundImage.url);
    backgroundImage = { url: '', name: '', width: 0, height: 0, visible: true, error: '' };
    $('layer-background-file').value = '';
    if (shouldRender) render();
  }
  function importBackground(file) {
    if (!file || !file.type.startsWith('image/')) { backgroundImage.error = '请选择 PNG、JPG、WebP 等图片文件'; render(); return; }
    const candidateUrl = URL.createObjectURL(file), image = new Image();
    image.onload = () => { if (backgroundImage.url) URL.revokeObjectURL(backgroundImage.url); backgroundImage = { url: candidateUrl, name: file.name, width: image.naturalWidth, height: image.naturalHeight, visible: true, error: '' }; render(); };
    image.onerror = () => { URL.revokeObjectURL(candidateUrl); backgroundImage.error = '图片无法读取，请更换文件'; render(); };
    image.src = candidateUrl;
  }
  document.querySelectorAll('[data-layer-preview-mode]').forEach(button => button.addEventListener('click', () => { previewMode = button.dataset.layerPreviewMode; render(); }));
  $('layer-testcard-enabled').addEventListener('change', event => { testCardEnabled = event.target.checked; render(); });
  $('layer-background-import').addEventListener('click', () => $('layer-background-file').click());
  $('layer-background-file').addEventListener('change', event => { const file = event.target.files?.[0]; if (file) importBackground(file); });
  document.querySelectorAll('[data-background-fit]').forEach(button => button.addEventListener('click', () => { backgroundFit = button.dataset.backgroundFit === 'cover' ? 'cover' : 'contain'; savePreviewSettings(); render(); }));
  $('layer-background-opacity').addEventListener('input', event => { backgroundOpacity = Math.max(10, Math.min(100, Number(event.target.value) || 45)); savePreviewSettings(); render(); });
  $('layer-background-visible').addEventListener('click', () => { if (!backgroundImage.url) return; backgroundImage.visible = !backgroundImage.visible; render(); });
  $('layer-background-clear').addEventListener('click', () => clearBackground());
  document.querySelectorAll('[data-preview-open-mode]').forEach(button => button.addEventListener('click', () => openQuickPreview(button.dataset.previewOpenMode)));
  $('layer-mobile-preview-button').addEventListener('click', () => openQuickPreview('current'));
  $('layer-quick-preview-close').addEventListener('click', closeQuickPreview);
  $('layer-preview-fit').addEventListener('click', fitQuickPreview);
  $('layer-preview-focus').addEventListener('click', focusQuickLayer);
  $('layer-quick-preview').addEventListener('click', event => { if (event.target === $('layer-quick-preview')) closeQuickPreview(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeQuickPreview(); });
  $('layer-page').addEventListener('click', event => {
    const result = event.target.closest('[data-result-layer-id]'), layerCard = event.target.closest('[data-layer]'), canvasLayer = event.target.closest('[data-canvas-layer]');
    const nextId = result?.dataset.resultLayerId || layerCard?.dataset.layer || canvasLayer?.dataset.canvasLayer;
    if (nextId && nextId !== activeLayerId) { activeLayerId = nextId; decorateScreen($('layer-screen-canvas')); decorateResultCards(); syncPreviewControls(); renderQuickCanvas(); }
    if (event.target.closest('[data-led-action="add-layer"]')) setTimeout(() => { const ledCard = event.target.closest('[data-led]'), led = leds.find(item => item.id === ledCard?.dataset.led); activeLayerId = led?.layers.at(-1)?.id || activeLayerId; render(); }, 0);
  });

  const quickPointers = new Map(); let quickGesture = null;
  function pointerDistance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function pointerMid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  $('layer-quick-preview-viewport').addEventListener('pointerdown', event => { const rect = event.currentTarget.getBoundingClientRect(), point = { x: event.clientX - rect.left, y: event.clientY - rect.top }; event.currentTarget.setPointerCapture(event.pointerId); quickPointers.set(event.pointerId, point); if (quickPointers.size === 1) quickGesture = { x: point.x, y: point.y, panX: quickPanX, panY: quickPanY }; if (quickPointers.size === 2) { const [a, b] = [...quickPointers.values()], mid = pointerMid(a, b); quickGesture = { distance: pointerDistance(a, b), zoom: quickZoom, mid, worldX: (mid.x - quickPanX) / quickZoom, worldY: (mid.y - quickPanY) / quickZoom }; } });
  $('layer-quick-preview-viewport').addEventListener('pointermove', event => { if (!quickPointers.has(event.pointerId)) return; const rect = event.currentTarget.getBoundingClientRect(), point = { x: event.clientX - rect.left, y: event.clientY - rect.top }; quickPointers.set(event.pointerId, point); if (quickPointers.size === 1 && quickGesture) { quickPanX = quickGesture.panX + point.x - quickGesture.x; quickPanY = quickGesture.panY + point.y - quickGesture.y; } else if (quickPointers.size >= 2) { const [a, b] = [...quickPointers.values()], mid = pointerMid(a, b); quickZoom = Math.max(1, Math.min(8, quickGesture.zoom * pointerDistance(a, b) / Math.max(1, quickGesture.distance))); quickPanX = mid.x - quickGesture.worldX * quickZoom; quickPanY = mid.y - quickGesture.worldY * quickZoom; } applyQuickTransform(); });
  function endQuickPointer(event) { quickPointers.delete(event.pointerId); if (quickPointers.size === 1) { const point = [...quickPointers.values()][0]; quickGesture = { x: point.x, y: point.y, panX: quickPanX, panY: quickPanY }; } else if (!quickPointers.size) quickGesture = null; }
  $('layer-quick-preview-viewport').addEventListener('pointerup', endQuickPointer); $('layer-quick-preview-viewport').addEventListener('pointercancel', endQuickPointer);
  window.addEventListener('resize', () => { const c = canvasConfig(); renderScreen(c, geometry(c, routes(c))); if (quickPreviewOpen) requestAnimationFrame(fitQuickPreview); });
  window.addEventListener('layer-page-visible', () => { const c = canvasConfig(); renderScreen(c, geometry(c, routes(c))); });
  leds = []; render(); renderPresets();
})();
