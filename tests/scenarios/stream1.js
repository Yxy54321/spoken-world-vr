// How closely does the screen follow the model while it writes a new object?
// The generator's code is replayed at a set speed (window.__cps characters a second, 400 unless given). For every statement that adds parts:
// when it had fully arrived, and when a build containing its parts was on screen. Wanted: parts on screen within a frame or two of
// their statement arriving, nothing held back until the end, and no second, different build swapped in when the writing stops.
const W = YX.world, M = YX.mind, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const CPS = window.__cps || 400, t0 = performance.now(), T = () => Math.round(performance.now() - t0);
const count = (n) => { let c = 0; const walk = (x) => { if (!x) return; if (x.ch) for (const k of x.ch) walk(k); else c++; }; walk(n); return c; };
const tris = (g) => { let n = 0; if (g) g.traverse((m) => { if (m.isMesh && m.geometry && m.geometry.attributes.position) n += m.geometry.attributes.position.count / 3; }); return Math.round(n); };
const close = (s) => { const st = []; let i = 0, q = null; while (i < s.length) { const c = s[i]; if (q) { if (c === '\\') { i += 2; continue; } if (c === q) q = null; i++; continue; } if (c === '"' || c === "'" || c === '`') { q = c; i++; continue; } if ('([{'.includes(c)) st.push(c); else if (')]}'.includes(c)) st.pop(); i++; } return s + '\n' + st.reverse().map((c) => (c === '(' ? ')' : c === '[' ? ']' : '}')).join(''); };

// drawing is switched off for the measurement: software rendering in the test browser takes about half a second a frame, which would hide the engine's own delay
const R0 = YX.three.renderer.render.bind(YX.three.renderer); YX.three.renderer.render = () => {};
const arrive = []; let text = '', tAsk = 0, tFirstByte = 0, tLastByte = 0;
const S0 = M.sample;
M.sample = async (input, opt) => {
  const s = typeof input === 'string' ? input : input[input.length - 1].content;
  if (!/procedural generator|程序化生成器/.test(s) || !opt || !opt.onText) return S0(input, opt);
  tAsk = T(); const res = await S0(input, Object.assign({}, opt, { onText: undefined })); text = res.text;
  const start = performance.now(); let i = 0; tFirstByte = T();
  while (i < text.length) { await wait(16); i = Math.min(text.length, Math.round(((performance.now() - start) / 1000) * CPS)); arrive.push([T(), i]); opt.onText({ text: text.slice(0, i) }); }
  tLastByte = T(); return res;
};

window.__route = (u) => (/boar/i.test(u) ? '{"op":"invent","type":"sleepy_boar","label":"Sleepy boar","brief":"a sleepy boar","size":[7,13,7],"motion":"none","place":{"front":16}}' : null);
M.commit('add a sleepy boar'); await wait(60);
// what is on screen, sampled every frame: the triangles of the thing being built, and whether it is still a placeholder
const seen = []; let o = null, done = 0, last = -1, kind = '';
const tick = () => { if (!o) o = Array.from(W.objs.values()).find((x) => x.type === '__pending'); if (o) { const building = o.type === '__pending', n = tris(building ? o.pv : o.mesh), k = building ? 'writing' : 'final'; if (n !== last || k !== kind) { seen.push([T(), n, k]); last = n; kind = k; } if (!building && !done) done = T(); } if (!done || T() - done < 600) requestAnimationFrame(tick); };
requestAnimationFrame(tick);
for (let i = 0; i < 1200 && !(done && T() - done > 700); i++) await wait(50);
M.sample = S0;
if (!text) return 'the generator was never asked';

// what could have been on screen, and when: every ';' and line end is a place where the code so far might run. Run each such piece on its
// own (pieces that do not run, such as one cut inside a for(...) header, are skipped) and measure it the way the screen was measured.
const first = text.split('\n')[0], skip = /^\s*\/\/\s*@meta/.test(first) ? first.length + 1 : 0, rows = []; let meta = null, prevParts = 0;
try { meta = JSON.parse(first.replace(/^\s*\/\/\s*@meta\s*/, '')); } catch (e) {}
const dflt = {}; for (const k in (meta && meta.params) || {}) dflt[k] = meta.params[k].d;
for (let pos = skip; pos <= text.length; pos++) {
  const c = text[pos - 1]; if (pos < text.length ? c !== ';' && c !== '\n' : false) continue;
  let parts = null; try { parts = await YX.tryCode(close(text.slice(skip, pos)), dflt, o ? o.seed : 1, 2500); } catch (e) {}
  if (!parts) continue; const n = count(parts.root); if (n <= prevParts) continue;
  const tri = tris(YX.realize(parts.root).group), a = arrive.find((x) => x[1] >= pos), s = seen.find((x) => x[1] >= tri * 0.999);
  rows.push({ line: text.slice(0, pos).split('\n').length, parts: n, added: n - prevParts, tri, at: a ? a[0] : null, on: s ? s[0] : null, as: s ? s[2] : '-' }); prevParts = n;
}
const lag = rows.filter((r) => r.at != null && r.on != null).map((r) => r.on - r.at).sort((a, b) => a - b), med = lag.length ? lag[lag.length >> 1] : null;
const out = ['code: ' + text.length + ' chars, ' + text.split('\n').length + ' lines, replayed at ' + CPS + ' chars/s (' + ((tLastByte - tFirstByte) / 1000).toFixed(1) + ' s of writing)'];
out.push('line  parts(+new)  arrived  on-screen  lag     shown as');
for (const r of rows) out.push(String(r.line).padStart(4) + '  ' + (r.parts + '(+' + r.added + ')').padEnd(11) + '  ' + String(r.at).padStart(6) + '  ' + String(r.on).padStart(8) + '  ' + String(r.on != null && r.at != null ? r.on - r.at : '-').padStart(5) + ' ms  ' + r.as);
out.push('lag from a statement arriving to its parts being on screen: median ' + med + ' ms, worst ' + (lag.length ? lag[lag.length - 1] : null) + ' ms');
out.push('steps whose parts were first seen only in the final object: ' + rows.filter((r) => r.as === 'final').length + ' of ' + rows.length);
out.push('builds drawn while writing: ' + seen.filter((x) => x[2] === 'writing' && x[1] > 0).length + '; last byte at ' + tLastByte + ' ms, final object at ' + done + ' ms (' + (done - tLastByte) + ' ms after the writing stopped)');
const lastW = seen.filter((x) => x[2] === 'writing').pop(), fin = seen.filter((x) => x[2] === 'final').pop();
out.push('triangles in the last build while writing: ' + (lastW ? lastW[1] : 0) + '; in the final object: ' + (fin ? fin[1] : 0));
YX.three.renderer.render = R0;
return out.join('\n');
