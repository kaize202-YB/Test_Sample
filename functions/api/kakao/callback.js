// 2026-11-28 rev.1 — 카카오에서 돌아온 손님 받기 처음 만듦
// 주소: /api/kakao/callback (카카오 개발자 사이트에 "돌아올 주소"로 등록)
// 하는 일: 카카오 회원번호 확인 → members 표를 보고 가입·로그인·닉네임 화면으로 보냄
// 필요한 Secret: KAKAO_REST_API_KEY, KAKAO_CLIENT_SECRET / D1 연결 이름: DB

const PROVIDER = "kakao";
const NOW_KST = "datetime('now', '+9 hours')";

// 무작위 글자 만들기 (일회용 가입 입장권)
function randomText(bytes) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

// 쿠키 하나 읽기
function readCookie(request, name) {
  const all = request.headers.get("Cookie") || "";
  for (const part of all.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return "";
}

// 다른 주소로 보내기 (쿠키 여러 개 함께)
function go(location, cookies) {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const c of cookies || []) headers.append("Set-Cookie", c);
  return new Response(null, { status: 302, headers });
}

// 다 쓴 확인값 쿠키 지우기
const CLEAR_STATE = "kakao_state=; Path=/api/kakao; Max-Age=0; HttpOnly; Secure; SameSite=Lax";
// 가입 입장권 쿠키 (10분, /api/nickname에만 보내짐)
function tokenCookie(token) {
  return "signup_token=" + token + "; Path=/api/nickname; Max-Age=600; HttpOnly; Secure; SameSite=Lax";
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const origin = url.origin;

  // 0. 쿠키에 숨겨 둔 확인값과 가입/로그인 구분 꺼내기
  const saved = readCookie(request, "kakao_state");
  const [savedState, savedMode] = saved.split(".");
  const mode = savedMode === "signup" ? "signup" : "login";
  const backPage = origin + (mode === "signup" ? "/signup.html" : "/login.html");
  const fail = () => go(backPage + "?result=fail", [CLEAR_STATE]);

  // 1. 확인값이 맞는지, 카카오에서 취소하지 않았는지 확인
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state || !savedState || state !== savedState) return fail();
  if (!env.KAKAO_REST_API_KEY || !env.DB) return fail();

  try {
    // 2. 받은 code로 카카오 출입증(access token) 받기
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: env.KAKAO_REST_API_KEY,
      redirect_uri: origin + "/api/kakao/callback",
      code: code
    });
    if (env.KAKAO_CLIENT_SECRET) form.set("client_secret", env.KAKAO_CLIENT_SECRET);
    const tokenRes = await fetch("https://kauth.kakao.com/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
      body: form.toString()
    });
    const tokenJson = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson.access_token) return fail();

    // 3. 출입증으로 카카오 회원번호(와 이메일) 받기
    const meRes = await fetch("https://kapi.kakao.com/v2/user/me", {
      headers: { Authorization: "Bearer " + tokenJson.access_token }
    });
    const me = await meRes.json();
    if (!meRes.ok || me.id == null) return fail();
    const kakaoId = String(me.id);
    const email = (me.kakao_account && me.kakao_account.email) || null;

    // 4. members 표에서 찾기
    const member = await env.DB.prepare(
      "SELECT id, nickname FROM members WHERE provider = ?1 AND provider_user_id = ?2"
    ).bind(PROVIDER, kakaoId).first();

    // 4-1. 가입한 회원 (닉네임 있음) → 최근 로그인 날짜만 바꾸고 홈으로
    if (member && member.nickname) {
      await env.DB.prepare("UPDATE members SET last_login_at = " + NOW_KST + " WHERE id = ?1")
        .bind(member.id).run();
      const result = mode === "signup" ? "already" : "ok";
      return go(backPage + "?result=" + result + "&nick=" + encodeURIComponent(member.nickname), [CLEAR_STATE]);
    }

    // 4-2. 닉네임 없이 멈춘 회원 → 새 입장권 주고 닉네임 화면으로
    if (member) {
      const token = randomText(24);
      await env.DB.prepare(
        "UPDATE members SET signup_token = ?1, token_created_at = " + NOW_KST + " WHERE id = ?2"
      ).bind(token, member.id).run();
      return go(origin + "/nickname.html", [CLEAR_STATE, tokenCookie(token)]);
    }

    // 4-3. 가입하지 않은 사람이 [로그인]을 누름 → 가입 안내
    if (mode === "login") {
      return go(origin + "/login.html?result=notmember", [CLEAR_STATE]);
    }

    // 4-4. 처음 온 사람이 [가입]을 누름 → 닉네임 없이 저장 + 입장권 → 닉네임 화면으로
    const token = randomText(24);
    await env.DB.prepare(
      "INSERT INTO members (provider, provider_user_id, email, signup_token, token_created_at) " +
      "VALUES (?1, ?2, ?3, ?4, " + NOW_KST + ")"
    ).bind(PROVIDER, kakaoId, email, token).run();
    return go(origin + "/nickname.html", [CLEAR_STATE, tokenCookie(token)]);
  } catch (e) {
    return fail();
  }
}
