import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

/**
 * The app's logo, drawn here and not taken from anywhere: `bun scripts/generate-logo.ts` writes every file of it. It is the loaded end
 * of a barbell, whose plates also read as the columns of a chart that rises, lit from where the chart is heading. Its greens are its
 * own: a gradient needs more shades than the design tokens have.
 */
const ASSETS = join(import.meta.dir, "../assets");

type Color = readonly [red: number, green: number, blue: number];
/** A color and how much of what is below it hides, from 0 to 1. */
type Paint = readonly [color: Color, alpha: number];
const parsed = new Map<string, Color>();
function rgb(hex: string): Color {
  const color = parsed.get(hex) ?? ([1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as unknown as Color);
  parsed.set(hex, color);
  return color;
}
const mix = (from: Color, to: Color, part: number): Color => [
  from[0] + (to[0] - from[0]) * part,
  from[1] + (to[1] - from[1]) * part,
  from[2] + (to[2] - from[2]) * part,
];
const clamp = (value: number) => Math.min(1, Math.max(0, value));

interface Bar {
  x: number;
  width: number;
  height: number;
  radius: number;
  /** The two ends of its gradient: from left to right on a plate, from top to bottom on metal. */
  colors: readonly [string, string];
  metal?: true;
  /** How bright the light on its upper edge is; a bar that has one also drops a shadow. */
  lit?: number;
}

const METAL = ["#D3DBD6", "#6D7872"] as const;
/** Rounded bars centred on the middle line, back to front, in units of a 108 wide square, as Android's adaptive icons are measured; the middle 66 of it always shows. */
const BARS: readonly Bar[] = [
  { x: 22, width: 64, height: 5, radius: 2.5, colors: METAL, metal: true },
  { x: 28.5, width: 15, height: 24, radius: 7, colors: ["#2B5049", "#5A9186"], lit: 0.6 },
  { x: 40, width: 15, height: 38, radius: 7, colors: ["#4A7F58", "#8CC497"], lit: 0.6 },
  { x: 51.5, width: 17, height: 52, radius: 8, colors: ["#86BE88", "#E4F8D6"], lit: 0.6 },
  { x: 71, width: 6, height: 15, radius: 3, colors: METAL, metal: true, lit: 0.5 },
];
const UNITS = 108;
const MIDDLE = UNITS / 2;
/** The part of the square seen in the icon of a launcher that cuts no shape out of it, and in the README. */
const SHOWN = 74;
const GLOW = { x: 63, radius: 55.5, stops: [0, 0.55, 1], colors: ["#4C7A5E", "#20332A", "#0D1310"] } as const;
const SHADOW = { x: -1.5, y: 0.5, blur: 1.5, alpha: 0.6 };
/** The light on an edge: its width, and how it fades from the top of the bar down. */
const EDGE = { width: 0.8, stops: [0, 0.45, 1], strength: [1, 0.1, 0] } as const;
/** The space left around a bar where there is one color only, so that the plates stay apart. */
const GAP = 1.6;

/** Where `at` lies among `stops`: the stop before it, and how far it is towards the next. */
function between(stops: readonly [number, number, number], at: number): [stop: 0 | 1, part: number] {
  const stop = at < stops[1] ? 0 : 1;
  return [stop, clamp((at - stops[stop]) / (stops[stop + 1]! - stops[stop]))];
}

function glow(x: number, y: number): Color {
  const [stop, part] = between(GLOW.stops, Math.hypot(x - GLOW.x, y - MIDDLE) / GLOW.radius);
  return mix(rgb(GLOW.colors[stop]), rgb(GLOW.colors[stop + 1]!), part);
}

/** How far (x, y) is outside a bar; negative inside it. */
function distance({ x: left, width, height, radius }: Bar, x: number, y: number): number {
  const dx = Math.abs(x - left - width / 2) - width / 2 + radius;
  const dy = Math.abs(y - MIDDLE) - height / 2 + radius;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
}

/** What a bar paints on the pixel at (x, y), `size` units wide, from the bottom up: its shadow, itself and the light on its edge. */
function paints(bar: Bar, x: number, y: number, size: number): Paint[] {
  const outside = distance(bar, x, y);
  // Past the reach of its shadow.
  if (outside > 12) return [];
  const covered = clamp(0.5 - outside / size);
  const down = clamp((y - MIDDLE) / bar.height + 0.5);
  const [from, to] = bar.colors;
  const body: Paint = [mix(rgb(from), rgb(to), bar.metal ? down : clamp((x - bar.x) / bar.width)), covered];
  if (!bar.lit) return [body];
  // A logistic curve is within a hundredth of the blurred edge an SVG shadow has.
  const shade = SHADOW.alpha / (1 + Math.exp((1.7 * distance(bar, x - SHADOW.x, y - SHADOW.y)) / SHADOW.blur));
  const [stop, part] = between(EDGE.stops, down);
  const strength = EDGE.strength[stop] + (EDGE.strength[stop + 1]! - EDGE.strength[stop]) * part;
  const edge = covered * clamp(0.5 + (outside + EDGE.width) / size);
  return [[[0, 0, 0], shade], body, [[255, 255, 255], edge * strength * bar.lit]];
}

function over([below, under]: Paint, [color, alpha]: Paint): Paint {
  const sum = alpha + under * (1 - alpha);
  return sum === 0 ? [below, 0] : [mix(below, color, alpha / sum), sum];
}

type Layer = (x: number, y: number, size: number) => Paint;
const CLEAR: Paint = [[0, 0, 0], 0];
const behind: Layer = (x, y) => [glow(x, y), 1];
const barbell: Layer = (x, y, size) => BARS.flatMap((bar) => paints(bar, x, y, size)).reduce(over, CLEAR);
const whole: Layer = (x, y, size) => over(behind(x, y, size), barbell(x, y, size));
/** White only, for Android to color: each bar cuts a gap out of the ones behind it. */
const outline: Layer = (x, y, size) => [
  [255, 255, 255],
  BARS.reduce((alpha, bar) => {
    const outside = distance(bar, x, y);
    return Math.max(alpha * clamp(0.5 + (outside - GAP) / size), clamp(0.5 - outside / size));
  }, 0),
];

function crc(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  }
  return (value ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc(body), body.length + 4);
  return out;
}

const PIXELS = 1024;
/** Writes a square PNG that shows the middle `units` of a layer. */
function png(name: string, units: number, layer: Layer): void {
  const size = units / PIXELS;
  const start = (UNITS - units) / 2 + size / 2;
  const rows = Buffer.alloc(PIXELS * (PIXELS * 4 + 1));
  for (let row = 0; row < PIXELS; row++) {
    for (let column = 0; column < PIXELS; column++) {
      const [color, alpha] = layer(start + column * size, start + row * size, size);
      rows.set([...color.map(Math.round), Math.round(alpha * 255)], row * (PIXELS * 4 + 1) + 1 + column * 4);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(PIXELS, 0);
  header.writeUInt32BE(PIXELS, 4);
  // 8 bits a channel, red, green, blue and alpha.
  header.set([8, 6], 8);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const data = deflateSync(rows, { level: 9 });
  writeFileSync(join(ASSETS, name), Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", data), chunk("IEND", Buffer.alloc(0))]));
}

const stops = (at: readonly number[], paint: (i: number) => string) =>
  at.map((offset, i) => `<stop offset="${offset}" ${paint(i)}/>`).join("");
const rect = ({ x, width, height, radius }: Bar, inset: number, paint: string) =>
  `<rect x="${x + inset}" y="${MIDDLE - height / 2 + inset}" width="${width - 2 * inset}" height="${height - 2 * inset}" rx="${radius - inset}" ${paint}/>`;

function svg(): string {
  const corner = (UNITS - SHOWN) / 2;
  const fills = BARS.map(
    ({ colors, metal }, i) =>
      `<linearGradient id="bar${i}" ${metal ? 'x2="0" y2="1"' : 'x2="1"'}>${stops([0, 1], (at) => `stop-color="${colors[at]}"`)}</linearGradient>`,
  );
  const bars = BARS.map((bar, i) => {
    const body = rect(bar, 0, `fill="url(#bar${i})"`);
    const light = `fill="none" stroke="url(#edge)" stroke-width="${EDGE.width}" stroke-opacity="${bar.lit}"`;
    return bar.lit ? `<g filter="url(#shadow)">${body}${rect(bar, EDGE.width / 2, light)}</g>` : body;
  });
  const lines = [
    "<defs>",
    `<radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="${GLOW.x}" cy="${MIDDLE}" r="${GLOW.radius}">${stops(GLOW.stops, (i) => `stop-color="${GLOW.colors[i]}"`)}</radialGradient>`,
    `<linearGradient id="edge" x2="0" y2="1">${stops(EDGE.stops, (i) => `stop-color="#FFFFFF" stop-opacity="${EDGE.strength[i]}"`)}</linearGradient>`,
    `<filter id="shadow" x="-1" y="-1" width="3" height="3"><feDropShadow dx="${SHADOW.x}" dy="${SHADOW.y}" stdDeviation="${SHADOW.blur}" flood-opacity="${SHADOW.alpha}"/></filter>`,
    ...fills,
    "</defs>",
    `<rect x="${corner}" y="${corner}" width="${SHOWN}" height="${SHOWN}" rx="16" fill="url(#glow)"/>`,
    ...bars,
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${corner} ${corner} ${SHOWN} ${SHOWN}">\n  ${lines.join("\n  ")}\n</svg>\n`;
}

writeFileSync(join(ASSETS, "icon.svg"), svg());
png("icon.png", SHOWN, whole);
png("icon-background.png", UNITS, behind);
png("icon-foreground.png", UNITS, barbell);
png("icon-monochrome.png", UNITS, outline);
png("splash.png", SHOWN, barbell);
