// Water is not ground: what has weight and belongs on land is not put down in a pond or a sea; what floats is. And what a wider road pushes into the water finds ground again.
YX.clearWorld(); const cx = () => YX.newCtx(YX.viewNow());
YX.exec({ op: 'add', type: 'pond', params: { size: 12 }, place: { at: [0, -30] } }, cx()); const pond = byType('pond')[0]; step(0.3);
YX.exec({ op: 'add', type: 'water', params: { width: 60, depth: 30 }, place: { at: [80, -30] } }, cx()); const sea = byType('water')[0]; step(0.3);
const put = (label, type, at) => { const before = new Set(W.objs.keys()); const r = YX.exec({ op: 'add', type, place: { at } }, cx()); step(0.4); const o = Array.from(W.objs.values()).find((x) => !before.has(x.id) && !x.dead && x.type !== '__pending');
  out.push(label + ': ' + (o ? o.type + ' at ' + o.x.toFixed(1) + ',' + o.z.toFixed(1) + ', ' + Math.hypot(o.x - at[0], o.z - at[1]).toFixed(1) + ' m from where it was asked for, in water: ' + YX.inWater(o) : 'nothing added (' + (r && r.msg) + ')')); return o; };
put('a house asked for in the middle of the pond', 'house', [0, -30]);
put('a tree asked for in the pond', 'tree', [2, -31]);
put('a bench asked for in the sea', 'bench', [80, -30]);
const boat = put('a boat asked for in the sea', 'boat', [82, -28]); out.push('   the boat is over the water: ' + (boat ? Math.abs(boat.x - 80) < 30 && Math.abs(boat.z + 30) < 15 : '-'));
const wet = Array.from(W.objs.values()).filter((o) => !o.dead && YX.inWater(o)).map((o) => o.type + '#' + o.id); out.push('standing in water at the end: ' + (wet.join(' ') || 'nothing'));
return out.join('\n');
