const stageTheme = (() => {
  const key = 'stagepixel-theme-v36';
  const root = document.documentElement;
  let dark = false;
  try { dark = localStorage.getItem(key) === 'dark'; } catch {}
  if (location.hash === '#dark') {
    dark = true;
    try { localStorage.setItem(key,'dark'); history.replaceState(null,'',location.pathname+location.search); } catch {}
  }
  root.dataset.theme = dark ? 'dark' : 'light';
  document.addEventListener('DOMContentLoaded', () => {
    const button = document.getElementById('theme-switch');
    const sheet = document.getElementById('dark-css');
    function sync() {
      root.dataset.theme = dark ? 'dark' : 'light';
      sheet.media = dark ? 'all' : 'not all';
      button.setAttribute('aria-pressed', String(dark));
      button.title = dark ? '切换到浅色模式' : '切换到深色模式';
      button.querySelector('span').textContent = dark ? '浅色' : '深色';
    }
    sync();
    sheet.addEventListener('load', () => {
      if (dark) window.dispatchEvent(new Event('stage-theme'));
    });
    button.onclick = () => {
      dark = !dark;
      sync();
      try { localStorage.setItem(key,root.dataset.theme); } catch {}
      requestAnimationFrame(() => window.dispatchEvent(new Event('stage-theme')));
    };
  });
  return { initialDark: dark };
})();

// Read both v35 lists without rewriting them. Save only to the main list.
const stagePresets = (() => {
  const origin = new WeakMap();
  function read(key) {
    const items = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(items) || items.some(p => !p || typeof p !== 'object')) throw Error('Invalid presets');
    return items;
  }
  function write(key, change) {
    try {
      const list = read(key);
      change(list);
      localStorage.setItem(key,JSON.stringify(list));
    } catch { alert('方案未写入，请检查存储空间或重新载入页面。'); }
  }
  function list(key) {
    return [key,'stagepixel-a-'+key].flatMap(k => {
      try {
        return read(k).map((p,index) => {
          origin.set(p,{k,index,json:JSON.stringify(p)});
          return p;
        });
      } catch { return []; }
    });
  }
  function remove(p) {
    const {k,index,json} = origin.get(p);
    write(k,items => {
      if (JSON.stringify(items[index]) !== json) throw Error('stale');
      items.splice(index,1);
    });
  }
  return {list,remove,add:(k,p)=>write(k,items=>items.push(p)),
    label:p=>p.name+(origin.get(p).k.startsWith('stagepixel-a-')?' · 方案 A':'')};
})();
