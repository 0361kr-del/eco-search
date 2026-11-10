import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {searchItems,weightedOrder} from '../public/js/search.js';
import {sanitize,loadArticles} from '../public/js/api.js';
const data=JSON.parse(fs.readFileSync(new URL('../public/data/fallback.json',import.meta.url)));
test('public dataset: 100 unique articles and only allowed fields',()=>{assert.equal(data.items.length,100);assert.equal(new Set(data.items.map(x=>x.id)).size,100);for(const item of data.items)assert.deepEqual(Object.keys(item).sort(),['id','title','summary','content','source','author','date','image','type','tags','keywords','feedWeight'].sort());});
test('search normalization, zero match, exact title and multiple-term ranking',()=>{
 assert.deepEqual(searchItems(data.items,'  자원  '),searchItems(data.items,'자원'));
 assert.equal(searchItems(data.items,'없는검색어123').length,0);
 assert.equal(searchItems(data.items,data.items[0].title)[0].id,data.items[0].id);
 assert.ok(searchItems(data.items,'자원').length>0);
 assert.ok(searchItems(data.items,'물부족').length>0);
 assert.ok(searchItems(data.items,'매장량').length>0);
 assert.ok(searchItems(data.items,'철광석').length>0);
 assert.ok(data.items.every(item=>item.content.length>=240));
 const base={summary:'',tags:[],keywords:[]};
 assert.deepEqual(searchItems([{...base,id:'b',title:'산호'},{...base,id:'a',title:'산호 바다'}],'산호 바다').map(x=>x.id),['a','b']);
 assert.equal(searchItems([{...base,id:'c',title:'기록',content:'산호'}],'산호').length,0);
});
test('weighted sampling has no repeats and favors higher weights',()=>{
 let seed=13;const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
 assert.equal(new Set(weightedOrder(data.items,random).map(x=>x.id)).size,100);
 let wins=0;for(let i=0;i<2000;i++)if(weightedOrder([{id:'high',feedWeight:10},{id:'low',feedWeight:1}],random)[0].id==='high')wins++;
 assert.ok(wins>1700&&wins<1900);
});
test('payload validation rejects invalid IDs and excludes extra properties',()=>{
 assert.throws(()=>sanitize({error:'NO',items:[]}));assert.throws(()=>sanitize({items:[data.items[0],data.items[0]]}));
 assert.equal('secret' in sanitize({items:[{...data.items[0],secret:'private'}]})[0],false);
});
function gas(rows,fail=false){
 const map=new Map();let reads=0;const cache={get:k=>map.get(k)||null,getAll:ks=>Object.fromEntries(ks.filter(k=>map.has(k)).map(k=>[k,map.get(k)])),put:(k,v)=>map.set(k,v),putAll:o=>Object.entries(o).forEach(([k,v])=>map.set(k,v)),remove:k=>map.delete(k)};
 const ctx={console,CacheService:{getScriptCache:()=>cache},LockService:{getScriptLock:()=>({waitLock(){},hasLock:()=>true,releaseLock(){}})},Session:{getScriptTimeZone:()=> 'Asia/Seoul'},Utilities:{getUuid:()=> 'test',formatDate:()=> '2025-01-01'},SpreadsheetApp:{getActiveSpreadsheet:()=>({getSheetByName:()=>({getDataRange:()=>({getValues:()=>{reads++;if(fail)throw Error('secret spreadsheet id');return rows.map(r=>[...r]);}})})})},ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({text,setMimeType(){return this;}})}};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync(new URL('../apps-script/Code.gs',import.meta.url),'utf8'),ctx);return {ctx,map,reads:()=>reads};
}
const headers=['id','title','summary','content','source','author','date','image','type','tags','keywords','published','feedWeight','teacherCategory','difficulty','privateNotes'];
const row=(id,published)=>headers.map(k=>({id,title:'Title',published,tags:'산호, 바다',keywords:'CO2',teacherCategory:'SECRET_CATEGORY',difficulty:'SECRET_DIFFICULTY',privateNotes:'SECRET_NOTE',feedWeight:8,content:'본문'.repeat(14000)})[k]??'');
test('server allowlist, unpublished rows, cached requests, chunk eviction',()=>{
 const env=gas([headers,row('1',true),row('2','FALSE'),row('3','TRUE')]);
 const result=env.ctx.doGet().text;assert.equal(JSON.parse(result).items.length,2);assert.ok(!result.includes('SECRET'));assert.ok(!result.includes('teacherCategory'));assert.ok(!result.includes('difficulty'));
 assert.deepEqual(JSON.parse(result).items[0].tags,['산호','바다']);assert.equal(env.ctx.doGet().text,result);assert.equal(env.reads(),1);
 const part=[...env.map.keys()].find(k=>k.includes(':test:'));env.map.delete(part);env.ctx.doGet();assert.equal(env.reads(),2);
 env.ctx.clearArticleCache();env.ctx.doGet();assert.equal(env.reads(),3);
});
test('server errors are generic and do not leak private details',()=>{const env=gas([headers,row('1',true)],true);assert.deepEqual(JSON.parse(env.ctx.doGet().text),{error:'DATA_UNAVAILABLE'});});
test('duplicate ids and missing headers fail closed',()=>{
 for(const rows of [[headers,row('1',true),row('1',true)],[['id'],['1']]])assert.deepEqual(JSON.parse(gas(rows).ctx.doGet().text),{error:'DATA_UNAVAILABLE'});
});
test('client fallback, strict errors and timeout',async()=>{
 const original=globalThis.fetch;const config={API_URL:'https://api.example',FALLBACK_URL:'fallback',ALLOW_FALLBACK:true,REQUEST_TIMEOUT_MS:10};
 try{
 globalThis.fetch=async url=>{if(url===config.API_URL)throw Error('offline');return {ok:true,json:async()=>data};};
 assert.equal((await loadArticles(config)).mode,'fallback');await assert.rejects(()=>loadArticles({...config,ALLOW_FALLBACK:false}));
 globalThis.fetch=async()=>({ok:true,json:async()=>({items:[]})});assert.equal((await loadArticles(config)).mode,'live');
 globalThis.fetch=async(url,{signal})=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout'))));await assert.rejects(()=>loadArticles({...config,ALLOW_FALLBACK:false}));
 }finally{globalThis.fetch=original;}
});

test('resource unit has 100 sourced articles and discoverable quantitative evidence',()=>{
 assert.equal(new Set(data.items.map(x=>x.title)).size,100);
 assert.equal(new Set(data.items.map(x=>x.content)).size,100);
 for(const tag of ['철','구리','석유','석탄','물','나무','리튬','니켈','코발트','흑연','희토류','인','칼륨','알루미늄','헬륨','은','모래','천연가스','토양','금','아연','주석','납','망간','텅스텐'])assert.ok(data.items.some(x=>x.tags.includes(tag)),tag);
 for(const x of data.items){const body=x.content.split('\n\n참고 자료:')[0];assert.equal(body.split('\n\n').length,3);assert.ok(body.length>=350);assert.ok(x.content.includes('https://'));assert.ok(x.date ? x.content.includes(x.date) : x.content.includes('발표·갱신일: 표시 없음'));assert.ok(x.source.includes('자료 재구성'));assert.ok(x.tags.length>=6);assert.ok(!x.content.includes('teacherCategory'));}
 for(const [query,id]of [['철광석','resource-001'],['구리','resource-005'],['원유','resource-009'],['물부족','resource-016'],['목재','resource-022'],['배터리원료','resource-026'],['인광석','resource-037'],['도시가스','resource-049']])assert.ok(searchItems(data.items,query).some(x=>x.id===id),query);
 assert.equal(searchItems(data.items,'자원부족').length,100);
 assert.deepEqual(searchItems(data.items,'#자원부족'),searchItems(data.items,'자원부족'));
});

test('new evidence preserves conditions, units and missing publication dates',()=>{
 const byId=Object.fromEntries(data.items.map(x=>[x.id,x]));
 for(const id of ['051','053','057','059','061','062','063','066','069','071','073','075','077','078','079','081','083','085']){const body=byId['resource-'+id].content.split('참고 자료:')[0];assert.match(body,/조건|고정|가정|놓은|않는다는/);assert.match(body,/아니|않|확정/);}
 assert.match(byId['resource-055'].content,/미국 생산량이 빠져/);
 assert.match(byId['resource-068'].content,/자료를 제시할 수 없/);
 assert.equal(byId['resource-089'].date,'');assert.equal(byId['resource-090'].date,'');
 assert.match(byId['resource-100'].content,/2026년 11월 1일/);
 assert.equal(searchItems(data.items,'자원의 유한성').length,100);
});
