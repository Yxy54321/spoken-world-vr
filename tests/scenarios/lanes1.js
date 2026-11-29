// how many new things are written at the same time: as many as the page's home says it can take (three when it says nothing), the rest wait their turn
const kinds = ['stone obelisk', 'sleepy boar', 'tin robot', 'paper kite stand', 'glass orb', 'rope bridge'];
let now = 0, peak = 0; const S0 = M.sample;
M.sample = async (i, o) => { const s = typeof i === 'string' ? i : i[i.length - 1].content; if (/procedural generator|程序化生成器/.test(s)) { now++; peak = Math.max(peak, now); try { return await S0(i, o); } finally { now--; } } return S0(i, o); };
window.__slowGen = 500;
const run = async (label) => { peak = 0; let n = 0; window.__route = (u) => { const k = kinds.findIndex((w) => u.includes(w)); return k < 0 ? null : '{"op":"invent","type":"thing_' + label + k + '","label":"' + kinds[k] + '","brief":"a ' + kinds[k] + '","size":[3,3,3],"motion":"none","place":{"front":' + (10 + 6 * k) + '}}'; };
  for (const w of kinds) { M.commit('add a ' + w + ' here'); await wait(120); step(0.1); }
  for (let i = 0; i < 400 && (M.active.size || now); i++) { await wait(60); step(0.06); }
  return 'written at the same time, at most: ' + peak + ' of ' + kinds.length + ' asked for'; };
const h0 = YX.host && YX.host.parallel;
out.push('the home says nothing (parallel ' + h0 + '): ' + await run('a'));
if (YX.host) { YX.host.parallel = 5; out.push('the home says 5: ' + await run('b')); YX.host.parallel = h0; }
M.sample = S0; window.__slowGen = 0;
return out.join('\n');
