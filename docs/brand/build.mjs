#!/usr/bin/env node
// OpenCovers brand build. Regenerates every file in docs/brand/svg and docs/brand/png, and the copies
// the repository serves from other folders (see COPIES at the end).
//   node docs/brand/build.mjs
// Needs Node 22+ and Google Chrome (used headless to rasterise). The wordmark uses
// League Spartan 700 (OFL), loaded from Google Fonts while rasterising. The build stops when the
// fonts do not load, so a fallback font never reaches a PNG.
import { copyFileSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const SVG = join(here, "svg");
const PNG = join(here, "png");
mkdirSync(SVG, { recursive: true });
mkdirSync(PNG, { recursive: true });

// Chrome/Chromium on macOS, Linux and WSL. Override with CHROME=/path/to/chrome.
const CHROME =
  process.env.CHROME ??
  [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
  ].find((p) => existsSync(p)) ??
  (() => {
    console.error("Chrome not found. Install Google Chrome or Chromium, or set CHROME=/path/to/chrome.");
    process.exit(1);
  })();

/* ---------------------------------------------------------------- tokens */
const C = {
  // Aubergine: a hue no table state uses in the staff app (green seated, blue reserved, amber late).
  brand: "#672654",
  // The open seat. The amber field (#fed878) deepened until it holds on white and on the aubergine.
  seat: "#f5a623",
  ink: "#000000",
  paper: "#f7f7f5",
  white: "#ffffff",
  periwinkle: "#97aaf6",
  lime: "#bbf697",
  amber: "#fed878",
  cyan: "#6ef8fb",
};
const FONT = `'League Spartan', 'Helvetica Neue', Arial, sans-serif`;
const FONT_LINK = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=League+Spartan:wght@700&family=Figtree:wght@400;600&display=swap" rel="stylesheet">`;

/* ---------------------------------------------------------------- the mark
   A table with one open seat, seen from above: a solid round table and a ring of chairs drawn
   as arcs with round ends. One chair is the open cover: it takes the accent colour, and in
   one-colour versions it is left out, so the empty place is the open seat.

   viewBox 0 0 120 120, centre (60,60). Angles run clockwise from 12 o'clock.
   The full mark sits on a 14-unit module: table radius 28 (2u), a 14 (1u) clear ring, chairs
   14 (1u) thick between radius 42 and 56, and 4 units of margin inside the viewBox. */
const FULL = { seats: 6, open: 30, table: 28, inner: 42, outer: 56, gap: 13 };
/* 16–48px: four chairs, bolder, with wider gaps. */
const SMALL = { seats: 4, open: 45, table: 24, inner: 40, outer: 58, gap: 19 };

const num = (n) => String(Math.round(n * 100) / 100);
const at = (deg, r) => {
  const a = (deg * Math.PI) / 180;
  return `${num(60 + r * Math.sin(a))} ${num(60 - r * Math.cos(a))}`;
};

/** One chair as a closed path: an arc band centred on `centre` degrees that covers `span` degrees, round ends included. */
function chair(centre, span, inner, outer) {
  const end = (outer - inner) / 2;
  const mid = (outer + inner) / 2;
  const cap = ((end / mid) * 180) / Math.PI;
  const a = centre - span / 2 + cap;
  const b = centre + span / 2 - cap;
  return (
    `M${at(a, outer)}A${outer} ${outer} 0 0 1 ${at(b, outer)}A${end} ${end} 0 0 1 ${at(b, inner)}` +
    `A${inner} ${inner} 0 0 0 ${at(a, inner)}A${end} ${end} 0 0 1 ${at(a, outer)}Z`
  );
}

/** The path data of a mark: the seated chairs as one path, and the open seat on its own. */
function geometry(g) {
  const step = 360 / g.seats;
  const span = step - g.gap;
  const seated = Array.from({ length: g.seats - 1 }, (_, i) => chair(g.open + (i + 1) * step, span, g.inner, g.outer));
  return { table: g.table, seated: seated.join(""), open: chair(g.open, span, g.inner, g.outer) };
}

/** Draws a mark. With no `seat` colour it is the one-colour version: the open seat is left empty. */
function draw(g, fill, seat) {
  const { table, seated, open } = geometry(g);
  return (
    `<circle cx="60" cy="60" r="${table}" fill="${fill}"/><path fill="${fill}" d="${seated}"/>` +
    (seat ? `<path fill="${seat}" d="${open}"/>` : "")
  );
}
const mark = (fill, seat) => draw(FULL, fill, seat);
const markSmall = (fill, seat) => draw(SMALL, fill, seat);

const svg = (vb, w, h, inner, extra = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${w}" height="${h}"${extra}>${inner}</svg>\n`;

/* ---------------------------------------------------------------- svg files */
const files = {};
const TITLE = "<title>OpenCovers</title>";

files["mark.svg"] = svg("0 0 120 120", 512, 512, `${TITLE}${mark(C.brand, C.seat)}`);
files["mark-reverse.svg"] = svg("0 0 120 120", 512, 512, `${TITLE}${mark(C.white, C.seat)}`);
files["mark-black.svg"] = svg("0 0 120 120", 512, 512, `${TITLE}${mark(C.ink)}`);
files["mark-white.svg"] = svg("0 0 120 120", 512, 512, `${TITLE}${mark(C.white)}`);
files["mark-small.svg"] = svg("0 0 120 120", 64, 64, `${TITLE}${markSmall(C.brand, C.seat)}`);

/** White mark with the amber seat on the aubergine square. `bleed` fills the square (iOS rounds the corners itself). */
function appIcon({ small = false, bleed = false } = {}) {
  const inner = small ? markSmall(C.white, C.seat) : mark(C.white, C.seat);
  return `<rect width="120" height="120"${bleed ? "" : ` rx="27"`} fill="${C.brand}"/><g transform="translate(60 60) scale(${small ? 0.8 : 0.74}) translate(-60 -60)">${inner}</g>`;
}
files["app-icon.svg"] = svg("0 0 120 120", 512, 512, `${TITLE}${appIcon()}`);
files["favicon.svg"] = svg("0 0 120 120", 64, 64, `${TITLE}${appIcon({ small: true })}`);

/* Wordmark lockups. Text is live (League Spartan 700); see README for outlining.
   League Spartan 700, measured in em: the "O" runs from 0.012 below the baseline to 0.672 above it;
   "OpenCovers" inks from 0.021 to 5.342 with no tracking, and "p" descends 0.208. */
const TYPE = { track: -0.03, oTop: 0.672, oBottom: 0.012, inkLeft: 0.021, inkRight: 5.342, descent: 0.208 };
/** Width of the ink of "OpenCovers" at a font size. */
const inkWidth = (size) => (TYPE.inkRight - TYPE.inkLeft + 9 * TYPE.track) * size;
/** The wordmark with the left edge of its ink at `x` and the bottom of its "O" at `y`. */
const wordmark = (fill, x, y, size) =>
  `<text x="${num(x - TYPE.inkLeft * size)}" y="${num(y - TYPE.oBottom * size)}" fill="${fill}" font-family="${FONT}" font-weight="700" font-size="${size}" letter-spacing="${num(TYPE.track * size)}">OpenCovers</text>`;

/* Horizontal: the "O" is as tall as the table (56) and sits level with it; the gap between the
   chairs and the wordmark is the table radius (28). Margins match the mark's own 4 units. */
const H = { size: 82, x: FULL.outer + 60 + FULL.table, y: 60 + FULL.table };
H.width = Math.ceil(H.x + inkWidth(H.size) + 4);
function horizontal(markFill, seat, textFill) {
  return svg(
    `0 0 ${H.width} 120`,
    H.width * 2,
    240,
    `${TITLE}${mark(markFill, seat)}${wordmark(textFill, H.x, H.y, H.size)}`,
  );
}

/* Stacked: the mark at 1.5x over the wordmark, centred. The "O" is two thirds of the table (56 again),
   and the space between the chairs and the top of the "O" is one chair-and-a-half module (31.5). */
const S = { scale: 1.5, size: 82, pad: 6 };
S.mark = 120 * S.scale;
S.width = Math.ceil(inkWidth(S.size) + 2 * S.pad);
S.y = S.mark - S.pad + 1.5 * 14 * S.scale + (TYPE.oTop + TYPE.oBottom) * S.size;
S.height = Math.ceil(S.y + TYPE.descent * S.size + S.pad);
function stacked(markFill, seat, textFill) {
  return svg(
    `0 0 ${S.width} ${S.height}`,
    S.width * 2,
    S.height * 2,
    `${TITLE}<g transform="translate(${num((S.width - S.mark) / 2)} 0) scale(${S.scale})">${mark(markFill, seat)}</g>${wordmark(textFill, (S.width - inkWidth(S.size)) / 2, S.y, S.size)}`,
  );
}
files["logo-horizontal.svg"] = horizontal(C.brand, C.seat, C.ink);
files["logo-horizontal-reverse.svg"] = horizontal(C.white, C.seat, C.white);
files["logo-horizontal-white.svg"] = horizontal(C.white, null, C.white);
files["logo-horizontal-black.svg"] = horizontal(C.ink, null, C.ink);
files["logo-stacked.svg"] = stacked(C.brand, C.seat, C.ink);
files["logo-stacked-reverse.svg"] = stacked(C.white, C.seat, C.white);
files["logo-stacked-white.svg"] = stacked(C.white, null, C.white);
files["logo-stacked-black.svg"] = stacked(C.ink, null, C.ink);

for (const [name, body] of Object.entries(files)) writeFileSync(join(SVG, name), body);

/* ---------------------------------------------------------------- rasterising */
const tmp = join(tmpdir(), "opencovers-brand");
mkdirSync(tmp, { recursive: true });
let n = 0;

const CHROME_FLAGS = [
  "--headless=new",
  "--disable-gpu",
  "--hide-scrollbars",
  "--force-device-scale-factor=1",
  "--default-background-color=00000000",
  "--run-all-compositor-stages-before-draw",
  "--virtual-time-budget=6000",
  // Chrome refuses to start as root with its sandbox (containers, CI). The pages are the ones written below.
  ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []),
];

/* Stop before rasterising when the web fonts are missing (offline, blocked): a text is measured with each
   font ahead of a monospace fallback, and a font that loaded gives another width than the fallback alone. */
{
  const page = join(tmp, "fonts.html");
  writeFileSync(
    page,
    `<!doctype html><meta charset="utf-8">${FONT_LINK}<body><script>
      const fonts = ["700 100px 'League Spartan'", "400 100px Figtree", "600 100px Figtree"];
      const width = (font) => { const c = document.createElement("canvas").getContext("2d"); c.font = font; return c.measureText("OpenCovers").width; };
      Promise.allSettled(fonts.map((f) => document.fonts.load(f))).then(() => {
        document.body.textContent = "missing:[" + fonts.filter((f) => width(f + ", monospace") === width(f.replace(/px .*/, "px monospace"))).join("; ") + "]";
      });
    </script></body>`,
  );
  const dom = execFileSync(CHROME, [...CHROME_FLAGS, "--dump-dom", `file://${page}`], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const missing = /missing:\[(.*?)\]/.exec(dom)?.[1];
  if (missing !== "") {
    console.error(
      `Fonts did not load from Google Fonts (${missing ?? "the check did not run"}). The SVG files are written; no PNG was changed. Check the network and run again.`,
    );
    process.exit(1);
  }
}

function render(out, w, h, body, { bg = "transparent", css = "" } = {}) {
  const html = `<!doctype html><meta charset="utf-8">${FONT_LINK}<style>
    html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:${bg};font-family:${FONT};}
    ${css}
  </style><body>${body}</body>`;
  const page = join(tmp, `p${n++}.html`);
  writeFileSync(page, html);
  const target = join(PNG, out);
  if (existsSync(target)) rmSync(target);
  execFileSync(CHROME, [...CHROME_FLAGS, `--window-size=${w},${h}`, `--screenshot=${target}`, `file://${page}`], {
    stdio: "ignore",
  });
}

/** An SVG file from this build, inlined at a size. */
const fit = (file, w, h) =>
  files[file].replace(/ width="\d+" height="\d+"/, ` width="${w}" height="${h}" style="display:block"`);

// marks (transparent)
for (const s of [256, 512, 1024]) {
  render(`mark-${s}.png`, s, s, fit("mark.svg", s, s));
  render(`mark-reverse-${s}.png`, s, s, fit("mark-reverse.svg", s, s));
  render(`mark-white-${s}.png`, s, s, fit("mark-white.svg", s, s));
}
// app icons
for (const s of [180, 192, 512, 1024]) render(`app-icon-${s}.png`, s, s, fit("app-icon.svg", s, s));
// apple-touch-icon: the same icon on a full square, because iOS paints transparent corners black
render("apple-touch-icon.png", 180, 180, svg("0 0 120 120", 180, 180, appIcon({ bleed: true })));
// favicons (simplified mark)
for (const s of [16, 32, 48]) render(`favicon-${s}.png`, s, s, fit("favicon.svg", s, s));
// lockups, at four times the viewBox
for (const name of ["logo-horizontal", "logo-horizontal-reverse", "logo-horizontal-white"])
  render(`${name}.png`, H.width * 4, 480, fit(`${name}.svg`, H.width * 4, 480));
for (const name of ["logo-stacked", "logo-stacked-reverse"])
  render(`${name}.png`, S.width * 4, S.height * 4, fit(`${name}.svg`, S.width * 4, S.height * 4));

/* Social images: the table, cropped, beside the logo and the line. */
const big = (size, right, top) =>
  `<div style="position:absolute;right:${right}px;top:${top}px;width:${size}px;height:${size}px">${svg("0 0 120 120", size, size, mark(C.brand, C.seat))}</div>`;

function social(out, w, h, { size, right, top, headline, sub, pad, name, hl }) {
  // `name` is the size of the wordmark; the lockup is the horizontal logo at that type size.
  const lockup = (120 * name) / H.size;
  const body = `
    ${big(size, right, top)}
    <div style="position:absolute;left:${pad}px;top:${pad}px">${fit("logo-horizontal.svg", (H.width * lockup) / 120, lockup)}</div>
    <div style="position:absolute;left:${pad}px;bottom:${pad}px;color:${C.ink}">
      <div style="font-size:${hl}px;line-height:0.95;letter-spacing:${TYPE.track}em;max-width:${w * 0.5}px">${headline}</div>
      <div style="margin-top:${hl * 0.3}px;font-family:'Figtree',system-ui,sans-serif;font-weight:400;font-size:${hl * 0.36}px;line-height:1.3;max-width:${w * 0.5}px">${sub}</div>
    </div>`;
  render(out, w, h, body, { bg: C.paper });
}

const HEAD = "Tu libro de<br>reservas es tuyo.";
const SUB = "Motor de reservas open source con API y servidor MCP.";
// The table bleeds off the right and the bottom; the open seat (upper right) stays whole.
social("og-image.png", 1200, 630, { size: 700, right: -87, top: -13, headline: HEAD, sub: SUB, pad: 56, name: 40, hl: 64 });
social("github-social-preview.png", 1280, 640, { size: 720, right: -80, top: -14, headline: HEAD, sub: SUB, pad: 60, name: 42, hl: 68 });
social("x-header.png", 1500, 500, { size: 640, right: -60, top: -10, headline: HEAD, sub: SUB, pad: 48, name: 34, hl: 58 });
social("linkedin-banner.png", 1584, 396, { size: 560, right: -56, top: -8, headline: HEAD, sub: "Motor de reservas open source.", pad: 40, name: 30, hl: 50 });
render("avatar-400.png", 400, 400, fit("app-icon.svg", 400, 400));

/* ICO (16, 32, 48) wrapping the PNGs. */
const sizes = [16, 32, 48];
const pngs = sizes.map((s) => readFileSync(join(PNG, `favicon-${s}.png`)));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(0, 0);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let off = head.length;
sizes.forEach((s, i) => {
  const e = 6 + i * 16;
  head.writeUInt8(s, e);
  head.writeUInt8(s, e + 1);
  head.writeUInt8(0, e + 2);
  head.writeUInt8(0, e + 3);
  head.writeUInt16LE(1, e + 4);
  head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(pngs[i].length, e + 8);
  head.writeUInt32LE(off, e + 12);
  off += pngs[i].length;
});
writeFileSync(join(PNG, "favicon.ico"), Buffer.concat([head, ...pngs]));

/* Contact sheet for review. */
const cell = (bg, inner, span = 1, style = "") =>
  `<div style="background:${bg};padding:32px;grid-column:span ${span};display:flex;gap:28px;align-items:center;justify-content:center;${style}">${inner}</div>`;
const hz = (file, h) => fit(file, (H.width * h) / 120, h);
const st = (file, h) => fit(file, (S.width * h) / S.height, h);
const row = (file, list) => list.map((s) => fit(file, s, s)).join("");
const sheet = `
  <div style="padding:48px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:24px">
    ${cell(C.paper, hz("logo-horizontal.svg", 110), 2)}
    ${cell(C.brand, hz("logo-horizontal-reverse.svg", 110), 2)}
    ${cell(C.paper, st("logo-stacked.svg", 200))}
    ${cell(C.ink, st("logo-stacked-reverse.svg", 200))}
    ${cell(C.ink, hz("logo-horizontal-white.svg", 60))}
    ${cell(C.amber, hz("logo-horizontal-black.svg", 60))}
    ${cell(C.paper, row("mark.svg", [140, 64, 48, 32, 24]), 2)}
    ${cell(C.periwinkle, fit("mark.svg", 140, 140))}
    ${cell(C.amber, fit("mark-black.svg", 140, 140))}
    ${cell(C.brand, fit("mark-reverse.svg", 140, 140))}
    ${cell(C.ink, fit("mark-white.svg", 140, 140))}
    ${cell(C.paper, fit("app-icon.svg", 120, 120) + row("favicon.svg", [48, 32, 16]) + row("mark-small.svg", [48, 32, 16]), 2)}
  </div>`;
render("_contact-sheet.png", 1440, 1014, sheet, { bg: "#e9e9e6" });

/* Copies the repository serves from other folders. Never edit these by hand. */
const COPIES = [
  ["svg/app-icon.svg", "docs/logo.svg"],
  ["png/app-icon-512.png", "docs/logo.png"],
  ["svg/favicon.svg", "apps/web/public/favicon.svg"],
  ["png/apple-touch-icon.png", "apps/web/public/apple-touch-icon.png"],
  // The logo of the transactional emails (apps/api/src/lib/email-layout.ts). Email clients drop SVG.
  ["png/app-icon-180.png", "apps/web/public/email-logo.png"],
];
for (const [from, to] of COPIES) copyFileSync(join(here, from), join(root, to));

console.log(`OK — ${Object.keys(files).length} SVG, ${n} PNG, 1 ICO → ${here}; ${COPIES.length} copies`);
