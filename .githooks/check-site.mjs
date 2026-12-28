// 공개 레포(rent-map-site) 커밋 전 검사 — .githooks/pre-commit 이 부른다. 값은 절대 출력하지 않는다(파일·줄·규칙만).
//   node .githooks/check-site.mjs --staged   스테이징된 내용(훅)
//   node .githooks/check-site.mjs --all      추적 파일 + 추적 안 된(무시 안 된) 파일 전부
// ① 허용 목록 밖 파일은 막음(원본·좌표 캐시·view.json·.env·config.local.js 등이 실수로 들어오지 않게)
// ② 키 꼴(비공개 레포와 같은 PATTERNS — 국토부·카카오 hex, 브이월드 UUID 꼴 등) ③ 도플러 값과 같은 문자열(16자 이상)
// 도플러를 못 쓰면(또는 KEYCHECK_NO_DOPPLER=1) ③은 건너뛰고 경고만, ①②는 그대로.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { scanText, secretList } from './check-secrets.mjs';

export const ALLOW = [
  /^index\.html$/, /^\.nojekyll$/, /^README\.md$/, /^\.gitattributes$/, /^\.gitignore$/,
  /^\.githooks\/(pre-commit|check-site\.mjs|check-secrets\.mjs)$/,
  /^web\/(app|core|list|map|config)\.js$/, /^web\/(index\.html|style\.css)$/,
  /^scripts\/lib\/stats\.mjs$/,
  /^data\/web\/meta\.json$/, /^data\/web\/m_\d{6}\.json$/,
];
export function checkSitePath(p) {
  const f = p.replace(/\\/g, '/');
  if (/(^|\/)\.env(\.|$)/.test(f)) return '.env 파일 커밋 금지';
  if (/config\.local\.js$/.test(f)) return 'config.local.js 는 커밋 금지(공개 사이트 설정은 web/config.js)';
  return ALLOW.some(re => re.test(f)) ? null : '공개 사이트 허용 목록 밖 파일(화면 파일만 올림)';
}

function dopplerBin() {
  const la = process.env.LOCALAPPDATA;
  const p = la && `${la}\\Microsoft\\WinGet\\Packages\\Doppler.doppler_Microsoft.Winget.Source_8wekyb3d8bbwe\\doppler.exe`;
  return p && existsSync(p) ? p : 'doppler';
}
function dopplerSecrets(warn) {
  if (process.env.KEYCHECK_NO_DOPPLER === '1') { warn('경고: KEYCHECK_NO_DOPPLER=1 — 도플러 값 비교 건너뜀(꼴 검사만)'); return []; }
  const r = spawnSync(dopplerBin(), ['secrets', 'download', '--no-file', '--format', 'json', '-p', 'api-id-pw', '-c', 'dev'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000, windowsHide: true });
  if (r.error || r.status !== 0) { warn('경고: 도플러를 쓸 수 없어 값 비교 건너뜀(꼴 검사만)'); return []; }
  try { return secretList(JSON.parse(r.stdout), 16); } catch { warn('경고: 도플러 응답을 읽지 못해 값 비교 건너뜀(꼴 검사만)'); return []; }
}

const git = args => execFileSync('git', args, { maxBuffer: 256 * 1024 * 1024, windowsHide: true });

export function run(mode = '--staged', { warn = m => console.error(m), secrets } = {}) {
  secrets ??= dopplerSecrets(warn);
  let files, read;
  if (mode === '--all') {
    files = [...new Set([...git(['ls-files', '-z']).toString('utf8').split('\0'), ...git(['ls-files', '-z', '--others', '--exclude-standard']).toString('utf8').split('\0')])]
      .filter(Boolean).filter(f => existsSync(f));
    read = f => readFileSync(f);
  } else {
    files = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']).toString('utf8').split('\0').filter(Boolean);
    read = f => git(['show', `:${f}`]);
  }
  const found = [];
  for (const f of files) {
    const bad = checkSitePath(f);
    if (bad) { found.push({ path: f, line: 0, rule: bad }); continue; }
    const buf = read(f);
    if (buf.includes(0)) { found.push({ path: f, line: 0, rule: '바이너리 파일(공개 사이트에 둘 일 없음)' }); continue; }
    found.push(...scanText(f, buf.toString('utf8'), secrets));
  }
  return { files: files.length, found, compared: secrets.length > 0 };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const mode = process.argv.includes('--all') ? '--all' : '--staged';
  const { files, found, compared } = run(mode);
  if (found.length) {
    console.error(`커밋 막음: 키 값·키 꼴·허용 밖 파일 ${found.length}곳(값은 표시하지 않음)`);
    for (const x of found) console.error(`  ${x.path}${x.line ? ':' + x.line : ''} — ${x.rule}`);
    console.error('고친 뒤 다시 스테이징하세요. --no-verify 로 건너뛰지 마세요.');
    process.exit(1);
  }
  if (mode === '--all') console.log(`키 검사: 파일 ${files}개, 걸린 곳 0${compared ? '' : ' (도플러 값 비교 없이 꼴만)'}`);
}
