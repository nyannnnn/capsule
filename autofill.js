// Fill in a new piece's blanks from its photo: colour, size (from the reference card), a first guess at the
// type, and a plain name. Only empty fields are touched, and nothing here needs a server.
import { measure } from './tryon.js?v=202612011634';

// A small vocabulary of garment colours, matched in CIE Lab so "nearest" looks nearest to the eye.
const COLOURS = [
  ['black', [24, 24, 26]], ['charcoal', [62, 63, 66]], ['grey', [128, 128, 128]], ['light grey', [190, 190, 190]],
  ['white', [242, 242, 240]], ['cream', [236, 228, 208]], ['beige', [205, 186, 155]], ['tan', [178, 145, 104]],
  ['camel', [180, 130, 80]], ['brown', [110, 72, 45]], ['rust', [160, 80, 45]], ['taupe', [140, 125, 110]],
  ['olive', [108, 104, 62]], ['khaki', [160, 150, 105]], ['green', [50, 110, 60]], ['forest green', [34, 70, 45]],
  ['navy', [30, 38, 70]], ['blue', [40, 80, 170]], ['cobalt', [30, 70, 200]], ['light blue', [150, 185, 220]],
  ['denim', [70, 95, 135]], ['burgundy', [100, 30, 45]], ['red', [185, 35, 40]], ['pink', [225, 160, 175]],
  ['purple', [100, 60, 130]], ['orange', [225, 120, 40]], ['yellow', [225, 200, 70]],
];
const lab = ([r, g, b]) => {
  const f = v => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; };
  const R = f(r), G = f(g), B = f(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const h = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * h(Y) - 16, 500 * (h(X) - h(Y)), 200 * (h(Y) - h(Z))];
};
const LABS = COLOURS.map(([n, c]) => [n, lab(c)]);
export function colourName(rgb) {
  const L = lab(rgb);
  let best = null, bd = Infinity;
  for (const [n, c] of LABS) { const d = (L[0] - c[0]) ** 2 + (L[1] - c[1]) ** 2 + (L[2] - c[2]) ** 2; if (d < bd) { bd = d; best = n; } }
  return best;
}

// A first guess at the type from the cutout's shape. Bottoms: two separate legs on most lower rows.
// Tops: by sleeve length. Anything unclear stays as it is.
function guessCategory(m, cm) {
  const legs = m.rows?.legs || [], n = legs.length;
  if (n > 10) {
    const low = legs.slice(Math.floor(n * 0.6), Math.floor(n * 0.95)).filter(Boolean);
    const split = low.filter(r => r[2] - r[1] > (r[3] - r[0]) * 0.04).length;
    const top = legs.slice(Math.floor(n * 0.02), Math.floor(n * 0.15)).filter(Boolean);
    const joined = top.filter(r => r[2] - r[1] <= (r[3] - r[0]) * 0.04).length;
    if (low.length && split / low.length > 0.75 && top.length && joined / top.length > 0.7) return cm.length && cm.length < 62 ? 'shorts' : 'trousers';
  }
  const sl = m.sleeves ? [m.sleeves.R, m.sleeves.L].filter(Boolean) : [];
  if (!sl.length || !cm.scale) return null;
  const len = sl.reduce((p, q) => p + q.len, 0) / sl.length * cm.scale; // cm along the sleeve, from the body's edge
  return len > 38 ? 'longsleeve' : 'tshirt';
}

const LABEL = { tshirt: 'tee', longsleeve: 'long-sleeve', trousers: 'trousers', shorts: 'shorts' };
const blank = v => v == null || v === '' || (Array.isArray(v) && !v.length);

// row: the piece being saved; out: the cutout result (box, card, fit blob); fitPath: where the fit image lives.
// Returns the names of the fields it filled.
export async function autofill(row, out, fitPath, rgb) {
  const filled = [];
  const cm = {};
  if (out.card && out.box) {
    const k = 1 / out.card.pxPerCm; // cm per original pixel
    cm.length = out.box.h * k;
    try {
      const m = await measure(fitPath, async () => out.fit);
      const fitScale = out.box.w / m.w; // original pixels per fit pixel
      cm.scale = fitScale * k; // cm per fit pixel
      const legs = (m.rows?.legs || []).find(Boolean);
      const cat = guessCategory(m, cm);
      if (row.category === 'other' && cat) { row.category = cat; filled.push('type'); }
      const bottom = ['trousers', 'shorts', 'jeans', 'sweatpants'].includes(row.category);
      if (bottom && legs) cm.width = (legs[3] - legs[0]) * cm.scale;
      else if (!bottom && m.torsoPx) cm.width = m.torsoPx * cm.scale;
    } catch {}
    if (blank(row.length_cm) && cm.length > 5 && cm.length < 250) { row.length_cm = Math.round(cm.length); filled.push('length'); }
    if (blank(row.width_cm) && cm.width > 5 && cm.width < 120) { row.width_cm = Math.round(cm.width); filled.push('width'); }
  }
  if (blank(row.colour) && rgb) { row.colour = colourName(rgb); filled.push('colour'); }
  if (blank(row.name) && row.colour && LABEL[row.category]) { row.name = `${row.colour[0].toUpperCase()}${row.colour.slice(1)} ${LABEL[row.category]}`; filled.push('name'); }
  if (filled.some(f => f === 'length' || f === 'width')) {
    const note = 'Size estimated from the card in the photo.';
    if (!String(row.notes || '').includes(note)) row.notes = row.notes ? `${row.notes} ${note}` : note;
  }
  return filled;
}
