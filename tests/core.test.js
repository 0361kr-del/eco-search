import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {searchItems,weightedOrder} from '../public/js/search.js';
import {sanitize,loadArticles} from '../public/js/api.js';
const data=JSON.parse(fs.readFileSync(new URL('../public/data/fallback.json',import.meta.url)));
test('public dataset: 200 unique articles and only allowed fields',()=>{assert.equal(data.items.length,200);assert.equal(new Set(data.items.map(x=>x.id)).size,200);for(const item of data.items)assert.deepEqual(Object.keys(item).sort(),['id','title','summary','content','source','author','date','image','type','tags','keywords','feedWeight'].sort());});
test('search normalization, zero match, exact title and multiple-term ranking',()=>{
 assert.deepEqual(searchItems(data.items,'  기관  '),searchItems(data.items,'기관'));
 assert.equal(searchItems(data.items,'없는검색어123').length,0);
 assert.equal(searchItems(data.items,data.items[0].title)[0].id,data.items[0].id);
 assert.ok(searchItems(data.items,'기관').length>0);
 assert.ok(searchItems(data.items,'방광염').length>0);
 assert.ok(searchItems(data.items,'예방법').length>0);
 assert.ok(searchItems(data.items,'폐렴').length>0);
 assert.ok(data.items.every(item=>item.content.length>=240));
 const base={summary:'',tags:[],keywords:[]};
 assert.deepEqual(searchItems([{...base,id:'b',title:'산호'},{...base,id:'a',title:'산호 바다'}],'산호 바다').map(x=>x.id),['a','b']);
 assert.equal(searchItems([{...base,id:'c',title:'기록',content:'산호'}],'산호').length,0);
});
test('weighted sampling has no repeats and favors higher weights',()=>{
 let seed=13;const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
 assert.equal(new Set(weightedOrder(data.items,random).map(x=>x.id)).size,200);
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

test('body unit: four organs, readable sourced text and useful keyword coverage',()=>{
 assert.equal(new Set(data.items.map(x=>x.title)).size,200);
 assert.equal(new Set(data.items.map(x=>x.content)).size,200);
 for(const organ of ['소화기관','순환기관','호흡기관','배설기관']){
  assert.equal(data.items.filter(x=>x.tags.includes(organ)).length,50);
  assert.ok(searchItems(data.items,organ).length>=50);
  assert.ok(searchItems(data.items,organ)[0].tags.includes(organ));
 }
 for(const x of data.items){
  const body=x.content.split('\n\n참고 자료:')[0];
  assert.equal(body.split('\n\n').length,3);assert.ok(body.length>=450);
  assert.ok(x.content.includes('https://'));assert.equal(x.date,'2026-12-08');
  assert.ok(x.content.includes('원자료의 발표일이 아닙니다'));assert.ok(x.source.includes('자료 재구성'));
  assert.ok(x.tags.length>=8);assert.ok(!x.content.includes('teacherCategory'));
 }
 for(const [query,topic] of [['소화불량','소화 불량'],['방광염 예방','방광염'],['폐렴 증상','폐렴'],['맹장염','충수염'],['축농증','부비동염'],['신장','만성 콩팥병'],['기관지','천식'],['심장병','관상동맥 질환']]){
  assert.ok(searchItems(data.items,query).slice(0,20).some(x=>x.tags.includes(topic)),query);
 }
 assert.deepEqual(searchItems(data.items,'#방광염'),searchItems(data.items,'방광염'));
});
test('body unit keeps important medical distinctions',()=>{
 const group=topic=>data.items.filter(x=>x.tags.includes(topic));
 assert.ok(group('선천성 심장병').every(x=>x.content.includes('생활 습관으로 미리 막을 수는 없다')));
 assert.ok(group('만성 콩팥병').every(x=>x.content.includes('물을 무조건 많이')));
 assert.ok(group('야뇨증').every(x=>x.content.includes('벌을 주거나 놀리면 안 된다')));
 assert.ok(group('감기').every(x=>x.content.includes('항생제')));
 assert.ok(group('충수염').every(x=>x.content.includes('알려져 있지 않다')));
});
