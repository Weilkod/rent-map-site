// 화면 상태·필터·연결. 자료는 ../data/web/(node scripts/build.mjs 가 만듦, 화면 기준 상대 경로), 지도는 네이버(로컬 web/config.local.js · 공개 사이트 web/config.js 의 Client ID).
import * as C from './core.js';
import { loadNaver, onAuthFail, createMap } from './map.js';
import { renderGroup, blockedNote } from './list.js';

const $ = id => document.getElementById(id);
const st = {
  meta: null, data: new Map(), loader: null, view: null, pending: false, loadErr: '', since: '', from: '', short: false, rows: [],
  period: '3m', types: new Set(C.TYPE_ORDER), bands: new Set(C.AREA_BANDS),
  fix: 'auto', zoom: 13, mode: 'dong', cache: new Map(), sel: null, map: null, mapState: 'loading',
};

async function getJson(u) {
  const r = await fetch(u, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${u} — HTTP ${r.status}`);
  return r.json();
}

/* ---------- 자료 ---------- */
// 월 파일 이름은 meta.json(manifest)의 files 를 그대로 따름(실행마다 이름이 바뀜 — 처음 읽은 meta 의 집합만 섞임 없이 읽음)
// 필터를 바꿀 때마다 요청 하나(core.createViewLoader — 순번). 마지막 요청만 기간·거래 목록·묶음·안내를 한꺼번에 바꿈.
// 읽는 동안(pending)에는 이전 목록을 그대로 두되, 빠진 건수 안내·이동 버튼은 내지 않고 '읽는 중'만 보임(이전 건수 + 새 필터 섞지 않음).
async function refresh() {
  st.pending = true; header(); panel();
  let v;
  try { v = await st.loader.load({ period: st.period, types: st.types, bands: st.bands }); } catch (e) {
    st.pending = false; st.loadErr = String(e && e.message || e); header(); panel(); return; // 마지막 요청이 실패 — 이전 조건 그대로
  }
  if (!v) return; // 뒤에 바꾼 필터가 있음 — 그 요청이 끝날 때 반영
  // since = 필터 시작일. 그 달 파일이 아직 없으면(창 설정만 바꾸고 안 받음 등) from = 자료 첫날 → 머리에 안내
  st.view = v; st.since = v.since; st.from = v.from; st.short = v.short; st.rows = v.rows;
  st.pending = false; st.loadErr = '';
  st.cache.clear();
  regroup();
}
const groupsFor = mode => { if (!st.cache.has(mode)) st.cache.set(mode, C.buildGroups(st.rows, mode, st.meta)); return st.cache.get(mode); };

function regroup() {
  st.mode = C.modeFor(st.zoom, st.fix);
  const G = groupsFor(st.mode);
  st.map?.setGroups(G.groups, st.mode);
  st.map?.setActive(st.sel && st.sel.mode === st.mode ? st.sel.key : null);
  header(); panel();
}

/* ---------- 왼쪽 ---------- */
function header() {
  const m = st.meta, t = String(m.generatedAt).replace('T', ' ').slice(0, 16), v = st.view;
  // 기간·건수·기간 안내는 지금 그려진 목록(view)의 것. 새 조건을 읽는 중이면 그렇다고 붙임.
  $('asof').textContent = (v ? `자료 만든 때 ${t} · 기간 ${v.from} ~ ${m.refDate} · ${v.rows.length.toLocaleString()}건` : `자료 만든 때 ${t}`)
    + (st.pending ? (v ? ' (이전 조건 — 새 조건 읽는 중…)' : ' · 자료를 읽는 중…') : '')
    + (st.loadErr ? ` · 새 조건 자료를 읽지 못했습니다: ${st.loadErr}` : '');
  const w = $('periodWarn'), msgs = [], period = v ? v.filter.period : null;
  if (period === '1m') msgs.push('최근 한 달은 신고가 다 들어오지 않았습니다(신고기한 계약 뒤 30일).');
  else if (['1w', '2w'].includes(period)) msgs.push('1~2주는 신고 지연 때문에 실제보다 훨씬 적게 나옵니다(신고기한 계약 뒤 30일). 시세 판단은 1개월 이상으로 보세요.');
  if (v && v.short) msgs.push(`기간 시작일 ${v.since}이 든 달의 자료가 아직 없어 자료 첫날 ${st.from}부터 셉니다(다음 갱신에서 그 달을 받으면 채워집니다).`);
  w.hidden = !msgs.length;
  w.textContent = msgs.join(' ');
  $('modeNow').textContent = st.fix === 'auto' ? `지금 ${C.MODES[st.mode]} (줌 ${st.zoom})` : `${C.MODES[st.mode]} 고정`;
  document.querySelectorAll('#fMode button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === st.fix)));
}

// 안내 버튼(단독다가구만 골랐을 때 구 보기 → 동 단위로, 버튼 목록은 core.mapNotice)
function onAction(act) {
  if (act === 'fix-dong') { st.fix = 'dong'; regroup(); }
  else if (act === 'zoom-dong' && st.map) { st.fix = 'auto'; st.zoom = Math.max(13, Math.min(14, st.zoom)); st.map.setZoom(st.zoom); regroup(); }
}

function panel() {
  const box = $('panel');
  if (!st.view) { // 첫 자료를 읽는 중(또는 실패)
    const p = document.createElement('p'); p.className = 'pnote';
    p.textContent = st.loadErr ? `화면용 자료를 읽지 못했습니다 — ${st.loadErr}` : '자료를 읽는 중…';
    box.replaceChildren(p); return;
  }
  // 안내의 유형·건수는 같은 view(그 목록을 만든 필터 + 그 목록 건수)에서만. 읽는 중·읽기 실패면 목록은 이전 조건이라 빠진 건수 안내 안 함.
  const G = groupsFor(st.mode), v = st.view, stale = st.pending || !!st.loadErr;
  const lead = st.pending ? C.LOADING_NOTE : st.loadErr ? `새 조건 자료를 읽지 못해 이전 조건 목록 그대로입니다 — ${st.loadErr}` : '';
  const notice = o => C.mapNotice(G, st.mode, { types: v.filter.types, total: v.rows.length, hasMap: !!st.map, pending: stale, ...o });
  let lostGu = null;
  if (st.sel) {
    const g = groupsFor(st.sel.mode).groups.find(x => x.key === st.sel.key);
    if (g) {
      const shOut = !stale && g.mode === 'gu' ? groupsFor('gu').skippedBySgg[g.key] || 0 : 0;
      // 선택 목록은 유지하되, 지도 단위가 목록과 다르면(예: 동 목록 + 구 보기) 지금 지도 쪽 빠진 건수 안내·이동 버튼도 따로
      const here = notice({ openMode: g.mode });
      const note = [lead, g.blocked ? blockedNote(g.n) : '', g.mode === 'lot' ? '번지는 지번(블록) 단위 — 같은 번지의 다른 건물이 섞일 수 있습니다.' : '',
        g.mode === 'dong' && g.rows.some(r => r.t === 'SH') ? '단독다가구는 지번이 없어 동 중심점에 놓이며 동 묶음·동 목록에만 들어갑니다.' : '',
        shOut ? `이 구의 단독다가구 ${shOut.toLocaleString()}건은 구 묶음·구 목록에 넣지 않습니다(동 단위로만) — 동 묶음·동 목록에서 보세요.` : '',
        here.note].filter(Boolean).join(' ');
      return renderGroup(box, g, { onClose: () => select(null), note, actions: here.actions, onAction });
    }
    if (!stale) { // 읽는 중이면 선택은 두고(새 자료에 있을 수 있음) 끝난 뒤 다시 봄
      if (st.sel.mode === 'gu') lostGu = st.sel.key;
      st.sel = null; // 필터 바꾸니 그 묶음이 비었음(또는 단독다가구만 골라 구 묶음이 없음)
    }
  }
  const here = notice({ lostGu: !!lostGu });
  const lostNote = lostGu && !here.shOnlyGu ? `${C.GU[lostGu] || lostGu} 구 묶음에는 지금 조건의 거래가 없습니다.` : '';
  const all = { mode: 'all', name: '동작구·관악구 (필터 적용)', rows: st.rows, stats: C.statsOf(st.rows) };
  renderGroup(box, all, {
    note: [lead, st.rows.length || stale ? '' : '조건에 맞는 거래가 없습니다.',
      here.shOnlyGu ? here.note : '', lostNote, here.shOnlyGu ? '' : here.note, '지도에서 묶음을 누르면 그 묶음 목록이 나옵니다.'].filter(Boolean).join(' '),
    actions: here.actions, onAction,
  });
}

function select(sel, { focus = false } = {}) {
  st.sel = sel;
  st.map?.setActive(sel && sel.mode === st.mode ? sel.key : null);
  panel();
  if (focus && sel && st.map) {
    const g = groupsFor(sel.mode).groups.find(x => x.key === sel.key);
    if (g) st.map.focus(g);
  }
  $('panel').scrollTop = 0;
}

/* ---------- 필터 버튼 ---------- */
function seg(el, items, cur, on) {
  el.innerHTML = items.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === cur}">${l}</button>`).join('');
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    el.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    on(b.dataset.v);
  };
}
function chips(el, items, set, on) {
  el.innerHTML = items.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${set.has(v)}">${l}</button>`).join('');
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const v = b.dataset.v;
    if (set.has(v) && set.size === 1) return; // 하나는 남김
    set.has(v) ? set.delete(v) : set.add(v);
    b.setAttribute('aria-pressed', String(set.has(v)));
    on();
  };
}
function quick() {
  const el = $('quick'), dongs = Object.keys(st.meta.dongCenters).sort();
  const items = Object.keys(C.GU).flatMap(g => [[`gu|${g}`, C.GU[g], 'q-gu'], ...dongs.filter(k => k.startsWith(g + '|')).map(k => [`dong|${k}`, k.split('|')[1], ''])]);
  el.innerHTML = items.map(([v, l, c]) => `<button type="button" class="${c}" data-v="${v}">${l}</button>`).join('');
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const [mode, ...k] = b.dataset.v.split('|');
    select({ mode, key: k.join('|') }, { focus: true });
  };
}

/* ---------- 지도 ---------- */
function mapMsg(html) { const m = $('mapMsg'); m.hidden = !html; m.innerHTML = html || ''; }
function mapFail(why) {
  st.mapState = 'failed:' + why;
  mapMsg(`<b>네이버 지도를 띄우지 못했습니다</b> — ${why}<br>`
    + `지금 주소: <code>${location.origin}</code>. NCP 콘솔 Maps 애플리케이션의 <b>Web 서비스 URL</b>에 이 주소(예: <code>http://localhost</code>, 공개 사이트는 <code>https://weilkod.github.io</code>)가 등록돼 있어야 합니다(등록은 사람이 콘솔에서).<br>`
    + (location.hostname === '127.0.0.1' ? `<a href="http://localhost:${location.port}/">→ localhost 주소로 다시 열기</a> (127.0.0.1 은 등록 안 됨)<br>` : '')
    + '지도 없이도 왼쪽 필터·<b>바로가기(구·동)</b>·목록·상세 카드는 그대로 쓸 수 있습니다.');
}
function startMap() {
  const id = window.RENTMAP_CONFIG && window.RENTMAP_CONFIG.naverClientId;
  if (window.RENTMAP_CONFIG_MISSING || !id) return mapFail('지도 설정 파일(로컬 web/config.local.js)이 없거나 naverClientId 가 비었습니다(web/config.example.js 를 복사해 채우기).');
  if (/[?&]nomap=1/.test(location.search)) return mapFail('주소에 nomap=1 (지도 끔)');
  onAuthFail(() => mapFail('네이버 지도 인증 실패(등록 안 된 주소이거나 Client ID 문제)'));
  mapMsg('지도를 불러오는 중…');
  loadNaver(id, 12000).then(() => {
    if (st.mapState.startsWith('failed')) return;
    st.map = createMap($('map'), {
      onPick: key => select({ mode: st.mode, key }),
      onZoom: z => { const before = st.mode; st.zoom = z; if (C.modeFor(z, st.fix) !== before) regroup(); else header(); },
    });
    st.zoom = st.map.zoom; st.mapState = 'ok'; mapMsg('');
    regroup();
  }).catch(e => mapFail(e && e.message || '지도 로드 실패'));
}

function legend() {
  $('legend').innerHTML = '<span><i class="lg lg-RH"></i>연립다세대</span><span><i class="lg lg-OF"></i>오피스텔</span><span><i class="lg lg-APT"></i>아파트</span>'
    + '<span><i class="lg lg-many">3</i>같은 번지 3건 이상 묶음</span><span><i class="lg lg-pair"></i>같은 번지 2건 = 거래별 라벨(평균 안 냄)</span><span>가격 = 보증금/월세(만원)</span>';
}

/* ---------- 시작 ---------- */
async function main() {
  try { st.meta = await getJson(C.metaUrl()); } catch (e) {
    $('asof').textContent = '화면용 자료가 없습니다 — 먼저 node scripts/build.mjs 를 실행하세요.';
    $('panel').innerHTML = `<p class="pnote">${String(e.message)}</p>`;
    return;
  }
  st.loader = C.createViewLoader(st.meta, async ym => C.decodeMonth(C.checkMonth(st.meta, ym, await getJson(C.monthUrl(st.meta, ym)))));
  st.data = st.loader.data; // 읽은 달(시험·확인용)
  seg($('fPeriod'), C.PERIODS.map(p => [p.k, p.label]), st.period, v => { st.period = v; refresh(); });
  chips($('fType'), C.TYPE_ORDER.map(t => [t, C.TYPES[t]]), st.types, refresh);
  chips($('fBand'), C.AREA_BANDS.map(b => [b, C.BAND_LABEL[b]]), st.bands, refresh);
  seg($('fMode'), [['auto', '자동'], ['gu', '구'], ['dong', '동'], ['lot', '번지']], st.fix, v => { st.fix = v; regroup(); });
  quick(); legend();
  await refresh();
  startMap();
}
window.__rentmap = { st, select, get groups() { return groupsFor(st.mode); } };
main();
