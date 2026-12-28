// 네이버 지도: 로더(한 번만, 인증 실패 구독) + 묶음 핀 그리기 + 이름표 겹침 피하기.
// 아파트 레포(window.NVL·NVMAP.layout) 방식을 참고해 새로 씀.
import { groupPrice, priceLabel, isLotSolo, sortRows } from './core.js';

/* ---------- 로더 ---------- */
let loading = null, authFailed = false;
const failSubs = [];
const prevFail = window.navermap_authFailure;
window.navermap_authFailure = function () {
  authFailed = true;
  if (typeof prevFail === 'function') try { prevFail(); } catch { /* 무시 */ }
  failSubs.splice(0).forEach(f => { try { f(); } catch { /* 무시 */ } });
};
export const onAuthFail = f => { if (authFailed) setTimeout(f, 0); else failSubs.push(f); };
const ready = () => !!(window.naver && window.naver.maps && window.naver.maps.Map);

export function loadNaver(clientId, ms = 10000) {
  if (!loading) loading = new Promise((res, rej) => {
    if (ready()) return res();
    const s = document.createElement('script');
    s.src = 'https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=' + encodeURIComponent(clientId);
    s.async = true;
    s.onload = () => (ready() ? res() : rej(new Error('지도 스크립트 형식 이상')));
    s.onerror = () => rej(new Error('지도 스크립트를 받지 못함(인터넷 연결 확인)'));
    document.head.appendChild(s);
  });
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(`응답 시간 초과 ${Math.round(ms / 1000)}초`)), ms);
    loading.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); });
  });
}

/* ---------- 지도 ---------- */
// 글자 폭 어림(한글 1, 그 밖 0.62 × 글자 크기)
const tw = (t, fs) => [...String(t)].reduce((a, c) => a + (/[\u3131-\uD7A3]/.test(c) ? 1 : 0.62), 0) * fs;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAX_LOT_PINS = 900; // 번지 보기에서 한 번에 그리는 핀 상한(많으면 건수 많은 번지 먼저)

export function createMap(el, { onPick, onZoom }) {
  const N = window.naver.maps;
  const map = new N.Map(el, {
    center: new N.LatLng(37.4925, 126.948), zoom: 13, minZoom: 10, maxZoom: 19,
    scaleControl: true, mapDataControl: false, mapTypeControl: false, logoControlOptions: { position: N.Position.BOTTOM_LEFT },
    zoomControl: true, zoomControlOptions: { style: N.ZoomControlStyle.SMALL, position: N.Position.TOP_RIGHT },
  });
  const st = { groups: [], mode: 'dong', active: null, pins: new Map() };

  function pinEl(g) {
    const d = document.createElement('div');
    d.tabIndex = 0; d.setAttribute('role', 'button');
    // 번지 1~2건(3건 미만)은 거래별 가격 라벨(2건이면 같은 점에 라벨 두 개를 위아래로 붙임 — C-350), 3건 이상만 건수 핀
    const solo = isLotSolo(g), price = groupPrice(g), tcls = g.types.length === 1 ? ' t-' + g.types[0] : '';
    const cls = g.mode !== 'lot' ? 'pin pin-area' : solo ? `pin pin-one${g.n > 1 ? ' pin-pair' : ''}${tcls}` : `pin pin-many${g.blocked ? ' is-blocked' : ''}${tcls}`;
    d.className = cls;
    const solos = solo ? sortRows(g.rows) : [];
    if (g.mode !== 'lot') {
      d.innerHTML = `<b class="an">${esc(g.mode === 'gu' ? g.name : g.rows[0].dong)}</b><span class="ac">${g.n.toLocaleString()}건</span>${price ? `<span class="ap">${esc(price)}</span>` : '<span class="ap">3건 미만</span>'}`;
    } else if (solo && g.n === 1) {
      d.innerHTML = `<i class="dot"></i><span class="lab">${esc(priceLabel(g.rows[0]))}</span>`;
    } else if (solo) {
      d.innerHTML = `<i class="dot"></i><span class="labs">${solos.map(r => `<span class="lab t-${esc(r.t)}"><i class="ld"></i>${esc(priceLabel(r))}</span>`).join('')}</span>`;
    } else {
      d.innerHTML = `<i class="cnt">${g.n}</i><span class="lab">${esc(price)}</span>`;
    }
    const what = g.mode === 'lot' ? (solo ? `${g.name} ${g.n > 1 ? `${g.n}건(개별) ` : ''}${solos.map(priceLabel).join(', ')}` : `${g.name} ${g.n}건`) : `${g.name} ${g.n}건`;
    d.title = what; d.setAttribute('aria-label', what + ' 목록 보기');
    d.dataset.key = g.key; d.dataset.mode = g.mode;
    d.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(g.key); } });
    return d;
  }

  function inView(groups) {
    if (st.mode !== 'lot') return groups;
    const b = map.getBounds(), sw = b.getSW(), ne = b.getNE(), dy = (ne.lat() - sw.lat()) * 0.15, dx = (ne.lng() - sw.lng()) * 0.15;
    const a = groups.filter(g => g.lat >= sw.lat() - dy && g.lat <= ne.lat() + dy && g.lng >= sw.lng() - dx && g.lng <= ne.lng() + dx);
    return a.length > MAX_LOT_PINS ? a.slice(0, MAX_LOT_PINS) : a; // groups 는 건수 많은 순
  }

  function render() {
    const want = inView(st.groups), keep = new Map(want.map(g => [st.mode + ':' + g.key, g]));
    for (const [k, P] of st.pins) if (keep.get(k) !== P.g) { P.mk.setMap(null); st.pins.delete(k); }
    want.forEach((g, i) => {
      const k = st.mode + ':' + g.key;
      if (st.pins.has(k)) return;
      const el = pinEl(g);
      const mk = new N.Marker({ map, position: new N.LatLng(g.lat, g.lng), icon: { content: el, anchor: g.mode === 'lot' ? new N.Point(9, 9) : new N.Point(0, 0) }, zIndex: 100 + Math.min(g.n, 99) });
      N.Event.addListener(mk, 'click', () => onPick(g.key));
      el.addEventListener('mouseenter', () => mk.setZIndex(1000));
      el.addEventListener('mouseleave', () => mk.setZIndex(g.key === st.active ? 900 : 100 + Math.min(g.n, 99)));
      st.pins.set(k, { g, mk, el, ord: i });
    });
    paintActive();
    layout();
  }

  function paintActive() {
    for (const P of st.pins.values()) {
      const on = P.g.key === st.active;
      P.el.classList.toggle('is-active', on);
      P.mk.setZIndex(on ? 900 : 100 + Math.min(P.g.n, 99));
    }
  }

  // 이름표 겹침: 선택 > 건수 많은 순으로 오른쪽·왼쪽·위·아래 중 빈 자리, 없으면 점(건수)만. 동·구 핀은 늘 다 보임.
  const BX = (x, y, w, h, s) => s === 'r' ? [x + 11, y - h / 2, w, h] : s === 'l' ? [x - 11 - w, y - h / 2, w, h] : s === 't' ? [x - w / 2, y - 11 - h, w, h] : [x - w / 2, y + 11, w, h];
  const OV = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
  // 동·구 핀: 건수 많은 순으로 자리를 잡고, 겹치면 가격 줄 → 건수 줄 순서로 줄임(마우스를 올리면 다 보임)
  function layoutArea(pr) {
    const boxes = [];
    const L = [...st.pins.values()].map(P => ({ P, o: pr.fromCoordToOffset(P.mk.getPosition()) }))
      .sort((a, b) => (b.P.g.key === st.active) - (a.P.g.key === st.active) || b.P.g.n - a.P.g.n);
    for (const { P, o } of L) {
      const t = c => P.el.querySelector(c)?.textContent || '';
      const w = Math.max(tw(t('.an'), 13), tw(t('.ac'), 11), tw(t('.ap'), 11)) + 20;
      let got = null;
      for (const [m, h] of [['y', 54], ['s', 38], ['n', 24]]) {
        const r = [o.x - w / 2, o.y - h / 2, w, h];
        if (!boxes.some(b => OV(r, b))) { got = { m, r }; break; }
      }
      if (!got) got = { m: 'n', r: null };
      if (got.r) boxes.push(got.r);
      P.el.dataset.lab = got.m;
    }
  }
  function layout() {
    const pr = map.getProjection();
    if (!pr) return;
    if (st.mode !== 'lot') return layoutArea(pr);
    const H = 20, GAP = 1, boxes = [];
    const L = [...st.pins.values()].map(P => { const o = pr.fromCoordToOffset(P.mk.getPosition()); boxes.push([o.x - 9, o.y - 9, 18, 18]); return { P, x: o.x, y: o.y }; });
    L.sort((a, b) => (b.P.g.key === st.active) - (a.P.g.key === st.active) || b.P.g.n - a.P.g.n || a.P.ord - b.P.ord);
    for (const { P, x, y } of L) {
      // 라벨이 여럿(같은 번지 2건)이면 위아래로 붙인 한 덩어리로 자리를 잡음: 폭 = 가장 긴 라벨, 높이 = 라벨 수만큼
      const labs = [...P.el.querySelectorAll('.lab')], nl = Math.max(1, labs.length);
      const w = Math.max(0, ...labs.map(l => tw(l.textContent || '', 12) + (l.querySelector('.ld') ? 8 : 0))) + 12, h = nl * H + (nl - 1) * GAP;
      let got = null;
      for (const s of ['r', 'l', 't', 'b']) { const r = BX(x, y, w, h, s); if (!boxes.some(b => OV(r, b))) { got = { s, r }; break; } }
      if (!got && P.g.key === st.active) got = { s: 'r', r: BX(x, y, w, h, 'r') };
      if (got) boxes.push(got.r);
      P.el.dataset.lab = got ? 'y' : 'n';
      P.el.dataset.side = got ? got.s : 'r';
    }
  }

  let idleT = 0;
  N.Event.addListener(map, 'zoom_changed', () => onZoom(map.getZoom()));
  N.Event.addListener(map, 'idle', () => { clearTimeout(idleT); idleT = setTimeout(() => { if (st.mode === 'lot') render(); else layout(); }, 60); });

  return {
    map,
    get zoom() { return map.getZoom(); },
    setGroups(groups, mode) { st.groups = groups; if (mode !== st.mode) { for (const P of st.pins.values()) P.mk.setMap(null); st.pins.clear(); } st.mode = mode; render(); },
    setActive(key) { st.active = key; paintActive(); layout(); },
    focus(g, zoom) {
      const p = new N.LatLng(g.lat, g.lng);
      if (zoom && map.getZoom() < zoom) map.morph(p, zoom); else map.panTo(p);
    },
    setZoom(z) { map.setZoom(z, true); },
    pinCount: () => st.pins.size,
  };
}
