// 공개 레포(rent-map-site) 커밋 전 검사 — .githooks/pre-commit 이 부른다. 값은 절대 출력하지 않는다(파일·줄·규칙만).
//   node .githooks/check-site.mjs --staged   스테이징된 내용(훅)
//   node .githooks/check-site.mjs --all      추적 파일 + 추적 안 된(무시 안 된) 파일 전부
// ① 허용 목록 밖 파일은 막음(원본·좌표 캐시·view.json·.env·config.local.js 등이 실수로 들어오지 않게)
// ② 키 꼴(비공개 레포와 같은 PATTERNS — 국토부·카카오 hex, 브이월드 UUID 꼴 등) ③ 도플러 값과 같은 문자열(16자 이상)
// 도플러를 못 쓰면(또는 KEYCHECK_NO_DOPPLER=1) ③은 건너뛰고 경고만, ①②는 그대로.
// 코드 레포의 자동 올리기는 커밋 전에 이 run() 을 직접 불러 도플러 값까지 대조하고, 못 하면 커밋·push 를 안 함(lib/site.mjs).
// 출력 줄은 모두 '[site-hook] ' 로 시작(올리기 쪽이 이 줄만 게시 로그로 옮김). 값은 안 쓰고 파일·줄·규칙·키 개수만.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { scanText, secretList } from './check-secrets.mjs';

export const P = '[site-hook] ';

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
// 도플러 값 목록. 못 받으면 [] + 경고(값 비교 못 함)
function dopplerSecrets(warn, env) {
  if (env.KEYCHECK_NO_DOPPLER === '1') { warn('경고: KEYCHECK_NO_DOPPLER=1 — 도플러 값 비교 건너뜀(꼴 검사만)'); return []; }
  const r = spawnSync(dopplerBin(), ['secrets', 'download', '--no-file', '--format', 'json', '-p', 'api-id-pw', '-c', 'dev'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000, windowsHide: true });
  if (r.error || r.status !== 0) { warn('경고: 도플러를 쓸 수 없어 값 비교 건너뜀(꼴 검사만)'); return []; }
  try { return secretList(JSON.parse(r.stdout), 16); } catch { warn('경고: 도플러 응답을 읽지 못해 값 비교 건너뜀(꼴 검사만)'); return []; }
}

// gitEnv = 이 검사가 부르는 git 의 환경(올리기 쪽은 키·토큰 뺀 환경을 넘김)
export function run(mode = '--staged', { warn = m => console.error(P + m), secrets, cwd = process.cwd(), env = process.env, gitEnv = env } = {}) {
  secrets ??= dopplerSecrets(warn, env);
  const git = args => execFileSync('git', args, { cwd, env: gitEnv, maxBuffer: 256 * 1024 * 1024, windowsHide: true });
  let files, read;
  if (mode === '--all') {
    files = [...new Set([...git(['ls-files', '-z']).toString('utf8').split('\0'), ...git(['ls-files', '-z', '--others', '--exclude-standard']).toString('utf8').split('\0')])]
      .filter(Boolean).filter(f => existsSync(join(cwd, f)));
    read = f => readFileSync(join(cwd, f));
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
  return { files: files.length, found, compared: secrets.length > 0, keys: new Set(secrets.map(x => x.name.split('.')[0])).size };
}

// 끝 코드: 0 = 통과, 1 = 막음. err/out = 줄 출력(시험에서 바꿔 끼움), secrets = 시험에서 넣는 값 목록
export function main(argv = process.argv, { env = process.env, cwd = process.cwd(), err = m => console.error(m), out = m => console.log(m), secrets } = {}) {
  const mode = argv.includes('--all') ? '--all' : '--staged';
  const { files, found, compared, keys } = run(mode, { warn: m => err(P + m), secrets, cwd, env });
  let code = 0;
  if (found.length) {
    err(`${P}커밋 막음: 키 값·키 꼴·허용 밖 파일 ${found.length}곳(값은 표시하지 않음)`);
    for (const x of found) err(`${P}  ${x.path}${x.line ? ':' + x.line : ''} — ${x.rule}`);
    err(`${P}고친 뒤 다시 스테이징하세요. --no-verify 로 건너뛰지 마세요.`);
    code = 1;
  }
  if (compared) err(`${P}도플러 값 대조함(키 ${keys}개)`);
  if (mode === '--all' && !code) out(`${P}키 검사: 파일 ${files}개, 걸린 곳 0${compared ? '' : ' (도플러 값 비교 없이 꼴만)'}`);
  return code;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exit(main());
