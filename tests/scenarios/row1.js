// A row "along" something goes beside whatever was named: the word "road", an id, "it", or anything long. Never across it.
YX.clearWorld(); const cx = () => YX.newCtx(YX.viewNow());
const road = YX.exec({ op: 'add', type: 'road', params: { length: 100, width: 5 }, place: { at: [0, -20] } }, cx()), R = byType('road')[0];
const other = YX.exec({ op: 'add', type: 'road', params: { length: 60, width: 5 }, place: { at: [40, -20] }, rot: 90 }, cx()), R2 = byType('road').find((o) => o !== R);
const P = W.player; P.fly = true; P.x = -34; P.y = 15; P.z = -17; { const dx = 6 - P.x, dy = 1.5 - P.y, dz = -20 - P.z; P.yaw = Math.atan2(-dx, -dz); P.pitch = Math.atan2(dy, Math.hypot(dx, dz)); } for (let i = 0; i < 4; i++) { step(0.1); await wait(30); }
out.push('aim ' + (W.aim ? W.aim.type + '#' + W.aim.id : 'none') + ' road #' + R.id + ' runs along x at z=-20');
const lay = (label, op) => { const before = new Set(Array.from(W.objs.keys())); const r = YX.exec(op, cx()); step(0.2); const ts = Array.from(W.objs.values()).filter((o) => !before.has(o.id) && o.type === 'tree'); const xs = ts.map((o) => o.x), zs = ts.map((o) => o.z), sp = (a) => (a.length ? (Math.max(...a) - Math.min(...a)).toFixed(0) : '-');
  out.push(label + ': ' + (r && r.msg) + ' | ' + ts.length + ' trees, spread along x ' + sp(xs) + ' m, across z ' + sp(zs) + ' m, |z+20| ' + (ts.length ? Math.min(...zs.map((z) => Math.abs(z + 20))).toFixed(1) + '..' + Math.max(...zs.map((z) => Math.abs(z + 20))).toFixed(1) : '-')); for (const o of ts) YX.removeObj(o); return ts.length; };
lay('along the id', { op: 'row', type: 'tree', params: { kind: 'sakura' }, count: 14, spacing: 10, along: '#' + R.id, side: 'both' });
lay('along "road"', { op: 'row', type: 'tree', count: 14, spacing: 10, along: 'road', side: 'both' });
lay('along "it"', { op: 'row', type: 'tree', count: 8, spacing: 6, along: 'it', side: 'near' });
lay('longer than the road', { op: 'row', type: 'tree', count: 40, spacing: 10, along: R.id, side: 'both' });
{ const before = new Set(Array.from(W.objs.keys())); YX.exec({ op: 'row', type: 'tree', count: 10, spacing: 8, along: '#' + R2.id, side: 'both' }, cx()); step(0.2); const ts = Array.from(W.objs.values()).filter((o) => !before.has(o.id) && o.type === 'tree'), xs = ts.map((o) => o.x), zs = ts.map((o) => o.z); out.push('along the other road (runs along z at x=40): ' + ts.length + ' trees, x ' + Math.min(...xs).toFixed(1) + '..' + Math.max(...xs).toFixed(1) + ', z spread ' + (Math.max(...zs) - Math.min(...zs)).toFixed(0)); }
return out.join('\n');
