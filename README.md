# rent-map-site — 동작구·관악구 전월세 실거래 지도(공개 화면)

주소: https://weilkod.github.io/rent-map-site/

- 국토교통부 전월세 실거래가(공공데이터포털) **공개 자료**만 보여 주는 화면입니다. 개인 사용 목적. 고객 정보는 없고 넣지 않습니다.
- 이 레포에는 **화면 파일만** 있습니다(화면 코드 `web/`, 통계 함수 `scripts/lib/stats.mjs`, 화면 자료 `data/web/`, 지도 설정 `web/config.js`).
  수집·좌표 코드와 원본 자료는 비공개 코드 레포에 있고, 새벽 갱신이 끝나면 거기서 이 레포로 자동으로 올립니다(손으로 고치지 마세요 — 다음 올리기 때 덮어씀).
- 지도는 네이버 지도(웹 지도용 공개 Client ID). NCP 콘솔 Web 서비스 URL 에 `https://weilkod.github.io` 가 등록돼 있어야 뜹니다. 지도가 안 떠도 필터·구/동 바로가기·목록은 됩니다.
- 화면 자료 파일은 달마다 한 파일(`data/web/m_YYYYMM.json`)을 덮어쓰고, `meta.json` 의 실행 ID 로 캐시를 깹니다.
- 커밋 전 훅(`.githooks/pre-commit`)이 키 꼴·도플러 키 값·허용 밖 파일을 막습니다. 도플러 필수 키 값을 못 받으면 커밋을 막습니다. 처음 받으면 `git config core.hooksPath .githooks`.
- 자동 올리기는 이 사본이 아니라 매번 새 임시 작업 공간에서 원격 main 위에 한 커밋만 만들어 보냅니다(검사기·훅은 비공개 코드 레포 쪽 것). 그래서 이 로컬 사본은 자동으로 최신이 되지 않습니다 — 볼 때는 `git pull --ff-only`.
