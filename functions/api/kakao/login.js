// 2026-11-28 rev.1 — 카카오 로그인 시작 처음 만듦
// 주소: /api/kakao/login?mode=signup (가입) 또는 ?mode=login (로그인)
// 하는 일: 일회용 확인값(state)을 쿠키에 숨겨 두고, 카카오 본인 확인 화면으로 보냄
// 필요한 Secret: KAKAO_REST_API_KEY (코드에 키를 넣지 않아요)

// 무작위 글자 만들기 (일회용 확인값)
function randomText(bytes) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

// 다른 주소로 보내기 (쿠키도 함께)
function go(location, cookie) {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  if (cookie) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("mode") === "signup" ? "signup" : "login";
  const backPage = mode === "signup" ? "/signup.html" : "/login.html";

  // 카카오 키가 설정되지 않았으면 실패 안내
  if (!env.KAKAO_REST_API_KEY) return go(url.origin + backPage + "?result=fail");

  // 1. 일회용 확인값 만들기 → 10분짜리 쿠키에 "확인값.가입/로그인" 저장
  const state = randomText(16);
  const cookie =
    "kakao_state=" + state + "." + mode +
    "; Path=/api/kakao; Max-Age=600; HttpOnly; Secure; SameSite=Lax";

  // 2. 카카오 본인 확인 화면 주소 (돌아올 주소는 지금 사이트 주소로 저절로 만듦)
  const kakao = new URL("https://kauth.kakao.com/oauth/authorize");
  kakao.searchParams.set("response_type", "code");
  kakao.searchParams.set("client_id", env.KAKAO_REST_API_KEY);
  kakao.searchParams.set("redirect_uri", url.origin + "/api/kakao/callback");
  kakao.searchParams.set("state", state);

  return go(kakao.toString(), cookie);
}
