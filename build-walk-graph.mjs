// OSM 길 데이터(Overpass JSON) -> campus-walk.json (걷는 길 그래프)
// 사용: node build-walk-graph.mjs <길.json> <건물·물.json> <출력.json>
// 원본 질의: way["highway"](35.952,126.936,35.986,126.979);out body geom;   © OpenStreetMap contributors (ODbL)
// 건물·물 질의(bbox 35.962,126.949,35.977,126.968): way["building"], relation["building"], way["natural"="water"]; out body geom;
import fs from 'node:fs';

const [,, src, blocksSrc, dst] = process.argv;
const osm = JSON.parse(fs.readFileSync(src, 'utf8'));

const WALK = new Set(['footway','path','pedestrian','steps','living_street','residential','service','track','unclassified',
  'tertiary','tertiary_link','secondary','secondary_link','primary','primary_link','cycleway','corridor','crossing','road']);
const NO = new Set(['no','private']);
const YES = new Set(['yes','designated','permissive']);

let dropped = {};
const drop = (why)=>{ dropped[why] = (dropped[why] || 0) + 1; return false; };
const ways = osm.elements.filter(w=>{
  const t = w.tags || {};
  if(w.type !== 'way' || !w.nodes || w.nodes.length < 2) return drop('shape');
  if(!WALK.has(t.highway)) return drop('type:' + t.highway);
  if(t.foot && !YES.has(t.foot) && NO.has(t.foot)) return drop('foot=' + t.foot);
  if(NO.has(t.access) && !YES.has(t.foot)) return drop('access=' + t.access);
  return true;
});

// 노드 좌표와 연결
const pos = new Map(), adj = new Map();
for(const w of ways) w.nodes.forEach((id, i)=>{
  pos.set(id, w.geometry[i]);
  if(!adj.has(id)) adj.set(id, []);
  if(i){ adj.get(id).push(w.nodes[i-1]); adj.get(w.nodes[i-1]).push(id); }
});

// 가장 큰 덩어리만 남긴다(끊긴 길에 붙으면 길을 못 찾으므로)
const comp = new Map(); const sizes = [];
for(const s of adj.keys()){
  if(comp.has(s)) continue;
  const c = sizes.length, stack = [s]; comp.set(s, c); let n = 0;
  while(stack.length){ const v = stack.pop(); n++; for(const u of adj.get(v)) if(!comp.has(u)){ comp.set(u, c); stack.push(u); } }
  sizes.push(n);
}
const main = sizes.indexOf(Math.max(...sizes));
const keep = ways.filter(w=> comp.get(w.nodes[0]) === main);

// 정수 차분으로 압축: n = [위도차, 경도차, ...] (1e-6도), w = [[노드번호, 번호차...], ...]
const index = new Map(); const n = []; let pa = 0, po = 0;
const w = keep.map(way=>{
  let prev = 0;
  return way.nodes.map(id=>{
    if(!index.has(id)){
      index.set(id, index.size);
      const a = Math.round(pos.get(id).lat*1e6), o = Math.round(pos.get(id).lon*1e6);
      n.push(a - pa, o - po); pa = a; po = o;
    }
    const i = index.get(id), d = i - prev; prev = i; return d;
  });
});
// 건물·물 외곽선: 길까지 걸어 나갈 때 가로지르면 안 되는 곳. b = [[위도, 경도, 위도차, 경도차, ...], ...] (1e-5도)
const rings = JSON.parse(fs.readFileSync(blocksSrc, 'utf8')).elements.flatMap(e=>{
  const t = e.tags || {};
  if(!(t.building && t.building !== 'roof') && t.natural !== 'water') return [];
  return e.type === 'way' ? [e.geometry] : (e.members || []).filter(m=> m.role === 'outer').map(m=> m.geometry);
}).filter(g=> g && g.length > 3);
const b = rings.map(g=>{
  let a = 0, o = 0;
  return g.flatMap(p=>{ const x = Math.round(p.lat*1e5), y = Math.round(p.lon*1e5), d = [x - a, y - o]; a = x; o = y; return d; });
});
fs.writeFileSync(dst, JSON.stringify({
  source:'© OpenStreetMap contributors (ODbL 1.0)', date:osm.osm3s.timestamp_osm_base.slice(0, 10), n, w, b
}));
console.log({ways:osm.elements.length, used:ways.length, kept:keep.length, nodes:index.size,
  components:sizes.length, otherNodes:sizes.reduce((a, b)=>a + b, 0) - sizes[main], dropped, bytes:fs.statSync(dst).size});
// 캠퍼스 안에서 버려진 조각 확인용
for(const way of ways) if(comp.get(way.nodes[0]) !== main){
  const g = way.geometry[0];
  if(g.lat > 35.963 && g.lat < 35.976 && g.lon > 126.951 && g.lon < 126.9665)
    console.log('campus piece dropped', way.id, way.tags.highway, way.tags.name || '', g.lat, g.lon, 'nodes', way.nodes.length);
}
