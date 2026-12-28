// 평균·중앙값·묶음 요약(화면에서도 쓸 수 있게 순수 함수만)
export const MIN_GROUP = 3; // 이보다 적으면 묶음 표시를 막고 개별 목록만

// 구 묶음 참여 규칙(C-355): 단독다가구(SH)는 지번이 비공개라 동 묶음·동 목록에만 넣고 구 묶음·구 목록에는 안 넣음.
// build(view.json groups.gu·kGu)와 화면(buildGroups 구 보기)이 이 함수 하나를 같이 씀.
export const GU_EXCLUDED = Object.freeze(['SH']);
export const guKeyOf = (type, sgg) => (GU_EXCLUDED.includes(type) ? null : sgg ?? null);

export const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
export function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
const r1 = x => x == null ? null : Math.round(x * 10) / 10;

// 묶음 요약: 건수가 MIN_GROUP 미만이면 blocked=true, 평균·중앙값 없음
export function summarize(recs, min = MIN_GROUP) {
  const n = recs.length;
  if (n < min) return { n, blocked: true };
  const dep = recs.map(r => r.deposit).filter(x => x != null);
  const wol = recs.filter(r => r.rent > 0);
  const jeon = recs.filter(r => r.rent === 0).map(r => r.deposit).filter(x => x != null);
  return {
    n, blocked: false,
    jeonse: { n: jeon.length, meanDeposit: r1(mean(jeon)), medianDeposit: r1(median(jeon)) },
    wolse: {
      n: wol.length,
      meanDeposit: r1(mean(wol.map(r => r.deposit).filter(x => x != null))), medianDeposit: r1(median(wol.map(r => r.deposit).filter(x => x != null))),
      meanRent: r1(mean(wol.map(r => r.rent))), medianRent: r1(median(wol.map(r => r.rent))),
    },
    all: { meanDeposit: r1(mean(dep)), medianDeposit: r1(median(dep)) },
  };
}

export function groupBy(recs, keyFn) {
  const m = new Map();
  for (const r of recs) { const k = keyFn(r); if (k == null) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return m;
}
