// Local stand-in for Supabase. Runs the real setup.sql in PGlite so the access rules are truly tested.
import http from "node:http";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

export const USERS = {
  "ana@test.dev": "11111111-1111-4111-8111-111111111111",
  "ben@test.dev": "22222222-2222-4222-8222-222222222222",
};
export const state = { missingTable: false, signupsOpen: Boolean(process.env.SIGNUPS_OPEN) };
export const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated;
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, unique (bucket_id, name));
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema public, auth, storage to authenticated, anon;
  grant all on storage.objects to authenticated;
  insert into auth.users values ('${USERS["ana@test.dev"]}'), ('${USERS["ben@test.dev"]}');
`);
if (process.env.OLD_SQL) await db.exec(readFileSync(process.env.OLD_SQL, "utf8"));
const setup = readFileSync(new URL("../supabase/setup.sql", import.meta.url), "utf8");
await db.exec(setup);
await db.exec(setup); // must be safe to run twice

export const as = (uid, sql, params = []) =>
  db.transaction(async (tx) => {
    await tx.query("select set_config('request.uid', $1, true)", [uid ?? ""]);
    await tx.exec(`set local role ${uid ? "authenticated" : "anon"}`);
    return tx.query(sql, params);
  });

const files = new Map();
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const token = (uid) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: uid, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
const uidOf = (req) => {
  try { return JSON.parse(Buffer.from(req.headers.authorization.split(".")[1], "base64url")).sub; } catch { return null; }
};
const userOf = (uid) => ({ id: uid, aud: "authenticated", role: "authenticated", email: Object.keys(USERS).find((e) => USERS[e] === uid) });

export const server = http.createServer(async (req, res) => {
  const send = (code, body, type = "application/json") => {
    res.writeHead(code, { "Content-Type": type, "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" });
    res.end(Buffer.isBuffer(body) ? body : body === undefined ? "" : JSON.stringify(body));
  };
  if (req.method === "OPTIONS") return send(200);
  const url = new URL(req.url, "http://x");
  const path = decodeURIComponent(url.pathname);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  const json = () => JSON.parse(raw.toString() || "{}");
  const uid = uidOf(req);
  try {
    if (path === "/auth/v1/token") {
      const { email, password } = json();
      const id = USERS[email];
      if (!id || password !== "museum-pass") return send(400, { code: "invalid_credentials", message: "Invalid login credentials" });
      return send(200, { access_token: token(id), token_type: "bearer", expires_in: 3600, refresh_token: "r-" + id, user: userOf(id) });
    }
    if (path === "/auth/v1/settings") return send(200, { disable_signup: !state.signupsOpen });
    if (path === "/rest/v1/rpc/use_ai_lookup") return send(200, (await as(uid, "select use_ai_lookup() as ok")).rows[0].ok);
    if (path === "/auth/v1/user") return uid ? send(200, userOf(uid)) : send(401, { message: "no" });
    if (path === "/auth/v1/logout") return send(204);
    if (path === "/rest/v1/exhibits") {
      if (state.missingTable) return send(404, { code: "PGRST205", message: "Could not find the table" });
      const id = url.searchParams.get("id")?.replace("eq.", "");
      if (req.method === "GET") return send(200, (await as(uid, "select * from exhibits order by created_at desc")).rows);
      if (req.method === "POST") {
        const row = json(); const keys = Object.keys(row);
        await as(uid, `insert into exhibits (${keys}) values (${keys.map((_, i) => `$${i + 1}`)})`, Object.values(row));
        return send(201);
      }
      if (req.method === "PATCH") { const row = json(); const keys = Object.keys(row); await as(uid, `update exhibits set ${keys.map((k, i) => `${k} = $${i + 2}`)} where id = $1`, [id, ...Object.values(row)]); return send(204); }
      if (req.method === "DELETE") { await as(uid, "delete from exhibits where id = $1", [id]); return send(204); }
    }
    if (path === "/storage/v1/object/sign/exhibit-photos") {
      const { paths } = json();
      const ok = (await as(uid, "select name from storage.objects where name = any($1)", [paths])).rows.map((r) => r.name);
      return send(200, paths.map((p) => ok.includes(p) ? { path: p, error: null, signedURL: `/object/signed/${p}` } : { path: p, error: "not found", signedURL: null }));
    }
    if (path.startsWith("/storage/v1/object/signed/")) return send(200, files.get(path.slice(26)), "image/jpeg");
    if (req.method === "POST" && path.startsWith("/storage/v1/object/exhibit-photos/")) {
      const name = path.slice(34);
      await as(uid, "insert into storage.objects (bucket_id, name) values ('exhibit-photos', $1)", [name]);
      const start = raw.indexOf(Buffer.from([0xff, 0xd8])); const end = raw.lastIndexOf(Buffer.from([0xff, 0xd9]));
      files.set(name, raw.subarray(start, end + 2));
      return send(200, { Key: name, Id: "1" });
    }
    if (req.method === "DELETE" && path === "/storage/v1/object/exhibit-photos") {
      const { prefixes } = json();
      await as(uid, "delete from storage.objects where name = any($1)", [prefixes]);
      return send(200, []);
    }
    send(404, { message: `unhandled ${req.method} ${path}` });
  } catch (e) { send(403, { statusCode: "403", code: e.code, message: e.message }); }
});
if (process.argv[1]?.endsWith("mock-supabase.mjs")) server.listen(54321, () => console.log("mock ready"));
