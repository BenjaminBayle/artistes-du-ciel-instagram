import sharp from "sharp";
const [out, ...files] = process.argv.slice(2);
const W = 360;
const imgs = await Promise.all(files.map(async f => { const m = await sharp(f).metadata(); const h = Math.round(W * m.height / m.width); return { buf: await sharp(f).resize(W, h).toBuffer(), h }; }));
const per = 5, gap = 12;
const rows = []; for (let i = 0; i < imgs.length; i += per) rows.push(imgs.slice(i, i + per));
const H = rows.reduce((s, r) => s + Math.max(...r.map(x => x.h)) + gap, gap);
const comps = []; let y = gap;
for (const r of rows) { r.forEach((x, k) => comps.push({ input: x.buf, left: gap + k * (W + gap), top: y })); y += Math.max(...r.map(x => x.h)) + gap; }
await sharp({ create: { width: per * (W + gap) + gap, height: H, channels: 3, background: "#888" } }).composite(comps).jpeg({ quality: 80 }).toFile(out);
