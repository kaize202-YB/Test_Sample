// 2026-11-28 rev.1 — 닉네임 저장 처음 만듦
// 주소: /api/nickname (POST)
// 하는 일: 쿠키의 가입 입장권이 맞고 10분이 지나지 않았을 때만 닉네임 저장 → 입장권 지움
// D1 연결 이름: DB

// 답장(JSON) 만들기 (쿠키도 함께)
function reply(body, status, cookie) {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  if (cookie) headers.append("Set-Cookie", cookie);
  return new Response(JSON.stringify(body), { status: status || 200, headers });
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

// 다 쓴(또는 지난) 입장권 쿠키 지우기
const CLEAR_TOKEN = "signup_token=; Path=/api/nickname; Max-Age=0; HttpOnly; Secure; SameSite=Lax";

export async function onRequestPost({ request, env }) {
  if (!env.DB) return reply({ ok: false, error: "server" }, 500);

  // 1. 입장권 확인
  const token = readCookie(request, "signup_token");
  if (!token) return reply({ ok: false, error: "expired" }, 401, CLEAR_TOKEN);

  // 2. 닉네임 확인 (2~12자)
  let data;
  try { data = await request.json(); } catch (e) { return reply({ ok: false, error: "rule" }, 400); }
  const nickname = typeof data.nickname === "string" ? data.nickname.trim() : "";
  const len = Array.from(nickname).length;
  if (len < 2 || len > 12) return reply({ ok: false, error: "rule" }, 400);

  try {
    // 3. 입장권이 맞고, 만든 지 10분이 지나지 않은 회원 찾기
    const member = await env.DB.prepare(
      "SELECT id FROM members WHERE signup_token = ?1 " +
      "AND token_created_at >= datetime('now', '+9 hours', '-10 minutes')"
    ).bind(token).first();
    if (!member) return reply({ ok: false, error: "expired" }, 401, CLEAR_TOKEN);

    // 4. 닉네임 저장 + 입장권 지우기 + 최근 로그인 날짜
    await env.DB.prepare(
      "UPDATE members SET nickname = ?1, signup_token = NULL, token_created_at = NULL, " +
      "last_login_at = datetime('now', '+9 hours') WHERE id = ?2"
    ).bind(nickname, member.id).run();

    return reply({ ok: true, nickname: nickname }, 200, CLEAR_TOKEN);
  } catch (e) {
    // 다른 회원이 이미 쓰는 닉네임
    if (String(e && e.message).indexOf("UNIQUE") !== -1) {
      return reply({ ok: false, error: "taken" }, 409);
    }
    return reply({ ok: false, error: "server" }, 500);
  }
}
