import fs from "node:fs";
import path from "node:path";

const USERNAME = process.env.GITHUB_USERNAME || "sufiyanmMoodscoope";
const TOKEN = process.env.GITHUB_TOKEN || "";
const PALETTE = process.env.PALETTE || "github";
const SHOW_STATS = process.env.SHOW_STATS !== "false";
const OUT_DIR = process.env.OUT_DIR || "assets";

const DAY_MS = 86400000;
const lerp = (a, b, t) => a + (b - a) * t;
const toKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (v) => {
  if (typeof v === "number") return Math.floor(v / DAY_MS) * DAY_MS;
  if (typeof v === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
    v = new Date(v);
  }
  return Date.UTC(v.getFullYear(), v.getMonth(), v.getDate());
};

const levelOf = (count, busy) =>
  count <= 0 ? 0 : busy <= 0 ? 4 : 1 + Math.min(3, Math.floor((count / busy) * 4));

const buildGrid = (data, endMs, weekStart = 0) => {
  const counts = new Map();
  for (const d of data) {
    if (!d || typeof d.date !== "string") continue;
    const ms = dayMs(d.date);
    const c = Number(d.count);
    if (!Number.isFinite(ms) || !(c > 0) || !Number.isFinite(c)) continue;
    const k = toKey(ms);
    counts.set(k, (counts.get(k) ?? 0) + c);
  }
  let start = endMs - 364 * DAY_MS;
  start -= ((new Date(start).getUTCDay() - weekStart + 7) % 7) * DAY_MS;
  const cells = [];
  for (let ms = start, i = 0; ms <= endMs; ms += DAY_MS, i++) {
    const date = toKey(ms);
    cells.push({ date, count: counts.get(date) ?? 0, level: 0, week: Math.floor(i / 7), day: i % 7 });
  }
  const nz = cells.map((c) => c.count).filter((c) => c > 0).sort((a, b) => a - b);
  const busy = nz.length ? nz[Math.floor(0.95 * (nz.length - 1))] : 0;
  for (const c of cells) c.level = levelOf(c.count, busy);
  return { cells, weeks: cells.length ? cells[cells.length - 1].week + 1 : 0, max: nz.length ? nz[nz.length - 1] : 0 };
};

const computeStats = (cells) => {
  let total = 0, best = 0, bestDate = null, run = 0, runStart = null;
  let longest = { days: 0, start: null, end: null };
  for (const c of cells) {
    total += c.count;
    if (c.count > best) { best = c.count; bestDate = c.date; }
    if (c.count > 0) {
      if (run === 0) runStart = c.date;
      run++;
      if (run > longest.days) longest = { days: run, start: runStart, end: c.date };
    } else run = 0;
  }
  let j = cells.length - 1;
  if (j >= 0 && cells[j].count === 0) j--;
  const endAt = j;
  while (j >= 0 && cells[j].count > 0) j--;
  const days = endAt - j;
  const current = days > 0 ? { days, start: cells[j + 1].date, end: cells[endAt].date } : { days: 0, start: null, end: null };
  return {
    total,
    first: cells[0]?.date ?? null,
    last: cells[cells.length - 1]?.date ?? null,
    busiest: { count: best, date: bestDate },
    longest,
    current,
  };
};

const monthLabels = (cells, weeks) => {
  const fmt = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
  const out = [];
  let prev = -1;
  for (let w = 0; w < weeks; w++) {
    const c = cells[w * 7];
    if (!c) break;
    const m = +c.date.slice(5, 7);
    if (m !== prev) out.push({ week: w, label: fmt.format(dayMs(c.date)) });
    prev = m;
  }
  if (out.length > 1 && out[1].week - out[0].week < 3) out.shift();
  return out;
};

const barHeight = (count, max, scale = 1) =>
  count > 0 && max > 0 ? 0.4 + Math.pow(count / max, 0.85) * 7.2 * scale : 0.2;

const YAW_3D = Math.PI / 4;
const ELEV_3D = (34 * Math.PI) / 180;
const camera = (e, dYaw = 0, dElev = 0) => {
  const yaw = Math.max(0, lerp(0, YAW_3D + dYaw, e));
  const elev = lerp(Math.PI / 2, ELEV_3D + dElev, e);
  return { cs: Math.cos(yaw), sn: Math.sin(yaw), se: Math.sin(elev), ce: Math.cos(elev) };
};
const project = (c, x, y, z) => [x * c.cs - y * c.sn, (x * c.sn + y * c.cs) * c.se - z * c.ce];
const hexToRGB = (h) => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mixRGB = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgb = (c, mul = 1) =>
  `rgb(${Math.round(Math.min(255, c[0] * mul))},${Math.round(Math.min(255, c[1] * mul))},${Math.round(Math.min(255, c[2] * mul))})`;

const PALETTES = {
  github: { light: ["#c6e48b", "#7bc96f", "#239a3b", "#196127"], dark: ["#0e4429", "#006d32", "#26a641", "#39d353"] },
  halloween: { light: ["#ffee4a", "#ffc501", "#fe9600", "#b33c00"], dark: ["#631c03", "#bd561d", "#fa7a18", "#fddf68"] },
  ocean: { light: ["#b8e3f5", "#6ec3eb", "#2a8fd1", "#0b4f8a"], dark: ["#0c2d4a", "#12508a", "#2a88d8", "#7cc7ff"] },
  ember: { light: ["#fde2c4", "#fbad6e", "#f06b3a", "#b3261e"], dark: ["#4a1a10", "#8f2f16", "#e0572a", "#ffa46b"] },
  grape: { light: ["#e4d4fb", "#b794f4", "#805ad5", "#44337a"], dark: ["#2d1f4f", "#553c9a", "#8b5cf6", "#c4b5fd"] },
  mono: { light: ["#d4d4d4", "#a3a3a3", "#525252", "#171717"], dark: ["#333333", "#5c5c5c", "#a3a3a3", "#fafafa"] },
};

const df = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dfy = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const nf = new Intl.NumberFormat("en-US");
const range = (a, b, yr = false) =>
  !a || !b ? "—" : `${(yr ? dfy : df).format(dayMs(a))} — ${(yr ? dfy : df).format(dayMs(b))}`;
const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function fetchFromGraphQL(username, token) {
  const query = `
    query($login: String!) {
      user(login: $login) {
        contributionsCollection {
          contributionCalendar {
            weeks {
              contributionDays {
                date
                contributionCount
              }
            }
          }
        }
      }
    }
  `;
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "contribution-skyline-svg",
    },
    body: JSON.stringify({ query, variables: { login: username } }),
  });
  if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}`);
  const json = await res.json();
  if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join("; "));
  const weeks = json?.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
  if (!weeks) throw new Error("Missing contributionCalendar in GraphQL response");
  return weeks.flatMap((w) => w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount })));
}

async function fetchFromPublicAPI(username) {
  const url = `https://github-contributions-api.jogruber.de/v4/${encodeURIComponent(username)}?y=last`;
  const res = await fetch(url, { headers: { "User-Agent": "contribution-skyline-svg" } });
  if (!res.ok) throw new Error(`Public API HTTP ${res.status}`);
  const json = await res.json();
  if (!Array.isArray(json.contributions)) throw new Error("Invalid public API response");
  return json.contributions.map((d) => ({ date: d.date, count: d.count }));
}

async function fetchContributions(username, token) {
  if (token) {
    try {
      console.log(`Fetching contributions for ${username} via GitHub GraphQL API...`);
      return await fetchFromGraphQL(username, token);
    } catch (err) {
      console.warn(`GraphQL fetch failed (${err.message}), falling back to public API...`);
    }
  }
  console.log(`Fetching contributions for ${username} via public contributions API...`);
  return await fetchFromPublicAPI(username);
}

function renderSkylineSVG({ grid, stats, months, paletteName, dark, mode = "3d", showStats = true }) {
  const palObj = PALETTES[paletteName] || PALETTES.github;
  const bg = dark ? [13, 17, 23] : [255, 255, 255];
  const fg = dark ? [230, 237, 243] : [23, 23, 23];
  const border = dark ? "#30363d" : "#e5e5e5";
  const muted = dark ? "#8b949e" : "#737373";
  const empty = mixRGB(bg, fg, dark ? 0.11 : 0.075);
  const pal = palObj[dark ? "dark" : "light"].map(hexToRGB);
  const cols = [empty, ...pal];
  const accent = rgb(pal[3]);

  const W = 880;
  const e = mode === "2d" ? 0 : 1;
  const cam = camera(e, 0, 0);
  const { cs, sn, se, ce } = cam;

  const w = lerp(0.78, 0.9, e);
  const off = (1 - w) / 2;
  const zs = grid.cells.map((c) => barHeight(c.count, grid.max, 1) * e);

  let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
  const add = (x, y, z) => {
    const p = project(cam, x, y, z);
    if (p[0] < minx) minx = p[0];
    if (p[0] > maxx) maxx = p[0];
    if (p[1] < miny) miny = p[1];
    if (p[1] > maxy) maxy = p[1];
  };
  for (let i = 0; i < grid.cells.length; i++) {
    const c = grid.cells[i];
    const x0 = c.week + off, y0 = c.day + off, z = zs[i];
    add(x0, y0, z); add(x0 + w, y0, z); add(x0, y0 + w, z);
    add(x0 + w, y0 + w, 0); add(x0, y0 + w, 0); add(x0 + w, y0, 0);
  }
  if (e > 0) {
    add(0, 8.5, 0);
    add(grid.weeks, 8.5, 0);
  }

  const headerH = 44;
  const footerH = 38;
  const stageH = mode === "2d" ? (showStats ? 225 : 165) : 410;
  const chartH = mode === "2d" ? 150 : stageH;
  const padX = mode === "2d" ? 28 : 26;
  const gutter = mode === "2d" ? 32 : 0;
  const topPad = mode === "2d" ? 26 : 16;

  const aw = W - 2 * padX - gutter;
  const ah = chartH - topPad - (mode === "2d" ? 8 : 16);
  const bw = Math.max(1e-6, maxx - minx);
  const bh = Math.max(1e-6, maxy - miny);
  const s = Math.min(aw / bw, ah / bh);
  const ox = padX + gutter + (aw - bw * s) / 2 - minx * s;
  const oy = headerH + topPad + (ah - bh * s) / 2 - miny * s;

  const px = (x, y) => ox + (x * cs - y * sn) * s;
  const py = (x, y, z) => oy + ((x * sn + y * cs) * se - z * ce) * s;
  const f1 = (v) => v.toFixed(1);

  const order = grid.cells.map((_, i) => i);
  order.sort((a, b) => {
    const ca = grid.cells[a], cb = grid.cells[b];
    return (ca.week + 0.5) * sn + (ca.day + 0.5) * cs - ((cb.week + 0.5) * sn + (cb.day + 0.5) * cs);
  });

  // Emit in painter's order so 3D overlapping is always correct
  const parts = [];
  for (const i of order) {
    const c = grid.cells[i];
    const x0 = c.week + off, y0 = c.day + off, x1 = x0 + w, y1 = y0 + w, z = zs[i];
    const col = cols[c.level];
    const p0x = px(x0, y0), p0y = py(x0, y0, z);
    const p1x = px(x1, y0), p1y = py(x1, y0, z);
    const p2x = px(x1, y1), p2y = py(x1, y1, z);
    const p3x = px(x0, y1), p3y = py(x0, y1, z);
    const tip = `${c.count} contribution${c.count === 1 ? "" : "s"} on ${c.date}`;
    const delay = ((c.week / Math.max(1, grid.weeks - 1)) * 1.15 + (c.day / 6) * 0.14).toFixed(2);
    const riseDist = e > 0 ? Math.min(28, 6 + z * 3.2).toFixed(1) : "0";
    const pulse = c.level === 4 && e > 0 ? " peak" : "";

    if (e === 0) {
      parts.push(
        `<rect class="cell" style="animation-delay:${delay}s" x="${f1(p0x)}" y="${f1(p0y)}" width="${f1(p2x - p0x)}" height="${f1(p2y - p0y)}" rx="2.5" fill="${rgb(col)}"><title>${tip}</title></rect>`
      );
    } else {
      const b3x = px(x0, y1), b3y = py(x0, y1, 0);
      const b2x = px(x1, y1), b2y = py(x1, y1, 0);
      const b1x = px(x1, y0), b1y = py(x1, y0, 0);
      const ptsTop = `${f1(p0x)},${f1(p0y)} ${f1(p1x)},${f1(p1y)} ${f1(p2x)},${f1(p2y)} ${f1(p3x)},${f1(p3y)}`;
      const ptsLeft = `${f1(b3x)},${f1(b3y)} ${f1(b2x)},${f1(b2y)} ${f1(p2x)},${f1(p2y)} ${f1(p3x)},${f1(p3y)}`;
      const ptsRight = `${f1(b1x)},${f1(b1y)} ${f1(b2x)},${f1(b2y)} ${f1(p2x)},${f1(p2y)} ${f1(p1x)},${f1(p1y)}`;
      parts.push(
        `<g class="bar${pulse}" style="--ry:${riseDist}px;animation-delay:${delay}s"><title>${tip}</title><polygon points="${ptsLeft}" fill="${rgb(col, 0.84)}"/><polygon points="${ptsRight}" fill="${rgb(col, 0.68)}"/><polygon points="${ptsTop}" fill="${rgb(col)}"/></g>`
      );
    }
  }

  const labels = [];
  if (e === 0) {
    let edge = -Infinity;
    for (const m of months) {
      const x = px(m.week + off, -0.3);
      if (x < edge) continue;
      labels.push(`<text x="${f1(x)}" y="${f1(py(m.week + off, -0.3, 0) - 5)}" font-size="11" fill="${muted}">${esc(m.label)}</text>`);
      edge = x + 36;
    }
    const wf = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    for (const d of [1, 3, 5]) {
      labels.push(`<text x="${f1(px(0, d + 0.5) - 8)}" y="${f1(py(0, d + 0.5, 0) + 3)}" font-size="10" text-anchor="end" fill="${muted}">${wf[d]}</text>`);
    }
  } else {
    let edge = -Infinity;
    for (const m of months) {
      const x = px(m.week + 0.5, 7.45);
      if (x < edge) continue;
      labels.push(`<text x="${f1(x)}" y="${f1(py(m.week + 0.5, 7.45, 0) + 8)}" font-size="11" fill="${muted}">${esc(m.label)}</text>`);
      edge = x + 42;
    }
  }

  const statsSvg = [];
  if (showStats) {
    const statItems = [
      { label: "1 year total", value: nf.format(stats.total), unit: stats.total === 1 ? "contribution" : "contributions", sub: range(stats.first, stats.last, true) },
      { label: "Busiest day", value: nf.format(stats.busiest.count), unit: stats.busiest.count === 1 ? "contribution" : "contributions", sub: stats.busiest.date ? df.format(dayMs(stats.busiest.date)) : "—" },
      { label: "Longest streak", value: nf.format(stats.longest.days), unit: stats.longest.days === 1 ? "day" : "days", sub: range(stats.longest.start, stats.longest.end) },
      { label: "Current streak", value: nf.format(stats.current.days), unit: stats.current.days === 1 ? "day" : "days", sub: range(stats.current.start, stats.current.end) },
    ];
    if (e === 0) {
      const rowY = headerH + chartH + 22;
      const colW = (W - 2 * padX) / 4;
      statItems.forEach((st, idx) => {
        const x = padX + idx * colW;
        statsSvg.push(
          `<g class="stat" style="animation-delay:${(0.15 + idx * 0.08).toFixed(2)}s">` +
          `<text x="${x}" y="${rowY}" font-size="11" fill="${muted}">${esc(st.label)}</text>` +
          `<text x="${x}" y="${rowY + 26}" font-size="24" font-weight="700" fill="${accent}">${esc(st.value)}<tspan dx="5" font-size="12" font-weight="400" fill="${rgb(fg)}">${esc(st.unit)}</tspan></text>` +
          `<text x="${x}" y="${rowY + 42}" font-size="11" fill="${muted}">${esc(st.sub)}</text></g>`
        );
      });
    } else {
      const topR = [statItems[0], statItems[1]];
      topR.forEach((st, idx) => {
        const y = headerH + 30 + idx * 82;
        statsSvg.push(
          `<g class="stat" style="animation-delay:${(0.75 + idx * 0.12).toFixed(2)}s">` +
          `<text x="${W - 28}" y="${y}" font-size="12" text-anchor="end" fill="${muted}">${esc(st.label)}</text>` +
          `<text x="${W - 188}" y="${y + 42}" font-size="40" font-weight="700" text-anchor="end" letter-spacing="-1" fill="${accent}">${esc(st.value)}</text>` +
          `<text x="${W - 180}" y="${y + 24}" font-size="13" fill="${rgb(fg)}">${esc(st.unit)}</text>` +
          `<text x="${W - 180}" y="${y + 40}" font-size="11.5" fill="${muted}">${esc(st.sub)}</text></g>`
        );
      });
      const botL = [statItems[2], statItems[3]];
      botL.forEach((st, idx) => {
        const y = headerH + stageH - 146 + idx * 78;
        statsSvg.push(
          `<g class="stat" style="animation-delay:${(0.92 + idx * 0.12).toFixed(2)}s">` +
          `<text x="28" y="${y}" font-size="12" fill="${muted}">${esc(st.label)}</text>` +
          `<text x="28" y="${y + 40}" font-size="38" font-weight="700" letter-spacing="-1" fill="${accent}">${esc(st.value)}</text>` +
          `<text x="${28 + String(st.value).length * 24 + 8}" y="${y + 24}" font-size="13" fill="${rgb(fg)}">${esc(st.unit)}</text>` +
          `<text x="${28 + String(st.value).length * 24 + 8}" y="${y + 40}" font-size="11.5" fill="${muted}">${esc(st.sub)}</text></g>`
        );
      });
    }
  }

  const legX = W - 28 - 5 * 14 - 30;
  const legY = headerH + stageH + 14;
  const swatches = cols
    .map((c, i) => `<rect x="${legX + 26 + i * 14}" y="${legY - 9}" width="11" height="11" rx="2" fill="${rgb(c)}" stroke="rgba(127,127,127,0.18)" stroke-width="0.7"/>`)
    .join("");
  const totalH = headerH + stageH + footerH;

  const animCSS = `
    @keyframes waveRise {
      0% { opacity: 0; transform: translateY(var(--ry, 14px)); }
      60% { opacity: 1; }
      100% { opacity: 1; transform: translateY(0); }
    }
    @keyframes cellPop {
      0% { opacity: 0; transform: scale(0.85); }
      100% { opacity: 1; transform: scale(1); }
    }
    @keyframes statIn {
      0% { opacity: 0; transform: translateY(6px); }
      100% { opacity: 1; transform: translateY(0); }
    }
    @keyframes peakGlow {
      0%, 100% { filter: brightness(1); }
      50% { filter: brightness(1.18); }
    }
    .bar {
      opacity: 0;
      animation: waveRise 0.65s cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }
    .bar.peak {
      animation: waveRise 0.65s cubic-bezier(0.22, 1, 0.36, 1) forwards, peakGlow 3.2s ease-in-out 2.2s infinite;
    }
    .cell {
      opacity: 0;
      transform-box: fill-box;
      transform-origin: center;
      animation: cellPop 0.4s cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }
    .stat {
      opacity: 0;
      animation: statIn 0.55s cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }
    @media (prefers-reduced-motion: reduce) {
      .bar, .bar.peak, .cell, .stat {
        opacity: 1 !important;
        transform: none !important;
        animation: none !important;
      }
    }
  `;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${totalH}" width="${W}" height="${totalH}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
  <style>${animCSS}</style>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${totalH - 1}" rx="12" fill="${rgb(bg)}" stroke="${border}"/>
  <text x="24" y="28" font-size="15" fill="${rgb(fg)}"><tspan font-weight="600">${nf.format(stats.total)}</tspan> contributions in the last year</text>
  <text x="${W - 24}" y="28" font-size="12" text-anchor="end" fill="${muted}">@${esc(USERNAME)}</text>
  <rect x="16" y="${headerH}" width="${W - 32}" height="${stageH}" rx="8" fill="none" stroke="${border}"/>
  ${parts.join("\n  ")}
  ${labels.join("\n  ")}
  ${statsSvg.join("\n  ")}
  <text x="28" y="${legY}" font-size="11.5" fill="${muted}">${e > 0 ? "3D Skyline · Updated daily via GitHub Actions" : "2D Heat Map · Updated daily via GitHub Actions"}</text>
  <text x="${legX}" y="${legY}" font-size="11" fill="${muted}">Less</text>
  ${swatches}
  <text x="${legX + 26 + 5 * 14 + 4}" y="${legY}" font-size="11" fill="${muted}">More</text>
</svg>
`;
}

async function main() {
  const days = await fetchContributions(USERNAME, TOKEN);
  const dates = days.map((d) => dayMs(d.date)).filter(Number.isFinite);
  const endMs = dates.length ? Math.max(...dates) : dayMs(new Date());
  const grid = buildGrid(days, endMs, 0);
  const stats = computeStats(grid.cells);
  const months = monthLabels(grid.cells, grid.weeks);

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const files = [
    ["skyline-light.svg", { dark: false, mode: "3d" }],
    ["skyline-dark.svg", { dark: true, mode: "3d" }],
    ["skyline-2d-light.svg", { dark: false, mode: "2d" }],
    ["skyline-2d-dark.svg", { dark: true, mode: "2d" }],
  ];
  for (const [name, opts] of files) {
    fs.writeFileSync(
      path.join(OUT_DIR, name),
      renderSkylineSVG({ grid, stats, months, paletteName: PALETTE, showStats: SHOW_STATS, ...opts })
    );
  }
  console.log(`Saved 4 animated SVGs (3D + 2D, light + dark) to ${OUT_DIR} (${stats.total} contributions, palette=${PALETTE})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
