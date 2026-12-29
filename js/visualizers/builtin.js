// Built-in visualizers. They use exactly the same plugin interface as third-party ones.

/** Average of freq bins covering [f0,f1) Hz, 0..1. */
function band(f, sampleRate, f0, f1) {
  const binHz = sampleRate / 2 / f.length;
  const b0 = Math.min(f.length - 1, Math.floor(f0 / binHz));
  const b1 = Math.min(f.length, Math.max(b0 + 1, Math.ceil(f1 / binHz)));
  let s = 0;
  for (let i = b0; i < b1; i++) s += f[i];
  return s / ((b1 - b0) * 255);
}

const LO = 40;
const hiHz = sr => Math.min(16000, sr / 2 - 1);
const logEdge = (i, n, sr) => LO * Math.pow(hiHz(sr) / LO, i / n);

export function createBars({ id = 'bars', name = 'Spectrum Bars', barPx = 6, rowPx = 3 } = {}) {
  let vals = [], peaks = [];
  return {
    id, name,
    init() { vals = []; peaks = []; },
    render(f) {
      const { ctx, width: W, height: H, dpr, freq, sampleRate, colors } = f;
      const bw = barPx * dpr, gap = Math.max(1, Math.round(dpr));
      const N = Math.max(4, Math.floor(W / bw));
      const rowH = rowPx * dpr;
      const barW = bw - gap;
      const grad = ctx.createLinearGradient(0, H, 0, 0);
      grad.addColorStop(0, colors.a); grad.addColorStop(0.5, colors.b); grad.addColorStop(1, colors.c);
      ctx.fillStyle = grad;
      ctx.beginPath();
      const capPath = new Path2D();
      for (let i = 0; i < N; i++) {
        let v = band(freq, sampleRate, logEdge(i, N, sampleRate), logEdge(i + 1, N, sampleRate));
        v = Math.min(1, v * (0.85 + 0.5 * i / N));
        vals[i] = Math.max(v, (vals[i] || 0) - f.dt * 1.1);
        peaks[i] = Math.max(vals[i], (peaks[i] || 0) - f.dt * 0.35);
        const rows = Math.floor((vals[i] * H) / rowH);
        const x = i * bw + (W - N * bw) / 2;
        for (let r = 0; r < rows; r++) ctx.rect(x, H - (r + 1) * rowH + gap, barW, rowH - gap);
        const py = H - Math.max(1, Math.floor(peaks[i] * H / rowH)) * rowH;
        capPath.rect(x, py + gap, barW, rowH - gap);
      }
      ctx.fill();
      ctx.fillStyle = colors.text;
      ctx.fill(capPath);
    },
  };
}

export function createScope({ id = 'scope', name = 'Oscilloscope' } = {}) {
  return {
    id, name,
    render(f) {
      const { ctx, width: W, height: H, dpr, wave, colors } = f;
      // trigger on a rising zero crossing so the trace holds still
      let off = 0;
      for (let i = 1; i < wave.length / 2; i++) if (wave[i - 1] < 128 && wave[i] >= 128) { off = i; break; }
      const n = Math.min(wave.length - off, 1024);
      ctx.lineWidth = 2 * dpr;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = colors.accent;
      ctx.shadowColor = colors.accent;
      ctx.shadowBlur = 8 * dpr;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * W;
        const y = H / 2 - ((wave[off + i] - 128) / 128) * (H * 0.45) * 1.6;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
    },
  };
}

export function createRadial({ id = 'radial', name = 'Radial Burst' } = {}) {
  let rot = 0, vals = [];
  return {
    id, name,
    init() { rot = 0; vals = []; },
    render(f) {
      const { ctx, width: W, height: H, dpr, freq, sampleRate, colors } = f;
      const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.24;
      rot += f.dt * (0.25 + f.bass * 1.5);
      const N = 96;
      const r0 = R * (1 + 0.2 * f.bass);
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(2, (Math.PI * 2 * r0) / N * 0.55);
      for (let i = 0; i < N; i++) {
        // mirror so the ring is symmetric
        const j = i < N / 2 ? i : N - 1 - i;
        let v = band(freq, sampleRate, logEdge(j, N / 2, sampleRate), logEdge(j + 1, N / 2, sampleRate));
        v = Math.min(1, v * (0.85 + 0.6 * j / (N / 2)));
        vals[i] = Math.max(v, (vals[i] || 0) - f.dt * 1.2);
        const a = rot + (i / N) * Math.PI * 2;
        const r1 = r0 + vals[i] * R * 1.5 + 2 * dpr;
        ctx.strokeStyle = colors.ramp(vals[i]);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.25 + f.bass * 0.5;
      ctx.fillStyle = colors.accent;
      ctx.beginPath(); ctx.arc(cx, cy, r0 * 0.55, 0, Math.PI * 2); ctx.fill();
    },
  };
}

export function createSpectrogram({ id = 'spectrogram', name = 'Spectrogram' } = {}) {
  let rows = null;
  return {
    id, name, noClear: true,
    init(api) { rows = null; api.ctx.fillStyle = api.colors.bg; api.ctx.fillRect(0, 0, api.width, api.height); },
    resize(w, h, api) { rows = null; api.ctx.fillStyle = api.colors.bg; api.ctx.fillRect(0, 0, w, h); },
    render(f) {
      const { ctx, width: W, height: H, dpr, freq, sampleRate, colors } = f;
      const dx = Math.max(1, Math.round(2 * dpr));
      const rh = Math.max(1, Math.round(2 * dpr));
      const n = Math.ceil(H / rh);
      if (!rows || rows.length !== n) {
        rows = Array.from({ length: n }, (_, r) => {
          // row 0 = top = high frequency
          const k = n - 1 - r;
          return [logEdge(k, n, sampleRate), logEdge(k + 1, n, sampleRate)];
        });
      }
      ctx.drawImage(ctx.canvas, -dx, 0);
      ctx.fillStyle = colors.bg;
      ctx.fillRect(W - dx, 0, dx, H);
      for (let r = 0; r < n; r++) {
        const v = band(freq, sampleRate, rows[r][0], rows[r][1]);
        if (v < 0.04) continue;
        ctx.fillStyle = colors.ramp(Math.pow(v, 1.3));
        ctx.fillRect(W - dx, r * rh, dx, rh);
      }
    },
  };
}
