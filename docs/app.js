// 배추·무 가격 대시보드 (로컬 개발 버전)
const ITEMS = { 배추: '211', 무: '231' };
const KINDS = ['01', '02']; // 01 소매, 02 중도매
const KIND_NAME = { '01': '소매', '02': '중도매' };
const MAX_DAYS = 92;       // 앱 자체 제한 (API 제한 아님)
const MAX_PAGES = 10;      // 호출 1건당 최대 페이지 (1000건 × 10)
const PAGE_ROWS = 20;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = n => Math.round(n).toLocaleString('ko-KR');

// GitHub Pages(github.io) 또는 ?direct 로 열면 직접 호출 모드
const DIRECT = location.hostname.endsWith('github.io') || new URLSearchParams(location.search).has('direct');
const UPSTREAM = 'https://apis.data.go.kr/B552845/perRegion/price';
const state = { rows: [], item: 'all', vrty: 'all', grd: 'all', shown: PAGE_ROWS, query: null };

/* ---------- 날짜 ---------- */
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const toApi = s => s.replaceAll('-', '');
const fromApi = s => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return ymd(new Date(y, m - 1, d + n)); };
const dayDiff = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);

/* ---------- 화면 상태 ---------- */
function show(view) {
  for (const v of ['idle', 'loading', 'empty', 'error', 'ok']) $('v-' + v).hidden = v !== view;
  $('go').disabled = view === 'loading';
  $('go').innerHTML = view === 'loading' ? '<span class="spin"></span>조회 중' : '조회';
  $('dl').disabled = view !== 'ok';
}
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 5000); }

/* ---------- API ---------- */
class ApiError extends Error {}

function parseResponse(text) {
  let j;
  try { j = JSON.parse(text); } catch {
    const snip = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    throw new ApiError(`API가 JSON이 아닌 응답을 반환했습니다: ${snip || '(빈 응답)'}`);
  }
  if (j.error) throw new ApiError(j.error);
  const gw = j.OpenAPI_ServiceResponse?.cmmMsgHeader; // 인증키 오류 등 게이트웨이 오류
  if (gw) throw new ApiError(`${gw.returnAuthMsg || gw.errMsg || 'API 게이트웨이 오류'}${gw.errMsg ? ` (${gw.errMsg})` : ''}`);
  if (!j.response && !j.body) throw new ApiError('예상하지 못한 API 응답 형식입니다.');
  const root = j.response ?? j;
  const h = root.header ?? {}, b = root.body ?? {};
  if (h.resultCode !== undefined && !['00', '0', '000'].includes(String(h.resultCode)))
    throw new ApiError(`${h.resultMsg || 'API 오류'} (resultCode ${h.resultCode})`);
  let items = b.items;
  if (items && !Array.isArray(items)) items = items.item ?? items;
  if (!items || items === '') items = [];
  if (!Array.isArray(items)) items = [items];
  return { items: items.map(x => x.item ?? x), total: Number(b.totalCount) || 0 };
}

async function fetchPage(q, itemCd, seCd, pageNo) {
  const params = new URLSearchParams({
    pageNo, numOfRows: 1000,
    'cond[exmn_ymd::GTE]': toApi(q.start), 'cond[exmn_ymd::LTE]': toApi(q.end),
    'cond[sgg_cd::EQ]': q.sgg, 'cond[item_cd::EQ]': itemCd, 'cond[se_cd::EQ]': seCd,
  });
  let r;
  const key = $('key').value.trim();
  try {
    if (DIRECT) { // GitHub Pages: 서버가 없으므로 브라우저가 포털을 직접 호출 (키는 방문자가 입력)
      let k = key;
      if (/%[0-9A-Fa-f]{2}/.test(k)) { try { k = decodeURIComponent(k); } catch { /* 그대로 사용 */ } }
      params.set('serviceKey', k); params.set('returnType', 'JSON');
      r = await fetch(`${UPSTREAM}?${params}`);
    } else {
      r = await fetch('/api/price?' + params, { headers: key ? { 'X-Service-Key': key } : {} });
    }
  } catch { throw new ApiError(DIRECT ? '공공데이터포털에 연결하지 못했습니다. 네트워크 상태를 확인해 주세요.' : '서버에 연결하지 못했습니다. 네트워크와 로컬 서버(wrangler) 실행 상태를 확인하세요.'); }
  return parseResponse(await r.text());
}

async function fetchAll(q, itemCd, seCd) {
  const all = [];
  for (let p = 1; p <= MAX_PAGES; p++) {
    const { items, total } = await fetchPage(q, itemCd, seCd, p);
    all.push(...items);
    if (!items.length || all.length >= total) break;
  }
  return all;
}

const num = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : null; };

function normalize(it, itemName, seCd) {
  const date = String(it.exmn_ymd || '');
  if (!/^\d{8}$/.test(date)) return null;
  const avg = num(it.exmn_dd_avg_prc);
  if (avg === null) return null;
  const unit = `${it.unit_sz ?? ''}${it.unit ?? ''}`.trim() || '(단위 없음)';
  return {
    date: fromApi(date), item: it.item_nm || itemName, kind: it.se_nm || KIND_NAME[seCd],
    vrty: it.vrty_nm || '-', grd: it.grd_nm || '-', unit,
    avg, min: num(it.exmn_dd_min_prc), max: num(it.exmn_dd_max_prc),
  };
}

/* ---------- 조회 ---------- */
async function runQuery() {
  const q = { sgg: $('region').value, start: $('start').value, end: $('end').value };
  const regionName = $('region').selectedOptions[0].textContent.split(' ')[0];
  if (DIRECT) {
    const k = $('key').value.trim();
    if (!k) return fail('공공데이터포털 인증키를 입력해 주세요.');
    if (!/^[A-Za-z0-9%+/=._-]{10,300}$/.test(k)) return fail('입력한 인증키 형식이 올바르지 않습니다. 공백이나 한글이 섞이지 않았는지 확인해 주세요.');
  }
  if (!q.start || !q.end) return fail('시작일과 종료일을 선택해 주세요.');
  if (q.end < q.start) return fail('종료일은 시작일보다 같거나 늦어야 합니다.');
  if (dayDiff(q.start, q.end) + 1 > MAX_DAYS) return fail(`조회 기간은 최대 ${MAX_DAYS}일까지 가능합니다.`);
  try { const k = $('key').value.trim(); k ? sessionStorage.setItem('apiKey', k) : sessionStorage.removeItem('apiKey'); } catch { /* 저장 불가 환경 */ }
  state.query = { ...q, regionName };
  show('loading');
  try {
    const jobs = [];
    for (const [name, cd] of Object.entries(ITEMS))
      for (const se of KINDS) jobs.push(fetchAll(q, cd, se).then(list => list.map(it => normalize(it, name, se)).filter(Boolean)));
    state.rows = (await Promise.all(jobs)).flat();
  } catch (e) { return fail(e instanceof ApiError ? e.message : `예기치 못한 오류: ${e.message}`); }
  if (!state.rows.length) {
    $('emptymsg').innerHTML = `${esc(regionName)} · ${q.start} ~ ${q.end} 기간에 해당 품목의 조사 결과가 없습니다.<br>기간을 넓히거나 다른 지역을 선택해 보세요.`;
    return show('empty');
  }
  state.vrty = 'all'; state.shown = PAGE_ROWS;
  const grades = [...new Set(state.rows.map(r => r.grd))];
  state.grd = grades.includes('상품') ? '상품' : 'all';
  buildFilters();
  render();
  show('ok');
}
function fail(msg) { $('errmsg').innerHTML = `<b>${esc(msg)}</b>`; show('error'); }

/* ---------- 필터 ---------- */
function buildFilters() {
  const opts = (sel, vals, cur) => { sel.innerHTML = `<option value="all">전체</option>` + vals.map(v => `<option>${esc(v)}</option>`).join(''); sel.value = cur; };
  opts($('vrty'), [...new Set(state.rows.map(r => r.vrty))].sort(), state.vrty);
  opts($('grd'), [...new Set(state.rows.map(r => r.grd))].sort(), state.grd);
  $('vwrap').hidden = $('gwrap').hidden = false;
}
const view = () => state.rows.filter(r => (state.item === 'all' || r.item === state.item) && (state.vrty === 'all' || r.vrty === state.vrty) && (state.grd === 'all' || r.grd === state.grd));

/* ---------- 시리즈 ---------- */
function buildSeries(rows) {
  const map = new Map();
  for (const r of rows) {
    const k = [r.item, r.kind, r.vrty, r.grd, r.unit].join('|');
    if (!map.has(k)) map.set(k, { ...r, pts: [] });
    map.get(k).pts.push(r);
  }
  const list = [...map.values()];
  list.forEach(s => s.pts.sort((a, b) => a.date.localeCompare(b.date)));
  return list.sort((a, b) => a.item.localeCompare(b.item, 'ko') || a.kind.localeCompare(b.kind, 'ko') || a.vrty.localeCompare(b.vrty, 'ko'));
}
const sLabel = s => `${s.item} ${s.kind}${s.vrty !== '-' ? ' · ' + s.vrty : ''}${s.grd !== '-' ? ' · ' + s.grd : ''}`;

/* ---------- 렌더 ---------- */
function render() {
  const rows = view(), series = buildSeries(rows);
  renderCards(series); renderCharts(rows, series); renderTable(rows);
}

function renderCards(series) {
  $('cards').innerHTML = series.length ? series.map(s => {
    const last = s.pts.at(-1), prev = s.pts.at(-2);
    const color = s.item === '무' ? 'var(--c-rad)' : 'var(--c-cab)';
    let diff = '';
    if (prev) {
      const d = last.avg - prev.avg, pct = prev.avg ? Math.abs(d / prev.avg * 100).toFixed(1) : '0.0';
      diff = d === 0 ? ' · 전 조사일과 동일' : ` · <span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${won(Math.abs(d))}원 (${pct}%)</span> 전 조사일 대비`;
    }
    return `<article class="card" style="--cc:${color}"><div class="t"><span>${esc(s.item)}</span><span class="tag">${esc(s.kind)}</span></div>
      <div class="meta">${esc(s.vrty)} · ${esc(s.grd)} · ${esc(s.unit)}</div>
      <div class="p">${won(last.avg)}<small> 원/${esc(s.unit)}</small></div>
      <div class="d">최신 조사일 ${last.date}${diff}</div></article>`;
  }).join('') : '<div class="panel msg" style="grid-column:1/-1;margin:0">선택한 품종·등급 조건에 해당하는 데이터가 없습니다.</div>';
}

const PAL_VIEW = { grid: 'var(--line)', muted: 'var(--muted)', 배추: 'var(--c-cab)', 무: 'var(--c-rad)', bg: null };
const PAL_EXPORT = { grid: '#dfe3dc', muted: '#66706a', 배추: '#2f7d57', 무: '#b4651f', bg: '#ffffff' };
const DASHES = ['', '7 4', '2 3', '10 3 2 3', '4 4 1 4'];

function chartSVG(unit, list, pal, range, W = 560, H = 240) {
  const L = 56, R = 16, T = 12, B = 28, iw = W - L - R, ih = H - T - B;
  const vals = list.flatMap(s => s.pts.map(p => p.avg));
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * .15 || Math.max(hi * .05, 1);
  lo = Math.max(0, Math.floor((lo - pad) / 10) * 10); hi = Math.ceil((hi + pad) / 10) * 10;
  const span = Math.max(dayDiff(range[0], range[1]), 1);
  const x = d => L + iw * dayDiff(range[0], d) / span, y = v => T + ih * (1 - (v - lo) / (hi - lo));
  let g = pal.bg ? `<rect width="${W}" height="${H}" fill="${pal.bg}"/>` : '';
  for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4; g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${pal.grid}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="${pal.muted}">${won(v)}</text>`; }
  const ticks = Math.min(span, 5);
  for (let t = 0; t <= ticks; t++) { const d = addDays(range[0], Math.round(span * t / ticks)); g += `<text x="${x(d)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="${pal.muted}">${+d.slice(5, 7)}/${+d.slice(8)}</text>`; }
  const lines = list.map((s, i) => {
    const c = pal[s.item] || pal.muted, dash = DASHES[i % DASHES.length];
    const path = s.pts.map((p, k) => (k ? 'L' : 'M') + x(p.date).toFixed(1) + ' ' + y(p.avg).toFixed(1)).join(' ');
    const dots = s.pts.length <= 31 ? s.pts.map(p => `<circle cx="${x(p.date).toFixed(1)}" cy="${y(p.avg).toFixed(1)}" r="2.5" fill="${c}"/>`).join('') : '';
    return `<path d="${path}" fill="none" stroke="${c}" stroke-width="2.5" ${dash ? `stroke-dasharray="${dash}"` : ''} stroke-linejoin="round"/>${dots}`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="-apple-system,'Apple SD Gothic Neo',sans-serif" role="img" aria-label="${esc(unit)} 단위 일별 가격 추이">${g}${lines}</svg>`;
}
function legendHTML(list, pal) {
  return list.map((s, i) => { const c = pal[s.item] || pal.muted, d = DASHES[i % DASHES.length];
    return `<span><svg viewBox="0 0 26 8"><line x1="0" x2="26" y1="4" y2="4" stroke="${c}" stroke-width="2.5" ${d ? `stroke-dasharray="${d}"` : ''}/></svg>${esc(sLabel(s))}</span>`; }).join('');
}
function chartGroups(series) {
  const m = new Map();
  for (const s of series) { if (!m.has(s.unit)) m.set(s.unit, []); m.get(s.unit).push(s); }
  return [...m.entries()];
}
const queryRange = () => [state.query.start, state.query.end];

function renderCharts(rows, series) {
  $('charts').innerHTML = chartGroups(series).map(([unit, list]) => `
    <article class="panel chart"><h3>${esc([...new Set(list.map(s => s.kind))].join('·'))} · ${esc([...new Set(list.map(s => s.item))].join('·'))}</h3>
    <div class="u">단위: 원/${esc(unit)}</div>${chartSVG(unit, list, PAL_VIEW, queryRange())}
    <div class="legend">${legendHTML(list, PAL_VIEW)}</div>
    ${list.some(s => s.pts.length < 2) ? '<p class="note">조사일이 1일뿐인 항목은 점 하나로 표시됩니다.</p>' : ''}</article>`).join('');
}

function renderTable(rows) {
  const sorted = [...rows].sort((a, b) => b.date.localeCompare(a.date) || a.item.localeCompare(b.item, 'ko') || a.kind.localeCompare(b.kind, 'ko'));
  $('rows').innerHTML = sorted.slice(0, state.shown).map(r => `<tr><td>${r.date}</td><td>${esc(r.item)}</td><td>${esc(r.kind)}</td><td>${esc(r.vrty)}</td><td>${esc(r.grd)}</td><td class="n">${won(r.avg)}</td><td>${esc(r.unit)}</td></tr>`).join('');
  $('count').textContent = `총 ${sorted.length}건 중 ${Math.min(state.shown, sorted.length)}건 표시`;
  $('more').hidden = state.shown >= sorted.length;
}

/* ---------- 엑셀 다운로드 (데이터 시트 + 차트 이미지 시트) ---------- */
function svgToPng(svg, W, H) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2;
      const ctx = c.getContext('2d'); ctx.scale(2, 2); ctx.drawImage(img, 0, 0, W, H);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? b.arrayBuffer().then(resolve) : reject(new Error('이미지 변환 실패')), 'image/png');
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('차트 이미지 생성 실패')); };
    img.src = url;
  });
}

async function downloadExcel() {
  if (typeof ExcelJS === 'undefined') return toast('엑셀 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.');
  const btn = $('dl'); btn.disabled = true; btn.textContent = '엑셀 만드는 중…';
  try {
    const rows = view().sort((a, b) => b.date.localeCompare(a.date) || a.item.localeCompare(b.item, 'ko') || a.kind.localeCompare(b.kind, 'ko'));
    const q = state.query, wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('데이터', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = [
      { header: '조사일', key: 'date', width: 12 }, { header: '지역', key: 'reg', width: 8 }, { header: '품목', key: 'item', width: 8 },
      { header: '가격구분', key: 'kind', width: 10 }, { header: '품종', key: 'vrty', width: 14 }, { header: '등급', key: 'grd', width: 8 },
      { header: '평균가격(원)', key: 'avg', width: 14, style: { numFmt: '#,##0' } },
      { header: '최저가격(원)', key: 'min', width: 14, style: { numFmt: '#,##0' } },
      { header: '최고가격(원)', key: 'max', width: 14, style: { numFmt: '#,##0' } }, { header: '단위', key: 'unit', width: 12 },
    ];
    rows.forEach(r => ws.addRow({ ...r, reg: q.regionName }));
    ws.getRow(1).font = { bold: true };
    ws.autoFilter = { from: 'A1', to: 'J1' };

    const cs = wb.addWorksheet('차트');
    cs.getCell('A1').value = `${q.regionName} · ${q.start} ~ ${q.end} · 조사일 평균가격 (단위별 차트)`; cs.getCell('A1').font = { bold: true, size: 13 };
    let rowPos = 3;
    for (const [unit, list] of chartGroups(buildSeries(rows))) {
      const W = 640, H = 280;
      cs.getCell(`A${rowPos}`).value = `단위: 원/${unit}  —  ` + list.map(sLabel).join(' / ');
      const id = wb.addImage({ buffer: await svgToPng(chartSVG(unit, list, PAL_EXPORT, queryRange(), W, H), W, H), extension: 'png' });
      cs.addImage(id, { tl: { col: 0, row: rowPos }, ext: { width: W, height: H } });
      rowPos += Math.ceil(H / 20) + 3;
    }
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = `배추무_가격_${q.regionName}_${toApi(q.start)}-${toApi(q.end)}.xlsx`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (e) { toast('엑셀 파일을 만들지 못했습니다: ' + e.message); }
  btn.textContent = '⬇ 엑셀 다운로드 (차트 포함)'; btn.disabled = false;
}

/* ---------- 이벤트 ---------- */
$('form').addEventListener('submit', e => { e.preventDefault(); runQuery(); });
$('retry').onclick = runQuery;
$('widen').onclick = () => { $('start').value = addDays($('start').value, -14); runQuery(); };
$('dl').onclick = downloadExcel;
$('more').onclick = () => { state.shown += PAGE_ROWS; renderTable(view()); };
$('vrty').onchange = e => { state.vrty = e.target.value; state.shown = PAGE_ROWS; render(); };
$('grd').onchange = e => { state.grd = e.target.value; state.shown = PAGE_ROWS; render(); };
$('seg').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  state.item = b.dataset.i; state.shown = PAGE_ROWS;
  document.querySelectorAll('#seg button').forEach(x => x.setAttribute('aria-pressed', x === b));
  if (state.rows.length && !$('v-ok').hidden) render();
});

// 초기값: 종료일=오늘, 시작일=13일 전
const today = ymd(new Date());
$('end').value = today; $('start').value = addDays(today, -13);
try { $('key').value = sessionStorage.getItem('apiKey') || ''; } catch { /* 무시 */ }
if (DIRECT) {
  $('key').placeholder = '공공데이터포털 인증키 입력 (필수)'; $('key').required = true;
  $('keynote').textContent = '입력한 인증키는 화면에 표시되지 않고 이 브라우저 탭에만 임시 저장되며(탭을 닫으면 삭제), 공공데이터포털로만 전달됩니다. 이 사이트에는 인증키가 저장되어 있지 않습니다.';
}
show('idle');
