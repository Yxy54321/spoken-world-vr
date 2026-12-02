/* Spoken World VR · Meta Quest WebXR Rig, Dual Touch Controllers, Voice Spells & 3D Spatial HUD
   Built with real-world Meta Quest Browser lessons:
   - `local-floor` with graceful `local` referenceSpace fallback + foveation (if supported)
   - Three.js r128 stereo eye layer sync (`layers.enableAll()` on both eyes -> sky/stars/rain/signs visible in BOTH eyes!)
   - Strict physical-mesh-only raycasting (never raycasts Sprites -> zero frame-1 VR loading hang!)
   - `try / catch` wrapped VR per-frame update so controller hiccups never block stereo frame submission
   - Procedural dual Quest Touch controllers (zero external CDN models) with dynamic colored laser pointers
   - Quest Controls:
       * Right A (or Hold Right Trigger >0.22s): Hold to Speak ("言出法随"), release to cast at laser target!
       * Right B: Toggle Live Always-Listening voice mode
       * Right Trigger (tap): Click 3D VR Menu OR call over & talk with any townsperson (NPC)
       * Right / Left Grip (squeeze): 6-DoF laser grab, reel, rotate & move ANY object in the world!
       * Left Thumbstick: Smooth walk/strafe in Quest head gaze (press stick / Left Trigger to sprint!)
       * Right Thumbstick: Left/Right = 30° comfort snap-turn · Up/Down = Fly up / Land down
       * Left X: Undo last spell · Left Y: Toggle / Re-summon 3D Floating Spatial VR Menu */
'use strict';
(function () {
  const YX = window.YX, THREE = window.THREE;
  if (!YX || !THREE || !YX.three || !YX.three.renderer) return;

  const W = YX.world, renderer = YX.three.renderer, scene = YX.three.scene, camera = YX.three.camera;
  const T = (zh, en) => (YX.lang === 'zh' ? zh : en);

  // Enable WebXR on renderer
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  if (typeof renderer.xr.setFoveation === 'function') renderer.xr.setFoveation(1.0);

  // Camera Rig (at origin on desktop so desktop camera behavior is 100% unchanged!)
  const rig = new THREE.Group();
  rig.name = 'SW_VR_CameraRig';
  rig.userData.nonPhysical = true;
  scene.add(rig);
  rig.add(camera);

  // ============================================================================
  // PROCEDURAL QUEST TOUCH CONTROLLERS + DYNAMIC LASER RAYS + HIT RETICLE
  // ============================================================================
  function buildControllerVisual(isLeft) {
    const g = new THREE.Group();
    g.userData.nonPhysical = true;
    const matteDark = new THREE.MeshStandardMaterial({ color: '#1b1f27', roughness: 0.45, metalness: 0.25 });
    const ringMat = new THREE.MeshStandardMaterial({ color: '#2d3442', roughness: 0.35, metalness: 0.42 });
    const accentMat = new THREE.MeshBasicMaterial({ color: isLeft ? '#38bdf8' : '#ffd84a' });

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.014, 0.105, 14), matteDark);
    grip.rotation.x = Math.PI * 0.35;
    grip.position.set(0, -0.025, 0.032);
    grip.userData.nonPhysical = true;
    g.add(grip);

    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.024, 0.022, 18), ringMat);
    face.rotation.x = -Math.PI * 0.12;
    face.position.set(0, 0.008, -0.005);
    face.userData.nonPhysical = true;
    g.add(face);

    const glowRing = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.0024, 8, 24), accentMat);
    glowRing.rotation.x = Math.PI * 0.38;
    glowRing.position.set(0, 0.015, -0.006);
    glowRing.userData.nonPhysical = true;
    g.add(glowRing);

    // Laser ray (extends 1 unit along -Z, scaled dynamically to hit distance!)
    const rayGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
    const rayMat = new THREE.LineBasicMaterial({ color: isLeft ? '#38bdf8' : '#ffd84a', transparent: true, opacity: 0.85 });
    const ray = new THREE.Line(rayGeo, rayMat);
    ray.scale.z = 16;
    ray.userData.nonPhysical = true;
    g.add(ray);

    // Reticle hit dot
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.016, 12, 10), new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false }));
    dot.visible = false;
    dot.renderOrder = 80;
    dot.userData.nonPhysical = true;
    g.add(dot);

    g.traverse((c) => { c.userData.nonPhysical = true; });
    return { group: g, ray, rayMat, dot, accentMat };
  }

  const controllers = [];
  let activeHand = 'right';
  const tempMat = new THREE.Matrix4();
  const raycaster = new THREE.Raycaster();
  const aimOrigin = new THREE.Vector3();
  const aimDir = new THREE.Vector3();
  const headPos = new THREE.Vector3();
  const headDir = new THREE.Vector3();
  const headRight = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);

  function pulseHaptic(st, intensity, ms) {
    try {
      const ha = st && st.inputSource && st.inputSource.gamepad && st.inputSource.gamepad.hapticActuators;
      if (ha && ha[0] && ha[0].pulse) ha[0].pulse(intensity || 0.35, ms || 35);
    } catch (e) {}
  }

  // ============================================================================
  // 3D SPATIAL UI HELPERS (ALL MESH PLANES — ZERO THREE.SPRITE RAYCAST ISSUES!)
  // ============================================================================
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxW, maxLines) {
    const out = [];
    let cur = '';
    for (const ch of String(text || '')) {
      if (ch === '\n') { out.push(cur); cur = ''; continue; }
      const next = cur + ch;
      if (ctx.measureText(next).width > maxW && cur.length > 0) {
        out.push(cur);
        cur = ch === ' ' ? '' : ch;
        if (out.length >= maxLines) break;
      } else {
        cur = next;
      }
    }
    if (cur && out.length < maxLines) out.push(cur);
    return out;
  }

  // 1. 3D Soft-Follow Voice & Spell Subtitle HUD (bottom-center of VR view)
  const hudCanvas = document.createElement('canvas');
  hudCanvas.width = 1024; hudCanvas.height = 220;
  const hudCtx = hudCanvas.getContext('2d');
  const hudTex = new THREE.CanvasTexture(hudCanvas);
  hudTex.encoding = THREE.sRGBEncoding;
  const spellHud = new THREE.Mesh(
    new THREE.PlaneGeometry(0.92, 0.198),
    new THREE.MeshBasicMaterial({ map: hudTex, transparent: true, depthTest: false, side: THREE.DoubleSide })
  );
  spellHud.visible = false;
  spellHud.renderOrder = 92;
  spellHud.userData.nonPhysical = true;
  scene.add(spellHud);

  const hudState = {
    text: '', sub: '', mode: 'idle', until: 0, dirty: true,
    pos: new THREE.Vector3(), hasPos: false
  };

  function showHud(text, sub, mode, ms) {
    hudState.text = String(text || '');
    hudState.sub = String(sub || '');
    hudState.mode = mode || 'info';
    hudState.until = performance.now() + (ms || 3800);
    hudState.dirty = true;
  }

  function paintSpellHud() {
    if (!hudState.dirty) return;
    hudState.dirty = false;
    const ctx = hudCtx;
    ctx.clearRect(0, 0, 1024, 220);

    const vs = YX.ui && YX.ui.voiceStatus ? YX.ui.voiceStatus() : { mode: 'idle', state: 'idle' };
    const listening = vs.mode !== 'idle' && (vs.state === 'listening' || vs.state === 'starting' || vs.state === 'finishing');
    const accent = listening ? '#ffd84a' : hudState.mode === 'fail' ? '#f87171' : hudState.mode === 'run' ? '#38bdf8' : '#86efac';

    ctx.fillStyle = 'rgba(10, 13, 20, 0.88)';
    roundRect(ctx, 14, 14, 996, 192, 26);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.stroke();

    // Top status pill
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(54, 54, 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = 'bold 24px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'left';
    const badge = listening
      ? (vs.mode === 'live' ? T('LIVE 常开聆听中 · 直接说话', 'LIVE LISTENING · SPEAK ANYTIME') : T('正在聆听 · 松开即施法', 'LISTENING · RELEASE TO CAST'))
      : hudState.mode === 'run'
        ? T('言出法随 · 正在施法…', 'SPOKEN WORLD · CASTING…')
        : T('言出法随 · VR', 'SPOKEN WORLD · VR');
    ctx.fillText(badge, 76, 62);

    // Main transcript / command text
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, sans-serif';
    const mainTxt = hudState.text || (listening ? T('请说出你想改变的内容…', 'Say what you want to change…') : '');
    const lines = wrapLines(ctx, mainTxt, 940, 2);
    lines.forEach((ln, idx) => ctx.fillText(ln, 44, 114 + idx * 42));

    // Sub status line
    if (hudState.sub) {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '22px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(hudState.sub.slice(0, 68), 44, 188);
    }
    hudTex.needsUpdate = true;
  }

  // 2. 3D Floating Aim Tag (shows what laser is pointing at!)
  const tagCanvas = document.createElement('canvas');
  tagCanvas.width = 512; tagCanvas.height = 112;
  const tagCtx = tagCanvas.getContext('2d');
  const tagTex = new THREE.CanvasTexture(tagCanvas);
  tagTex.encoding = THREE.sRGBEncoding;
  const aimTag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.54, 0.118),
    new THREE.MeshBasicMaterial({ map: tagTex, transparent: true, depthTest: false, side: THREE.DoubleSide })
  );
  aimTag.visible = false;
  aimTag.renderOrder = 85;
  aimTag.userData.nonPhysical = true;
  scene.add(aimTag);
  let lastTagKey = '';

  function updateAimTag(title, sub, worldPos, isNpc, isGrabbed) {
    const key = title + '|' + sub + '|' + (isNpc ? 1 : 0) + '|' + (isGrabbed ? 1 : 0);
    if (key !== lastTagKey) {
      lastTagKey = key;
      const ctx = tagCtx;
      ctx.clearRect(0, 0, 512, 112);
      ctx.fillStyle = 'rgba(10, 14, 22, 0.88)';
      roundRect(ctx, 8, 8, 496, 96, 20);
      ctx.fill();
      ctx.strokeStyle = isGrabbed ? '#f97316' : isNpc ? '#34d399' : '#ffd84a';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(title.slice(0, 26), 256, 48);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '20px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(sub.slice(0, 42), 256, 84);
      tagTex.needsUpdate = true;
    }
    const dist = Math.max(0.8, headPos.distanceTo(worldPos));
    const scale = Math.min(3.2, Math.max(0.75, dist * 0.34));
    aimTag.scale.set(scale, scale, 1);
    aimTag.position.copy(worldPos).add(new THREE.Vector3(0, 0.25 * scale, 0));
    aimTag.lookAt(headPos);
    aimTag.visible = true;
  }

  // 3. 3D Spatial NPC Speech Bubble (floats above speaking townsperson in stereo 3D!)
  const npcCanvas = document.createElement('canvas');
  npcCanvas.width = 768; npcCanvas.height = 240;
  const npcCtx = npcCanvas.getContext('2d');
  const npcTex = new THREE.CanvasTexture(npcCanvas);
  npcTex.encoding = THREE.sRGBEncoding;
  const npcBubble3D = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 0.36),
    new THREE.MeshBasicMaterial({ map: npcTex, transparent: true, depthTest: false, side: THREE.DoubleSide })
  );
  npcBubble3D.visible = false;
  npcBubble3D.renderOrder = 90;
  npcBubble3D.userData.nonPhysical = true;
  scene.add(npcBubble3D);
  let npcState = null; // { o, until }

  function showNpcBubble3D(o, name, text, dur) {
    if (!o || o.dead) return;
    npcState = { o, until: performance.now() + (dur || 4500) };
    const ctx = npcCtx;
    ctx.clearRect(0, 0, 768, 240);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.96)';
    roundRect(ctx, 12, 12, 744, 196, 28);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4;
    ctx.stroke();
    // Speech pointer triangle
    ctx.beginPath();
    ctx.moveTo(356, 208); ctx.lineTo(412, 208); ctx.lineTo(384, 234); ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#0f766e';
    ctx.font = 'bold 26px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(String(name || 'Townsperson').toUpperCase(), 38, 54);

    ctx.fillStyle = '#0f172a';
    ctx.font = '500 30px -apple-system, BlinkMacSystemFont, sans-serif';
    const lines = wrapLines(ctx, text, 692, 3);
    lines.forEach((ln, idx) => ctx.fillText(ln, 38, 102 + idx * 38));
    npcTex.needsUpdate = true;
  }

  // 4. 3D Interactive Floating Spatial VR Command & Spell Menu (Toggled by Left Y button!)
  const vrMenu = new THREE.Group();
  vrMenu.visible = false;
  vrMenu.userData.nonPhysical = true;
  vrMenu.userData.hitTargets = [];
  scene.add(vrMenu);

  let menuHeader = null;
  let menuButtons = [];
  let menuLangBuilt = '';

  function buildVRMenu() {
    while (vrMenu.children.length) {
      const ch = vrMenu.children[0];
      vrMenu.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) { if (ch.material.map) ch.material.map.dispose(); ch.material.dispose(); }
    }
    vrMenu.userData.hitTargets = [];
    menuButtons = [];
    menuLangBuilt = YX.lang;

    const panelW = 0.86, panelH = 0.86;
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(panelW, panelH),
      new THREE.MeshBasicMaterial({ color: '#0b0f17', transparent: true, opacity: 0.90, side: THREE.DoubleSide })
    );
    bg.userData.nonPhysical = true;
    vrMenu.add(bg);

    // Header status canvas
    const hc = document.createElement('canvas'); hc.width = 768; hc.height = 148;
    const hctx = hc.getContext('2d');
    const htex = new THREE.CanvasTexture(hc); htex.encoding = THREE.sRGBEncoding;
    const hMesh = new THREE.Mesh(new THREE.PlaneGeometry(panelW - 0.04, 0.16), new THREE.MeshBasicMaterial({ map: htex, transparent: true }));
    hMesh.position.set(0, panelH / 2 - 0.095, 0.006);
    hMesh.userData.nonPhysical = true;
    vrMenu.add(hMesh);
    menuHeader = { canvas: hc, ctx: hctx, tex: htex };

    // Button rows: 2 columns x 7 rows
    const zh = YX.lang === 'zh';
    const specs = [
      // Row 0: Voice & Live
      { id: 'talk', label: zh ? '🎤 按下说话 (A)' : '🎤 Speak (A)', color: '#ca8a04', col: 0, row: 0 },
      { id: 'live', label: zh ? '● 常开聆听 (B)' : '● Live Voice (B)', color: '#0f766e', col: 1, row: 0 },
      // Row 1-4: 8 Instant "言出法随" Spells (work even WITHOUT API key!)
      { id: 'spell', cmd: zh ? '把这个房子变高一点' : 'Make this house taller', label: zh ? '⬆ 加高建筑' : '⬆ Make Taller', color: '#1e3a5f', col: 0, row: 1 },
      { id: 'spell', cmd: zh ? '在马路对面放一个咖啡馆' : 'Put a café across the street', label: zh ? '☕ 加咖啡馆' : '☕ Add Café', color: '#1e3a5f', col: 1, row: 1 },
      { id: 'spell', cmd: zh ? '在这里加十棵樱花树' : 'Add ten cherry trees here', label: zh ? '🌸 种樱花树' : '🌸 Cherry Trees', color: '#3b1d5e', col: 0, row: 2 },
      { id: 'spell', cmd: zh ? '在这里加一个池塘' : 'Add a pond here', label: zh ? '💧 加池塘' : '💧 Add Pond', color: '#1e3a5f', col: 1, row: 2 },
      { id: 'spell', cmd: zh ? '变成黄昏' : 'Make it sunset', label: zh ? '🌇 黄昏日落' : '🌇 Sunset', color: '#7c2d12', col: 0, row: 3 },
      { id: 'spell', cmd: zh ? '变成下雨的夜晚' : 'Make it a rainy night', label: zh ? '🌧 下雨夜晚' : '🌧 Rainy Night', color: '#1e293b', col: 1, row: 3 },
      { id: 'spell', cmd: zh ? '下雪吧' : 'Let it snow', label: zh ? '❄ 下雪' : '❄ Snow', color: '#1e3a5f', col: 0, row: 4 },
      { id: 'spell', cmd: zh ? '关掉重力' : 'Zero gravity', label: zh ? '🪐 失重切换' : '🪐 Zero Gravity', color: '#4c1d95', col: 1, row: 4 },
      // Row 5: Undo & Fly/Land
      { id: 'undo', label: zh ? '↩ 撤销 (X)' : '↩ Undo (X)', color: '#334155', col: 0, row: 5 },
      { id: 'fly', label: zh ? '✈ 飞行 / 落地' : '✈ Fly / Land', color: '#334155', col: 1, row: 5 },
      // Row 6: Audio, Reset, Exit
      { id: 'audio', label: zh ? '🔊 3D 空间音频' : '🔊 3D Audio', color: '#14532d', col: 0, row: 6 },
      { id: 'exit', label: zh ? '✕ 退出 VR' : '✕ Exit VR', color: '#7f1d1d', col: 1, row: 6 },
    ];

    const colW = (panelW - 0.09) / 2;
    const rowH = 0.088;
    const topY = panelH / 2 - 0.225;

    for (const sp of specs) {
      const bc = document.createElement('canvas'); bc.width = 384; bc.height = 84;
      const bctx = bc.getContext('2d');
      const btex = new THREE.CanvasTexture(bc); btex.encoding = THREE.sRGBEncoding;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(colW, rowH - 0.012),
        new THREE.MeshBasicMaterial({ map: btex, transparent: true })
      );
      mesh.position.set((sp.col === 0 ? -1 : 1) * (colW / 2 + 0.015), topY - sp.row * rowH, 0.008);
      mesh.userData.nonPhysical = true;
      const btnObj = { spec: sp, canvas: bc, ctx: bctx, tex: btex, mesh, hovered: false };
      mesh.userData.vrBtn = btnObj;
      vrMenu.add(mesh);
      vrMenu.userData.hitTargets.push(mesh);
      menuButtons.push(btnObj);
      drawMenuBtn(btnObj, false);
    }
    refreshMenuHeader();
  }

  function drawMenuBtn(btnObj, hovered, customLabel, customColor) {
    const ctx = btnObj.ctx, sp = btnObj.spec;
    ctx.clearRect(0, 0, 384, 84);
    ctx.fillStyle = customColor || sp.color;
    roundRect(ctx, 4, 4, 376, 76, 16);
    ctx.fill();
    ctx.strokeStyle = hovered ? '#ffd84a' : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = hovered ? 5 : 2;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 26px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(customLabel || sp.label, 192, 51);
    btnObj.tex.needsUpdate = true;
  }

  function refreshMenuHeader() {
    if (!menuHeader) return;
    const ctx = menuHeader.ctx;
    ctx.clearRect(0, 0, 768, 148);
    const en = YX.envNow ? YX.envNow() : { time: W.env.time };
    const vs = YX.ui && YX.ui.voiceStatus ? YX.ui.voiceStatus() : { hasAI: false, ready: false, mode: 'idle' };

    ctx.fillStyle = '#ffd84a';
    ctx.font = 'bold 30px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(T('言出法随 · Meta Quest VR', 'Spoken World · Meta Quest VR'), 16, 40);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '22px monospace';
    const hostCfg = window.SW_HOST && SW_HOST.getConfig ? SW_HOST.getConfig() : null;
    const aiTag = vs.hasAI
      ? (hostCfg && hostCfg.label ? `${hostCfg.label} (${hostCfg.model || 'AI'})` : 'AI Ready')
      : T('预览(本地指令)', 'Preview(Local)');
    const vTag = vs.ready ? (vs.mode === 'live' ? 'Live ON' : T('语音就绪', 'Voice Ready')) : T('仅点击指令', 'Tap Spells');
    ctx.fillText(`${YX.clock(en.time)} · ${YX.wxName(W.env.weather)} · ${W.objs.size} objs · ${YX.stats.fps}fps`, 16, 80);

    ctx.fillStyle = '#7dd3fc';
    ctx.font = '20px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(`${aiTag} · ${vTag}   |   ${T('L摇杆走 · R摇杆转/飞 · Grip抓物体 · Y显隐菜单', 'L-Stick Walk · R-Stick Turn/Fly · Grip Move · Y Menu')}`, 16, 120);
    menuHeader.tex.needsUpdate = true;

    // Refresh stateful buttons (talk, live, audio, zero gravity)
    const zh = YX.lang === 'zh';
    for (const b of menuButtons) {
      if (b.spec.id === 'talk') {
        const talking = vs.mode === 'ptt';
        drawMenuBtn(b, b.hovered, talking ? (zh ? '🔴 停止并施法' : '🔴 Stop & Cast') : b.spec.label, talking ? '#dc2626' : b.spec.color);
      } else if (b.spec.id === 'live') {
        const on = vs.mode === 'live';
        drawMenuBtn(b, b.hovered, on ? (zh ? '🔴 停止常开聆听' : '🔴 Stop Live') : b.spec.label, on ? '#b91c1c' : b.spec.color);
      } else if (b.spec.id === 'audio') {
        const on = YX.ui && YX.ui.soundEnabled ? YX.ui.soundEnabled() : true;
        drawMenuBtn(b, b.hovered, on ? (zh ? '🔊 3D 音频: 开' : '🔊 3D Audio: ON') : (zh ? '🔇 3D 音频: 关' : '🔇 3D Audio: OFF'), on ? '#14532d' : '#475569');
      } else if (b.spec.id === 'spell' && (b.spec.cmd === '关掉重力' || b.spec.cmd === 'Zero gravity')) {
        const zeroG = W.env.gravity === 0;
        drawMenuBtn(b, b.hovered, zeroG ? (zh ? '🌍 恢复重力' : '🌍 Normal Gravity') : b.spec.label, zeroG ? '#0369a1' : b.spec.color);
      }
    }
  }

  function summonMenuInFront() {
    if (menuLangBuilt !== YX.lang || !menuButtons.length) buildVRMenu();
    const cam = YX.activeCamera();
    cam.getWorldPosition(headPos);
    cam.getWorldDirection(headDir);
    headDir.y = 0;
    if (headDir.lengthSq() < 1e-4) headDir.set(0, 0, -1);
    headDir.normalize();
    headRight.crossVectors(headDir, upVec).normalize();
    vrMenu.position.copy(headPos)
      .addScaledVector(headDir, 1.35)
      .addScaledVector(headRight, -0.52)
      .add(new THREE.Vector3(0, -0.10, 0));
    vrMenu.lookAt(headPos);
    vrMenu.visible = true;
    refreshMenuHeader();
  }

  // ============================================================================
  // VR GRABBING (6-DoF LASER GRAB & PLACE USING SPOKEN WORLD'S OBJECT MODEL!)
  // ============================================================================
  let vrGrab = null; // { ctrlState, obj, dist, baseYaw, ctrlStartYaw, heightOff }

  function startVRGrab(st) {
    if (vrGrab) return;
    const o = W.aim;
    if (!o || o.dead || o.type === '__pending' || o.hold) return;
    const def = YX.defOf(o) || {};
    if (def.cls === 'ground') return;

    YX.pushUndo();
    const inB = YX.insideOf && YX.insideOf(), wasIn = YX.roomOf(o) != null;
    YX.detach(o);
    if (inB && wasIn) o.y = inB.y + YX.floorOf(inB) * inB.s[1];
    else if (o.y < 0.5) o.y = 0;

    tempMat.identity().extractRotation(st.controller.matrixWorld);
    aimOrigin.setFromMatrixPosition(st.controller.matrixWorld);
    const d = Math.max(1.8, Math.min(80, Math.hypot(o.x - aimOrigin.x, o.z - aimOrigin.z)));
    const ctrlYaw = Math.atan2(tempMat.elements[8], tempMat.elements[10]);

    W.grabbed = o;
    vrGrab = { ctrlState: st, obj: o, dist: d, baseYaw: o.rot, ctrlStartYaw: ctrlYaw };
    pulseHaptic(st, 0.45, 40);
    if (YX.spatialAudio) YX.spatialAudio.playClick([o.x, o.y + 0.8, o.z], 540, 0.18);
    showHud(T('抓起: ', 'Holding: ') + YX.lab(o), T('摇杆前后推拉距离 · 左右旋转 · 松开侧键放下', 'Stick Fwd/Back: distance · Left/Right: rotate · Release Grip to drop'), 'info', 2800);
  }

  function releaseVRGrab(st) {
    if (!vrGrab || (st && vrGrab.ctrlState !== st)) return;
    const o = vrGrab.obj;
    vrGrab = null;
    if (YX.ui && YX.ui.drop) YX.ui.drop();
    else W.grabbed = null;
    pulseHaptic(st, 0.3, 30);
    if (o && !o.dead && YX.spatialAudio) YX.spatialAudio.playClick([o.x, o.y + 0.5, o.z], 380, 0.18);
  }

  function updateVRGrab(dt) {
    if (!vrGrab) return;
    const o = vrGrab.obj;
    if (!o || o.dead || W.grabbed !== o) { vrGrab = null; return; }
    const st = vrGrab.ctrlState;
    tempMat.identity().extractRotation(st.controller.matrixWorld);
    aimOrigin.setFromMatrixPosition(st.controller.matrixWorld);
    aimDir.set(0, 0, -1).applyMatrix4(tempMat).normalize();

    // Thumbstick reels distance & rotates object while holding Grip
    const gp = st.inputSource && st.inputSource.gamepad;
    if (gp && gp.axes && gp.axes.length >= 4) {
      const ax = gp.axes[2] || 0, ay = gp.axes[3] || 0;
      if (Math.abs(ay) > 0.22) vrGrab.dist = Math.max(1.5, Math.min(85, vrGrab.dist * (1 - ay * dt * 1.4)));
      if (Math.abs(ax) > 0.22) vrGrab.baseYaw -= ax * dt * 2.2;
    }

    // Place smoothly where the laser meets ground plane (or at grab distance if pointing up)
    const inB = YX.insideOf && YX.insideOf();
    const floorY = inB && YX.floorOf ? inB.y + YX.floorOf(inB) * inB.s[1] : 0;
    const def = YX.defOf(o) || {};
    const isAir = def.cls === 'sky' || def.motion === 'fly' || W.env.gravity === 0;

    if (!isAir && aimDir.y < -0.04) {
      const tHit = Math.min(Math.max(1.5, vrGrab.dist * 1.35), (aimOrigin.y - floorY) / -aimDir.y);
      o.x = aimOrigin.x + aimDir.x * tHit;
      o.z = aimOrigin.z + aimDir.z * tHit;
      o.y = floorY;
    } else {
      o.x = aimOrigin.x + aimDir.x * vrGrab.dist;
      o.z = aimOrigin.z + aimDir.z * vrGrab.dist;
      if (isAir) o.y = Math.max(floorY, aimOrigin.y + aimDir.y * vrGrab.dist);
      else o.y = floorY;
    }
    o.rot = vrGrab.baseYaw;
    YX.syncHolder(o);
    if (o.kids && o.kids.size) YX.updateKids(o);
  }

  // ============================================================================
  // MENU CLICK HANDLER
  // ============================================================================
  function handleMenuButton(btnObj, st) {
    const sp = btnObj.spec;
    pulseHaptic(st, 0.4, 30);
    if (YX.spatialAudio) YX.spatialAudio.playClick(btnObj.mesh.getWorldPosition(new THREE.Vector3()), 1120, 0.20);

    if (sp.id === 'talk') {
      const vs = YX.ui.voiceStatus();
      if (vs.mode === 'ptt') YX.ui.talkEnd();
      else {
        // Tap-to-toggle PTT via menu (stops cleanly after pause or tapping again)
        if (vs.mode === 'live') YX.ui.liveToggle();
        else YX.ui.talkStart(false);
        showHud(T('正在聆听，请直接说话…', 'Listening — speak now…'), T('再点一次按钮或按 A 结束', 'Tap again or press A to cast'), 'info', 8000);
      }
    } else if (sp.id === 'live') {
      YX.ui.liveToggle();
    } else if (sp.id === 'spell') {
      let cmd = sp.cmd;
      if ((cmd === '关掉重力' || cmd === 'Zero gravity') && W.env.gravity === 0) {
        cmd = YX.lang === 'zh' ? '恢复重力' : 'Normal gravity';
      }
      YX.ui.run(cmd);
    } else if (sp.id === 'undo') {
      YX.ui.undo();
    } else if (sp.id === 'fly') {
      W.player.fly = !W.player.fly;
      if (!W.player.fly) rig.position.y = YX.lift || 0;
      else if (rig.position.y < 3) rig.position.y = 6;
      showHud(W.player.fly ? T('飞行模式已开启', 'Flight mode ON') : T('已回到地面', 'Back on the ground'), T('右摇杆上下升降', 'Right stick Up/Down to change altitude'), 'info', 2400);
    } else if (sp.id === 'audio') {
      YX.ui.setSound(!YX.ui.soundEnabled());
    } else if (sp.id === 'exit') {
      const sess = renderer.xr.getSession();
      if (sess) sess.end();
    }
    setTimeout(refreshMenuHeader, 120);
  }

  // ============================================================================
  // SETUP DUAL QUEST CONTROLLERS & EVENTS
  // ============================================================================
  function raycastMenu(st) {
    if (!vrMenu.visible || !vrMenu.userData.hitTargets.length) return null;
    raycaster.camera = YX.activeCamera();
    tempMat.identity().extractRotation(st.controller.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(st.controller.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMat).normalize();
    const hits = raycaster.intersectObjects(vrMenu.userData.hitTargets, false);
    if (hits.length) return hits[0];
    return null;
  }

  for (let i = 0; i < 2; i++) {
    const ctrl = renderer.xr.getController(i);
    const vis = buildControllerVisual(i === 0);
    ctrl.add(vis.group);
    rig.add(ctrl);

    const st = {
      index: i,
      controller: ctrl,
      vis,
      inputSource: null,
      connected: false,
      triggerDownAt: 0,
      triggerStartedPTT: false,
      prevButtons: [],
      hoveredBtn: null,
    };

    ctrl.addEventListener('connected', (e) => {
      st.inputSource = e.data;
      st.connected = true;
      const isLeft = e.data && e.data.handedness === 'left';
      vis.rayMat.color.set(isLeft ? '#38bdf8' : '#ffd84a');
      vis.accentMat.color.set(isLeft ? '#38bdf8' : '#ffd84a');
      vis.group.visible = true;
    });
    ctrl.addEventListener('disconnected', () => {
      st.inputSource = null;
      st.connected = false;
      vis.group.visible = false;
      if (vrGrab && vrGrab.ctrlState === st) releaseVRGrab(st);
    });
    vis.group.visible = false;

    // TRIGGER (select): Click VR menu, tap NPC to talk, OR hold (>0.22s) to speak (Push-to-Talk!)
    ctrl.addEventListener('selectstart', () => {
      if (YX.spatialAudio) YX.spatialAudio.unlock();
      if (st.inputSource && st.inputSource.handedness) activeHand = st.inputSource.handedness;

      // 1. Check 3D VR Menu first
      const mHit = raycastMenu(st);
      if (mHit && mHit.object.userData.vrBtn) {
        handleMenuButton(mHit.object.userData.vrBtn, st);
        st.triggerDownAt = 0;
        return;
      }

      // 2. Left hand trigger = sprint/boost (or menu click above); Right hand trigger = NPC tap OR hold-to-talk!
      const hand = st.inputSource && st.inputSource.handedness;
      if (hand === 'left') return;
      st.triggerDownAt = performance.now();
      st.triggerStartedPTT = false;
    });

    ctrl.addEventListener('selectend', () => {
      if (!st.triggerDownAt) return;
      const elapsed = performance.now() - st.triggerDownAt;
      st.triggerDownAt = 0;
      if (st.triggerStartedPTT) {
        st.triggerStartedPTT = false;
        if (YX.ui && YX.ui.talkEnd) YX.ui.talkEnd();
        pulseHaptic(st, 0.25, 25);
        return;
      }
      // Short tap on a townsperson -> call them over to chat!
      if (elapsed < 280 && W.aim && !W.aim.dead && W.aim.type === 'person' && YX.talk && YX.talk.hail) {
        YX.talk.hail(W.aim);
        pulseHaptic(st, 0.35, 35);
      }
    });

    // GRIP (squeeze): 6-DoF laser grab & move ANY object!
    ctrl.addEventListener('squeezestart', () => {
      if (YX.spatialAudio) YX.spatialAudio.unlock();
      if (st.inputSource && st.inputSource.handedness) activeHand = st.inputSource.handedness;
      startVRGrab(st);
    });
    ctrl.addEventListener('squeezeend', () => {
      releaseVRGrab(st);
    });

    controllers.push(st);
  }

  // ============================================================================
  // HOOK ENGINE EVENTS INTO 3D SPATIAL VR HUD
  // ============================================================================
  const spell0 = YX.hooks.onSpell;
  YX.hooks.onSpell = (text, state) => {
    if (spell0) try { spell0(text, state); } catch (e) {}
    if (!renderer.xr.isPresenting) return;
    if (!text && state === 'idle') { hudState.until = 0; return; }
    showHud(text, state === 'done' ? T('执行中…', 'Running…') : T('正在识别…', 'Hearing…'), state === 'done' ? 'run' : 'info', state === 'done' ? 3400 : 9000);
  };

  const toast0 = YX.hooks.onToast;
  YX.hooks.onToast = (msg, ms) => {
    if (toast0) try { toast0(msg, ms); } catch (e) {}
    if (!renderer.xr.isPresenting) return;
    showHud(msg, '', 'info', ms || 3400);
  };

  const live0 = YX.hooks.onLive;
  YX.hooks.onLive = (msg) => {
    if (live0) try { live0(msg); } catch (e) {}
    if (!renderer.xr.isPresenting) return;
    showHud(msg, '', 'ok', 2200);
  };

  const log0 = YX.hooks.onLogEntry;
  YX.hooks.onLogEntry = (e) => {
    if (log0) try { log0(e); } catch (err) {}
    if (!renderer.xr.isPresenting || !e) return;
    const sub = (e.msgs && e.msgs.filter(Boolean).slice(-2).join(' · ')) || (e.status === 'run' ? T('AI 正在生成…', 'AI working…') : '');
    showHud(e.text, sub, e.status, e.status === 'run' ? 20000 : 4200);
    refreshMenuHeader();
  };

  const vs0 = YX.hooks.onVoiceState;
  YX.hooks.onVoiceState = (st) => {
    if (vs0) try { vs0(st); } catch (e) {}
    hudState.dirty = true;
    if (renderer.xr.isPresenting) {
      if (st.mode !== 'idle' && (st.state === 'listening' || st.state === 'starting')) {
        hudState.until = Math.max(hudState.until, performance.now() + 9000);
      }
      refreshMenuHeader();
    }
  };

  const npcSay0 = YX.hooks.onNpcSay;
  YX.hooks.onNpcSay = (o, name, text, dur) => {
    if (npcSay0) try { npcSay0(o, name, text, dur); } catch (e) {}
    if (renderer.xr.isPresenting) showNpcBubble3D(o, name, text, dur);
  };

  // ============================================================================
  // XR SESSION LIFECYCLE + META QUEST PERFORMANCE TUNING
  // ============================================================================
  let savedDesktop = null;
  let snapCooldown = 0;
  let menuRefreshAcc = 0;
  let menuHoveredNow = false;

  renderer.xr.addEventListener('sessionstart', () => {
    try {
      if (YX.ui && !YX.ui.started()) {
        YX.ui.skipTitle();
        YX.ui.go({ quietVoice: true });
      }
      if (document.pointerLockElement) document.exitPointerLock();
    } catch (e) {}

    const P = W.player;
    savedDesktop = {
      camPos: camera.position.clone(),
      camRot: camera.rotation.clone(),
      near: camera.near,
      grassLow: YX.quality ? YX.quality() === 'low' : false,
    };

    // Place VR rig at player's feet (local-floor adds real user standing height ~1.6m!)
    rig.position.set(P.x, Math.max(0, P.y - 1.65), P.z);
    rig.rotation.set(0, P.yaw, 0);
    camera.position.set(0, 0, 0);
    camera.rotation.set(0, 0, 0);
    camera.near = 0.08;

    // Quest standalone performance tune (smooth 72-90 FPS stereo!)
    if (YX.grass && YX.grass.detail) YX.grass.detail(1);
    document.body.classList.add('vr-active');

    if (YX.spatialAudio) YX.spatialAudio.unlock();

    // Wait one moment for head pose to settle, then summon 3D menu on left-front
    setTimeout(() => {
      if (!renderer.xr.isPresenting) return;
      summonMenuInFront();
      const vs = YX.ui && YX.ui.voiceStatus ? YX.ui.voiceStatus() : {};
      showHud(
        T('欢迎进入 言出法随 VR！', 'Welcome to Spoken World VR!'),
        vs.ready
          ? T('指向任意物体，按住右柄 A 或扳机说话，松开即变！', 'Point at anything, hold Right A or Trigger & speak!')
          : T('用激光点击左侧 3D 菜单施法，或退出 VR 填入 DeepSeek / Gemini 等 Key 解锁完整 AI！', 'Point & click spells on the 3D menu, or add a DeepSeek / Gemini / OpenAI key for full AI!'),
        'ok',
        6500
      );
    }, 350);
  });

  renderer.xr.addEventListener('sessionend', () => {
    vrGrab = null;
    vrMenu.visible = false;
    spellHud.visible = false;
    aimTag.visible = false;
    npcBubble3D.visible = false;
    hudState.hasPos = false;
    document.body.classList.remove('vr-active');

    rig.position.set(0, 0, 0);
    rig.rotation.set(0, 0, 0);
    const P = W.player;
    camera.position.set(P.x, P.y, P.z);
    camera.rotation.set(P.pitch, P.yaw, 0);
    camera.near = savedDesktop ? savedDesktop.near : 0.25;
    camera.updateProjectionMatrix();

    if (YX.grass && YX.grass.detail && savedDesktop && !savedDesktop.grassLow) YX.grass.detail(0);
    savedDesktop = null;
    if (YX.resize) YX.resize();
  });

  // ============================================================================
  // PER-FRAME VR UPDATE (WRAPPED IN TRY/CATCH — NEVER BLOCKS XR FRAME SUBMIT!)
  // ============================================================================
  function getActiveController() {
    let right = null, left = null, any = null;
    for (const st of controllers) {
      if (!st.connected) continue;
      any = st;
      const h = st.inputSource && st.inputSource.handedness;
      if (h === 'right') right = st;
      else if (h === 'left') left = st;
    }
    if (activeHand === 'left' && left) return left;
    return right || left || any;
  }

  function beforeFrame(dt) {
    if (!renderer.xr.isPresenting) return;
    try {
      snapCooldown = Math.max(0, snapCooldown - dt);
      const xc = YX.activeCamera();
      xc.getWorldPosition(headPos);
      xc.getWorldDirection(headDir);

      // Process Quest controller thumbsticks & A/B/X/Y buttons!
      for (const st of controllers) {
        if (!st.connected) continue;
        const hand = st.inputSource && st.inputSource.handedness;
        const gp = st.inputSource && st.inputSource.gamepad;

        // Check Right Trigger hold-to-talk (> 220ms)
        if (st.triggerDownAt && !st.triggerStartedPTT && performance.now() - st.triggerDownAt > 220) {
          st.triggerStartedPTT = true;
          if (YX.ui && YX.ui.talkStart) YX.ui.talkStart(false);
          pulseHaptic(st, 0.35, 30);
        }

        if (gp && gp.buttons) {
          const pressed = (idx) => !!(gp.buttons[idx] && gp.buttons[idx].pressed);
          const was = (idx) => !!st.prevButtons[idx];

          if (hand === 'right') {
            // A button (index 4): Dedicated Hold-to-Talk (Spacebar equivalent!)
            if (pressed(4) && !was(4)) {
              if (YX.spatialAudio) YX.spatialAudio.unlock();
              if (YX.ui && YX.ui.talkStart) YX.ui.talkStart(false);
              pulseHaptic(st, 0.38, 30);
            } else if (!pressed(4) && was(4)) {
              if (YX.ui && YX.ui.talkEnd) YX.ui.talkEnd();
              pulseHaptic(st, 0.22, 22);
            }
            // B button (index 5): Toggle Live Always-Listening!
            if (pressed(5) && !was(5)) {
              if (YX.spatialAudio) YX.spatialAudio.unlock();
              if (YX.ui && YX.ui.liveToggle) YX.ui.liveToggle();
              pulseHaptic(st, 0.4, 40);
            }
          } else if (hand === 'left') {
            // X button (index 4): Undo last spell!
            if (pressed(4) && !was(4)) {
              if (YX.ui && YX.ui.undo) YX.ui.undo();
              pulseHaptic(st, 0.35, 30);
            }
            // Y button (index 5): Toggle / Re-summon 3D Spatial VR Menu!
            if (pressed(5) && !was(5)) {
              if (vrMenu.visible) vrMenu.visible = false;
              else summonMenuInFront();
              pulseHaptic(st, 0.3, 25);
            }
          }

          for (let b = 0; b < gp.buttons.length; b++) st.prevButtons[b] = pressed(b);
        }

        // Thumbstick Locomotion (skipped on the hand currently grabbing an object so stick reels/rotates it instead!)
        if (gp && gp.axes && gp.axes.length >= 4 && !(vrGrab && vrGrab.ctrlState === st)) {
          const ax = gp.axes[2] || 0, ay = gp.axes[3] || 0;
          if (hand === 'left' && (Math.abs(ax) > 0.16 || Math.abs(ay) > 0.16)) {
            if (YX.cine && YX.cine.active) YX.cineStop();
            const sprint = gp.buttons && ((gp.buttons[3] && gp.buttons[3].pressed) || (gp.buttons[0] && gp.buttons[0].pressed));
            const speed = (W.player.fly ? 14 : 4.8) * (sprint ? 2.1 : 1.0);
            const fwd = headDir.clone(); fwd.y = 0;
            if (fwd.lengthSq() > 1e-5) fwd.normalize(); else fwd.set(0, 0, -1);
            headRight.crossVectors(fwd, upVec).normalize();
            rig.position.addScaledVector(fwd, -ay * speed * dt);
            rig.position.addScaledVector(headRight, ax * speed * 0.85 * dt);
            rig.position.x = YX.clamp(rig.position.x, -520, 520);
            rig.position.z = YX.clamp(rig.position.z, -520, 520);
          } else if (hand === 'right') {
            if (Math.abs(ax) > 0.65 && snapCooldown <= 0) {
              if (YX.cine && YX.cine.active) YX.cineStop();
              rig.rotation.y -= Math.sign(ax) * (Math.PI / 6);
              snapCooldown = 0.28;
            }
            if (Math.abs(ay) > 0.35) {
              if (YX.cine && YX.cine.active) YX.cineStop();
              const climb = -ay * (W.player.fly ? 11.5 : 5.5) * dt;
              const floorY = YX.lift || 0;
              rig.position.y = Math.max(floorY, Math.min(380, rig.position.y + climb));
              W.player.fly = rig.position.y > floorY + 0.35;
            }
          }
        }
      }

      // Smoothly step onto indoor room floors when walking inside buildings!
      if (!W.player.fly && !(YX.cine && YX.cine.active)) {
        const floorY = YX.lift || 0;
        rig.position.y += (floorY - rig.position.y) * Math.min(1, dt * 9);
      }

      // Update rig matrices & sync W.player from LIVE Quest headset world pose!
      rig.updateMatrixWorld(true);
      const liveCam = YX.activeCamera();
      liveCam.getWorldPosition(headPos);
      liveCam.getWorldDirection(headDir);
      W.player.x = headPos.x;
      W.player.y = Math.max(0.4, headPos.y);
      W.player.z = headPos.z;
      W.player.yaw = Math.atan2(-headDir.x, -headDir.z);
      W.player.pitch = Math.asin(YX.clamp(headDir.y, -0.99, 0.99));

      // Update 6-DoF laser grab if active
      updateVRGrab(dt);

      // Pre-check whether any connected controller is hovering the 3D VR Menu (freezes W.aim on user's chosen world target!)
      menuHoveredNow = false;
      if (vrMenu.visible) {
        for (const st of controllers) {
          if (!st.connected) continue;
          if (raycastMenu(st)) { menuHoveredNow = true; break; }
        }
      }
    } catch (e) {
      // Never allow a VR controller/input glitch to halt XR stereo rendering!
    }
  }

  function afterAim(dt) {
    if (!renderer.xr.isPresenting) return;
    try {
      const activeCtrl = getActiveController();
      const vs = YX.ui && YX.ui.voiceStatus ? YX.ui.voiceStatus() : { mode: 'idle', state: 'idle' };
      const listening = vs.mode !== 'idle' && (vs.state === 'listening' || vs.state === 'starting');

      // 1. Update controller laser visuals & menu hover highlight
      let menuHovered = false;
      for (const st of controllers) {
        if (!st.connected) continue;
        const mHit = raycastMenu(st);
        const newHover = mHit && mHit.object.userData.vrBtn ? mHit.object.userData.vrBtn : null;
        if (st.hoveredBtn && st.hoveredBtn !== newHover) {
          st.hoveredBtn.hovered = false;
          drawMenuBtn(st.hoveredBtn, false);
        }
        st.hoveredBtn = newHover;
        if (newHover) {
          menuHovered = true;
          newHover.hovered = true;
          drawMenuBtn(newHover, true);
          st.vis.ray.scale.z = Math.min(5, mHit.distance);
          st.vis.dot.position.set(0, 0, -mHit.distance);
          st.vis.dot.visible = true;
          st.vis.rayMat.color.set('#38bdf8');
          continue;
        }

        const isMain = st === activeCtrl;
        if (isMain) {
          const a = W.grabbed || W.aim;
          let d = 18;
          if (W.aimPoint && a) d = Math.max(0.5, Math.min(75, Math.hypot(a.x - headPos.x, a.z - headPos.z)));
          else if (W.aimPoint) d = Math.max(0.5, Math.min(75, Math.hypot(W.aimPoint[0] - headPos.x, W.aimPoint[1] - headPos.z)));
          st.vis.ray.scale.z = d;
          st.vis.dot.position.set(0, 0, -Math.min(d, 45));
          st.vis.dot.visible = !!(a || W.aimOk);
          if (listening) st.vis.rayMat.color.set('#ffd84a');
          else if (vrGrab) st.vis.rayMat.color.set('#f97316');
          else if (a && a.type === 'person') st.vis.rayMat.color.set('#34d399');
          else st.vis.rayMat.color.set('#f8fafc');
        } else {
          st.vis.ray.scale.z = vrMenu.visible ? 3.5 : 1.2;
          st.vis.dot.visible = false;
          st.vis.rayMat.color.set('#38bdf8');
        }
      }

      // 2. Update 3D Aim Tag above laser target
      const targetObj = W.grabbed || (!menuHovered ? W.aim : null);
      if (targetObj && !targetObj.dead && !(YX.cine && YX.cine.active)) {
        const isNpc = targetObj.type === 'person';
        const isGrab = targetObj === W.grabbed;
        const title = (isGrab ? T('抓着: ', 'Holding: ') : '') + YX.lab(targetObj);
        const sub = isGrab
          ? T('摇杆调远近/旋转 · 松开 Grip 放下', 'Stick: Reel/Turn · Release Grip to drop')
          : isNpc
            ? T('扣扳机对话 · 按住 A 施法 · Grip 移动', 'Tap Trigger: Talk · Hold A: Speak · Grip: Move')
            : T('按住 A/扳机说话 · Grip 抓取移动', 'Hold A/Trigger: Speak · Grip: Grab & Move');
        const h = targetObj.size ? targetObj.size[1] : 1.5;
        updateAimTag(title, sub, new THREE.Vector3(targetObj.x, targetObj.y + Math.min(h + 0.3, 9), targetObj.z), isNpc, isGrab);
      } else {
        aimTag.visible = false;
      }

      // 3. Update 3D Soft-Follow Voice & Spell Subtitle HUD
      const now = performance.now();
      const showSpell = listening || now < hudState.until;
      if (showSpell) {
        paintSpellHud();
        const flatFwd = headDir.clone(); flatFwd.y = 0;
        if (flatFwd.lengthSq() < 1e-4) flatFwd.set(0, 0, -1);
        flatFwd.normalize();
        const wantPos = headPos.clone().addScaledVector(flatFwd, 1.38).add(new THREE.Vector3(0, -0.34, 0));
        if (!hudState.hasPos) { hudState.pos.copy(wantPos); hudState.hasPos = true; }
        else hudState.pos.lerp(wantPos, Math.min(1, dt * 4.5));
        spellHud.position.copy(hudState.pos);
        spellHud.lookAt(headPos);
        spellHud.visible = true;
      } else {
        spellHud.visible = false;
        hudState.hasPos = false;
      }

      // 4. Update 3D Spatial NPC Speech Bubble
      if (npcState && npcState.o && !npcState.o.dead && now < npcState.until) {
        const o = npcState.o;
        const h = o.size ? o.size[1] : 1.8;
        npcBubble3D.position.set(o.x, o.y + h + 0.48, o.z);
        npcBubble3D.lookAt(headPos);
        npcBubble3D.visible = true;
      } else {
        npcBubble3D.visible = false;
      }

      // 5. Refresh 3D VR menu telemetry once per second
      if (vrMenu.visible) {
        menuRefreshAcc += dt;
        if (menuRefreshAcc >= 1.0) {
          menuRefreshAcc = 0;
          refreshMenuHeader();
        }
      }
    } catch (e) {}
  }

  function getAimRay() {
    if (!renderer.xr.isPresenting) return null;
    const st = getActiveController();
    if (!st || !st.connected) return null;
    st.controller.updateMatrixWorld(true);
    tempMat.identity().extractRotation(st.controller.matrixWorld);
    aimOrigin.setFromMatrixPosition(st.controller.matrixWorld);
    aimDir.set(0, 0, -1).applyMatrix4(tempMat).normalize();
    if (aimDir.lengthSq() < 0.1) return null;
    return { origin: aimOrigin, direction: aimDir };
  }

  function setRigPose(x, y, z, yaw) {
    rig.position.set(x, Math.max(0, y - 1.65), z);
    rig.rotation.set(0, yaw, 0);
  }

  // ============================================================================
  // MOUNT PROMINENT "ENTER VR (Meta Quest)" BUTTON
  // ============================================================================
  function mountVRButton() {
    const style = document.createElement('style');
    style.textContent =
      '#sw-vr-btn{position:fixed;right:16px;bottom:14px;z-index:65;display:inline-flex;align-items:center;gap:8px;padding:10px 18px;border-radius:999px;border:1px solid rgba(255,216,74,.65);background:linear-gradient(135deg,rgba(14,116,144,.92),rgba(79,70,229,.92));color:#fff;font:600 13px/1 var(--f-display,system-ui,sans-serif);letter-spacing:.05em;cursor:pointer;box-shadow:0 8px 28px rgba(0,0,0,.45);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);transition:transform .16s,box-shadow .16s}'
      + '#sw-vr-btn:hover{transform:translateY(-2px);box-shadow:0 12px 32px rgba(0,0,0,.55)}'
      + '#sw-vr-btn.passive{background:rgba(16,20,30,.84);border-color:rgba(125,211,252,.45);color:#e2e8f0;font-weight:500}'
      + 'body.vr-active #top,body.vr-active #bar,body.vr-active #log,body.vr-active #aim,body.vr-active #aimLabel,body.vr-active #spell,body.vr-active #pad,body.vr-active #demoBar,body.vr-active #toasts{display:none!important}';
    document.head.appendChild(style);

    const btn = document.createElement('button');
    btn.id = 'sw-vr-btn';
    btn.type = 'button';
    btn.textContent = T('检测 Meta Quest WebXR…', 'Checking Meta Quest WebXR…');
    document.body.appendChild(btn);

    let currentSession = null;
    const setIdleLabel = () => {
      btn.textContent = T('🥽 进入 VR (Meta Quest)', '🥽 ENTER VR (Meta Quest)');
      btn.classList.remove('passive');
    };

    const onEnd = () => {
      currentSession = null;
      setIdleLabel();
    };

    if ('xr' in navigator) {
      navigator.xr.isSessionSupported('immersive-vr').then((supported) => {
        if (supported) {
          setIdleLabel();
          btn.onclick = async (e) => {
            e.stopPropagation();
            if (YX.spatialAudio) YX.spatialAudio.unlock();
            if (!currentSession) {
              try {
                btn.textContent = T('正在进入 VR…', 'Starting VR…');
                // CRITICAL: call requestSession immediately inside user click gesture!
                const session = await navigator.xr.requestSession('immersive-vr', {
                  optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking']
                });
                session.addEventListener('end', onEnd);
                try {
                  renderer.xr.setReferenceSpaceType('local-floor');
                  await renderer.xr.setSession(session);
                } catch (refErr) {
                  // Graceful fallback if Quest Guardian is off / seated mode!
                  renderer.xr.setReferenceSpaceType('local');
                  await renderer.xr.setSession(session);
                }
                currentSession = session;
                btn.textContent = T('退出 VR', 'EXIT VR');
              } catch (err) {
                console.error('[Spoken World VR]', err);
                btn.textContent = T('VR 启动失败: ', 'VR Error: ') + (err && err.message ? err.message : 'denied');
                setTimeout(setIdleLabel, 3500);
              }
            } else {
              currentSession.end();
            }
          };
        } else {
          btn.classList.add('passive');
          btn.textContent = T('🥽 VR 就绪 · 请用 Meta Quest 浏览器打开', '🥽 VR Ready · Open in Meta Quest Browser');
          btn.onclick = (e) => {
            e.stopPropagation();
            if (YX.ui && YX.ui.toast) {
              YX.ui.toast(T('已启用 Meta Quest WebXR VR！请在 Quest 浏览器打开此 HTTPS 网址并点击“进入 VR”。', 'Meta Quest WebXR VR is ready! Open this HTTPS URL in Meta Quest Browser and tap ENTER VR.'), 5500);
            }
          };
        }
      }).catch(() => {
        btn.classList.add('passive');
        btn.textContent = T('🥽 VR 就绪 · 请用 Meta Quest 打开', '🥽 VR Ready · Open on Meta Quest');
      });
    } else {
      btn.classList.add('passive');
      btn.textContent = T('🥽 VR 就绪 · 请用 Meta Quest HTTPS 打开', '🥽 VR Ready · Open via HTTPS on Meta Quest');
      btn.onclick = (e) => {
        e.stopPropagation();
        if (YX.ui && YX.ui.toast) {
          YX.ui.toast(T('请在 Meta Quest 浏览器中通过 HTTPS 访问此页面以进入沉浸式 VR！', 'Open this page over HTTPS in Meta Quest Browser to enter immersive VR!'), 5200);
        }
      };
    }
  }

  mountVRButton();

  YX.vr = {
    rig,
    controllers,
    beforeFrame,
    afterAim,
    getAimRay,
    setRigPose,
    summonMenu: summonMenuInFront,
    isHoveringMenu: () => menuHoveredNow,
    isGrabbing: () => !!vrGrab,
    isPresenting: () => !!(renderer.xr && renderer.xr.isPresenting),
  };
})();
