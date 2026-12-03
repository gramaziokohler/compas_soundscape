// Init script injected into every page: a presentation cursor with a press state and
// a click ripple, plus hiding dev-only chrome (Next.js dev indicator).
import { CURSOR } from './config.mjs';

export const CURSOR_INIT_SCRIPT = `
(() => {
  const SIZE = ${CURSOR.size};
  const install = () => {
    if (document.getElementById('__demo_cursor')) return;
    const style = document.createElement('style');
    style.textContent = \`
      nextjs-portal { display: none !important; }
      * { cursor: none !important; }
      #__demo_cursor { position: fixed; left: 0; top: 0; width: \${SIZE}px; height: \${SIZE}px;
        pointer-events: none; z-index: 2147483647; transform-origin: 3px 2px;
        transition: transform 90ms ease-out; filter: drop-shadow(0 2px 3px rgba(0,0,0,.35)); }
      #__demo_cursor.down { transform: scale(0.82); }
      .__demo_ripple { position: fixed; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%;
        pointer-events: none; z-index: 2147483646; background: ${CURSOR.rippleColor};
        animation: __demo_ripple ${CURSOR.rippleMs}ms cubic-bezier(.2,.7,.3,1) forwards; }
      @keyframes __demo_ripple { to { transform: scale(4.2); opacity: 0; } }
      #__demo_file { position: fixed; left: 0; top: 0; pointer-events: none; z-index: 2147483646;
        display: none; align-items: center; gap: 10px; padding: 10px 16px 10px 12px; border-radius: 10px;
        background: #fff; color: #111; font: 600 15px/1.2 Inter, system-ui, sans-serif;
        box-shadow: 0 10px 30px rgba(0,0,30,.28), 0 0 0 1px rgba(0,0,0,.06); transform: rotate(-3deg); }
      #__demo_file.on { display: flex; }
      #__demo_file small { display: block; font-weight: 400; color: #666; font-size: 12px; margin-top: 2px; }
    \`;
    document.head.appendChild(style);
    const c = document.createElement('div');
    c.id = '__demo_cursor';
    c.innerHTML = '<svg viewBox="0 0 24 24" width="' + SIZE + '" height="' + SIZE + '"><path d="M3 2 L3 19 L7.6 14.8 L10.6 21.6 L13.4 20.4 L10.5 13.7 L16.8 13.7 Z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(c);
    const f = document.createElement('div');
    f.id = '__demo_file';
    document.documentElement.appendChild(f);
    let x = -100, y = -100;
    const place = () => {
      c.style.left = (x - 3) + 'px'; c.style.top = (y - 2) + 'px';
      f.style.left = (x + 18) + 'px'; f.style.top = (y + 16) + 'px';
    };
    // A file "held" by the cursor, for the drag-and-drop shot.
    window.__demoCursor = {
      setFile(name, meta) {
        if (!name) { f.classList.remove('on'); return; }
        f.innerHTML = '<svg width="30" height="36" viewBox="0 0 30 36"><path d="M3 1h16l8 8v24a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2z" fill="#eef0ff" stroke="#0000ff" stroke-width="1.6"/><path d="M19 1v8h8" fill="none" stroke="#0000ff" stroke-width="1.6"/><text x="14" y="27" font-size="8" font-weight="700" text-anchor="middle" fill="#0000ff" font-family="Inter,sans-serif">3DM</text></svg><div>' + name + '<small>' + (meta || '') + '</small></div>';
        f.classList.add('on');
      },
    };
    addEventListener('mousemove', (e) => { x = e.clientX; y = e.clientY; place(); }, true);
    addEventListener('mousedown', (e) => {
      c.classList.add('down');
      const r = document.createElement('div');
      r.className = '__demo_ripple'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px';
      document.documentElement.appendChild(r);
      setTimeout(() => r.remove(), ${CURSOR.rippleMs + 50});
    }, true);
    addEventListener('mouseup', () => c.classList.remove('down'), true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
})();
`;
