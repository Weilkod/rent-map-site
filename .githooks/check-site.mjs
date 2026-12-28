// 공개 레포(rent-map-site) 커밋 전 검사 — .githooks/pre-commit 이 부른다. 값은 절대 출력하지 않는다(파일·줄·규칙·건수만).
//   node .githooks/check-site.mjs --staged   스테이징된 내용(훅)
//   node .githooks/check-site.mjs --all      추적 파일 + 추적 안 된(무시 안 된) 파일 전부
// ① 허용 목록 밖 파일은 막음(원본·좌표 캐시·view.json·.env·config.local.js 등이 실수로 들어오지 않게)
// ② 키 꼴(비공개 레포와 같은 PATTERNS — 국토부·카카오 hex, 브이월드 UUID 꼴 등) ③ 도플러 값과 같은 문자열(16자 이상)
// ③은 꼭 함: 도플러 필수 키 4종(REQUIRED_KEYS) 값을 하나라도 못 받으면(KEYCHECK_NO_DOPPLER=1 포함) 커밋을 막음.
//   예외는 하나 — 코드 레포 자동 올리기가 같은 검사기로 미리 대조한 트리와 지금 스테이징 트리가 똑같을 때
//   (KEYCHECK_PRECHECKED_TREE = 그 트리 해시). 다르면 막음.
// 코드 레포의 자동 올리기는 이 파일을 공개 사본이 아니라 비공개 코드 레포 쪽(site/.githooks)에서 불러 씀(lib/site.mjs).
// 출력 줄은 모두 '[site-hook] ' 로 시작. 값·git 오류 원문은 안 쓰고 파일·줄·규칙·건수만. git 의 stderr 는 늘 파이프로 받음.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { scanText, secretList } from './check-secrets.mjs';

export const P = '[site-hook] ';
// 도플러 api-id-pw/dev 에서 꼭 받아야 하는 키 이름(값 아님). 하나라도 없으면 값 대조를 못 한 것으로 봄.
export const REQUIRED_KEYS = ['DATA_GO_KR_SERVICE_KEY_DECODING', 'DATA_GO_KR_SERVICE_KEY_ENCODING', 'KAKAO_REST_API_KEY', 'VWORLD_API_KEY'];
export const missingKeys = list => REQUIRED_KEYS.filter(n => !(Array.isArray(list) && list.some(x => x && x.name === n && typeof x.v === 'string' && x.v.length >= 16)));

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

function dopplerBin(env) {
  const la = env.LOCALAPPDATA;
  const p = la && `${la}\\Microsoft\\WinGet\\Packages\\Doppler.doppler_Microsoft.Winget.Source_8wekyb3d8bbwe\\doppler.exe`;
  return p && existsSync(p) ? p : 'doppler';
}
// 도플러 값 목록. 못 받으면 [] + 경고(그러면 아래에서 값 대조 못 함 → 커밋 막음)
function dopplerSecrets(warn, env) {
  if (env.KEYCHECK_NO_DOPPLER === '1') { warn('KEYCHECK_NO_DOPPLER=1 — 도플러를 부르지 않음'); return []; }
  const r = spawnSync(dopplerBin(env), ['secrets', 'download', '--no-file', '--format', 'json', '-p', 'api-id-pw', '-c', 'dev'],
    { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000, windowsHide: true });
  if (r.error || r.status !== 0) { warn(`도플러를 쓸 수 없음(종료 코드 ${typeof r.status === 'number' ? r.status : '없음'})`); return []; }
  try { return secretList(JSON.parse(r.stdout), 16); } catch { warn('도플러 응답을 읽지 못함'); return []; }
}

// mode: '--staged'(스테이징) · '--all'(작업 폴더) · tree(트리 해시, 그 트리의 파일 전부 — 자동 올리기의 커밋 전 검사)
// gitEnv = 이 검사가 부르는 git 의 환경(올리기 쪽은 허용 목록 환경을 넘김)
export function run(mode = '--staged', { warn = m => console.error(P + m), secrets, cwd = process.cwd(), env = process.env, gitEnv = env, tree } = {}) {
  secrets ??= dopplerSecrets(warn, env);
  const git = args => execFileSync('git', args, { cwd, env: gitEnv, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024, windowsHide: true });
  let files, read;
  if (tree) {
    if (!/^[0-9a-f]{40,64}$/.test(tree)) throw new Error('트리 해시 꼴이 아님');
    files = git(['ls-tree', '-r', '-z', '--name-only', '--full-tree', tree]).toString('utf8').split('\0').filter(Boolean);
    read = f => git(['cat-file', 'blob', `${tree}:${f}`]);
  } else if (mode === '--all') {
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
  const missing = missingKeys(secrets);
  return { files: files.length, found, compared: missing.length === 0, missing: missing.length, keys: new Set(secrets.map(x => x.name.split('.')[0])).size };
}

// 지금 스테이징 트리 = 자동 올리기가 미리 대조한 트리인지(KEYCHECK_PRECHECKED_TREE)
function prechecked(env, cwd, gitEnv) {
  const want = env.KEYCHECK_PRECHECKED_TREE;
  if (!want || !/^[0-9a-f]{40,64}$/.test(want)) return false;
  const t = execFileSync('git', ['write-tree'], { cwd, env: gitEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).toString('utf8').trim();
  return t === want;
}

// 끝 코드: 0 = 통과, 1 = 막음. err/out = 줄 출력(시험에서 바꿔 끼움), secrets = 시험에서 넣는 값 목록
//   검사 중 오류(git 실패·파일 읽기 실패 등)는 정해진 문장만 쓰고 막음(오류 원문은 안 씀).
export function main(argv = process.argv, { env = process.env, cwd = process.cwd(), err = m => console.error(m), out = m => console.log(m), secrets } = {}) {
  const mode = argv.includes('--all') ? '--all' : '--staged';
  let res, pre = false;
  try {
    res = run(mode, { warn: m => err(P + m), secrets, cwd, env });
    if (!res.compared && mode === '--staged') pre = prechecked(env, cwd, env);
  } catch {
    err(`${P}검사 오류(${mode === '--all' ? '작업 폴더' : '스테이징'} 검사) — 커밋 막음`);
    return 1;
  }
  const { files, found, compared, missing, keys } = res;
  let code = 0;
  if (found.length) {
    err(`${P}커밋 막음: 키 값·키 꼴·허용 밖 파일 ${found.length}곳(값은 표시하지 않음)`);
    for (const x of found) err(`${P}  ${x.path}${x.line ? ':' + x.line : ''} — ${x.rule}`);
    err(`${P}고친 뒤 다시 스테이징하세요. --no-verify 로 건너뛰지 마세요.`);
    code = 1;
  }
  if (compared) err(`${P}도플러 값 대조함(키 ${keys}개)`);
  else if (pre) err(`${P}도플러 값 대조는 자동 올리기의 커밋 전 검사에서 함(같은 트리)`);
  else {
    err(`${P}커밋 막음: 도플러 필수 키 ${missing}개 값을 못 받아 값 대조를 못 함 — 도플러 로그인·연결을 확인하세요`);
    code = 1;
  }
  if (mode === '--all' && !code) out(`${P}키 검사: 파일 ${files}개, 걸린 곳 0`);
  return code;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exit(main());
