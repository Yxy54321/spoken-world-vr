/* Spoken World VR · Procedural 3D HRTF Spatial Audio Engine (Zero External Files)
   Synchronized every frame to the live Meta Quest 6-DoF head pose (or desktop camera):
   - Weather soundscapes: spatialized rain/storm + distant thunder + altitude wind breeze
   - Localized 3D landmarks (Web Audio PannerNode HRTF): nearest fountain, pond, campfire, moving vehicles
   - Living town ambience: spatialized daytime birdsong near trees/birds & nighttime crickets
   - Spatialized "言出法随" spell chimes, footsteps, grab/drop feedback & NPC voice pings */
'use strict';
(function () {
  const YX = window.YX, THREE = window.THREE;
  if (!YX || !THREE) return;

  class SpokenSpatialAudio {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.noiseBuf = null;
      this.muted = false;
      this.unlocked = false;
      this.loops = new Map();
      this._pos = new THREE.Vector3();
      this._quat = new THREE.Quaternion();
      this._fwd = new THREE.Vector3();
      this._up = new THREE.Vector3();
      this._lastP = new THREE.Vector3();
      this._hasLastP = false;
      this._stepDist = 0;
      this._scanT = 0;
      this._birdT = 2.5;
      this._thunderT = 6;
      this._landmarks = { fountain: null, pond: null, campfire: null, vehicle: null, bird: null };
      this._npcSpeech = null; // { obj, src, panner, gain, token }
      this._speechSeq = 0;
      this._bindUnlock();
      this._hookEngine();
    }

    _bindUnlock() {
      const go = () => this.unlock();
      window.addEventListener('pointerdown', go, { passive: true });
      window.addEventListener('keydown', go, { passive: true });
      window.addEventListener('click', go, { passive: true });
    }

    unlock() {
      if (YX.ui && YX.ui.soundEnabled && !YX.ui.soundEnabled()) this.muted = true;
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        try {
          this.ctx = new AC();
          this.master = this.ctx.createGain();
          this.master.gain.value = this.muted ? 0.0 : 0.85;
          this.master.connect(this.ctx.destination);
          this._buildNoise();
          this._initLoops();
        } catch (e) {
          this.ctx = null;
          return false;
        }
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this.unlocked = true;
      return true;
    }

    setMuted(m) {
      this.muted = !!m;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(this.muted ? 0.0 : 0.85, this.ctx.currentTime, 0.05);
      }
    }

    isMuted() {
      return this.muted;
    }

    _buildNoise() {
      const sr = this.ctx.sampleRate, len = sr * 2;
      const buf = this.ctx.createBuffer(1, len, sr);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }

    _makePanner(pos, opt) {
      opt = opt || {};
      const p = this.ctx.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = opt.refDistance || 3.5;
      p.maxDistance = opt.maxDistance || 75;
      p.rolloffFactor = opt.rolloffFactor || 1.15;
      this._setPannerPos(p, pos || [0, 0, 0]);
      p.connect(this.master);
      return p;
    }

    _setPannerPos(panner, pos) {
      if (!panner || !this.ctx || !pos) return;
      const x = Array.isArray(pos) ? pos[0] : pos.x;
      const y = Array.isArray(pos) ? pos[1] : pos.y;
      const z = Array.isArray(pos) ? pos[2] : pos.z;
      if (!isFinite(x) || !isFinite(y) || !isFinite(z)) return;
      const t = this.ctx.currentTime;
      if (panner.positionX) {
        panner.positionX.setValueAtTime(x, t);
        panner.positionY.setValueAtTime(y, t);
        panner.positionZ.setValueAtTime(z, t);
      } else if (panner.setPosition) {
        panner.setPosition(x, y, z);
      }
    }

    _registerLoop(id, cfg) {
      if (!this.ctx) return;
      const panner = cfg.ambient ? null : this._makePanner(cfg.pos || [0, 0, 0], cfg);
      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;
      gain.connect(panner || this.master);

      let filter = null, osc = null, src = null;
      if (cfg.type === 'motor') {
        osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = cfg.freq || 78;
        filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 210;
        filter.Q.value = 1.6;
        osc.connect(filter);
        filter.connect(gain);
        osc.start();
      } else {
        src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        src.loop = true;
        filter = this.ctx.createBiquadFilter();
        filter.type = cfg.filterType || 'bandpass';
        filter.frequency.value = cfg.freq || 800;
        filter.Q.value = cfg.Q || 1.0;
        src.connect(filter);
        filter.connect(gain);
        src.start();
      }
      this.loops.set(id, { panner, gain, filter, osc, src });
    }

    _initLoops() {
      this._registerLoop('wind', { ambient: true, filterType: 'bandpass', freq: 320, Q: 1.8 });
      this._registerLoop('rain', { ambient: true, filterType: 'bandpass', freq: 1650, Q: 0.65 });
      this._registerLoop('fountain', { filterType: 'bandpass', freq: 1350, Q: 0.9, refDistance: 4.5, maxDistance: 45, rolloffFactor: 1.3 });
      this._registerLoop('pond', { filterType: 'lowpass', freq: 520, Q: 0.8, refDistance: 5.5, maxDistance: 48, rolloffFactor: 1.25 });
      this._registerLoop('campfire', { filterType: 'bandpass', freq: 680, Q: 1.9, refDistance: 3.0, maxDistance: 32, rolloffFactor: 1.4 });
      this._registerLoop('vehicle', { type: 'motor', freq: 74, refDistance: 5.0, maxDistance: 55, rolloffFactor: 1.35 });
    }

    _setLoop(id, vol, freq, pos) {
      const l = this.loops.get(id);
      if (!l || !this.ctx || this.ctx.state !== 'running') return;
      const t = this.ctx.currentTime;
      l.gain.gain.setTargetAtTime(Math.max(0.0001, Math.min(0.6, vol || 0)), t, 0.08);
      if (freq != null && isFinite(freq)) {
        if (l.osc) l.osc.frequency.setTargetAtTime(Math.max(30, freq), t, 0.09);
        else if (l.filter) l.filter.frequency.setTargetAtTime(Math.max(60, Math.min(12000, freq)), t, 0.09);
      }
      if (pos && l.panner) this._setPannerPos(l.panner, pos);
    }

    playTone(pos, opt) {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
      opt = opt || {};
      const t = this.ctx.currentTime + (opt.delay || 0);
      const dur = opt.duration || 0.22;
      const panner = pos ? this._makePanner(pos, { refDistance: opt.refDistance || 5, maxDistance: 90 }) : null;
      const osc = this.ctx.createOscillator();
      osc.type = opt.type || 'sine';
      osc.frequency.setValueAtTime(opt.freq || 520, t);
      if (opt.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, opt.slideTo), t + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(opt.volume || 0.14, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g);
      g.connect(panner || this.master);
      osc.start(t);
      osc.stop(t + dur + 0.03);
    }

    playNoise(pos, opt) {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted || !this.noiseBuf) return;
      opt = opt || {};
      const t = this.ctx.currentTime + (opt.delay || 0);
      const dur = opt.duration || 0.25;
      const panner = pos ? this._makePanner(pos, { refDistance: opt.refDistance || 6, maxDistance: 110 }) : null;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = this.ctx.createBiquadFilter();
      f.type = opt.filterType || 'bandpass';
      f.frequency.setValueAtTime(opt.freq || 1200, t);
      if (opt.slideTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, opt.slideTo), t + dur);
      f.Q.value = opt.Q || 1.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(opt.volume || 0.18, t + Math.min(0.04, dur * 0.2));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f);
      f.connect(g);
      g.connect(panner || this.master);
      src.start(t);
      src.stop(t + dur + 0.04);
    }

    playClick(pos, pitch, volume) {
      this.playTone(pos, { freq: pitch || 960, slideTo: (pitch || 960) * 0.42, duration: 0.055, type: 'triangle', volume: volume || 0.16, refDistance: 1.5 });
    }

    playSpell(kind, pos) {
      const p = pos || this._aimWorldPos();
      if (kind === 'add' || kind === 'born') {
        this.playTone(p, { freq: 523.25, duration: 0.16, volume: 0.14, type: 'sine' });
        this.playTone(p, { freq: 659.25, duration: 0.18, volume: 0.13, type: 'sine', delay: 0.07 });
        this.playTone(p, { freq: 783.99, duration: 0.28, volume: 0.14, type: 'triangle', delay: 0.14 });
      } else if (kind === 'remove') {
        this.playTone(p, { freq: 440, slideTo: 180, duration: 0.2, volume: 0.14, type: 'sine' });
      } else if (kind === 'undo') {
        this.playTone(p, { freq: 520, duration: 0.09, volume: 0.11, type: 'triangle' });
        this.playTone(p, { freq: 392, duration: 0.14, volume: 0.11, type: 'triangle', delay: 0.06 });
      } else if (kind === 'env') {
        this.playTone(null, { freq: 330, slideTo: 495, duration: 0.42, volume: 0.09, type: 'sine' });
      } else {
        this.playTone(p, { freq: 680, slideTo: 820, duration: 0.11, volume: 0.11, type: 'triangle' });
      }
    }

    _aimWorldPos() {
      const W = YX.world;
      if (!W) return null;
      if (W.aim && !W.aim.dead) return [W.aim.x, W.aim.y + (W.aim.size ? W.aim.size[1] * 0.5 : 1.0), W.aim.z];
      if (W.aimPoint) return [W.aimPoint[0], 0.5, W.aimPoint[1]];
      return null;
    }

    _hookEngine() {
      // Enhance Spoken World's 2D sfx with 3D HRTF spatial chimes when spatial audio is active!
      const sfx0 = YX.sfx;
      YX.sfx = (name, pos) => {
        if (YX.ui && YX.ui.soundEnabled && !YX.ui.soundEnabled()) return;
        if (this.ctx && this.ctx.state === 'running' && !this.muted) {
          this.playSpell(name, pos);
          return;
        }
        if (sfx0) sfx0(name);
      };

      // Gentle 3D spatialized chime when a townsperson speaks (skipped when realistic neural voice is active)
      const npc0 = YX.hooks.onNpcSay;
      YX.hooks.onNpcSay = (o, name, text, dur) => {
        if (npc0) try { npc0(o, name, text, dur); } catch (e) {}
        if (YX.npcVoice && YX.npcVoice.isSpeakingEnabled && YX.npcVoice.isSpeakingEnabled()) return;
        if (o && text && text !== '…' && this.ctx && this.ctx.state === 'running' && !this.muted) {
          const base = o.params && o.params.age === 'child' ? 760 : 480 + ((o.id * 53) % 190);
          this.playTone([o.x, o.y + (o.size ? o.size[1] : 1.7), o.z], { freq: base, slideTo: base * 1.18, duration: 0.11, volume: 0.09, type: 'sine', refDistance: 2.5 });
        }
      };
    }

    async decodeAudio(arrayBuffer) {
      if (!this.unlock() || !this.ctx) return null;
      // Slice copy because decodeAudioData detaches the passed ArrayBuffer
      const copy = arrayBuffer.slice ? arrayBuffer.slice(0) : arrayBuffer;
      return await this.ctx.decodeAudioData(copy);
    }

    stopNpcAudio() {
      this._speechSeq++;
      const cur = this._npcSpeech;
      if (!cur) return;
      this._npcSpeech = null;
      try {
        if (this.ctx && cur.gain) {
          const t = this.ctx.currentTime;
          cur.gain.gain.cancelScheduledValues(t);
          cur.gain.gain.setValueAtTime(Math.max(0.0001, cur.gain.gain.value), t);
          cur.gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
        }
        setTimeout(() => {
          try { cur.src.stop(); } catch (e) {}
          try { cur.src.disconnect(); } catch (e) {}
          try { cur.gain.disconnect(); } catch (e) {}
          try { if (cur.panner) cur.panner.disconnect(); } catch (e) {}
        }, 35);
      } catch (e) {}
      if (cur.resolve) cur.resolve();
    }

    async playNpcAudio(obj, data, opt) {
      opt = opt || {};
      if (this.muted) return { duration: 0, done: Promise.resolve(), stop: () => {} };
      if (!this.unlock() || !this.ctx) return { duration: 0, done: Promise.resolve(), stop: () => {} };
      if (this.ctx.state === 'suspended') {
        try { await this.ctx.resume(); } catch (e) {}
      }
      const token = ++this._speechSeq;
      let buf = data;
      if (!(data instanceof AudioBuffer)) {
        buf = await this.decodeAudio(data);
      }
      if (!buf || token !== this._speechSeq) return { duration: 0, done: Promise.resolve(), stop: () => {} };

      this.stopNpcAudio();

      const headY = obj ? (obj.y + (obj.size ? obj.size[1] * 0.88 : 1.58)) : 1.58;
      const panner = obj ? this._makePanner([obj.x, headY, obj.z], {
        refDistance: 3.2,
        maxDistance: 70,
        rolloffFactor: 0.78,
      }) : null;

      const gain = this.ctx.createGain();
      const vol = opt.volume != null ? opt.volume : 1.25;
      const t0 = this.ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(vol, t0 + 0.015);
      gain.connect(panner || this.master);

      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const rate = opt.rate || 1.0;
      src.playbackRate.value = rate;
      src.connect(gain);

      const duration = buf.duration / rate;
      let resolveDone;
      const done = new Promise((res) => { resolveDone = res; });
      const rec = { obj, src, panner, gain, token, resolve: resolveDone };
      this._npcSpeech = rec;

      src.onended = () => {
        if (this._npcSpeech === rec) this._npcSpeech = null;
        try { src.disconnect(); gain.disconnect(); if (panner) panner.disconnect(); } catch (e) {}
        resolveDone();
      };
      src.start(t0);

      return {
        duration,
        done,
        stop: () => { if (this._npcSpeech === rec) this.stopNpcAudio(); },
      };
    }

    _updateListener() {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const cam = YX.activeCamera ? YX.activeCamera() : (YX.three && YX.three.camera);
      if (!cam) return;
      cam.getWorldPosition(this._pos);
      cam.getWorldQuaternion(this._quat);
      this._fwd.set(0, 0, -1).applyQuaternion(this._quat).normalize();
      this._up.set(0, 1, 0).applyQuaternion(this._quat).normalize();
      const L = this.ctx.listener, t = this.ctx.currentTime;
      if (L.positionX) {
        L.positionX.setValueAtTime(this._pos.x, t);
        L.positionY.setValueAtTime(this._pos.y, t);
        L.positionZ.setValueAtTime(this._pos.z, t);
        L.forwardX.setValueAtTime(this._fwd.x, t);
        L.forwardY.setValueAtTime(this._fwd.y, t);
        L.forwardZ.setValueAtTime(this._fwd.z, t);
        L.upX.setValueAtTime(this._up.x, t);
        L.upY.setValueAtTime(this._up.y, t);
        L.upZ.setValueAtTime(this._up.z, t);
      } else if (L.setPosition) {
        L.setPosition(this._pos.x, this._pos.y, this._pos.z);
        L.setOrientation(this._fwd.x, this._fwd.y, this._fwd.z, this._up.x, this._up.y, this._up.z);
      }
    }

    _scanLandmarks() {
      const W = YX.world;
      if (!W) return;
      const px = this._pos.x, pz = this._pos.z;
      const best = { fountain: null, pond: null, campfire: null, vehicle: null, bird: null };
      const bd = { fountain: 45, pond: 50, campfire: 32, vehicle: 55, bird: 42 };
      for (const o of W.objs.values()) {
        if (o.dead) continue;
        const d = Math.hypot(o.x - px, o.z - pz);
        if (o.type === 'fountain' && d < bd.fountain) { bd.fountain = d; best.fountain = o; }
        else if (o.type === 'pond' && d < bd.pond) { bd.pond = d; best.pond = o; }
        else if (o.type === 'campfire' && d < bd.campfire) { bd.campfire = d; best.campfire = o; }
        else if ((o.type === 'car' || o.type === 'bus') && o.vel > 0.35 && d < bd.vehicle) { bd.vehicle = d; best.vehicle = o; }
        else if ((o.type === 'bird' || o.type === 'tree') && d > 3 && d < bd.bird) { bd.bird = d; best.bird = o; }
      }
      this._landmarks = best;
    }

    update(dt) {
      if (YX.ui && YX.ui.soundEnabled) {
        const wantMute = !YX.ui.soundEnabled();
        if (wantMute !== this.muted) this.setMuted(wantMute);
      }
      if (!this.ctx || this.ctx.state !== 'running') return;
      this._updateListener();

      const W = YX.world;
      if (!W) return;
      const E = W.env, P = W.player, t = W.time || 0;
      const indoors = !!(YX.insideOf && YX.insideOf());
      const speechDuck = this._npcSpeech ? 0.42 : 1.0;
      const indoorAtten = (indoors ? 0.28 : 1.0) * speechDuck;

      // Track speaking NPC live in 3D HRTF space every frame (even while they walk over to you!)
      if (this._npcSpeech && this._npcSpeech.panner && this._npcSpeech.obj && !this._npcSpeech.obj.dead) {
        const so = this._npcSpeech.obj;
        this._setPannerPos(this._npcSpeech.panner, [so.x, so.y + (so.size ? so.size[1] * 0.88 : 1.58), so.z]);
      }

      // Refresh nearest landmarks twice per second
      this._scanT -= dt;
      if (this._scanT <= 0) {
        this._scanT = 0.45;
        this._scanLandmarks();
      }

      // 1. Wind / altitude breeze
      const altK = Math.min(1, Math.max(0, (this._pos.y - 3.5) / 28));
      const wxWind = E.weather === 'storm' ? 0.14 : E.weather === 'rain' ? 0.05 : E.weather === 'snow' ? 0.04 : 0.02;
      this._setLoop('wind', (wxWind + altK * 0.11) * indoorAtten, 240 + altK * 420 + Math.sin(t * 0.7) * 55);

      // 2. Rain / Storm + occasional distant thunder
      const isStorm = E.weather === 'storm', isRain = E.weather === 'rain' || isStorm;
      this._setLoop('rain', isRain ? (isStorm ? 0.19 : 0.11) * indoorAtten : 0, isStorm ? 1450 : 1950);
      if (isStorm) {
        this._thunderT -= dt;
        if (this._thunderT <= 0) {
          this._thunderT = 9 + Math.random() * 14;
          const a = Math.random() * Math.PI * 2;
          this.playNoise([this._pos.x + Math.cos(a) * 35, this._pos.y + 25, this._pos.z + Math.sin(a) * 35], {
            filterType: 'lowpass', freq: 145, slideTo: 48, Q: 0.9, duration: 2.4, volume: 0.36 * indoorAtten, refDistance: 24
          });
        }
      }

      // 3. Spatialized landmarks (Fountain, Pond, Campfire, Traffic)
      const lm = this._landmarks;
      if (lm.fountain && !lm.fountain.dead) {
        this._setLoop('fountain', 0.15 * indoorAtten, 1280 + Math.sin(t * 3.1) * 140, [lm.fountain.x, lm.fountain.y + 1.2, lm.fountain.z]);
      } else this._setLoop('fountain', 0);

      if (lm.pond && !lm.pond.dead) {
        this._setLoop('pond', 0.065 * indoorAtten, 440 + Math.sin(t * 1.4) * 90, [lm.pond.x, lm.pond.y + 0.15, lm.pond.z]);
      } else this._setLoop('pond', 0);

      if (lm.campfire && !lm.campfire.dead) {
        this._setLoop('campfire', (0.14 + Math.sin(t * 17) * 0.03) * indoorAtten, 650 + Math.sin(t * 11) * 180, [lm.campfire.x, lm.campfire.y + 0.45, lm.campfire.z]);
      } else this._setLoop('campfire', 0);

      if (lm.vehicle && !lm.vehicle.dead && lm.vehicle.vel > 0.35) {
        const v = lm.vehicle;
        this._setLoop('vehicle', (v.type === 'bus' ? 0.07 : 0.045) * indoorAtten, (v.type === 'bus' ? 56 : 78) + v.vel * 4.5, [v.x, v.y + 0.7, v.z]);
      } else this._setLoop('vehicle', 0);

      // 4. Spatial daytime birdsong / nighttime crickets
      this._birdT -= dt;
      if (this._birdT <= 0 && !indoors && !isRain) {
        const en = YX.envNow ? YX.envNow() : { night: 0 };
        if (en.night < 0.45) {
          this._birdT = 2.6 + Math.random() * 4.8;
          const b = lm.bird;
          const bx = b ? b.x : this._pos.x + (Math.random() - 0.5) * 24;
          const by = b ? (b.y + (b.size ? b.size[1] * 0.8 : 5)) : this._pos.y + 6;
          const bz = b ? b.z : this._pos.z + (Math.random() - 0.5) * 24;
          const f0 = 2400 + Math.random() * 1400;
          this.playTone([bx, by, bz], { freq: f0, slideTo: f0 * 1.32, duration: 0.09, volume: 0.045, type: 'sine', refDistance: 8 });
          this.playTone([bx, by, bz], { freq: f0 * 1.15, slideTo: f0 * 0.86, duration: 0.11, volume: 0.04, type: 'sine', delay: 0.11, refDistance: 8 });
        } else {
          this._birdT = 1.8 + Math.random() * 3.2;
          const a = Math.random() * Math.PI * 2, d = 5 + Math.random() * 10;
          const cx = this._pos.x + Math.cos(a) * d, cz = this._pos.z + Math.sin(a) * d;
          for (let k = 0; k < 3; k++) {
            this.playTone([cx, 0.3, cz], { freq: 4250, duration: 0.04, volume: 0.022, type: 'sine', delay: k * 0.06, refDistance: 4 });
          }
        }
      }

      // 5. Ground footsteps while walking (desktop or Meta Quest smooth stick walk!)
      if (this._hasLastP) {
        const moveXZ = Math.hypot(this._pos.x - this._lastP.x, this._pos.z - this._lastP.z);
        if (!P.fly && this._pos.y < 3.0 && moveXZ > 0.002 && moveXZ < 1.5) {
          this._stepDist += moveXZ;
          if (this._stepDist >= 1.25) {
            this._stepDist = 0;
            this.playNoise([this._pos.x, Math.max(0.05, this._pos.y - 1.5), this._pos.z], {
              filterType: 'bandpass', freq: indoors ? 420 : 620, Q: 1.5, duration: 0.065, volume: 0.065, refDistance: 1.5
            });
          }
        }
      }
      this._lastP.copy(this._pos);
      this._hasLastP = true;
    }
  }

  YX.spatialAudio = new SpokenSpatialAudio();
})();
