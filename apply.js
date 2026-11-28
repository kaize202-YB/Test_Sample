// 2026-11-28 rev.12 — 신청 팝업에서 보낸 정보를 D1 applicants 표에 저장 (처음 만듦)
// 주소: /api/apply (POST)
// Cloudflare Pages 설정에서 D1 데이터베이스를 "DB"라는 이름으로 연결해야 동작해요.
// 비밀번호나 키 값은 이 파일에 넣지 않아요.

// 답장(JSON) 만들기
function reply(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { "Content-Type": "application/json; charset=utf-8" }
  });
}

// 글자 정리: 앞뒤 빈칸 지우고, 너무 길면 자름
function clean(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function onRequestPost({ request, env }) {
  // 1. 보낸 정보 읽기
  let data;
  try {
    data = await request.json();
  } catch (e) {
    return reply({ ok: false, error: "required" }, 400);
  }

  const name = clean(data.name, 100);
  const phone = clean(data.phone, 30);
  const email = clean(data.email, 200);
  const organization = clean(data.organization, 100) || null;
  const position = clean(data.position, 100) || null;

  // 2. 필수 칸(이름·연락처·이메일) 확인
  if (!name || !phone || !email) {
    return reply({ ok: false, error: "required" }, 400);
  }

  // 3. D1 연결 확인
  if (!env.DB) {
    return reply({ ok: false, error: "no_db" }, 500);
  }

  // 4. 저장하고, 저장된 내용을 돌려줌
  try {
    const row = await env.DB.prepare(
      "INSERT INTO applicants (name, organization, position, phone, email) " +
      "VALUES (?1, ?2, ?3, ?4, ?5) " +
      "RETURNING id, name, organization, position, phone, email, created_at"
    )
      .bind(name, organization, position, phone, email)
      .first();
    return reply({ ok: true, applicant: row });
  } catch (e) {
    // 같은 이메일로 이미 신청함
    if (String(e && e.message).indexOf("UNIQUE") !== -1) {
      return reply({ ok: false, error: "duplicate" }, 409);
    }
    return reply({ ok: false, error: "server" }, 500);
  }
}
