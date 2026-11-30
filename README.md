# 배추·무 가격 대시보드

- `docs/` 화면 (index.html, app.js, style.css) — GitHub Pages 배포 폴더
- `functions/api/price.js` Cloudflare Pages Function (로컬·Cloudflare 배포용, GitHub Pages에서는 사용 안 함)

## GitHub Pages
https://k95yoon-gif.github.io/cabbage-radish-dashboard/ — 서버가 없으므로 접속자가 화면에 공공데이터포털 인증키를 직접 입력합니다. (키는 저장소에 없음)

## 로컬 실행
1. `.env.example`을 복사해 `.env`를 만들고 `DATA_GO_KR_SERVICE_KEY=발급받은키` 입력 (git 제외)
2. `npm install` → `npm run dev` → http://localhost:8788  (직접 호출 모드 테스트: `?direct`)
