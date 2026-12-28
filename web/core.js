// 화면 로직(순수 함수) — 브라우저와 node 시험이 같이 쓴다. DOM·지도는 여기 없음.
// 평균·중앙값·3건 미만 막기는 수집 쪽과 같은 함수(scripts/lib/stats.mjs)를 쓴다.
import { summarize, MIN_GROUP, guKeyOf, GU_EXCLUDED } from '../scripts/lib/stats.mjs';

export { MIN_GROUP, guKeyOf, GU_EXCLUDED };
export const TYPES = { RH: '연립다세대', SH: '단독다가구', OF: '오피스텔', APT: '아파트' };
export const TYPE_ORDER = ['RH', 'SH', 'OF', 'APT'];
export const GU = { '11590': '동작구', '11620': '관악구' };
export const AREA_BANDS = ['~20', '20~40', '40~60', '60~'];
export const BAND_LABEL = { '~20': '20㎡ 이하', '20~40': '20~40㎡', '40~60': '40~60㎡', '60~': '60㎡ 초과' };
export const PERIODS = [
  { k: '1w', label: '1주', days: 7 }, { k: '2w', label: '2주', days: 14 },
  { k: '1m', label: '1개월', months: 1 }, { k: '3m', label: '3개월', months: 3 }, { k: '6m', label: '6개월', months: 6 },
];
export const MODES = { gu: '구', dong: '동', lot: '번지' };

// 면적 구간(scripts/lib/fields.mjs areaBand 와 같아야 함 — 시험으로 맞춤)
export function areaBand(a) {
  if (a == null || !Number.isFinite(a)) return null;
  return a <= 20 ? '~20' : a <= 40 ? '20~40' : a <= 60 ? '40~60' : '60~';
}

/* ---------- 화면용 월별 파일(data/web/m_YYYYMM_<실행ID>.json, 이름은 meta.files) ---------- */
// 자료 주소는 화면(web/index.html) 기준 상대 경로 — 로컬(/web/)과 공개 사이트 하위 경로(/rent-map-site/web/) 둘 다에서 맞음.
// 공개 사이트는 월 파일 이름이 고정(m_YYYYMM.json, 덮어씀)이라 ?v=<실행ID> 로 캐시를 깨고, meta.json 은 열 때마다 새로 받음.
export const DATA_BASE = '../data/web/';
export const metaUrl = (now = Date.now()) => `${DATA_BASE}meta.json?t=${now}`;
export const monthUrl = (meta, ym) => `${DATA_BASE}${meta.files[ym]}?v=${encodeURIComponent(meta.runId || meta.generatedAt || '')}`;
// 받은 월 파일이 지금 meta 의 집합인지 확인(공개 사이트는 고정 이름이라 그 사이 새 자료로 바뀌었을 수 있음 — 섞지 않고 새로고침 안내)
export function checkMonth(meta, ym, j) {
  if (!j || j.ym !== ym || !Array.isArray(j.rows)) throw new Error(`월 파일 모양이 다름(${ym})`);
  if ((j.runId != null && j.runId !== meta.runId) || (meta.rows && meta.rows[ym] != null && j.rows.length !== meta.rows[ym]))
    throw new Error('화면 자료가 그 사이 새로 바뀌었습니다 — 새로고침(F5) 하세요');
  return j;
}
export const COLS = ['t', 'sgg', 'dong', 'jibun', 'bldg', 'ht', 'dep', 'rent', 'area', 'floor', 'date', 'ct', 'rr', 'pdep', 'prent', 'term', 'by', 'lat', 'lng', 'geo'];

export function encodeMonth(ym, views) {
  return { ym, cols: COLS, rows: views.map(v => COLS.map(c => c === 'rr' ? (v.rr ? 1 : 0) : v[c] ?? null)) };
}

// 칸 배열 → view.json 과 같은 모양(묶음 키·면적 구간 등은 여기서 다시 만듦)
export function decodeMonth(j) {
  const ix = Object.fromEntries(j.cols.map((c, i) => [c, i]));
  return j.rows.map((a, i) => {
    const g = c => a[ix[c]] ?? null;
    const t = g('t'), sgg = g('sgg'), dong = g('dong'), jibun = g('jibun') ?? '', geo = g('geo'), rent = g('rent') ?? 0, area = g('area');
    return {
      id: `${j.ym}:${i}`, t, sgg, gu: GU[sgg] || sgg, dong, jibun, bldg: g('bldg') ?? '', ht: g('ht') ?? '',
      dep: g('dep'), rent, lease: rent === 0 ? '전세' : '월세', area, ak: t === 'SH' ? '계약' : '전용', band: areaBand(area),
      floor: g('floor'), date: g('date'), ct: g('ct') ?? '', rr: !!g('rr'), pdep: g('pdep'), prent: g('prent'), term: g('term') ?? '', by: g('by'),
      lat: g('lat'), lng: g('lng'), geo,
      kGu: guKeyOf(t, sgg), kDong: `${sgg}|${dong}`, kLot: geo === 'kakao' || geo === 'vworld' ? `${sgg}|${dong}|${jibun}` : null,
    };
  });
}

// 구 중심 = 동 중심점들의 가중 평균(동 중심점 n = 그 동 좌표 붙은 거래 수)
export function guCenters(dongCenters) {
  const acc = {};
  for (const [k, c] of Object.entries(dongCenters || {})) {
    const g = k.split('|')[0], w = c.n || 1, a = (acc[g] ??= { lat: 0, lng: 0, w: 0 });
    a.lat += c.lat * w; a.lng += c.lng * w; a.w += w;
  }
  return Object.fromEntries(Object.entries(acc).map(([g, a]) => [g, { lat: +(a.lat / a.w).toFixed(6), lng: +(a.lng / a.w).toFixed(6) }]));
}

/* ---------- 기간 ---------- */
const ymd = d => d.toISOString().slice(0, 10);
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
// 기준일(자료 만든 날, 그날 포함) 기준 최근 기간의 첫날. 1주 = 기준일 포함 7일, 1개월 = 한 달 전 다음 날부터.
export function sinceDate(ref, k) {
  const p = PERIODS.find(x => x.k === k);
  if (!p) throw new Error(`모르는 기간 ${k}`);
  const d = parse(ref);
  if (p.days) return ymd(new Date(d.getTime() - (p.days - 1) * 864e5));
  const y = d.getUTCFullYear(), m = d.getUTCMonth() - p.months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return ymd(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last)) + 864e5));
}
// 그 기간에 필요한 월 파일만(시작일이 든 달부터 — 창이 7개월이라 6개월 필터의 시작 달도 늘 있음)
export const monthsFor = (months, since) => months.filter(ym => ymd(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(4), 0))) >= since);
// 자료 첫날 = meta.months 첫 달 1일
export const dataStart = months => (months && months.length ? `${months[0].slice(0, 4)}-${months[0].slice(4, 6)}-01` : null);
// 기간: since = 필터 시작일, from = 실제 자료가 있는 첫날(시작일이 든 달 파일이 없으면 자료 첫날로 늦춰짐 → short)
export function periodRange(ref, k, months) {
  const since = sinceDate(ref, k), first = dataStart(months), short = !!first && first > since;
  return { since, from: short ? first : since, short };
}

/* ---------- 필터 ---------- */
// f = { since, until?, types: Set, bands: Set }. 면적이 없는 거래는 면적 구간을 다 골랐을 때만 남김.
export function filterRows(rows, f) {
  const allBands = AREA_BANDS.every(b => f.bands.has(b));
  return rows.filter(r => r.date >= f.since && (!f.until || r.date <= f.until) && f.types.has(r.t) && (r.band ? f.bands.has(r.band) : allBands));
}

/* ---------- 화면 자료 읽기(요청 순번) ---------- */
// 필터를 바꿀 때마다 load(필터) 한 번 = 요청 하나. 요청마다 순번을 붙이고 마지막 요청만 결과를 돌려줌
// (먼저 시작한 읽기가 늦게 끝나면 null — 이미 그린 새 조건 목록·건수를 덮어쓰지 않음).
// 결과 view = { seq, filter, since, from, short, rows } — 기간·거래 목록과 그 목록을 만든 필터(유형·면적)를 한 덩어리로.
// 필터는 부를 때 바로 복사해 둠(읽는 동안 화면 쪽 Set 이 바뀌어도 읽기 전·뒤 필터가 섞이지 않음).
// fetchMonth(ym) → 그 달 거래(decodeMonth 결과). 같은 달을 동시에 두 번 받지 않음(읽는 중인 달은 같이 기다림).
export function createViewLoader(meta, fetchMonth) {
  const data = new Map(), inflight = new Map();
  let seq = 0;
  const month = ym => {
    if (data.has(ym)) return data.get(ym);
    if (!inflight.has(ym)) {
      const p = Promise.resolve().then(() => fetchMonth(ym));
      inflight.set(ym, p);
      p.then(rows => { data.set(ym, rows); }, () => {}).finally(() => { if (inflight.get(ym) === p) inflight.delete(ym); });
    }
    return inflight.get(ym);
  };
  async function load({ period, types, bands }) {
    const my = ++seq;
    const filter = { period, types: new Set(types), bands: new Set(bands) };
    const pr = periodRange(meta.refDate, period, meta.months);
    const ms = monthsFor(meta.months, pr.since);
    let parts;
    try { parts = await Promise.all(ms.map(month)); } catch (e) { if (my !== seq) return null; throw e; }
    if (my !== seq) return null; // 뒤에 새 요청이 있음 — 이 결과는 버림
    const rows = filterRows(parts.flat(), { since: pr.since, until: meta.refDate, types: filter.types, bands: filter.bands });
    return { seq: my, filter, since: pr.since, from: pr.from, short: pr.short, rows };
  }
  return { load, data, get seq() { return seq; } };
}

/* ---------- 묶음 ---------- */
// 줌 → 묶음 단위(사용자가 고정하면 그대로)
export function modeFor(zoom, fixed = 'auto') {
  if (fixed && fixed !== 'auto') return fixed;
  return zoom <= 12 ? 'gu' : zoom <= 14 ? 'dong' : 'lot';
}

export const statsOf = rows => summarize(rows.map(r => ({ deposit: r.dep, rent: r.rent })));

// rows → 묶음 목록. 빠지는 거래는 skipped(유형별)·skippedBySgg(구별)로 셈:
//   번지 묶음 — 번지 좌표 없는 거래(단독다가구·못 찾은 지번), 구 묶음 — 단독다가구(C-355, 동 묶음·동 목록만).
export function buildGroups(rows, mode, { dongCenters = {}, guCenters: gc = {} } = {}) {
  const key = mode === 'gu' ? r => guKeyOf(r.t, r.kGu) : mode === 'dong' ? r => r.kDong : r => r.kLot;
  const m = new Map(), skipped = {}, skippedBySgg = {};
  for (const r of rows) {
    const k = key(r);
    if (k == null) { skipped[r.t] = (skipped[r.t] || 0) + 1; skippedBySgg[r.sgg] = (skippedBySgg[r.sgg] || 0) + 1; continue; }
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  const groups = [];
  for (const [k, rs] of m) {
    const r0 = rs[0], pos = mode === 'lot' ? r0 : mode === 'dong' ? dongCenters[k] : gc[k];
    if (!pos || pos.lat == null) { skipped._nopos = (skipped._nopos || 0) + rs.length; continue; }
    const st = statsOf(rs);
    groups.push({
      key: k, mode, rows: rs, n: rs.length, blocked: st.blocked, stats: st, lat: pos.lat, lng: pos.lng,
      name: mode === 'gu' ? r0.gu : mode === 'dong' ? `${r0.gu} ${r0.dong}` : lotName(rs),
      types: [...new Set(rs.map(r => r.t))],
    });
  }
  groups.sort((a, b) => b.n - a.n);
  return { groups, skipped, skippedBySgg, skippedTotal: Object.entries(skipped).filter(([k]) => k !== '_nopos').reduce((s, [, v]) => s + v, 0) };
}
// 고른 유형이 전부 구 묶음에서 빠지는 유형(지금은 단독다가구만)이면 구 보기에는 아무것도 없음 → '동 단위로' 안내
export const guViewEmptyByRule = types => [...types].length > 0 && [...types].every(t => GU_EXCLUDED.includes(t));

// 지금 지도 단위(mode)에서 빠지는 거래 안내. G = buildGroups(rows, mode)
export function skippedNote(G, mode) {
  if (!G.skippedTotal) return '';
  // 구 보기: 단독다가구는 구 묶음·구 목록에 안 넣음(C-355) — 빠진 건수 안내
  if (mode === 'gu') return G.skipped.SH ? `구 묶음·구 목록에는 단독다가구 ${G.skipped.SH.toLocaleString()}건이 빠집니다(지번 비공개라 동 단위로만 봅니다). 동 묶음·동 목록에서 보입니다.` : '';
  if (mode !== 'lot') return '';
  const s = G.skipped, parts = [s.SH ? `단독다가구 ${s.SH.toLocaleString()}` : '', ...['RH', 'OF', 'APT'].filter(t => s[t]).map(t => `${TYPES[t]}(지번 못 찾음) ${s[t]}`)].filter(Boolean);
  return `번지 지도에는 지번 위치가 없는 ${G.skippedTotal.toLocaleString()}건(${parts.join(' · ')})이 빠집니다. 동 묶음·동 목록에서 보입니다.`;
}

// 지금 지도 단위에 맞는 안내 + 동 단위로 가는 버튼(C-355).
// total = 필터 뒤 거래 수, hasMap = 지도가 떴는지('동 단위로 확대'는 지도 있을 때만),
// openMode = 열어 둔 선택 목록의 단위(없으면 null) — 목록을 유지해도 지도 단위가 다르면 지도 쪽 안내·버튼을 따로 냄.
// types·total 은 같은 view 에서(그 목록을 만든 필터 유형 + 그 목록 건수). pending = 새 조건 자료를 읽는 중 →
// 지금 목록은 이전 조건이라 빠진 건수 안내·버튼을 내지 않음(이전 건수와 새 필터를 섞지 않음, LOADING_NOTE 만).
export const LOADING_NOTE = '새 조건으로 자료를 읽는 중입니다 — 끝나면 목록·건수·안내를 새 조건으로 다시 그립니다(지금 보이는 것은 이전 조건).';
export function mapNotice(G, mode, { types, total = 0, hasMap = false, lostGu = false, openMode = null, pending = false } = {}) {
  if (pending) return { shOnlyGu: false, note: '', actions: [] };
  if (openMode && openMode === mode) return { shOnlyGu: false, note: '', actions: [] }; // 열린 목록이 곧 지금 지도 단위
  const pre = openMode ? `지도는 지금 ${MODES[mode]} 보기입니다 — ` : '';
  const shOnlyGu = (mode === 'gu' || lostGu) && guViewEmptyByRule(types) && total > 0;
  if (shOnlyGu) return {
    shOnlyGu,
    // 고른 유형이 전부 단독다가구 → 필터 뒤 거래 전부가 구 묶음에서 빠짐
    note: `${pre}단독다가구만 골랐습니다 — 단독다가구 ${total.toLocaleString()}건은 지번이 비공개라 구 묶음·구 목록에서 모두 빠지고 동 단위로만 보여 줍니다. 지도를 동 단위로 확대(줌 13 이상)하거나 묶음을 동으로 고정하세요.`,
    actions: [...(hasMap ? [{ act: 'zoom-dong', label: '동 단위로 확대' }] : []), { act: 'fix-dong', label: '묶음 동으로 고정' }],
  };
  const note = skippedNote(G, mode);
  return { shOnlyGu, note: note && pre + note, actions: [] };
}

// 번지에서 3건 미만(2건)은 건수 핀으로 합치지 않고 거래별 가격 라벨로 따로 보여 줌(C-350). 1건도 개별.
export const isLotSolo = g => g.mode === 'lot' && g.n < MIN_GROUP;
function lotName(rs) {
  const names = [...new Set(rs.map(r => r.bldg).filter(Boolean))];
  const r0 = rs[0], base = `${r0.dong} ${r0.jibun}`;
  return names.length ? `${base} · ${names[0]}${names.length > 1 ? ` 외 ${names.length - 1}` : ''}` : base;
}

/* ---------- 글자 ---------- */
const comma = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
// 만원 → 짧게: 9,500 / 1억 / 3.5억 / 12.25억
export function fmtMan(x) {
  if (x == null || !Number.isFinite(x)) return '-';
  if (x >= 10000) return `${+(x / 10000).toFixed(2)}억`;
  return comma(x);
}
// 만원 → 길게: 3억 5,000만 원 / 9,500만 원
export function fmtManLong(x) {
  if (x == null || !Number.isFinite(x)) return '-';
  const e = Math.floor(x / 10000), r = Math.round(x % 10000);
  return e ? `${e}억${r ? ` ${comma(r)}만` : ''} 원` : `${comma(r)}만 원`;
}
// 가격 라벨 = 보증금/월세(전세는 월세 0)
export const priceLabel = r => `${fmtMan(r.dep)}/${fmtMan(r.rent ?? 0)}`;

// 묶음 핀 글자: 1건이면 그 가격, 막힘(3건 미만)이면 건수만, 아니면 많은 쪽(월세/전세) 중앙값
export function groupPrice(g) {
  if (g.n === 1) return priceLabel(g.rows[0]);
  if (g.blocked) return '';
  const { wolse: w, jeonse: j } = g.stats;
  return w.n >= j.n ? `월세 중앙 ${fmtMan(w.medianDeposit)}/${fmtMan(w.medianRent)}` : `전세 중앙 ${fmtMan(j.medianDeposit)}`;
}

// 목록 위 요약(평균·건수·중앙값). 막힘이면 이유만.
export function summaryLines(stats) {
  if (stats.blocked) return [`${stats.n}건 — 표본이 ${MIN_GROUP}건 미만이라 평균·중앙값을 내지 않습니다. 아래 개별 거래만 보세요.`];
  const { wolse: w, jeonse: j } = stats, out = [`전체 ${comma(stats.n)}건 (월세 ${comma(w.n)} · 전세 ${comma(j.n)})`];
  if (w.n) out.push(`월세 ${comma(w.n)}건 — 보증금 평균 ${fmtMan(w.meanDeposit)} · 중앙값 ${fmtMan(w.medianDeposit)} / 월세 평균 ${fmtMan(w.meanRent)} · 중앙값 ${fmtMan(w.medianRent)} (만원)`);
  if (j.n) out.push(`전세 ${comma(j.n)}건 — 보증금 평균 ${fmtMan(j.meanDeposit)} · 중앙값 ${fmtMan(j.medianDeposit)} (만원)`);
  return out;
}

// 면적 글자: 소수 둘째 자리까지(84.9836 → 84.98)
export const fmtArea = a => a == null || !Number.isFinite(a) ? '-' : String(+a.toFixed(2));

export const sortRows = rows => [...rows].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.dep ?? 0) - (a.dep ?? 0)));

// 상세 카드 칸 [이름, 값]
export function detailFields(r) {
  const out = [
    ['보증금', fmtManLong(r.dep)],
    ['월세', r.rent ? `${comma(r.rent)}만 원` : '0 (전세)'],
    ['면적', r.area == null ? '-' : `${fmtArea(r.area)}㎡ (${r.ak}면적${r.ak === '계약' ? ' — 단독다가구는 계약면적' : ''})`],
    ['층', r.floor == null ? '- (단독다가구는 층 정보 없음)' : r.floor < 0 ? `지하 ${-r.floor}층` : `${r.floor}층`],
    ['계약일', r.date],
    ['신규/갱신', r.ct || '모름(신고 안 됨)'],
    ['갱신요구권', r.rr ? '사용' : '사용 안 함(또는 신고 없음)'],
  ];
  if (r.pdep != null || r.prent != null) out.push(['종전 금액', `보증금 ${fmtManLong(r.pdep)} · 월세 ${r.prent ? comma(r.prent) + '만 원' : '0'}`]);
  if (r.term) out.push(['계약기간', r.term]);
  out.push(['유형', TYPES[r.t] + (r.ht && r.ht !== TYPES[r.t] ? ` (${r.ht})` : '')]);
  out.push(['위치', `${r.gu} ${r.dong}${r.jibun ? ' ' + r.jibun : ''}${r.bldg ? ' · ' + r.bldg : ''}`]);
  if (r.by) out.push(['건축년도', `${r.by}년`]);
  out.push(['지도 위치', r.geo === 'dong' ? '동 중심점(지번이 없거나 못 찾음 — 실제 위치 아님)' : '지번(블록) 위치 — 건물 단위 아님']);
  return out;
}
