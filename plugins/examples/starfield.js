// Example visualizer plugin: a warp-speed starfield that surges with the bass.
// Load it from  ◆ OPTIONS ▸ VISUALIZERS ▸ LOAD PLUGIN (.js)…

export default {
  id: 'example-starfield',
  name: 'Starfield (example plugin)',

  stars: [],

  init() {
    this.stars = Array.from({ length: 220 }, () => this.spawn(true));
  },

  spawn(anywhere) {
    return { x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: anywhere ? Math.random() : 1 };
  },

  render(f) {
    const { ctx, width: W, height: H, dpr, colors } = f;
    const cx = W / 2, cy = H / 2;
    const speed = (0.25 + f.bass * 2.2 + f.level) * f.dt;
    ctx.lineCap = 'round';
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      const pz = s.z;
      s.z -= speed;
      if (s.z <= 0.02) { this.stars[i] = this.spawn(false); continue; }
      const k = 0.5 * Math.max(W, H);
      const x0 = cx + (s.x / pz) * k * 0.4, y0 = cy + (s.y / pz) * k * 0.4;
      const x1 = cx + (s.x / s.z) * k * 0.4, y1 = cy + (s.y / s.z) * k * 0.4;
      ctx.strokeStyle = colors.ramp(1 - s.z);
      ctx.lineWidth = (1 - s.z) * 3 * dpr + 0.5;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }
  },
};
