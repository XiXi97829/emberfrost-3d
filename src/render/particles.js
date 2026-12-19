// 粒子与氛围光点：收集宝石、死亡破碎、落地尘埃、胜利礼花，以及神庙中漂浮的微光。
// 对应 docs/特效打磨规格-v1.md 的 VFX-02（环境浮尘降噪）/ VFX-05（implode）/ VFX-08（groundRing）/ VFX-10（池 520 / 溢出 / 遮脸防护）。
import * as THREE from 'three';
import { getMaterialTextures, mulberry32 } from './textures.js';

const _c = new THREE.Color();

export class ParticleSystem {
  constructor(scene, max = 520) {
    this.max = max;
    this.cursor = 0;
    this.alive = 0;
    this.p0Count = 0; // 仅统计（供验收：弹窗后主爆生成计数）
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.size1 = new Float32Array(max);
    this.alpha0 = new Float32Array(max);
    this.gravity = new Float32Array(max);
    this.drag = new Float32Array(max);
    for (let i = 0; i < max; i++) {
      this.pos[i * 3 + 1] = -100;
      this.size0[i] = this.size1[i] = 0.1;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry = geo;

    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 800 } },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute vec3 aColor;
        attribute float aAlpha;
        uniform float uScale;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.6), 1.0, 190.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          if (d > 0.5) discard;
          float a = smoothstep(0.5, 0.0, d);
          a = pow(a, 1.5);
          gl_FragColor = vec4(vColor * (1.0 + 0.5 * a), a * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
    scene.add(this.points);
  }

  setScale(scale) {
    this.material.uniforms.uScale.value = scale;
  }

  /** 切换关卡时清空仍在飞行的粒子，避免上一关的礼花/碎片串场 */
  reset() {
    for (let i = 0; i < this.max; i++) {
      this.life[i] = 0;
      this.alpha[i] = 0;
      this.pos[i * 3 + 1] = -100;
    }
    this.alive = 0;
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
  }

  /** VFX-10：池占用 ≥ 80% 时非 P0 事件跳过生成。 */
  canSpawn(isP0) {
    return !!isP0 || this.alive < (this.softCap ?? this.max * 0.8);
  }

  spawn(o) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const p = o.position;
    const v = o.velocity;
    this.pos[i * 3] = p.x;
    this.pos[i * 3 + 1] = p.y;
    this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = v.x;
    this.vel[i * 3 + 1] = v.y;
    this.vel[i * 3 + 2] = v.z;
    this.col[i * 3] = o.color.r;
    this.col[i * 3 + 1] = o.color.g;
    this.col[i * 3 + 2] = o.color.b;
    this.life[i] = this.maxLife[i] = o.life;
    this.size0[i] = o.sizeStart;
    this.size1[i] = o.sizeEnd ?? o.sizeStart * 0.2;
    this.alpha0[i] = o.alpha ?? 1;
    this.gravity[i] = o.gravity ?? -6;
    this.drag[i] = o.drag ?? 1.2;
    this.size[i] = o.sizeStart;
    this.alpha[i] = o.alpha ?? 1;
  }

  /** 球形爆发。opts: color, color2, count, speed, life, size, gravity, up, flat, drag, brightness, ring, p0, white */
  burst(origin, opts = {}) {
    const {
      color = '#ffaa44',
      color2 = null,
      count = 24,
      speed = 4,
      speedMin = 0.35,
      life = 0.8,
      lifeVar = 0.4,
      size = 0.2,
      gravity = -7,
      up = 1.5,
      flat = 1,
      drag = 1.4,
      brightness = 1.7,
      ring = false,
      p0 = false,
      alpha = 1,
      sizeEnd = null,
    } = opts;
    if (!this.canSpawn(p0)) return 0;
    const c1 = new THREE.Color(color);
    const c2 = color2 ? new THREE.Color(color2) : c1;
    const pos = { x: origin.x, y: origin.y, z: origin.z };
    const vel = { x: 0, y: 0, z: 0 };
    for (let k = 0; k < count; k++) {
      let dx = 0;
      let dy = 0;
      let dz = 0;
      if (ring) {
        const a = (k / count) * Math.PI * 2;
        dx = Math.cos(a);
        dz = Math.sin(a);
        dy = (Math.random() - 0.5) * 0.15;
      } else {
        // 单位球内均匀取向
        const u = Math.random() * 2 - 1;
        const a = Math.random() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        dx = s * Math.cos(a);
        dy = Math.abs(u) * 0.9 + 0.1;
        dz = s * Math.sin(a);
      }
      const sp = speed * (speedMin + Math.random() * (1 - speedMin));
      pos.x = origin.x + dx * 0.08;
      pos.y = origin.y + dy * 0.08;
      pos.z = origin.z + dz * 0.08;
      vel.x = dx * sp * flat;
      vel.y = dy * sp + up * (0.5 + Math.random() * 0.5);
      vel.z = dz * sp * flat;
      _c.copy(c1).lerp(c2, Math.random());
      const col = { r: _c.r * brightness, g: _c.g * brightness, b: _c.b * brightness };
      this.spawn({
        position: pos,
        velocity: vel,
        color: col,
        life: life * (1 - lifeVar + Math.random() * lifeVar),
        sizeStart: size * (0.65 + Math.random() * 0.7),
        sizeEnd: sizeEnd != null ? sizeEnd : size * 0.12,
        alpha,
        gravity,
        drag,
      });
    }
    if (p0) this.p0Count += count;
    return count;
  }

  /** VFX-04/08：贴地横向扩散环（封一层 burst，零新对象）。 */
  groundRing(x, y, z, opts = {}) {
    const { count = 12, speed = 2.4, life = 0.45, size = 0.12, brightness = 1.1, color = '#ffcf6b', color2 = null, flat = 1.5, up = 0.02, gravity = 0, drag = 2.0, p0 = false, alpha = 1 } = opts;
    return this.burst({ x, y, z }, { color, color2, count, speed, life, size, brightness, ring: true, flat, up, gravity, drag, p0, alpha, lifeVar: 0.3 });
  }

  /** VFX-05：向内收束。粒子从半径 radius 的球面向原点汇入。 */
  implode(origin, opts = {}) {
    const { color = '#ff8a36', color2 = null, count = 12, radius = 0.9, life = 0.32, size = 0.1, brightness = 1.5, p0 = false } = opts;
    if (!this.canSpawn(p0)) return 0;
    const c1 = new THREE.Color(color);
    const c2 = color2 ? new THREE.Color(color2) : c1;
    const pos = { x: 0, y: 0, z: 0 };
    const vel = { x: 0, y: 0, z: 0 };
    const speed = (radius / life) * 0.85;
    for (let k = 0; k < count; k++) {
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const dx = s * Math.cos(a);
      const dy = u * 0.75 + 0.15;
      const dz = s * Math.sin(a);
      const r = radius * (0.55 + Math.random() * 0.45);
      pos.x = origin.x + dx * r;
      pos.y = origin.y + dy * r;
      pos.z = origin.z + dz * r;
      vel.x = -dx * speed;
      vel.y = -dy * speed;
      vel.z = -dz * speed;
      _c.copy(c1).lerp(c2, Math.random());
      this.spawn({
        position: pos,
        velocity: vel,
        color: { r: _c.r * brightness, g: _c.g * brightness, b: _c.b * brightness },
        life: life * (0.8 + Math.random() * 0.35),
        sizeStart: size * (0.8 + Math.random() * 0.5),
        sizeEnd: 0.04,
        alpha: 1,
        gravity: 0,
        drag: 0.2,
      });
    }
    if (p0) this.p0Count += count;
    return count;
  }

  /** heads: [{x,y,z}] ≤ 2 项，角色头位；距头位过近的粒子 alpha ×0.35（VFX-10 遮脸防护）。 */
  update(dt, heads = null) {
    const { pos, vel, life, maxLife, size, alpha, size0, size1, alpha0, gravity, drag, max } = this;
    let alive = 0;
    const h0 = heads && heads[0] ? heads[0] : null;
    const h1 = heads && heads[1] ? heads[1] : null;
    const R2 = 0.45 * 0.45;
    for (let i = 0; i < max; i++) {
      if (life[i] <= 0) {
        alpha[i] = 0;
        continue;
      }
      life[i] -= dt;
      if (life[i] <= 0) {
        alpha[i] = 0;
        continue;
      }
      alive++;
      const k = Math.exp(-drag[i] * dt);
      vel[i * 3] *= k;
      vel[i * 3 + 1] = vel[i * 3 + 1] * k + gravity[i] * dt;
      vel[i * 3 + 2] *= k;
      const px = (pos[i * 3] += vel[i * 3] * dt);
      const py = (pos[i * 3 + 1] += vel[i * 3 + 1] * dt);
      const pz = (pos[i * 3 + 2] += vel[i * 3 + 2] * dt);
      const t = 1 - life[i] / maxLife[i];
      size[i] = size0[i] + (size1[i] - size0[i]) * t;
      let a = alpha0[i] * Math.pow(1 - t, 1.25);
      if (h0 || h1) {
        if (h0) {
          const dx = px - h0.x;
          const dz = pz - h0.z;
          const dy = py - h0.y;
          if (dx * dx + dz * dz < R2 && dy > -0.35 && dy < 0.35) a *= 0.35;
        }
        if (h1) {
          const dx = px - h1.x;
          const dz = pz - h1.z;
          const dy = py - h1.y;
          if (dx * dx + dz * dz < R2 && dy > -0.35 && dy < 0.35) a *= 0.35;
        }
      }
      alpha[i] = a;
    }
    this.alive = alive;
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
    this.geometry.attributes.aColor.needsUpdate = true;
  }
}

/** 神庙中缓慢漂浮的微光粒子（每个关卡按主题重新着色）。VFX-02：48 粒 / size .20 / opacity .50 / fog:true / 退到游戏区后方。 */
export class AmbientMotes {
  constructor(scene, count = 48) {
    this.count = count;
    this.active = count;
    this.tier = 'A';
    this.attract = false;
    this.rand = mulberry32(99);
    this.base = new Float32Array(count * 3);
    this.phase = new Float32Array(count);
    this.speed = new Float32Array(count);
    this.pos = new Float32Array(count * 3);
    this.col = new Float32Array(count * 3);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry = geo;
    this.material = new THREE.PointsMaterial({
      map: getMaterialTextures().glow,
      size: 0.20,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.50,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: true,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
    scene.add(this.points);
    this.setTheme('#ffb066', '#5fd8ff', { x: 0, y: 1, z: -0.5 }, 15, 13);
  }

  /** 菜单 attract 态整体 ×0.6（A-08⑥ / VFX-02）。 */
  setAttract(on) {
    this.attract = !!on;
    this._applyLook();
  }

  /** 视觉降级档（R9 / VFX §5）：A 48 粒 / B 28 粒 size .18 / C 16 粒 size .16 opacity .35。 */
  setTier(tier) {
    this.tier = tier;
    if (tier === 'B') {
      this.active = 28;
      this.material.size = 0.18;
    } else if (tier === 'C') {
      this.active = 16;
      this.material.size = 0.16;
    } else {
      this.active = this.count;
      this.material.size = 0.20;
    }
    this.geometry.setDrawRange(0, this.active);
    this._applyLook();
  }

  _applyLook() {
    const base = this.tier === 'C' ? 0.35 : 0.50;
    this.material.opacity = this.attract ? base * 0.6 : base;
  }

  setTheme(colorA, colorB, center, spanX = 15, spanZ = 13) {
    const rand = mulberry32(912 + Math.round(spanX * 7));
    const a = new THREE.Color(colorA).multiplyScalar(1.12);
    const b = new THREE.Color(colorB).multiplyScalar(1.08);
    const gold = new THREE.Color('#ffd28a').multiplyScalar(1.08);
    for (let i = 0; i < this.count; i++) {
      this.base[i * 3] = center.x + (rand() - 0.5) * spanX;
      this.base[i * 3 + 1] = 0.8 + rand() * 5.4;
      // 只生成在游戏区后方（不再与镜头/角色之间重叠）
      this.base[i * 3 + 2] = center.z - 1.2 - rand() * 7.0;
      this.phase[i] = rand() * Math.PI * 2;
      this.speed[i] = 0.25 + rand() * 0.55;
      const t = rand();
      _c.copy(a).lerp(t < 0.55 ? b : gold, rand() * 0.8);
      this.col[i * 3] = _c.r;
      this.col[i * 3 + 1] = _c.g;
      this.col[i * 3 + 2] = _c.b;
    }
    this.geometry.attributes.color.needsUpdate = true;
    void spanZ;
  }

  update(time) {
    const { base, phase, speed, pos, active } = this;
    for (let i = 0; i < active; i++) {
      const p = phase[i];
      const s = speed[i];
      pos[i * 3] = base[i * 3] + Math.sin(time * 0.28 * s + p) * 0.8;
      pos[i * 3 + 1] = 0.7 + (((base[i * 3 + 1] - 0.7 + time * 0.22 * s) % 5.5) + 5.5) % 5.5;
      pos[i * 3 + 2] = base[i * 3 + 2] + Math.cos(time * 0.22 * s + p * 1.3) * 0.7;
    }
    this.geometry.attributes.position.needsUpdate = true;
  }
}
