import assert from "node:assert/strict";
import { as, db, USERS } from "./mock-supabase.mjs";
const [ana, ben] = Object.values(USERS);
const add = (uid, owner, vis, photo) =>
  as(uid, "insert into exhibits (user_id,title,museum_name,lat,lng,visibility,photo_path) values ($1,'t','m',1,1,$2,$3)", [owner, vis, photo]);
const denied = (p) => assert.rejects(p, /row-level security|permission denied/);
await as(ana, "insert into storage.objects(bucket_id,name) values ('exhibit-photos',$1),('exhibit-photos',$2)", [`${ana}/a.jpg`, `${ana}/b.jpg`]);
await add(ana, ana, "private", `${ana}/a.jpg`);
await add(ana, ana, "friends", `${ana}/b.jpg`);
await as(ana, "insert into exhibits (title,museum_name,lat,lng) values ('default owner','m',1,1)");
await denied(add(ben, ana, "private", null));
await denied(as(ben, "insert into storage.objects(bucket_id,name) values ('exhibit-photos',$1)", [`${ana}/x.jpg`]));
const n = async (uid, q) => (await as(uid, q)).rows.length;
assert.equal(await n(ana, "select 1 from exhibits"), 3);
assert.equal(await n(ben, "select 1 from exhibits"), 1);
assert.equal(await n(ana, "select 1 from storage.objects"), 2);
assert.equal(await n(ben, "select 1 from storage.objects"), 1);
// Ben cannot expose Ana's private photo by pointing his own shared row at it.
await add(ben, ben, "friends", `${ana}/a.jpg`);
assert.equal(await n(ben, "select 1 from storage.objects"), 1);
await as(ben, "delete from storage.objects"); await as(ben, "update exhibits set title='hacked'"); 
assert.equal((await db.query("select 1 from storage.objects")).rows.length, 2);
assert.equal((await db.query("select 1 from exhibits where title='hacked'")).rows.length, 1);
await denied(as(null, "select 1 from exhibits"));
assert.equal((await db.query("select public from storage.buckets")).rows[0].public, false);
// Shared finds cannot carry unsafe links, and uploads are limited.
for (const url of ["javascript:alert(1)", "https://evil.example/en.wikipedia.org/"])
  await assert.rejects(as(ben, "insert into exhibits (title,museum_name,lat,lng,wikipedia_url) values ('t','m',1,1,$1)", [url]), /safe_content/);
await assert.rejects(as(ben, "insert into exhibits (title,museum_name,lat,lng,wikipedia_thumb) values ('t','m',1,1,'https://evil.example/x.png')"), /safe_content/);
for (const link of ["javascript:alert(1)", "data:text/html,x", "https://a b"])
  await assert.rejects(as(ben, "insert into exhibits (title,museum_name,lat,lng,artist_link) values ('t','m',1,1,$1)", [link]), /safe_content/);
await as(ana, "update exhibits set artist_name='A', artist_link='https://www.instagram.com/a/', artist_note='met at the market' where visibility='friends'");
assert.equal(await n(ben, "select 1 from exhibits where artist_note is not null"), 1);
assert.equal(Number((await db.query("select file_size_limit f from storage.buckets")).rows[0].f), 2097152);
// The daily Gemini limit stops at 100 and cannot be reset or skipped.
await denied(as(null, "select use_ai_lookup()"));
await denied(as(ben, "update ai_usage set lookups = 0"));
let ok = 0;
for (let i = 0; i < 105; i++) if ((await as(ben, "select use_ai_lookup() as ok")).rows[0].ok) ok++;
assert.equal(ok, 100);
console.log("access rules pass");
process.exit(0);
