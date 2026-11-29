// A place built from one sentence: on empty land it is the whole world (nothing is kept), it is built under the sky that is there (hour and weather stay), and the world remembers what it is.
YX.clearWorld(); W.env.place = ''; YX.setEnv({ time: 20, weather: 'rain' }, { instant: true }); step(0.3);
let asked = ''; const S0 = M.sample; const PLAN = ['{"op":"env","ground":"grass"}', '{"op":"add","type":"road","params":{"length":80,"width":6},"place":{"at":[0,0]}}', '{"op":"add","type":"house","place":{"at":[-12,-12]}}', '{"op":"add","type":"house","place":{"at":[12,-12]}}', '{"op":"add","type":"tree","place":{"at":[0,-20]}}'].join('\n');
M.sample = async (i, o) => { const s = typeof i === 'string' ? i : i[i.length - 1].content; if (/set designer|布景师/.test(s)) { asked = s; if (o && o.onText) o.onText({ text: PLAN }); return { text: PLAN }; } return S0(i, o); };
window.__route = (u) => (/fishing village/i.test(u) ? '{"op":"plan","brief":"a small fishing village in Brittany","clear":false}' : null);
const said = await say('build a small fishing village in Brittany', null, 600); for (let i = 0; i < 40 && M.active.size; i++) { await wait(60); step(0.1); } step(0.5);
out.push(said.slice(0, 160));
const now = (asked.match(/## Now\n([^\n]*)/) || [])[1] || '(no "Now" in what the designer was told)';
out.push('the designer was told: ' + now.slice(0, 150));
out.push('afterwards: time ' + W.env.time + ', weather ' + W.env.weather + ', place "' + W.env.place + '", houses ' + byType('house').length + ', roads ' + byType('road').length);
out.push('what a video model is told begins: ' + YX.sceneText().slice(0, 90));
YX.exec({ op: 'clear' }, YX.newCtx(YX.viewNow())); out.push('after clearing the world: place "' + W.env.place + '"');
M.sample = S0; return out.join('\n');
