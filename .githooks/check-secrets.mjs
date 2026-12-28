// 커밋 전 키 검사 — .githooks/pre-commit 이 부른다.
// 값은 절대 출력하지 않는다(파일·줄·규칙·키 이름만).
//   node scripts/check-secrets.mjs --staged   스테이징된 내용(훅)
//   node scripts/check-secrets.mjs --all      git 이 추적하는 작업 폴더 파일 전부 + 추적 안 된(무시 안 된) 파일
// 도플러가 없으면(또는 KEYCHECK_NO_DOPPLER=1) 값 비교는 건너뛰고 경고만, 꼴 검사는 그대로 한다.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const hasMix = s => /[A-Z]/.test(s) && /[a-z]/.test(s) && /\d/.test(s);
// 키 꼴(값을 몰라도 모양으로 막음)
export const PATTERNS = [
  { name: 'serviceKey= 뒤 긴 값', re: /serviceKey=[A-Za-z0-9%+/=_-]{16,}/gi },
  { name: 'KakaoAK 뒤 값', re: /KakaoAK\s+[A-Za-z0-9]{10,}/g },
  { name: 'ncpKeyId= 뒤 값', re: /ncpKeyId=[A-Za-z0-9]{6,}/g },
  { name: '개인 키 블록', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: 'UUID 꼴(8-4-4-4-12 hex, 브이월드 키 모양)', re: /(?<![0-9A-Fa-f-])[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}(?![0-9A-Fa-f-])/g },
  { name: '텔레그램 봇 토큰 꼴', re: /\b\d{8,10}:[A-Za-z0-9_-]{30,}/g },
  { name: '32자 이상 hex 덩어리', re: /(?<![A-Za-z0-9])[0-9a-fA-F]{32,}(?![A-Za-z0-9])/g, ok: m => /\d/.test(m) && /[a-fA-F]/.test(m) },
  { name: '32자 이상 base64 덩어리', re: /(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{32,}={0,2}/g, ok: hasMix },
  { name: '32자 이상 base64url 덩어리', re: /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{32,}/g, ok: hasMix },
];

// 커밋하면 안 되는 경로
export function checkPath(p) {
  const f = p.replace(/\\/g, '/');
  if (/^data\//.test(f) && f !== 'data/.gitkeep') return 'data/ 는 커밋 금지(원본·캐시 데이터)';
  if (f === 'web/config.local.js') return 'web/config.local.js 는 커밋 금지(git 제외 설정)';
  if (/(^|\/)\.env(\.|$)/.test(f)) return '.env 파일 커밋 금지';
  return null;
}

// secrets: [{ name, v }] — 값은 메모리에서만 비교
export function scanText(path, text, secrets = []) {
  const out = [];
  const lines = String(text).split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const s of secrets) if (s.v && line.includes(s.v)) out.push({ path, line: i + 1, rule: `도플러 키 ${s.name} 값` });
    for (const p of PATTERNS) {
      p.re.lastIndex = 0;
      for (const m of line.matchAll(p.re)) if (!p.ok || p.ok(m[0])) { out.push({ path, line: i + 1, rule: p.name }); break; }
    }
  });
  return out;
}

// 도플러 값 → [{name, v}] (짧은 값·DOPPLER_* 는 뺌, URL 인코딩 값·JSON 안 문자열도 넣음)
export function secretList(obj, min = 10) {
  const out = [];
  const add = (name, v) => {
    v = String(v ?? '').trim();
    if (v.length < min) return;
    out.push({ name, v });
    const e = encodeURIComponent(v);
    if (e !== v) out.push({ name, v: e });
  };
  for (const [name, val] of Object.entries(obj || {})) {
    if (/^DOPPLER_/.test(name)) continue;
    add(name, val);
    let j = null;
    try { j = JSON.parse(val); } catch { /* JSON 아님 */ }
    if (j && typeof j === 'object') {
      const walk = (o, path) => {
        for (const [k, x] of Object.entries(o)) {
          if (x && typeof x === 'object') walk(x, `${path}.${k}`);
          else if (typeof x === 'string') {
            if (x.length >= 16) add(`${path}.${k}`, x);
            for (const ln of x.split(/\r?\n/)) if (ln.length >= 32 && !/^-----/.test(ln)) add(`${path}.${k}`, ln);
          }
        }
      };
      walk(j, name);
    }
  }
  return out;
}

function dopplerSecrets(warn) {
  if (process.env.KEYCHECK_NO_DOPPLER === '1') { warn('경고: KEYCHECK_NO_DOPPLER=1 — 도플러 값 비교 건너뜀(꼴 검사만)'); return []; }
  const r = spawnSync('doppler', ['secrets', 'download', '--no-file', '--format', 'json', '-p', 'api-id-pw', '-c', 'dev'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000, windowsHide: true });
  if (r.error || r.status !== 0) { warn('경고: 도플러를 쓸 수 없어 값 비교 건너뜀(꼴 검사만)'); return []; }
  try { return secretList(JSON.parse(r.stdout)); } catch { warn('경고: 도플러 응답을 읽지 못해 값 비교 건너뜀(꼴 검사만)'); return []; }
}

// git 제외 설정 파일 속 네이버 Client ID 도 커밋 내용에 나오면 안 됨
function localConfigSecrets(root = '.') {
  const p = `${root}/web/config.local.js`;
  if (!existsSync(p)) return [];
  const m = readFileSync(p, 'utf8').match(/naverClientId\s*:\s*['"]([^'"]+)['"]/);
  return m ? secretList({ 'web/config.local.js naverClientId': m[1] }, 6) : [];
}

// stderr 는 늘 파이프로 받음(부모 화면·로그로 새지 않게)
const git = (args, opts = {}) => execFileSync('git', args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024, windowsHide: true, ...opts });

export function run(mode = '--staged', { warn = m => console.error(m) } = {}) {
  const secrets = [...dopplerSecrets(warn), ...localConfigSecrets()];
  let files, read;
  if (mode === '--all') {
    files = [...new Set([
      ...git(['ls-files', '-z']).toString('utf8').split('\0'),
      ...git(['ls-files', '-z', '--others', '--exclude-standard']).toString('utf8').split('\0'),
    ])].filter(Boolean).filter(f => existsSync(f));
    read = f => readFileSync(f);
  } else {
    files = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']).toString('utf8').split('\0').filter(Boolean);
    read = f => git(['show', `:${f}`]);
  }
  const found = [];
  for (const f of files) {
    const bad = checkPath(f);
    if (bad) { found.push({ path: f, line: 0, rule: bad }); continue; }
    const buf = read(f);
    if (buf.includes(0)) continue; // 바이너리
    found.push(...scanText(f, buf.toString('utf8'), secrets));
  }
  return { files: files.length, found, compared: secrets.length > 0 };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const mode = process.argv.includes('--all') ? '--all' : '--staged';
  const { files, found, compared } = run(mode);
  if (found.length) {
    console.error(`커밋 막음: 키 값 또는 키 꼴 ${found.length}곳(값은 표시하지 않음)`);
    for (const x of found) console.error(`  ${x.path}${x.line ? ':' + x.line : ''} — ${x.rule}`);
    console.error('고친 뒤 다시 스테이징하세요. --no-verify 로 건너뛰지 마세요.');
    process.exit(1);
  }
  if (mode === '--all') console.log(`키 검사: 파일 ${files}개, 걸린 곳 0${compared ? '' : ' (도플러 값 비교 없이 꼴만)'}`);
}
