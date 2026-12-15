/**
 * Measures the admin pages of a local server: SQL statements per request, median and p95 time, body and script size.
 *   PG_LOG=<postgres log file> DEV_SEED_PASSWORD=… LOCAL_DATABASE_URL=… node scripts/measure-pages.mjs <output.json>
 * Needs a server on :3100 over a database filled by dev-seed.ts, on a throwaway Postgres you own (it turns statement logging on and off).
 */
import fs from "node:fs";
import zlib from "node:zlib";
import pg from "pg";
const { Client } = pg;
const base="http://localhost:3100",output=process.argv[2];const LOG=process.env.PG_LOG;
if(!output||!LOG)throw Error("Set PG_LOG and name an output file.");
if(!["localhost","127.0.0.1"].includes(new URL(process.env.LOCAL_DATABASE_URL).hostname))throw Error("Only a local database can be measured.");
const login=async e=>{const x=await fetch(base+"/api/auth/sign-in/email",{method:"POST",headers:{"content-type":"application/json",origin:base},body:JSON.stringify({email:e+"@gameplan.example",password:process.env.DEV_SEED_PASSWORD})});if(!x.ok)throw Error("login "+x.status+await x.text());return x.headers.getSetCookie().map(c=>c.split(";")[0]).join("; ")};
const med=a=>[...a].sort((x,y)=>x-y)[a.length>>1];const p95=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length*.95)];
(async()=>{const c=new Client({connectionString:process.env.LOCAL_DATABASE_URL});await c.connect();
const cookie=await login("admin");const out={};
const paths=["/admin/dashboard","/admin/projects","/admin/projects/1","/admin/finance","/admin/demos","/admin/intelligence","/admin","/api/admin/dashboard","/api/admin/finance","/api/admin/projects/1","/api/admin/projects/1/comments"];
for(const p of paths){const get=()=>fetch(base+p,{headers:{cookie},redirect:"manual"});let t=await(await get()).text();await get().then(x=>x.text());
 await c.query("ALTER SYSTEM SET log_statement='all'");await c.query("select pg_reload_conf()");await new Promise(r=>setTimeout(r,400));const a=fs.statSync(LOG).size;const res=await get();await res.text();await new Promise(r=>setTimeout(r,300));
 const l=fs.readFileSync(LOG,"utf8").slice(a).split("\n").filter(x=>/execute|statement:/.test(x)&&!/ALTER SYSTEM|pg_reload/.test(x));
 await c.query("ALTER SYSTEM SET log_statement='none'");await c.query("select pg_reload_conf()");await new Promise(r=>setTimeout(r,300));
 const ms=[];for(let i=0;i<25;i++){const s=performance.now();const x=await get();await x.text();ms.push(performance.now()-s)}
 const js=[...new Set([...t.matchAll(/\/_next\/static\/[^"'\\ ]+?\.js/g)].map(m=>m[0]))];let gz=0;for(const j of js){const b=Buffer.from(await(await fetch(base+j)).arrayBuffer());gz+=zlib.gzipSync(b).length}
 out[p]={status:res.status,queries:l.length,medianMs:+med(ms).toFixed(1),p95Ms:+p95(ms).toFixed(1),bodyKB:+(t.length/1024).toFixed(0),jsGzKB:+(gz/1024).toFixed(0)};console.log(p.padEnd(34),JSON.stringify(out[p]))}
fs.writeFileSync(output,JSON.stringify(out,null,1));await c.end()})().catch(e=>{console.error(e);process.exit(1)});
