# 배추·무 가격 대시보드 (Cloudflare Pages)

- `public/` 화면 (index.html, app.js, style.css)
- `functions/api/price.js` Pages Function — 공공데이터포털 호출. 인증키는 서버 환경 변수 `DATA_GO_KR_SERVICE_KEY`에서 읽음

## 로컬 실행
1. `.env.example`을 복사해 `.env`를 만들고 키를 입력 (따옴표·공백 없이, git에는 올라가지 않음)
   `DATA_GO_KR_SERVICE_KEY=발급받은키`
2. `npm install` → `npm run dev` → http://localhost:8788
