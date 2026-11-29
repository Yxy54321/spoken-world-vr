// a replacement is watched being written: while the model writes the new thing, its parts stand where the old one stood; done, the new one is simply there; failed, the old one is back
const P = W.player; YX.setPose({ x: 0, y: 2, z: 10, yaw: 0, pitch: -0.1 }); step(0.2);
const f = YX.spawn({ type: 'fountain', x: 0, z: 0 }, { animate: false }); step(0.5); W.aim = f; W.focusId = f.id;
const parts = (g) => { let n = 0; if (g) g.traverse((c) => { if (c.isMesh) n++; }); return n; };
const at = () => 'type ' + f.type + ', old shown ' + (f.mesh ? f.mesh.visible : null) + ', written so far ' + parts(f.pv) + ' meshes, scale ' + f.s.join(',');
window.__route = (u) => (/grander/i.test(u) ? '{"op":"invent","replace":"#' + f.id + '","type":"grand_fountain","label":"Grand fountain","brief":"a grander fountain","size":[7,13,7],"motion":"none"}' : null);
f.s = [1.5, 1.5, 1.5]; YX.syncHolder(f); out.push('before: ' + at());
M.commit('make this fountain grander'); const seen = [];
for (let i = 0; i < 60 && f.type === 'fountain'; i++) { await wait(60); step(0.06); const n = parts(f.pv); if (!seen.length || seen[seen.length - 1] !== n) seen.push(n); if (i === 12) out.push('while written: ' + at() + ', frame ' + !!f.wk + ', its scale in the holder ' + (f.pv ? f.pv.scale.x.toFixed(2) : '-')); }
out.push('meshes on screen as the writing went on: ' + seen.join(' → '));
step(0.1); out.push('done: ' + at() + ', preview left ' + !!f.pv + ', growing ' + (f.mesh && Math.abs(f.mesh.scale.x - 1) > 0.01));
// and when the writing fails twice: the old thing is back as it was
const g = YX.spawn({ type: 'fountain', x: 20, z: 0 }, { animate: false }); step(0.3); W.aim = g; W.focusId = g.id; window.__badCode = true; window.__slowGen = 0;
window.__route = (u) => (/grander/i.test(u) ? '{"op":"invent","replace":"#' + g.id + '","type":"odd_fountain","label":"Odd fountain","brief":"x","size":[4,4,4],"motion":"none"}' : null);
let asked = 0, withText = 0; const S0 = M.sample; M.sample = async (i, o) => { const s = typeof i === 'string' ? i : i[i.length - 1].content; if (/procedural generator|程序化生成器/.test(s)) { asked++; if (o && o.onText) withText++; const good = 'const k = 1;\nb.box(2,1,2,"#fff",0,0,0);\nb.box(1,3,1,"#ccc",0,1,0);\nb.cyl(1,1,2,"#888",0,2,0);\n', bad = 'b.nothing_like_this(1);\n'; for (let n = 20; n <= good.length; n += 10) { if (o && o.onText) o.onText({ text: good.slice(0, n) }); await wait(150); step(0.15); } await wait(300); return { text: good + bad }; } return S0(i, o); };
const said = say('make this fountain grander'); let mid = '';
for (let i = 0; i < 200 && !(asked >= 1 && M.active.size === 0); i++) { await wait(60); step(0.06); if (g.pv && !mid) mid = 'old shown ' + g.mesh.visible + ', ' + parts(g.pv) + ' meshes written'; }
M.sample = S0; window.__badCode = false; step(0.2); out.push('answer: ' + String(await said).slice(0, 200));
out.push('generator asked ' + asked + ' times, ' + withText + ' with a live view'); out.push('a writing that fails: midway ' + (mid || 'nothing was shown') + '; afterwards type ' + g.type + ', old shown ' + g.mesh.visible + ', preview left ' + !!g.pv);
return out.join('\n');
