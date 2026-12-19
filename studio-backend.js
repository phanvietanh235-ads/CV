// VA Studio: protected control plane, public read-only site, shared D1.
import thumbnail from './thumbnail-worker.js';
const MAIN='https://cv.phanvietanh-ads.workers.dev';
const ADMIN_ORIGINS=new Set(['https://cv-studio-test.phanvietanh-ads.workers.dev','https://admin.phanvietanh-ads.workers.dev']);
const LIMIT=8*1024*1024, CHUNK=180000;
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json;charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fail=(message,status=400)=>json({error:message},status);
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const string=x=>typeof x==='string';
const safeMedia=x=>string(x)&&(/^(https?:\/\/|data:(image\/(jpeg|png|webp|gif|avif)|video\/(mp4|webm|ogg|quicktime));base64,)/i.test(x)||/^\.\/assets\/designs\/[\w-]+\.(jpe?g|png|webp|avif)$/i.test(x));
const safeLink=x=>string(x)&&(/^https?:\/\//i.test(x)||/^#(home|fulltime|freelance)(\/[\w-]+)?$/.test(x));
const hex=x=>string(x)&&/^#[0-9a-f]{6}$/i.test(x);
const id=()=>crypto.randomUUID();
const utf8=new TextEncoder();
function decode64(x){return Uint8Array.from(atob(x.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(x.length/4)*4,'=')),c=>c.charCodeAt(0))}
let keysCache=null;
async function authenticate(req,env){
 const domain=env.ACCESS_TEAM_DOMAIN, aud=env.ACCESS_AUD, token=req.headers.get('Cf-Access-Jwt-Assertion');
 if(!domain||!aud||!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/i.test(domain))throw Object.assign(Error('Cần cấu hình ACCESS_TEAM_DOMAIN và ACCESS_AUD.'),{status:503});
 if(!token)throw Object.assign(Error('Yêu cầu đăng nhập Cloudflare Access.'),{status:401});
 try{
 const [h,p,s,...extra]=token.split('.');if(!h||!p||!s||extra.length)throw Error();
 const header=JSON.parse(new TextDecoder().decode(decode64(h))), claims=JSON.parse(new TextDecoder().decode(decode64(p)));
 const now=Math.floor(Date.now()/1000);
 if(header.alg!=='RS256'||!header.kid||claims.iss!==domain||!(Array.isArray(claims.aud)?claims.aud:[claims.aud]).includes(aud)||!Number.isFinite(claims.exp)||claims.exp<=now||claims.nbf&&claims.nbf>now||!claims.sub)throw Error();
 if(!keysCache||keysCache.domain!==domain||keysCache.expires<Date.now()||!keysCache.keys.some(k=>k.kid===header.kid)){const r=await fetch(domain+'/cdn-cgi/access/certs',{cf:{cacheTtl:300}});if(!r.ok)throw Error();const k=await r.json();keysCache={domain,keys:k.keys||[],expires:Date.now()+300000}}
 const jwk=keysCache.keys.find(k=>k.kid===header.kid);if(!jwk)throw Error();
 const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
 if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode64(s),utf8.encode(h+'.'+p)))throw Error();
 if(env.ADMIN_EMAIL&&String(claims.email||'').toLowerCase()!==env.ADMIN_EMAIL.toLowerCase())throw Error();
 return {email:claims.email||'',name:claims.name||claims.email||'Administrator'};
 }catch{throw Object.assign(Error('Phiên đăng nhập không hợp lệ hoặc không có quyền.'),{status:403})}
}
async function schema(db){await db.batch([
 db.prepare('CREATE TABLE IF NOT EXISTS studio_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)'),
 db.prepare('CREATE TABLE IF NOT EXISTS studio_versions (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, author TEXT NOT NULL, kind TEXT NOT NULL)'),
 db.prepare('CREATE TABLE IF NOT EXISTS studio_parts (version_id TEXT NOT NULL, n INTEGER NOT NULL, content TEXT NOT NULL, PRIMARY KEY(version_id,n))'),
 db.prepare('CREATE TABLE IF NOT EXISTS studio_heads (slot TEXT PRIMARY KEY, version_id TEXT NOT NULL)'),
 db.prepare('CREATE TABLE IF NOT EXISTS studio_events (id INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, page TEXT NOT NULL, source TEXT NOT NULL, device TEXT NOT NULL)'),
 db.prepare('CREATE INDEX IF NOT EXISTS studio_event_at ON studio_events(at)'),
 db.prepare("INSERT OR IGNORE INTO studio_meta(k,v) VALUES('installation',?)").bind(id())
 ])}
async function marker(db){return (await db.prepare("SELECT v FROM studio_meta WHERE k='installation'").first())?.v||''}
async function head(db,slot){return (await db.prepare('SELECT version_id FROM studio_heads WHERE slot=?').bind(slot).first())?.version_id||null}
async function version(db,vid){if(!vid)return null;const row=await db.prepare('SELECT id,created_at,author,kind FROM studio_versions WHERE id=?').bind(vid).first();if(!row)return null;const parts=await db.prepare('SELECT content FROM studio_parts WHERE version_id=? ORDER BY n').bind(vid).all();return {meta:row,state:JSON.parse(parts.results.map(x=>x.content).join(''))}}
function validate(s){
 if(!object(s)||s.format!=='VA-STUDIO-BACKUP'||s.version!==1||!object(s.visual)||!object(s.visual.edits)||!object(s.visual.layouts)||!object(s.galleries)||!object(s.portfolio)||!object(s.portfolio.profile)||!Array.isArray(s.portfolio.projects))throw Error('Tệp bản nháp không hợp lệ');
 const p=s.portfolio,profile=p.profile;
 for(const k of ['email','phone','social','portrait'])if(!string(profile[k]??''))throw Error('Hồ sơ không hợp lệ');
 if(profile.portrait&&!safeMedia(profile.portrait)||profile.social&&!safeLink(profile.social))throw Error('Liên kết hồ sơ không hợp lệ');
 const ids=new Set();
 for(const a of p.projects){if(!object(a)||!string(a.id)||!a.id||ids.has(a.id)||!string(a.title)||!Array.isArray(a.assets))throw Error('Dự án không hợp lệ');ids.add(a.id);for(const k of ['phase','category','brand','year','role','description'])if(a[k]!==undefined&&!string(a[k]))throw Error('Thuộc tính dự án không hợp lệ');if(a.audience&&!['both','fulltime','freelance'].includes(a.audience))throw Error('Đối tượng dự án không hợp lệ');for(const x of a.assets){if(!object(x)||!string(x.id)||!string(x.name)||!['image','video','youtube','drive','link'].includes(x.type)||!(['image','video'].includes(x.type)?safeMedia(x.url):safeLink(x.url)&&/^https?:\/\//i.test(x.url)))throw Error('Minh chứng không hợp lệ')}}
 for(const [route,edits] of Object.entries(s.visual.edits)){if(!/^(home|fulltime|freelance)\|(vi|en)$/.test(route)||!object(edits))throw Error('Trang không hợp lệ');for(const [sel,e] of Object.entries(edits)){if(!string(sel)||sel.length>1500||!/^#|^html\s*>/.test(sel)||!object(e)||!string(e.value)||!['text','image'].includes(e.kind)||e.kind==='image'&&!safeMedia(e.value))throw Error('Chỉnh sửa không hợp lệ')}}
 for(const [route,l] of Object.entries(s.visual.layouts)){if(!['home','fulltime','freelance'].includes(route)||!object(l)||!Array.isArray(l.order)||!Array.isArray(l.hidden)||![...l.order,...l.hidden].every(x=>string(x)&&/^[#.][\w\\-]+$/.test(x)))throw Error('Bố cục không hợp lệ')}
 if(s.visual.colors&&(!object(s.visual.colors)||!['bg','surface','heading','text','muted','accent','button','buttonText','border'].every(k=>hex(s.visual.colors[k]))))throw Error('Màu sắc không hợp lệ');
 for(const [k,g] of Object.entries(s.galleries)){if(!['field','editing','live','team'].includes(k)||!object(g))throw Error('Gallery không hợp lệ');for(const l of ['vi','en'])if(g[l]!==undefined){const v=g[l];if(!object(v)||!string(v.title)||!Array.isArray(v.desc)||!v.desc.every(string)||!Array.isArray(v.links)||!v.links.every(x=>Array.isArray(x)&&x.length===2&&string(x[0])&&safeLink(x[1])))throw Error('Nội dung gallery không hợp lệ')}if(g.photos!==undefined&&(!Array.isArray(g.photos)||!g.photos.every(x=>object(x)&&(string(x.key)&&new RegExp('^'+k+'-\\d{2}$').test(x.key)||safeMedia(x.url)))))throw Error('Ảnh gallery không hợp lệ')}
 return s;
}
async function body(req){const len=Number(req.headers.get('Content-Length')||0);if(len>LIMIT)throw Object.assign(Error('Bản lưu online tối đa 8 MB. Hãy dùng YouTube/Drive cho video dài.'),{status:413});const reader=req.body?.getReader();if(!reader)throw Error('Thiếu dữ liệu');let total=0,parts=[];while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>LIMIT){await reader.cancel();throw Object.assign(Error('Bản lưu online tối đa 8 MB.'),{status:413})}parts.push(value)}const arr=new Uint8Array(total);let off=0;for(const p of parts){arr.set(p,off);off+=p.length}return JSON.parse(new TextDecoder().decode(arr))}
async function save(db,state,author,publish,expected){const current=await head(db,'draft');if((expected??null)!==current)throw Object.assign(Error('Bản nháp online đã thay đổi. Tải bản online trước hoặc xác nhận ghi đè phiên bản mới.'),{status:409});const vid=id(),at=new Date().toISOString(),raw=JSON.stringify(state);if(utf8.encode(raw).length>LIMIT)throw Object.assign(Error('Bản lưu online tối đa 8 MB.'),{status:413});let queries=[db.prepare('INSERT INTO studio_versions VALUES(?,?,?,?)').bind(vid,at,author,publish?'published':'draft')];for(let i=0,n=0;i<raw.length;i+=CHUNK,n++)queries.push(db.prepare('INSERT INTO studio_parts VALUES(?,?,?)').bind(vid,n,raw.slice(i,i+CHUNK)));queries.push(db.prepare("INSERT INTO studio_heads VALUES('draft',?) ON CONFLICT(slot) DO UPDATE SET version_id=excluded.version_id").bind(vid));if(publish)queries.push(db.prepare("INSERT INTO studio_heads VALUES('published',?) ON CONFLICT(slot) DO UPDATE SET version_id=excluded.version_id").bind(vid));await db.batch(queries);if(current){await db.batch([db.prepare("DELETE FROM studio_parts WHERE version_id=? AND EXISTS(SELECT 1 FROM studio_versions WHERE id=? AND kind='draft') AND NOT EXISTS(SELECT 1 FROM studio_heads WHERE version_id=?)").bind(current,current,current),db.prepare("DELETE FROM studio_versions WHERE id=? AND kind='draft' AND NOT EXISTS(SELECT 1 FROM studio_heads WHERE version_id=?)").bind(current,current)])}return {id:vid,created_at:at}}
function publicState(state){
 const portfolio={...state.portfolio,public:true,studioPublished:true,projects:state.portfolio.projects.filter(p=>!p.hidden)};
 const visual=structuredClone(state.visual),hidden=state.portfolio.projects.filter(p=>p.hidden).map(p=>p.id);
 for(const edits of Object.values(visual.edits))for(const key of Object.keys(edits))if(hidden.some(id=>key.startsWith('#studio-card-'+id+'-')||key.startsWith('#studio-reel-'+id+'-')))delete edits[key];
 return {portfolio,visual,galleries:state.galleries}
}
const jsonText=x=>JSON.stringify(x).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026');
async function templateAsset(req,env){
 for(const p of ['/published-template','/published-template.html']){const res=await env.ASSETS.fetch(new Request(new URL(p,req.url),{method:'GET',redirect:'manual'}));if(res.ok&&res.headers.get('content-type')?.includes('text/html'))return res}
 throw Error('Không tìm thấy giao diện xuất bản');
}
async function publicPage(req,env,db){
 const vid=await head(db,'published');if(!vid)return null;
 const v=await version(db,vid);if(!v)return null;const state=publicState(v.state);
 const asset=await templateAsset(req,env);
 if(!asset.ok||!asset.headers.get('content-type')?.includes('text/html'))throw Error('Không tìm thấy giao diện xuất bản');
 const rewritten=new HTMLRewriter().on('#portfolio-data',{element(e){e.setInnerContent(jsonText(state.portfolio),{html:true})}}).on('#studio-published-state',{element(e){e.setInnerContent(jsonText({visual:state.visual,galleries:state.galleries}),{html:true})}}).transform(asset);
 const headers=new Headers(rewritten.headers);headers.set('Cache-Control','no-store');headers.delete('content-length');headers.delete('etag');headers.set('X-Studio-Version',vid);return new Response(req.method==='HEAD'?null:rewritten.body,{status:rewritten.status,headers})
}
async function analytics(db,req){if(req.method!=='POST'||req.headers.get('Origin')!==MAIN)return fail('Not allowed',403);const d=await req.json();const kind=['page','project','video','contact','cv'].includes(d.kind)?d.kind:null;if(!kind)return fail('Invalid event');const page=['home','fulltime','freelance','product'].includes(d.page)?d.page:'home';const source=['direct','facebook','google','other'].includes(d.source)?d.source:'other';const device=['desktop','mobile','tablet'].includes(d.device)?d.device:'desktop';await db.prepare('INSERT INTO studio_events(at,kind,page,source,device) VALUES(?,?,?,?,?)').bind(new Date().toISOString(),kind,page,source,device).run();return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}})}
async function stats(db){const since=new Date(Date.now()-30*86400000).toISOString();const [tot,days,rows]=await db.batch([db.prepare('SELECT kind,COUNT(*) n FROM studio_events WHERE at>=? GROUP BY kind').bind(since),db.prepare("SELECT date(at,'+7 hours') day,COUNT(*) n FROM studio_events WHERE at>=? AND kind='page' GROUP BY day ORDER BY day").bind(since),db.prepare('SELECT at,kind,page,source,device FROM studio_events WHERE at>=? ORDER BY at DESC LIMIT 200').bind(since)]);return {totals:tot.results,days:days.results,events:rows.results}}
async function mainCheck(db,env){try{const r=env.PUBLIC_SITE?await env.PUBLIC_SITE.fetch(new Request(MAIN+'/api/site-status',{method:'GET'})):await fetch(MAIN+'/api/site-status',{cache:'no-store'});let x;try{x=await r.json()}catch{return {ready:false,reason:'Website chính trả HTTP '+r.status+' nhưng không có JSON trạng thái.'}}if(!r.ok||x.ready!==true)return {ready:false,reason:'Worker chính chưa sẵn sàng (HTTP '+r.status+'). Kiểm tra build và binding D1.'};if(x.installation!==await marker(db))return {ready:false,reason:'Hai Worker chưa dùng chung cơ sở dữ liệu.'};return {ready:true,reason:''}}catch(e){return {ready:false,reason:'Không gọi được Worker chính: '+String(e.message||e).slice(0,180)}}}
async function mainReady(db,env){return (await mainCheck(db,env)).ready}
export default {async fetch(req,env,ctx){
 const u=new URL(req.url),path=u.pathname,admin=ADMIN_ORIGINS.has(u.origin),main=u.origin===MAIN,db=env.STUDIO_DB;
 if(admin&&['/','/index','/index.html'].includes(path)&&['GET','HEAD'].includes(req.method)){try{await authenticate(req,env);return Response.redirect(u.origin+'/studio.html',302)}catch(e){return fail(e.message,e.status||403)}}
 if(path.startsWith('/__ytthumb/'))return thumbnail.fetch(req,env,ctx);
 if(path==='/published-template.html'||path==='/published-template'||path.startsWith('/studio-backend'))return new Response('Not found',{status:404});
 if(path.startsWith('/api/')){
  try{
   if(main&&path==='/api/site-status'&&req.method==='GET'){if(!db)return json({ready:false});try{await schema(db);const t=await templateAsset(req,env);await t.body?.cancel();return json({ready:true,installation:await marker(db),published:await head(db,'published')})}catch{return json({ready:false},503)}}
   if(main&&path==='/api/track'){if(!db)return new Response(null,{status:204});if(Number(req.headers.get('Content-Length')||0)>2048)return fail('Too large',413);return await analytics(db,req)}
   if(!admin||!path.startsWith('/api/admin/'))return fail('Not found',404);
   const identity=await authenticate(req,env);
   if(req.method!=='GET'&&(req.method!=='POST'||req.headers.get('Origin')!==u.origin||!req.headers.get('Content-Type')?.startsWith('application/json')))return fail('Invalid origin or method',403);
   if(path==='/api/admin/session'&&req.method==='GET'){return json({identity,configured:!!db,logout:'/cdn-cgi/access/logout'})}
   if(!db)return fail('Chưa kết nối cơ sở dữ liệu STUDIO_DB.',503);
   await schema(db);
   if(req.method==='GET'&&path==='/api/admin/status'){const check=await mainCheck(db,env);return json({draft:await head(db,'draft'),published:await head(db,'published'),liveReady:check.ready,liveReason:check.reason})}
   if(req.method==='GET'&&path==='/api/admin/draft'){return json(await version(db,await head(db,'draft')))}
   if(req.method==='GET'&&path==='/api/admin/history'){const rows=await db.prepare("SELECT id,created_at,author FROM studio_versions WHERE kind='published' ORDER BY created_at DESC LIMIT 30").all();return json({current:await head(db,'published'),versions:rows.results})}
   if(req.method==='GET'&&path==='/api/admin/stats')return json(await stats(db));
   if(req.method==='POST'&&(path==='/api/admin/save'||path==='/api/admin/publish')){const input=await body(req),publish=path.endsWith('/publish');if(publish&&!await mainReady(db,env))return fail('Website chính chưa kết nối cùng cơ sở dữ liệu.',409);const state=validate(input.state);return json(await save(db,state,identity.email||identity.name,publish,input.expected))}
   if(req.method==='POST'&&path==='/api/admin/rollback'){if(!await mainReady(db,env))return fail('Website chính chưa sẵn sàng',409);const x=await body(req);if(x.id===null){await db.prepare("DELETE FROM studio_heads WHERE slot='published'").run();return json({ok:true})}const row=await db.prepare("SELECT id FROM studio_versions WHERE id=? AND kind='published'").bind(x.id).first();if(!row)return fail('Phiên bản không tồn tại',404);await db.prepare("INSERT INTO studio_heads VALUES('published',?) ON CONFLICT(slot) DO UPDATE SET version_id=excluded.version_id").bind(x.id).run();return json({ok:true})}
   return fail('Not found',404)
  }catch(e){return fail(e.status&&e.status<600?e.message:e.message||'Lỗi hệ thống',e.status||400)}
 }
 if(main&&db&&['/','/index.html','/index'].includes(path)&&['GET','HEAD'].includes(req.method)){try{const res=await publicPage(req,env,db);if(res)return res}catch(e){console.error('Published page fallback',e.message)}
 const base=await env.ASSETS.fetch(req);if(req.method==='GET'&&base.ok&&base.headers.get('content-type')?.includes('text/html'))return new HTMLRewriter().on('body',{element(e){e.append('<script src="/studio-track.js"></script>',{html:true})}}).transform(base);return base
 }
 return env.ASSETS.fetch(req)
}};