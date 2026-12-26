const $ = (id) => document.getElementById(id);
const fields = ['led-width', 'led-height', 'led-spec', 'output-cols', 'output-rows', 'route-width', 'route-height', 'source-width', 'source-height', 'pip-fit-basis'];
const LED_SPECS = { 'p3.9': { label:'P3.9 LED', modulePixels:128 }, 'p2.9': { label:'P2.9 LED', modulePixels:168 }, 'p2.6': { label:'P2.6 LED', modulePixels:192 } };
const CONTENT_RATIOS = [ { label:'16:9', value:16/9 }, { label:'4:3', value:4/3 }, { label:'1:1', value:1 }, { label:'21:9', value:21/9 } ];
let pips = [];
let routesExpanded = false;
let routeOverrides = {};
let defaultPipsInitialized = false;
let pipQuickOpen = false;
let pipQuickMode = 'map';
let activeQuickPipId = null;
let pipQuickScrollY = 0;
let pipQuickZoom = 1;
let pipQuickPanX = 0;
let pipQuickPanY = 0;
const STORAGE_KEY = 'stagepixel-a-led-pip-calculator-presets-v1';

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

const number = (id) => Math.max(0, Number($(id).value) || 0);
const fmt = (n, digits = 0) => Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: digits, minimumFractionDigits: digits });
const ratio = (w, h) => h ? (w / h).toFixed(1) + ':1' : '—';
const evenRound = pixelMath.even;
const pct = (value, total) => total ? `${(value / total * 100).toFixed(1)}%` : '—';

function config() { const ledW=number('led-width'),ledH=number('led-height'),spec=LED_SPECS[$('led-spec').value] || LED_SPECS['p3.9'], pixelsPerMeter=spec.modulePixels*2; return { ledW, ledH, ledPxW:Math.round(ledW*pixelsPerMeter), ledPxH:Math.round(ledH*pixelsPerMeter), pixelsPerMeter, spec, cols:Math.max(1,Math.round(number('output-cols'))), rows:Math.max(1,Math.round(number('output-rows'))), defaultW:number('route-width'), defaultH:number('route-height') }; }
function routes(c) { const total = c.cols * c.rows; return Array.from({length:total}, (_,i) => ({ index:i, w:Math.max(1, Number(routeOverrides[i]?.w) || c.defaultW), h:Math.max(1, Number(routeOverrides[i]?.h) || c.defaultH) })); }
function canvasGeometry(c, routeList) { const colWidths = Array.from({length:c.cols}, (_,col) => Math.max(...routeList.filter((_,i) => i % c.cols === col).map(r=>r.w))); const rowHeights = Array.from({length:c.rows}, (_,row) => Math.max(...routeList.slice(row*c.cols,(row+1)*c.cols).map(r=>r.h))); return { w:colWidths.reduce((a,b)=>a+b,0), h:rowHeights.reduce((a,b)=>a+b,0), colWidths,rowHeights }; }

function renderRouteOverrides(c) { const list = routes(c); const el = $('route-overrides'); el.innerHTML = list.map(r => `<div class="route-row" data-route="${r.index}"><span>输出 ${r.index+1}</span><input class="route-w" type="number" min="1" value="${r.w}" aria-label="输出 ${r.index+1} 宽度" /><input class="route-h" type="number" min="1" value="${r.h}" aria-label="输出 ${r.index+1} 高度" /></div>`).join(''); el.classList.toggle('hidden', !routesExpanded); el.querySelectorAll('.route-row').forEach(row=>row.querySelectorAll('input').forEach(input=>input.addEventListener('input',()=>{ const index=row.dataset.route; routeOverrides[index]={ w:row.querySelector('.route-w').value, h:row.querySelector('.route-h').value }; render(); }))); }
function renderMetrics(c) { $('led-px-width').value=c.ledPxW; $('led-px-height').value=c.ledPxH; const ratioOutput=$('led-screen-ratio'); if(ratioOutput) ratioOutput.textContent=ratio(c.ledW,c.ledH); }
function readPips() { return [...document.querySelectorAll('.pip-card')].map((card,index)=>{const ratioValue=card.querySelector('.pip-target-ratio').value;return { id:card.dataset.id, name:card.querySelector('.pip-name').value.trim() || `PIP ${index+1}`, mode:card.querySelector('.position-mode:checked').value, x:Number(card.querySelector('.pip-x').value)||0, y:Number(card.querySelector('.pip-y').value)||0, w:Number(card.querySelector('.pip-width').value)||0, h:Number(card.querySelector('.pip-height').value)||0, hidden:card.querySelector('.pip-hidden').checked, autoDefault:card.dataset.autoDefault==='true', defaultRatio:Number(card.dataset.defaultRatio)||0, targetRatio:ratioValue==='manual'?0:Number(ratioValue)||0 };}); }
function contentRatioForPip(p) {
  // Only the preset selector may resolve a rounded option value to an exact ratio.
  if (p.targetRatio > 0) {
    const preset = CONTENT_RATIOS.find(item => Math.abs(p.targetRatio - item.value) < 1e-9);
    return preset || {label:ratio(p.targetRatio,1), value:p.targetRatio};
  }
  return {label:ratio(p.w,p.h), value:p.h>0 ? p.w/p.h : 0};
}
function cropForPip(content) {
  const {x,y,w,h,note} = pixelMath.crop(number('source-width'), number('source-height'), content.value);
  return {x,y,w,h,side:note};
}
function maskForPip(target,g) { const empty=target.invalid||!(target.w>0&&target.h>0); if(empty)return {left:0,right:0,top:0,bottom:0,empty:true,hasMask:false}; const left=Math.min(target.w,Math.max(0,-target.x)),right=Math.min(target.w,Math.max(0,target.x+target.w-g.w)),top=Math.min(target.h,Math.max(0,-target.y)),bottom=Math.min(target.h,Math.max(0,target.y+target.h-g.h)); return {left,right,top,bottom,empty:false,hasMask:left>0||right>0||top>0||bottom>0}; }
function outputForPip(p,c,g) {
  const content = contentRatioForPip(p);
  const size = p.targetRatio > 0 ? fitSize(c,content.value) : p;
  const ready = c.ledW>0 && c.ledH>0 && size.w>0 && size.h>0;
  const w = ready ? evenRound(g.w*size.w/c.ledW) : 0;
  const h = ready ? evenRound(g.h*size.h/c.ledH) : 0;
  const x = ready ? evenRound(p.mode==='center' ? (g.w-w)/2 : p.mode==='right' ? g.w-w : g.w*p.x/c.ledW) : 0;
  const y = ready ? evenRound(p.mode==='center' ? (g.h-h)/2 : g.h*p.y/c.ledH) : 0;
  const output = {...p, physicalW:size.w, physicalH:size.h,
    ledPxW:Math.round(size.w*c.pixelsPerMeter), ledPxH:Math.round(size.h*c.pixelsPerMeter),
    content,x,y,w,h,crop:cropForPip(content),invalid:!ready || !w || !h};
  const mask = maskForPip(output,g);
  return {...output,mask,overflow:mask.hasMask};
}
function updatePipCards(outputs) { document.querySelectorAll('.pip-card').forEach((card,index)=> { const o=outputs[index]; if(!o)return; card.querySelector('.pip-x').disabled=o.mode==='center'||o.mode==='right'; card.querySelector('.pip-y').disabled=o.mode==='center'; card.querySelector('.pip-ratio').textContent=`实际比例 ${ratio(o.physicalW,o.physicalH)} · 内容按 ${o.content.label}`; card.querySelector('.pip-led-pixels').textContent=`LED 像素 ${fmt(o.ledPxW)} × ${fmt(o.ledPxH)} px`; const note=card.querySelector('.pip-validation'); note.textContent=o.invalid?'请先输入有效的 LED 与 PIP 尺寸':o.overflow?'窗口超出 LED 边界，07 将计算可见 MASK':''; note.classList.toggle('invalid',o.invalid); note.classList.toggle('overflow',o.overflow); }); }
function renderConsoleResults(outputs) { const markup=outputs.map((o,i)=>`<article class="console-result-card"><div class="console-result-heading"><strong>${escapeHtml(o.name)}</strong><button class="copy-row" data-index="${i}">复制</button></div><div class="console-result-values"><span>X <b>${fmt(o.x)}</b></span><span>Y <b>${fmt(o.y)}</b></span><span>W <b>${fmt(o.w)}</b></span><span>H <b>${fmt(o.h)}</b></span></div><small>${fmt(o.physicalW,1)} × ${fmt(o.physicalH,1)} m · ${o.mode==='center'?'自动居中':o.mode==='right'?'右侧对齐':'手动定位'}</small></article>`).join('') || '<p class="empty-state">暂无显示中的 PIP 窗口。</p>'; ['crop-console-results','mask-console-results'].forEach(id=>{const el=$(id);if(el)el.innerHTML=markup;}); $('result-count').textContent=`${outputs.length} 个窗口`; document.querySelectorAll('.copy-row').forEach(btn=>btn.addEventListener('click',()=>copyOne(outputs[Number(btn.dataset.index)]))); }
function renderCropResults(outputs) { const source=`${fmt(number('source-width'))} × ${fmt(number('source-height'))} px`; $('crop-results').innerHTML=outputs.map(o=>`<article class="crop-result-card"><div class="crop-result-heading"><strong>${escapeHtml(o.name)}</strong><span>${o.crop.side}</span></div><div class="crop-result-values"><div><span>X</span><b>${fmt(o.crop.x)}</b></div><div><span>Y</span><b>${fmt(o.crop.y)}</b></div><div><span>W</span><b>${fmt(o.crop.w)}</b></div><div><span>H</span><b>${fmt(o.crop.h)}</b></div></div><small>源 ${source} · 内容 ${o.content.label}</small></article>`).join('') || '<p class="empty-state">暂无显示中的 PIP 窗口。</p>'; }
function fmtMask(value) { const v=Math.abs(value)<0.0001?0:value; return Number(v).toLocaleString('zh-CN',{minimumFractionDigits:Number.isInteger(v)?0:1,maximumFractionDigits:1}); }
function renderFixedSourceResults(outputs) { const el=$('fixed-source-results'); if(!el)return; el.innerHTML=outputs.map(o=>{const m=o.mask;if(m.empty)return `<article class="fixed-source-card mask-status-card"><div class="fixed-source-heading"><strong>${escapeHtml(o.name)}</strong><span>等待 PIP 尺寸</span></div><div class="mask-status-message">输入有效的 LED 与 PIP 尺寸后显示 MASK</div></article>`;const values=[['mask 左',m.left,o.w],['mask 右',m.right,o.w],['mask 上',m.top,o.h],['mask 下',m.bottom,o.h]];return `<article class="fixed-source-card mask-status-card${m.hasMask?' has-mask':''}"><div class="fixed-source-heading"><strong>${escapeHtml(o.name)}</strong><span>${m.hasMask?'存在 LED 边界 MASK':'完整可见，无 MASK'}</span></div><div class="fixed-source-values">${values.map(([label,value,total])=>`<div class="mask-value${value>0?' is-active':''}"><span>${label}</span><b>${fmt(value)} px</b><small>${pct(value,total)}</small></div>`).join('')}</div><small class="fixed-source-meta">基准 ${fitBasisLabel()} · 完整控台 PIP ${fmt(o.w)} × ${fmt(o.h)} px</small></article>`;}).join('') || '<p class="empty-state">暂无显示中的 PIP 窗口。</p>'; }
function ceilEven(value) {
  // A multiply after division can put an exact even size one ULP above the integer.
  return 2 * Math.ceil((value - Number.EPSILON * value) / 2);
}
function renderSourceScaleAdvice(outputs) { const el=$('source-scale-advice'); if(!el)return; const sourceW=Math.max(1,number('source-width')),sourceH=Math.max(1,number('source-height')),valid=outputs.filter(o=>o.w>0&&o.h>0); el.classList.remove('needs-scale'); if(!valid.length){el.textContent='暂无显示中的 PIP 窗口，已暂停输入源放大建议。';return;} const scale=Math.max(1,...valid.flatMap(o=>[o.w/sourceW,o.h/sourceH])); if(scale<=1){el.textContent='当前输入源尺寸足够，无需放大。';return;} const recommendedW=ceilEven(sourceW*scale),recommendedH=ceilEven(sourceH*scale); el.classList.add('needs-scale'); el.textContent=`需要放大输入源：建议等比放大 ${fmt(scale,3)}× 至 ${fmt(recommendedW)} × ${fmt(recommendedH)} px。`; }
function escapeHtml(text) { const d=document.createElement('div'); d.textContent=text; return d.innerHTML; }
function renderScreen(outputs,c,g,routeList,options={}) {
  const el=options.element||$('screen-canvas'),wrap=el.parentElement;
  const visible=outputs.filter(o=>!o.invalid&&!o.hidden);
  const minX=Math.min(0,...visible.map(o=>o.x));
  const minY=Math.min(0,...visible.map(o=>o.y));
  const maxX=Math.max(g.w,...visible.map(o=>o.x+o.w));
  const maxY=Math.max(g.h,...visible.map(o=>o.y+o.h));
  const unionW=Math.max(1,maxX-minX),unionH=Math.max(1,maxY-minY);
  const wrapStyle=window.getComputedStyle(wrap);
  const usableW=options.quick?900:Math.max(210,wrap.clientWidth-(parseFloat(wrapStyle.paddingLeft)||0)-(parseFloat(wrapStyle.paddingRight)||0));
  const scale=Math.min(Math.min(options.maxWidth||680,usableW)/unionW,(options.maxHeight||380)/unionH);
  const stageW=Math.max(1,unionW*scale),stageH=Math.max(1,unionH*scale);
  const canvasX=(0-minX)*scale,canvasY=(0-minY)*scale;
  const canvasW=g.w*scale,canvasH=g.h*scale;
  el.style.width=`${stageW}px`;
  el.style.height=`${stageH}px`;

  const colX=[0];
  g.colWidths.reduce((a,v)=>{colX.push(a+v);return a+v},0);
  const rowY=[0];
  g.rowHeights.reduce((a,v)=>{rowY.push(a+v);return a+v},0);

  let overflowHtml='';
  let visibleHtml='';
  visible.forEach((o,i)=>{
    const name=escapeHtml(o.name||`PIP ${i+1}`);
    const intersection={
      left:Math.max(0,o.x),
      top:Math.max(0,o.y),
      right:Math.min(g.w,o.x+o.w),
      bottom:Math.min(g.h,o.y+o.h)
    };
    const hasIntersection=intersection.right>intersection.left&&intersection.bottom>intersection.top;
    if(o.overflow){
      overflowHtml+=`<div class="pip-overflow-box${options.activeId&&o.id!==options.activeId?' is-preview-dimmed':''}${options.activeId===o.id?' is-preview-current':''}" data-preview-pip="${o.id}" style="left:${(o.x-minX)*scale}px;top:${(o.y-minY)*scale}px;width:${o.w*scale}px;height:${o.h*scale}px">${hasIntersection?'':`<span>${name}</span>`}</div>`;
    }
    if(hasIntersection){
      visibleHtml+=`<div class="pip-visible-box${options.activeId&&o.id!==options.activeId?' is-preview-dimmed':''}${options.activeId===o.id?' is-preview-current':''}" data-preview-pip="${o.id}" style="left:${(intersection.left-minX)*scale}px;top:${(intersection.top-minY)*scale}px;width:${(intersection.right-intersection.left)*scale}px;height:${(intersection.bottom-intersection.top)*scale}px"><span>${name}</span></div>`;
    }
  });

  const routesHtml=routeList.map((r,i)=>{
    const col=i%c.cols,row=Math.floor(i/c.cols);
    return `<div class="route-box" style="left:${colX[col]/g.w*100}%;top:${rowY[row]/g.h*100}%;width:${r.w/g.w*100}%;height:${r.h/g.h*100}%"><span class="route-label">OUT ${i+1}</span></div>`;
  }).join('');
  el.innerHTML=`${overflowHtml}<div class="control-canvas" style="left:${canvasX}px;top:${canvasY}px;width:${canvasW}px;height:${canvasH}px"></div>${visibleHtml}<div class="route-canvas" style="left:${canvasX}px;top:${canvasY}px;width:${canvasW}px;height:${canvasH}px">${routesHtml}</div>`;
}
function pipSnapshot() {
  const c=config(),list=routes(c),g=canvasGeometry(c,list);
  return {c,list,g,outputs:readPips().map(p=>outputForPip(p,c,g)).filter(o=>!o.hidden&&!o.invalid)};
}
function ensureActiveQuickPip(outputs) {
  if(!outputs.some(o=>o.id===activeQuickPipId))activeQuickPipId=outputs[0]?.id||null;
  return outputs.find(o=>o.id===activeQuickPipId)||null;
}
function pipTestCardSvg(sourceW,sourceH) {
  const w=Math.max(1,sourceW),h=Math.max(1,sourceH),m=Math.min(w,h),r=m*.22,cornerR=m*.055;
  let grid='';
  for(let i=1;i<10;i+=1)grid+=`<path d="M ${w*i/10} 0 V ${h} M 0 ${h*i/10} H ${w}"/>`;
  const bars=['#fff','#f4e54b','#27d1dd','#38d477','#d64cdd','#e24a43','#315be8','#111'];
  const edge=`<g class="tc-edge"><rect x="2" y="2" width="${w-4}" height="${h-4}"/>${Array.from({length:11},(_,i)=>`<path d="M${w*i/10} 0v${h*.025}M${w*i/10} ${h}v-${h*.025}"/>`).join('')}${Array.from({length:11},(_,i)=>`<path d="M0 ${h*i/10}h${w*.015}M${w} ${h*i/10}h-${w*.015}"/>`).join('')}</g>`;
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><rect width="${w}" height="${h}" fill="#25282c"/><g class="tc-grid">${grid}</g><g class="tc-diagonal"><path d="M0 0L${w} ${h}M${w} 0L0 ${h}"/></g><g class="tc-bars">${bars.map((color,i)=>`<rect x="${w*i/bars.length}" y="0" width="${w/bars.length+1}" height="${h*.095}" fill="${color}"/>`).join('')}</g><g class="tc-circles"><circle cx="${w/2}" cy="${h/2}" r="${r}"/><circle cx="${w*.1}" cy="${h*.16}" r="${cornerR}"/><circle cx="${w*.9}" cy="${h*.16}" r="${cornerR}"/><circle cx="${w*.1}" cy="${h*.84}" r="${cornerR}"/><circle cx="${w*.9}" cy="${h*.84}" r="${cornerR}"/></g><g class="tc-cross"><path d="M${w/2} ${h*.18}V${h*.82}M${w*.32} ${h/2}H${w*.68}"/><circle cx="${w/2}" cy="${h/2}" r="${m*.018}"/></g>${edge}<text x="${w/2}" y="${h*.965}" text-anchor="middle">${fmt(w)} × ${fmt(h)} · TEST CARD</text></svg>`;
}
function pipPreviewSize(ratioValue) {
  const safeRatio=Number.isFinite(ratioValue)&&ratioValue>0?ratioValue:16/9;
  let w=900,h=w/safeRatio;
  if(h>600){h=600;w=h*safeRatio;}
  return {w:Math.max(1,w),h:Math.max(1,h)};
}
function renderCropQuickCanvas(el,output) {
  if(!output||output.crop.w<=0||output.crop.h<=0){el.style.width='420px';el.style.height='240px';el.innerHTML='<p class="pip-quick-empty">暂无可预览的PIP</p>';return;}
  const sourceW=Math.max(1,number('source-width')),sourceH=Math.max(1,number('source-height'));
  const size=pipPreviewSize(output.crop.w/output.crop.h);
  const displayW=size.w*sourceW/output.crop.w,displayH=size.h*sourceH/output.crop.h;
  const left=-size.w*output.crop.x/output.crop.w,top=-size.h*output.crop.y/output.crop.h;
  el.style.width=`${size.w}px`;el.style.height=`${size.h}px`;
  el.innerHTML=`<div class="pip-test-frame is-crop" data-preview-pip="${output.id}"><div class="layer-testcard-source" style="left:${left}px;top:${top}px;width:${displayW}px;height:${displayH}px">${pipTestCardSvg(sourceW,sourceH)}</div><span class="pip-preview-badge">${escapeHtml(output.name)} · X ${fmt(output.crop.x)} / Y ${fmt(output.crop.y)} / W ${fmt(output.crop.w)} / H ${fmt(output.crop.h)}</span></div>`;
}
function renderMaskQuickCanvas(el,output) {
  if(!output||output.w<=0||output.h<=0){el.style.width='420px';el.style.height='240px';el.innerHTML='<p class="pip-quick-empty">暂无可预览的PIP</p>';return;}
  const sourceW=Math.max(1,number('source-width')),sourceH=Math.max(1,number('source-height'));
  const size=pipPreviewSize(output.w/output.h),cover=Math.max(size.w/sourceW,size.h/sourceH);
  const displayW=sourceW*cover,displayH=sourceH*cover,left=(size.w-displayW)/2,top=(size.h-displayH)/2,m=output.mask;
  const overlays=[
    ['left','左',m.left,0,0,m.left/output.w*size.w,size.h],
    ['right','右',m.right,size.w-m.right/output.w*size.w,0,m.right/output.w*size.w,size.h],
    ['top','上',m.top,0,0,size.w,m.top/output.h*size.h],
    ['bottom','下',m.bottom,0,size.h-m.bottom/output.h*size.h,size.w,m.bottom/output.h*size.h]
  ].filter(item=>item[2]>0).map(([side,label,value,x,y,w,h])=>`<div class="pip-mask-overlay is-${side}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"><span>MASK ${label} ${fmt(value)} px</span></div>`).join('');
  el.style.width=`${size.w}px`;el.style.height=`${size.h}px`;
  el.innerHTML=`<div class="pip-test-frame is-mask" data-preview-pip="${output.id}"><div class="layer-testcard-source" style="left:${left}px;top:${top}px;width:${displayW}px;height:${displayH}px">${pipTestCardSvg(sourceW,sourceH)}</div>${overlays}<span class="pip-preview-badge">${escapeHtml(output.name)} · 完整PIP ${fmt(output.w)} × ${fmt(output.h)} px</span></div>`;
}
function syncPipQuickControls(outputs,active) {
  document.querySelectorAll('[data-pip-preview-mode]').forEach(button=>{const selected=button.dataset.pipPreviewMode===pipQuickMode;button.classList.toggle('is-active',selected);button.setAttribute('aria-pressed',String(selected));});
  $('pip-quick-current-name').textContent=active?.name||'尚未选择 PIP';
  $('pip-quick-selector').innerHTML=outputs.length?outputs.map(o=>`<button type="button" data-quick-pip="${o.id}" class="${o.id===activeQuickPipId?'is-active':''}">${escapeHtml(o.name)}</button>`).join(''):'<span>暂无显示中的 PIP</span>';
  $('pip-quick-selector').querySelectorAll('[data-quick-pip]').forEach(button=>button.addEventListener('click',()=>{activeQuickPipId=button.dataset.quickPip;renderPipQuickCanvas();requestAnimationFrame(fitPipQuickPreview);}));
}
function renderPipQuickCanvas() {
  if(!pipQuickOpen)return;
  const snapshot=pipSnapshot(),active=ensureActiveQuickPip(snapshot.outputs),el=$('pip-quick-screen-canvas');
  if(pipQuickMode==='map')renderScreen(snapshot.outputs,snapshot.c,snapshot.g,snapshot.list,{element:el,quick:true,maxWidth:900,maxHeight:600,activeId:activeQuickPipId});
  else if(pipQuickMode==='crop')renderCropQuickCanvas(el,active);
  else renderMaskQuickCanvas(el,active);
  const transform=$('pip-quick-preview-transform');
  transform.style.width=el.style.width;transform.style.height=el.style.height;
  syncPipQuickControls(snapshot.outputs,active);
}
function applyPipQuickTransform() {$('pip-quick-preview-transform').style.transform=`translate(${pipQuickPanX}px,${pipQuickPanY}px) scale(${pipQuickZoom})`;}
function fitPipQuickPreview() {
  if(!pipQuickOpen)return;
  renderPipQuickCanvas();
  const viewport=$('pip-quick-preview-viewport'),canvas=$('pip-quick-screen-canvas');
  const vw=Math.max(1,viewport.clientWidth),vh=Math.max(1,viewport.clientHeight),w=Math.max(1,canvas.offsetWidth),h=Math.max(1,canvas.offsetHeight);
  const fit=Math.min((vw-20)/w,(vh-20)/h);
  pipQuickZoom=Math.max(.1,Math.min(8,fit));pipQuickPanX=(vw-w*pipQuickZoom)/2;pipQuickPanY=(vh-h*pipQuickZoom)/2;applyPipQuickTransform();
}
function focusPipQuickPreview() {
  if(!pipQuickOpen)return;
  if(pipQuickMode!=='map'){fitPipQuickPreview();return;}
  const viewport=$('pip-quick-preview-viewport'),canvas=$('pip-quick-screen-canvas');
  const nodes=[...canvas.querySelectorAll('[data-preview-pip]')].filter(node=>node.dataset.previewPip===activeQuickPipId);
  if(!nodes.length){fitPipQuickPreview();return;}
  const left=Math.min(...nodes.map(node=>node.offsetLeft)),top=Math.min(...nodes.map(node=>node.offsetTop));
  const right=Math.max(...nodes.map(node=>node.offsetLeft+node.offsetWidth)),bottom=Math.max(...nodes.map(node=>node.offsetTop+node.offsetHeight));
  const targetW=Math.max(1,right-left),targetH=Math.max(1,bottom-top);
  pipQuickZoom=Math.max(.1,Math.min(8,Math.min(viewport.clientWidth*.78/targetW,viewport.clientHeight*.68/targetH)));
  pipQuickPanX=viewport.clientWidth/2-(left+targetW/2)*pipQuickZoom;pipQuickPanY=viewport.clientHeight/2-(top+targetH/2)*pipQuickZoom;applyPipQuickTransform();
}
function openPipQuickPreview() {
  if (pipQuickOpen) return;
  document.activeElement?.blur();
  pipQuickScrollY=window.scrollY;pipQuickOpen=true;$('pip-quick-preview').hidden=false;document.body.classList.add('pip-quick-preview-open');
  $('pip-quick-preview-close').focus({preventScroll:true});
  renderPipQuickCanvas();requestAnimationFrame(fitPipQuickPreview);
}
function closePipQuickPreview() {
  if(!pipQuickOpen)return;
  pipQuickPointers.clear();
  pipQuickGesture=null;
  pipQuickOpen=false;$('pip-quick-preview').hidden=true;document.body.classList.remove('pip-quick-preview-open');window.scrollTo(0,pipQuickScrollY);
  $('pip-mobile-preview-button').focus({preventScroll:true});
}
function fitBasisLabel() { return $('pip-fit-basis').selectedOptions[0]?.textContent||'自动完整放入'; }
function fitSize(c,value) { if(!(c.ledW>0&&c.ledH>0&&value>0))return {w:0,h:0}; const basis=$('pip-fit-basis').value; let w,h;if(basis==='width'){w=c.ledW;h=w/value;}else if(basis==='height'){h=c.ledH;w=h*value;}else{h=Math.min(c.ledH,c.ledW/value);w=h*value;}return {w,h}; }
function updateFitBasisNote(){const notes={auto:'窗口完整放入 LED，自动选择宽度或高度作为限制边。',width:'所有比例窗口按 LED 宽度铺满；高度保持目标比例，可能上下超出。',height:'所有比例窗口按 LED 高度铺满；宽度保持目标比例，可能左右超出。'};$('pip-fit-basis-note').textContent=notes[$('pip-fit-basis').value]||notes.auto;}
function syncRatioPips(c) { document.querySelectorAll('.pip-card').forEach(card=>{const select=card.querySelector('.pip-target-ratio'),value=select.value==='manual'?0:Number(select.value)||0;if(!(value>0))return;const size=fitSize(c,contentRatioForPip({targetRatio:value}).value);card.querySelector('.pip-width').value=Number(size.w.toFixed(1));card.querySelector('.pip-height').value=Number(size.h.toFixed(1));}); updateFitBasisNote(); }
function render() { const c=config(); syncRatioPips(c); const list=routes(c); const g=canvasGeometry(c,list); $('canvas-size').textContent=`${fmt(g.w)} × ${fmt(g.h)} px`; $('canvas-ratio').textContent=`控台画布比例 ${ratio(g.w,g.h)}`; renderMetrics(c); const outputs=readPips().map(p=>outputForPip(p,c,g)),visibleOutputs=outputs.filter(o=>!o.hidden); updatePipCards(outputs); renderConsoleResults(visibleOutputs); renderCropResults(visibleOutputs); renderFixedSourceResults(visibleOutputs); renderSourceScaleAdvice(visibleOutputs); renderScreen(outputs,c,g,list); pips=readPips(); if(pipQuickOpen)renderPipQuickCanvas(); }
function defaultPipForRatio(label, value, options={}) { const c=config(); const size=fitSize(c,value); return { name:`${label} 窗口`, mode:'center', x:0, y:0, w:size.w, h:size.h, hidden:Boolean(options.hidden), collapsed:Boolean(options.collapsed), autoDefault:true, defaultRatio:value, targetRatio:value }; }
function initializeDefaultPipsWhenReady() { const c=config(); if(defaultPipsInitialized||!(c.ledW>0&&c.ledH>0))return; document.querySelectorAll('.pip-card[data-auto-default="true"]').forEach(card=>{const value=Number(card.querySelector('.pip-target-ratio').value);if(!(value>0))return;const size=fitSize(c,contentRatioForPip({targetRatio:value}).value);card.querySelector('.pip-x').value=0;card.querySelector('.pip-y').value=0;card.querySelector('.pip-width').value=Number(size.w.toFixed(1));card.querySelector('.pip-height').value=Number(size.h.toFixed(1));card.querySelector('.position-mode[value="center"]').checked=true;}); defaultPipsInitialized=true; }
function applyPipRatioState(card,value){const ratioValue=Number(value)||0,locked=ratioValue>0,width=card.querySelector('.pip-width'),height=card.querySelector('.pip-height');card.classList.toggle('is-live-sized',locked);width.readOnly=locked;height.readOnly=locked;width.setAttribute('aria-readonly',String(locked));height.setAttribute('aria-readonly',String(locked));card.querySelector('.pip-width-label').textContent=locked?'实时宽度':'实际宽度';card.querySelector('.pip-height-label').textContent=locked?'实时高度':'实际高度';}
function addPip(data={}) { const fragment=$('pip-template').content.cloneNode(true); const card=fragment.querySelector('.pip-card'); card.dataset.id=crypto.randomUUID(); card.dataset.autoDefault=data.autoDefault?'true':'false';card.dataset.defaultRatio=data.defaultRatio||''; const radioName=`mode-${card.dataset.id}`; card.querySelectorAll('.position-mode').forEach(r=>{r.name=radioName; if((data.mode||'center')===r.value)r.checked=true;}); const set=(selector,value)=>{if(value!==undefined)card.querySelector(selector).value=value}; set('.pip-name',data.name);set('.pip-x',data.x);set('.pip-y',data.y);set('.pip-width',data.w);set('.pip-height',data.h); const ratioSelect=card.querySelector('.pip-target-ratio'),targetRatio=Number(data.targetRatio??data.liveRatio??data.defaultRatio)||0;if(targetRatio>0){ratioSelect.value=String([...ratioSelect.options].map(o=>o.value).find(v=>v!=='manual'&&Math.abs(Number(v)-targetRatio)<0.001)||'1.7777777778');}else{ratioSelect.value='manual';}applyPipRatioState(card,ratioSelect.value);ratioSelect.addEventListener('change',()=>{applyPipRatioState(card,ratioSelect.value);card.dataset.autoDefault='false';render();}); card.querySelector('.pip-hidden').checked=Boolean(data.hidden); if(data.collapsed){card.classList.add('collapsed');card.querySelector('.toggle-pip').textContent='展开';} const markManual=()=>{card.dataset.autoDefault='false';render();}; card.querySelector('.pip-name').addEventListener('input',render);card.querySelector('.pip-hidden').addEventListener('change',render);card.querySelectorAll('.pip-x,.pip-y,.pip-width,.pip-height').forEach(i=>i.addEventListener('input',markManual)); card.querySelectorAll('.position-mode').forEach(i=>i.addEventListener('change',markManual)); card.querySelector('.toggle-pip').addEventListener('click',()=>{card.classList.toggle('collapsed');card.querySelector('.toggle-pip').textContent=card.classList.contains('collapsed')?'展开':'收起';}); card.querySelector('.remove-pip').addEventListener('click',()=>{card.remove();render();}); $('pip-list').append(card); render(); }
function copyText(text, success='已复制') { navigator.clipboard?.writeText(text).then(()=>{const original=document.title;document.title=success;setTimeout(()=>document.title=original,900);}).catch(()=>window.prompt('请复制以下内容：',text)); }
function maskText(o) { const m=o.mask;if(m.empty)return 'LED 可见 MASK：等待 PIP 尺寸';return `LED 可见 MASK：左 ${m.left}px (${pct(m.left,o.w)}) / 右 ${m.right}px (${pct(m.right,o.w)}) / 上 ${m.top}px (${pct(m.top,o.h)}) / 下 ${m.bottom}px (${pct(m.bottom,o.h)})`; }
function copyOne(o) { copyText(`${o.name}\n换算基准: ${fitBasisLabel()}\n控台 PIP: X ${o.x}px / Y ${o.y}px / W ${o.w}px / H ${o.h}px\n输入源裁切: X ${o.crop.x}px / Y ${o.crop.y}px / W ${o.crop.w}px / H ${o.crop.h}px\n${maskText(o)}`); }
function exportText() { const c=config(), list=routes(c),g=canvasGeometry(c,list); return readPips().map(p=>outputForPip(p,c,g)).filter(o=>!o.hidden).map(o=>`${o.name}\t基准: ${fitBasisLabel()}\tPIP: X ${o.x}\tY ${o.y}\tW ${o.w}\tH ${o.h}\t源裁切: X ${o.crop.x}\tY ${o.crop.y}\tW ${o.crop.w}\tH ${o.crop.h}\t${maskText(o)}`).join('\n'); }
function currentPreset() { return { name:`LED ${$('led-width').value}×${$('led-height').value}m`, fields:Object.fromEntries(fields.map(id=>[id,$(id).value])), routes:routes(config()).map(row=>({w:row.w,h:row.h})), pips:readPips() }; }
function savedPresets() { try{return JSON.parse(localStorage.getItem(STORAGE_KEY)||'[]')}catch{return[]} }
function renderPresets() { const all=savedPresets(),el=$('preset-list'); el.innerHTML=all.length?all.map((p,i)=>`<div class="preset-item"><strong>${escapeHtml(p.name)}</strong><button data-load="${i}">载入</button><button class="delete" data-delete="${i}">删除</button></div>`).join(''):'<p class="empty-state">尚未保存方案。</p>'; el.querySelectorAll('[data-load]').forEach(b=>b.addEventListener('click',()=>loadPreset(all[b.dataset.load])));el.querySelectorAll('[data-delete]').forEach(b=>b.addEventListener('click',()=>{all.splice(b.dataset.delete,1);localStorage.setItem(STORAGE_KEY,JSON.stringify(all));renderPresets();})); }
function savePreset() { const p=currentPreset(); const name=window.prompt('方案名称：',p.name); if(!name)return; p.name=name; const all=savedPresets(); all.push(p);localStorage.setItem(STORAGE_KEY,JSON.stringify(all));renderPresets(); }
function loadPreset(p) { $('pip-fit-basis').value='auto';Object.entries(p.fields||{}).forEach(([id,value])=>{if($(id))$(id).value=value}); routeOverrides=Object.fromEntries((p.routes||[]).map((route,i)=>[i,route])); routesExpanded=true; renderRouteOverrides(config()); $('pip-list').innerHTML='';defaultPipsInitialized=true;(p.pips||[]).forEach(addPip);if(!p.pips?.length)addPip({name:'PIP 1',mode:'center',targetRatio:16/9});render(); }
fields.forEach(id=>{ const input=$(id); const update=()=>{ if(['output-cols','output-rows','route-width','route-height'].includes(id)) renderRouteOverrides(config()); if(['led-width','led-height'].includes(id))initializeDefaultPipsWhenReady(); render(); }; input.addEventListener('input',update); input.addEventListener('change',update); });
$('toggle-routes').addEventListener('click',()=>{routesExpanded=!routesExpanded;renderRouteOverrides(config());}); $('add-pip').addEventListener('click',()=>addPip({name:`PIP ${document.querySelectorAll('.pip-card').length+1}`,mode:'center',targetRatio:16/9})); const copyAllButton=$('copy-all'); if(copyAllButton)copyAllButton.addEventListener('click',()=>copyText(exportText())); $('save-preset').addEventListener('click',savePreset);
$('restore-defaults').addEventListener('click',()=>{if(!window.confirm('确定还原 01–07 的全部调整数据吗？已保存的常用方案不会受影响。'))return; fields.forEach(id=>{const input=$(id);input.value=input.tagName==='SELECT'?(input.querySelector('option[selected]')?.value||input.options[0].value):input.defaultValue;}); routeOverrides={};routesExpanded=false;defaultPipsInitialized=false;renderRouteOverrides(config());$('pip-list').innerHTML='';addPip(defaultPipForRatio('16:9',16/9));addPip(defaultPipForRatio('4:3',4/3,{hidden:true,collapsed:true}));render();});
const fixedSourceToggle=$('fixed-source-toggle'),fixedSourceResults=$('fixed-source-results'); if(fixedSourceToggle&&fixedSourceResults){const setFixedSourceCollapsed=(collapsed)=>{fixedSourceResults.classList.toggle('is-mobile-collapsed',collapsed);fixedSourceToggle.textContent=collapsed?'展开 PIP MASK 数值':'收起 PIP MASK 数值';fixedSourceToggle.setAttribute('aria-expanded',String(!collapsed));};setFixedSourceCollapsed(true);fixedSourceToggle.addEventListener('click',()=>setFixedSourceCollapsed(!fixedSourceResults.classList.contains('is-mobile-collapsed')));}
document.querySelectorAll('[data-setup-panel]').forEach((panel)=>{ const button=panel.querySelector('.toggle-setup'); const setCollapsed=(collapsed)=>{panel.classList.toggle('collapsed',collapsed);button.textContent=collapsed?'展开':'收起';button.setAttribute('aria-expanded',String(!collapsed));}; setCollapsed(window.matchMedia('(max-width: 640px)').matches); button.addEventListener('click',()=>setCollapsed(!panel.classList.contains('collapsed'))); });
document.querySelectorAll('[data-collapsible-panel]').forEach((panel)=>{ const button=panel.querySelector('.toggle-panel'); const setCollapsed=(collapsed)=>{panel.classList.toggle('collapsed',collapsed);button.textContent=collapsed?'展开':'收起';button.setAttribute('aria-expanded',String(!collapsed));}; setCollapsed(panel.hasAttribute('data-collapse-mobile')&&window.matchMedia('(max-width: 640px)').matches); button.addEventListener('click',()=>setCollapsed(!panel.classList.contains('collapsed'))); });
$('pip-mobile-preview-button').addEventListener('click',openPipQuickPreview);
document.querySelectorAll('[data-pip-preview-mode]').forEach(button=>button.addEventListener('click',()=>{pipQuickMode=button.dataset.pipPreviewMode;renderPipQuickCanvas();requestAnimationFrame(fitPipQuickPreview);}));
$('pip-quick-preview-close').addEventListener('click',closePipQuickPreview);
$('pip-preview-fit').addEventListener('click',fitPipQuickPreview);
$('pip-preview-focus').addEventListener('click',focusPipQuickPreview);
$('pip-quick-preview').addEventListener('click',event=>{if(event.target===$('pip-quick-preview'))closePipQuickPreview();});
document.addEventListener('keydown',event=>{
  if(!pipQuickOpen || event.isComposing)return;
  if(event.key==='Escape')closePipQuickPreview();
  if(event.key!=='Tab')return;
  const first=$('pip-quick-preview-close'),last=$('pip-preview-focus');
  if(!$('pip-quick-preview').contains(document.activeElement) || document.activeElement===(event.shiftKey?first:last)){
    event.preventDefault();
    (event.shiftKey?last:first).focus();
  }
});
const pipQuickPointers=new Map();
let pipQuickGesture=null;
const pipPointerDistance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const pipPointerMid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
$('pip-quick-preview-viewport').addEventListener('pointerdown',event=>{const rect=event.currentTarget.getBoundingClientRect(),point={x:event.clientX-rect.left,y:event.clientY-rect.top};event.currentTarget.setPointerCapture(event.pointerId);pipQuickPointers.set(event.pointerId,point);if(pipQuickPointers.size===1)pipQuickGesture={x:point.x,y:point.y,panX:pipQuickPanX,panY:pipQuickPanY};if(pipQuickPointers.size===2){const [a,b]=[...pipQuickPointers.values()],mid=pipPointerMid(a,b);pipQuickGesture={distance:pipPointerDistance(a,b),zoom:pipQuickZoom,worldX:(mid.x-pipQuickPanX)/pipQuickZoom,worldY:(mid.y-pipQuickPanY)/pipQuickZoom};}});
$('pip-quick-preview-viewport').addEventListener('pointermove',event=>{if(!pipQuickPointers.has(event.pointerId))return;const rect=event.currentTarget.getBoundingClientRect(),point={x:event.clientX-rect.left,y:event.clientY-rect.top};pipQuickPointers.set(event.pointerId,point);if(pipQuickPointers.size===1&&pipQuickGesture){pipQuickPanX=pipQuickGesture.panX+point.x-pipQuickGesture.x;pipQuickPanY=pipQuickGesture.panY+point.y-pipQuickGesture.y;}else if(pipQuickPointers.size>=2&&pipQuickGesture){const [a,b]=[...pipQuickPointers.values()],mid=pipPointerMid(a,b);pipQuickZoom=Math.max(.1,Math.min(8,pipQuickGesture.zoom*pipPointerDistance(a,b)/Math.max(1,pipQuickGesture.distance)));pipQuickPanX=mid.x-pipQuickGesture.worldX*pipQuickZoom;pipQuickPanY=mid.y-pipQuickGesture.worldY*pipQuickZoom;}applyPipQuickTransform();});
function endPipQuickPointer(event){pipQuickPointers.delete(event.pointerId);if(pipQuickPointers.size===1){const point=[...pipQuickPointers.values()][0];pipQuickGesture={x:point.x,y:point.y,panX:pipQuickPanX,panY:pipQuickPanY};}else if(!pipQuickPointers.size)pipQuickGesture=null;}
$('pip-quick-preview-viewport').addEventListener('pointerup',endPipQuickPointer);
$('pip-quick-preview-viewport').addEventListener('pointercancel',endPipQuickPointer);
let screenResizeTimer;
window.addEventListener('resize',()=>{clearTimeout(screenResizeTimer);screenResizeTimer=setTimeout(()=>{render();if(pipQuickOpen)requestAnimationFrame(fitPipQuickPreview);},80);});
renderRouteOverrides(config()); addPip(defaultPipForRatio('16:9',16/9)); addPip(defaultPipForRatio('4:3',4/3,{hidden:true,collapsed:true})); renderPresets();
