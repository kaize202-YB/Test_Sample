// 2026-11-28 rev.2 — 회원 목록 보기 추가: GET /api/admin?list=members (번호·로그인 종류·닉네임·가입일·최근 로그인만, 최근 가입 순)
// 2026-11-28 rev.1 — 관리자 API 처음 만듦: 신청자 목록 보기(GET) · 수정(PUT) · 삭제(DELETE)
// 주소: /api/admin  (수정·삭제는 /api/admin?id=신청번호)
// 모든 요청은 "X-Admin-Password" 머리글의 비밀번호를 Cloudflare Secret ADMIN_PASSWORD와 비교해서 맞을 때만 처리해요.
// 비밀번호는 이 파일에 넣지 않아요. D1은 "DB"라는 이름으로 연결해야 해요.

// 답장(JSON) 만들기
function reply(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

// 글자 정리: 앞뒤 빈칸 지우고, 너무 길면 자름
function clean(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

// 비밀번호 비교 (글자 수나 비교 시간으로 힌트가 새지 않게 해시로 바꿔서 비교)
async function samePassword(given, real) {
  const enc = new TextEncoder();
  const a = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(given)));
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(real)));
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// 주소의 ?id= 값 읽기
function readId(request) {
  const id = Number(new URL(request.url).searchParams.get("id"));
  return Number.isInteger(id) && id > 0 ? id : null;
}

const COLUMNS = "id, name, organization, position, phone, email, created_at";

export async function onRequest({ request, env }) {
  // 1. 준비 확인 (Secret, D1 연결)
  if (!env.ADMIN_PASSWORD) return reply({ ok: false, error: "no_secret" }, 500);
  if (!env.DB) return reply({ ok: false, error: "no_db" }, 500);

  // 2. 비밀번호 확인 (목록·수정·삭제 모두)
  const given = request.headers.get("X-Admin-Password") || "";
  if (!given || !(await samePassword(given, env.ADMIN_PASSWORD))) {
    return reply({ ok: false, error: "wrong_password" }, 401);
  }

  try {
    // 3-0. 회원 목록 보기: 최근 가입한 사람이 맨 위 (입장권·이메일은 보내지 않음)
    if (request.method === "GET" && new URL(request.url).searchParams.get("list") === "members") {
      const { results } = await env.DB.prepare(
        "SELECT id, provider, nickname, joined_at, last_login_at FROM members ORDER BY id DESC"
      ).all();
      return reply({ ok: true, total: results.length, rows: results });
    }

    // 3-1. 신청자 목록 보기: 최근 신청이 맨 위
    if (request.method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT " + COLUMNS + " FROM applicants ORDER BY id DESC"
      ).all();
      return reply({ ok: true, total: results.length, rows: results });
    }

    // 3-2. 수정
    if (request.method === "PUT") {
      const id = readId(request);
      if (!id) return reply({ ok: false, error: "not_found" }, 404);

      let data;
      try { data = await request.json(); } catch (e) { return reply({ ok: false, error: "required" }, 400); }

      const name = clean(data.name, 100);
      const phone = clean(data.phone, 30);
      const email = clean(data.email, 200);
      const organization = clean(data.organization, 100) || null;
      const position = clean(data.position, 100) || null;
      if (!name || !phone || !email) return reply({ ok: false, error: "required" }, 400);

      try {
        const row = await env.DB.prepare(
          "UPDATE applicants SET name = ?1, organization = ?2, position = ?3, phone = ?4, email = ?5 " +
          "WHERE id = ?6 RETURNING " + COLUMNS
        )
          .bind(name, organization, position, phone, email, id)
          .first();
        if (!row) return reply({ ok: false, error: "not_found" }, 404);
        return reply({ ok: true, row: row });
      } catch (e) {
        // 다른 신청자가 이미 쓰는 이메일
        if (String(e && e.message).indexOf("UNIQUE") !== -1) {
          return reply({ ok: false, error: "duplicate" }, 409);
        }
        throw e;
      }
    }

    // 3-3. 삭제
    if (request.method === "DELETE") {
      const id = readId(request);
      if (!id) return reply({ ok: false, error: "not_found" }, 404);
      const result = await env.DB.prepare("DELETE FROM applicants WHERE id = ?1").bind(id).run();
      if (!result.meta || !result.meta.changes) return reply({ ok: false, error: "not_found" }, 404);
      return reply({ ok: true });
    }

    return reply({ ok: false, error: "method" }, 405);
  } catch (e) {
    return reply({ ok: false, error: "server" }, 500);
  }
}
