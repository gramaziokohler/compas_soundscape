// Demo recorder: drives the persistent demo Chrome (browser.mjs) with Playwright, captures
// it with the CDP screencast, records the page's Web Audio output (audio-tap.mjs), draws a
// presentation cursor in the page and logs every action to events.json so the HyperFrames
// edit can zoom on it and place captions.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from './browser.mjs';
import { CAPTURE, CURSOR, MOTION } from './config.mjs';
import { encodeFrames } from './encode.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * Starts the browser on `url` and returns the recording API. Nothing is captured until
 * `start()`; `stop()` writes <outDir>/<take>.mp4, <take>.wav and <take>.events.json.
 */
export async function startRecording({ take, url, outDir = 'out/takes' }) {
  const framesDir = join('out', 'frames', take);
  rmSync(framesDir, { recursive: true, force: true });
  mkdirSync(framesDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });

  const { context, page, audio } = await launch({ url, debugPort: false });
  const frames = [];
  const events = [];
  const cursor = { x: CAPTURE.width / 2, y: CAPTURE.height / 2 };
  let t0 = 0;
  let capturing = false;
  const now = () => (performance.now() - t0) / 1000;

  const cdp = await context.newCDPSession(page);
  cdp.on('Page.screencastFrame', async ({ data, sessionId }) => {
    if (capturing) {
      const t = now();
      const file = join(framesDir, `f${String(frames.length).padStart(6, '0')}.jpg`);
      writeFileSync(file, Buffer.from(data, 'base64'));
      frames.push({ file, t });
    }
    await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });

  const log = (type, extra = {}) => {
    const e = { t: +now().toFixed(3), type, ...extra };
    events.push(e);
    return e;
  };
  const center = async (target) => {
    if (Array.isArray(target)) return { x: target[0], y: target[1], box: null };
    await target.waitFor({ state: 'visible', timeout: 120000 });
    const box = await target.boundingBox();
    if (!box) throw new Error('target not visible');
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
  };

  const api = {
    page,
    context,
    log,
    now,
    /** Marks a moment for the edit (captions, zooms, speed changes). */
    mark(label, extra = {}) { return log('mark', { label, ...extra }); },
    async start() {
      await page.mouse.move(cursor.x, cursor.y);
      await cdp.send('Page.startScreencast', {
        format: 'jpeg', quality: CAPTURE.jpegQuality,
        maxWidth: CAPTURE.width, maxHeight: CAPTURE.height, everyNthFrame: 1,
      });
      t0 = performance.now();
      capturing = true;
      audio.pageZero = await page.evaluate(() => window.__demoAudio?.arm() ?? performance.now());
      // Correct for the evaluate round trip: the page stamped its clock roughly halfway.
      audio.pageZero -= (performance.now() - t0) / 2;
      await page.evaluate(() => document.body.getBoundingClientRect());
      log('start');
    },
    /** Stops grabbing frames during a long off-camera wait (the edit cuts it out). */
    async pause(label) {
      log('pause', { label });
      capturing = false;
      await cdp.send('Page.stopScreencast').catch(() => {});
    },
    async resume(label) {
      await cdp.send('Page.startScreencast', {
        format: 'jpeg', quality: CAPTURE.jpegQuality,
        maxWidth: CAPTURE.width, maxHeight: CAPTURE.height, everyNthFrame: 1,
      });
      capturing = true;
      log('resume', { label });
    },
    async hold(ms, label) {
      if (label) log('hold', { label, duration: ms / 1000 });
      await sleep(ms);
    },
    /** Glides the cursor to a locator's centre or to [x, y] along an eased path. */
    async moveTo(target, { duration = MOTION.moveMs } = {}) {
      const to = await center(target);
      const from = { ...cursor };
      const steps = Math.max(2, Math.round(duration / MOTION.stepMs));
      log('move', { from, to: { x: to.x, y: to.y }, duration: duration / 1000 });
      for (let i = 1; i <= steps; i++) {
        const k = easeInOut(i / steps);
        cursor.x = from.x + (to.x - from.x) * k;
        cursor.y = from.y + (to.y - from.y) * k;
        await page.mouse.move(cursor.x, cursor.y);
        await sleep(MOTION.stepMs);
      }
      return to;
    },
    async click(target, label, { button = 'left', duration } = {}) {
      const to = await api.moveTo(target, { duration });
      await sleep(MOTION.preClickMs);
      log('click', { label, x: cursor.x, y: cursor.y, box: to.box, button });
      await page.mouse.down({ button });
      await sleep(CURSOR.pressMs);
      await page.mouse.up({ button });
      await sleep(MOTION.postClickMs);
    },
    async rightClick(target, label) { return api.click(target, label, { button: 'right' }); },
    /** Presses at `from`, drags along an eased path to `to` (locators or [x, y]). */
    async drag(from, to, { label, duration = 1200, button = 'left', modifiers = [] } = {}) {
      const a = await api.moveTo(from);
      const b = await center(to);
      log('drag', { label, from: { x: a.x, y: a.y }, to: { x: b.x, y: b.y }, duration: duration / 1000 });
      for (const m of modifiers) await page.keyboard.down(m);
      await page.mouse.down({ button });
      const steps = Math.max(2, Math.round(duration / MOTION.stepMs));
      for (let i = 1; i <= steps; i++) {
        const k = easeInOut(i / steps);
        cursor.x = a.x + (b.x - a.x) * k;
        cursor.y = a.y + (b.y - a.y) * k;
        await page.mouse.move(cursor.x, cursor.y);
        await sleep(MOTION.stepMs);
      }
      await page.mouse.up({ button });
      for (const m of modifiers) await page.keyboard.up(m);
      await sleep(MOTION.postClickMs);
    },
    /** Drags a range input's thumb from its current value toward `fraction` (0..1) of its track. */
    async dragRange(locator, fraction, { label, duration = 1100 } = {}) {
      await locator.waitFor({ state: 'visible', timeout: 60000 });
      const r = await locator.evaluate((el) => {
        const b = el.getBoundingClientRect();
        const min = +el.min || 0, max = +el.max || 100, v = +el.value;
        return { x: b.x, y: b.y + b.height / 2, w: b.width, k: (v - min) / (max - min || 1) };
      });
      const pad = 8;
      const at = (k) => [r.x + pad + (r.w - 2 * pad) * k, r.y];
      return api.drag(at(r.k), at(fraction), { label, duration });
    },
    /** Orbits the 3D view: a slow horizontal drag on the canvas. */
    async orbit(dx, dy = 0, { at = [960, 560], duration = 4000, label = 'orbit' } = {}) {
      // The viewer orbits on a right-button drag (left-drag box-selects).
      return api.drag(at, [at[0] + dx, at[1] + dy], { label, duration, button: 'right' });
    },
    async wheel(at, deltaY, { steps = 10, label } = {}) {
      await api.moveTo(at);
      log('wheel', { label, deltaY });
      for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, deltaY / steps); await sleep(30); }
    },
    async type(text, label) {
      const target = await page.evaluate(() => {
        const r = document.activeElement?.getBoundingClientRect();
        return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
      });
      log('type', { label, text, box: target, duration: (text.length * MOTION.typeMs) / 1000 });
      for (const ch of text) {
        await page.keyboard.type(ch);
        await sleep(MOTION.typeMs * (0.6 + Math.random() * 0.8));
      }
    },
    async key(key, label) {
      log('key', { label, key });
      await page.keyboard.press(key);
      await sleep(MOTION.postClickMs);
    },
    /** Waits (while recording) until `locator` is visible; logs how long it took. */
    async waitFor(locator, label, timeout = 600000) {
      const from = now();
      await locator.waitFor({ state: 'visible', timeout });
      log('waited', { label, from, duration: +(now() - from).toFixed(3) });
    },
    async stop() {
      log('end');
      const end = now();
      await page.evaluate(() => window.__demoAudio?.disarm()).catch(() => {});
      await sleep(600); // let the last audio blocks arrive
      capturing = false;
      await cdp.send('Page.stopScreencast').catch(() => {});
      await context.close();
      const base = join(outDir, take);
      writeFileSync(`${base}.frames.json`, JSON.stringify({ end, frames }, null, 1));
      writeFileSync(`${base}.events.json`, JSON.stringify({ width: CAPTURE.width, height: CAPTURE.height, duration: end, events }, null, 2));
      const a = audio.writeWav(`${base}.wav`, end);
      console.log(`[${take}] ${frames.length} frames over ${end.toFixed(1)} s; audio ${a.blocks} blocks from ${a.contexts} context(s), peak ${a.peak.toFixed(3)}`);
      encodeFrames(`${base}.frames.json`, `${base}.mp4`);
      console.log(`[${take}] wrote ${base}.mp4 / .wav / .events.json`);
      return { end };
    },
  };
  return api;
}
