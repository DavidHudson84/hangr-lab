/* Colour difference from one photo: the untested control half and the cleaned half side by side, grey card in frame.
   Same photo = same light, so the lighting problem mostly cancels; the grey card takes out any colour cast.
   Result is CIEDE2000 and an indicative grey-scale grade (ISO 105-A05 style conversion). The tester sets the rating. */
const Colour = (() => {
  const lin = c => (c /= 255) <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  function meanLinear(ctx, b) { // b = {x,y,w,h} in canvas pixels; returns mean linear RGB and spread
    const d = ctx.getImageData(Math.round(b.x), Math.round(b.y), Math.max(1, Math.round(b.w)), Math.max(1, Math.round(b.h))).data;
    let r = 0, g = 0, bl = 0, n = 0, l2 = 0, l1 = 0;
    for (let i = 0; i < d.length; i += 4) {
      const R = lin(d[i]), G = lin(d[i + 1]), B = lin(d[i + 2]);
      r += R; g += G; bl += B; n++;
      const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B; l1 += Y; l2 += Y * Y;
    }
    const mY = l1 / n;
    return { r: r / n, g: g / n, b: bl / n, n, cv: mY > 0 ? Math.sqrt(Math.max(0, l2 / n - mY * mY)) / mY : 0 };
  }
  function lab({ r, g, b }) {
    const X = 0.4124 * r + 0.3576 * g + 0.1805 * b, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
    const f = t => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;
    const fx = f(X / 0.95047), fy = f(Y), fz = f(Z / 1.08883);
    return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
  }
  function de2000(p, q) {
    const rad = Math.PI / 180, deg = 180 / Math.PI;
    const C1 = Math.hypot(p.a, p.b), C2 = Math.hypot(q.a, q.b), Cb = (C1 + C2) / 2;
    const G = 0.5 * (1 - Math.sqrt(Math.pow(Cb, 7) / (Math.pow(Cb, 7) + Math.pow(25, 7))));
    const a1 = (1 + G) * p.a, a2 = (1 + G) * q.a;
    const c1 = Math.hypot(a1, p.b), c2 = Math.hypot(a2, q.b);
    const h = (b, a) => { if (!a && !b) return 0; const x = Math.atan2(b, a) * deg; return x < 0 ? x + 360 : x; };
    const h1 = h(p.b, a1), h2 = h(q.b, a2);
    const dL = q.L - p.L, dC = c2 - c1;
    let dh = 0; if (c1 * c2) { dh = h2 - h1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360; }
    const dH = 2 * Math.sqrt(c1 * c2) * Math.sin(dh / 2 * rad);
    const Lb = (p.L + q.L) / 2, cb = (c1 + c2) / 2;
    let hb = h1 + h2; if (c1 * c2) { hb = Math.abs(h1 - h2) > 180 ? (h1 + h2 + (h1 + h2 < 360 ? 360 : -360)) / 2 : (h1 + h2) / 2; }
    const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
    const SL = 1 + 0.015 * (Lb - 50) ** 2 / Math.sqrt(20 + (Lb - 50) ** 2), SC = 1 + 0.045 * cb, SH = 1 + 0.015 * cb * T;
    const RT = -2 * Math.sqrt(Math.pow(cb, 7) / (Math.pow(cb, 7) + Math.pow(25, 7))) * Math.sin(60 * Math.exp(-(((hb - 275) / 25) ** 2)) * rad);
    return { dE: Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH)), dL, dC, dH };
  }
  // ISO 105-A05 style conversion from colour difference to grey-scale grade, rounded to half grades
  const grade = dE => { const g = dE <= 3.4 ? 5 - dE / 1.7 : 5 - Math.log(dE / 0.85) / Math.log(2); return Math.max(1, Math.min(5, Math.round(g * 2) / 2)); };
  function measure(ctx, boxes) {
    let c = meanLinear(ctx, boxes.control), t = meanLinear(ctx, boxes.tested), wb = null;
    if (boxes.grey) { // scale each channel so the grey card reads neutral
      const g = meanLinear(ctx, boxes.grey), m = (g.r + g.g + g.b) / 3;
      const k = { r: m / g.r, g: m / g.g, b: m / g.b };
      const fix = x => ({ ...x, r: x.r * k.r, g: x.g * k.g, b: x.b * k.b });
      c = fix(c); t = fix(t); wb = { cast: Math.round(Math.max(Math.abs(1 - k.r), Math.abs(1 - k.b)) * 100) };
    }
    const L1 = lab(c), L2 = lab(t), d = de2000(L1, L2);
    const warn = [];
    if (!boxes.grey) warn.push('No grey card marked, so any colour cast in the light is not corrected.');
    if (wb && wb.cast > 15) warn.push(`Strong colour cast in the light (${wb.cast}%). Use the light box.`);
    if (c.cv > 0.25 || t.cv > 0.25) warn.push('One of the boxes is very uneven (shadow, crease, print or texture). Mark a flatter area.');
    if (Math.min(c.n, t.n) < 400) warn.push('Boxes are small. Mark a bigger area of each piece.');
    const dir = [];
    if (Math.abs(d.dL) >= 0.5) dir.push(d.dL > 0 ? 'lighter' : 'darker');
    if (Math.abs(d.dC) >= 0.5) dir.push(d.dC > 0 ? 'stronger' : 'duller');
    if (Math.abs(d.dH) >= 0.5) dir.push('hue shift');
    return { dE: Math.round(d.dE * 100) / 100, grade: grade(d.dE), dL: +d.dL.toFixed(2), dC: +d.dC.toFixed(2), dH: +d.dH.toFixed(2),
      direction: dir.join(', ') || 'no visible shift', control: L1, tested: L2, grey: !!boxes.grey, warnings: warn };
  }
  return { measure, grade };
})();
