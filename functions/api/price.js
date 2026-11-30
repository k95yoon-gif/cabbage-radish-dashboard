// Cloudflare Pages Function: GET /api/price
// 공공데이터포털 API를 서버에서 호출한다. 인증키는 환경 변수 DATA_GO_KR_SERVICE_KEY 에서만 읽고,
// 응답·오류 메시지·로그 어디에도 출력하지 않는다.
const UPSTREAM = 'https://apis.data.go.kr/B552845/perRegion/price';

const DATE = /^\d{8}$/;
const CODE = /^\d{1,4}$/;
// 허용하는 쿼리만 통과시킨다 (임의 파라미터 전달 방지)
const RULES = {
  'cond[exmn_ymd::GTE]': { re: DATE, required: true },
  'cond[exmn_ymd::LTE]': { re: DATE, required: true },
  'cond[sgg_cd::EQ]': { re: CODE, required: true },
  'cond[item_cd::EQ]': { re: CODE },
  'cond[se_cd::EQ]': { re: CODE },
  'cond[vrty_cd::EQ]': { re: CODE },
  'cond[grd_cd::EQ]': { re: CODE },
};

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function onRequestGet({ request, env }) {
  // 화면에서 입력한 키(X-Service-Key 헤더)가 있으면 우선 사용, 없으면 서버 환경 변수 사용
  const headerKey = (request.headers.get('X-Service-Key') || '').trim();
  if (headerKey && !/^[A-Za-z0-9%+/=._-]{10,300}$/.test(headerKey)) return json({ error: '입력한 인증키 형식이 올바르지 않습니다.' }, 400);
  let key = headerKey || env.DATA_GO_KR_SERVICE_KEY;
  if (!key) return json({ error: '인증키가 없습니다. 화면에 인증키를 입력하거나 서버에 DATA_GO_KR_SERVICE_KEY 를 설정하세요.' }, 400);
  // 포털의 "Encoding" 키(이미 %XX 포함)를 넣어도 이중 인코딩되지 않게 정규화
  key = key.trim();
  if (/%[0-9A-Fa-f]{2}/.test(key)) { try { key = decodeURIComponent(key); } catch { /* 그대로 사용 */ } }

  const src = new URL(request.url).searchParams;
  const out = new URLSearchParams({ serviceKey: key, returnType: 'JSON' });

  const pageNo = src.get('pageNo') ?? '1', rows = src.get('numOfRows') ?? '1000';
  if (!/^\d{1,4}$/.test(pageNo) || !/^\d{1,4}$/.test(rows) || +pageNo < 1 || +rows < 1 || +rows > 1000)
    return json({ error: 'pageNo 또는 numOfRows 값이 올바르지 않습니다.' }, 400);
  out.set('pageNo', pageNo); out.set('numOfRows', rows);

  for (const [name, rule] of Object.entries(RULES)) {
    const v = src.get(name);
    if (v == null || v === '') { if (rule.required) return json({ error: `필수 조건 ${name} 이(가) 없습니다.` }, 400); continue; }
    if (!rule.re.test(v)) return json({ error: `${name} 값 형식이 올바르지 않습니다.` }, 400);
    out.set(name, v);
  }

  try {
    const r = await fetch(`${UPSTREAM}?${out}`, { signal: AbortSignal.timeout(20000), headers: { Accept: 'application/json' } });
    const text = await r.text();
    const type = text.trimStart().startsWith('{') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8';
    return new Response(text, { status: r.status, headers: { 'Content-Type': type, 'Cache-Control': 'no-store' } });
  } catch (e) {
    return json({ error: `API 서버에 연결하지 못했습니다 (${e?.name === 'TimeoutError' ? '시간 초과' : '네트워크 오류'})` }, 502);
  }
}
