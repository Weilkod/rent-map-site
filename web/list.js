// 왼쪽 목록: 묶음 요약(평균·건수·중앙값) + 거래 목록 + 상세 카드(줄을 누르면 펼침)
import { summaryLines, sortRows, priceLabel, detailFields, fmtArea, TYPES, MODES, MIN_GROUP } from './core.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PAGE = 200;

export function cardHtml(r) {
  return `<dl class="card">${detailFields(r).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
}

function rowHtml(r) {
  const tags = [r.ct === '갱신' ? '<em class="tg tg-re">갱신</em>' : r.ct === '신규' ? '<em class="tg">신규</em>' : '',
    r.rr ? '<em class="tg tg-rr">갱신요구권</em>' : '', r.geo === 'dong' ? '<em class="tg tg-dong">동 위치</em>' : ''].join('');
  const where = r.bldg || (r.jibun ? `${r.dong} ${r.jibun}` : r.dong);
  return `<li class="tx" data-id="${esc(r.id)}"><button type="button" class="tx-btn" aria-expanded="false">`
    + `<span class="tx-p">${esc(priceLabel(r))}</span>`
    + `<span class="tx-m">${esc(TYPES[r.t])} · ${fmtArea(r.area)}㎡${r.floor != null ? ` · ${r.floor < 0 ? 'B' + -r.floor : r.floor}층` : ''} · ${esc(r.date.slice(5))}</span>`
    + `<span class="tx-w">${esc(where)}</span>${tags ? `<span class="tx-t">${tags}</span>` : ''}</button></li>`;
}

// g: 묶음(core.buildGroups 결과 하나) 또는 { name, rows, stats, mode:'all' }
// actions: [{ act, label }] 안내 아래 버튼(누르면 onAction(act))
export function renderGroup(box, g, { onClose, note, actions = [], onAction } = {}) {
  const rows = sortRows(g.rows);
  const unit = g.mode === 'all' ? '현재 범위' : g.mode === 'lot' && g.n < MIN_GROUP ? '번지 · 개별 거래' : `${MODES[g.mode]} 묶음`;
  const lines = summaryLines(g.stats);
  box.innerHTML = `<div class="ph"><div><span class="ph-u">${esc(unit)}</span><h2>${esc(g.name)}</h2></div>`
    + (onClose ? '<button type="button" class="x" data-act="close" aria-label="묶음 닫기">×</button>' : '') + '</div>'
    + `<div class="stats${g.stats.blocked ? ' is-blocked' : ''}">${lines.map(l => `<p>${esc(l)}</p>`).join('')}</div>`
    + (note ? `<p class="pnote">${esc(note)}</p>` : '')
    + (actions.length ? `<p class="pact">${actions.map(a => `<button type="button" class="act" data-act="${esc(a.act)}">${esc(a.label)}</button>`).join('')}</p>` : '')
    + '<p class="lhint">줄을 누르면 상세 카드가 열립니다. 가격 = 보증금/월세(만원), 전세는 월세 0.</p>'
    + '<ol class="txs"></ol><button type="button" class="more" data-act="more" hidden></button>';
  const ol = box.querySelector('.txs'), more = box.querySelector('.more');
  let shown = 0;
  const page = () => {
    ol.insertAdjacentHTML('beforeend', rows.slice(shown, shown + PAGE).map(rowHtml).join(''));
    shown = Math.min(rows.length, shown + PAGE);
    more.hidden = shown >= rows.length;
    more.textContent = `더 보기 (${shown.toLocaleString()} / ${rows.length.toLocaleString()})`;
  };
  page();
  const byId = new Map(rows.map(r => [r.id, r]));
  box.onclick = e => {
    const a = e.target.closest('[data-act]');
    if (a?.dataset.act === 'close') return onClose?.();
    if (a?.dataset.act === 'more') return page();
    if (a && onAction) return onAction(a.dataset.act);
    const b = e.target.closest('.tx-btn');
    if (!b) return;
    const li = b.parentElement, open = li.querySelector('.card');
    if (open) { open.remove(); b.setAttribute('aria-expanded', 'false'); li.classList.remove('is-open'); return; }
    li.insertAdjacentHTML('beforeend', cardHtml(byId.get(li.dataset.id)));
    b.setAttribute('aria-expanded', 'true'); li.classList.add('is-open');
  };
  // 1건 묶음은 바로 상세 카드
  if (rows.length === 1) ol.querySelector('.tx-btn')?.click();
}

export const blockedNote = n => `표본 ${n}건 — ${MIN_GROUP}건 미만이라 묶음 평균·중앙값을 막고 개별 거래만 보여 줍니다.`;
