// Coordinates are in unrotated PDF user space. Convert to metres only after
// checking the complete footprint, so shared borders and holes round just once.
export const distance = ([x,y], [u,v]) => Math.hypot(u-x,v-y);
const cross = ([x,y], [u,v], [a,b]) => (u-x)*(b-y) - (v-y)*(a-x);
const dot = ([x,y],[u,v]) => x*u+y*v;
const vector = ([a,b]) => [b[0]-a[0],b[1]-a[1]];
const edges = points => points.map((p,i)=>[p,points[(i+1)%points.length]]);
const positive = value => Number.isFinite(value) && value>0;

export function checkCalibration(first,second) {
  const a = distance(...first.points), b = distance(...second.points);
  if (![first.metres,second.metres,a,b].every(positive)) return 'length';
  if (Math.abs(dot(vector(first.points),vector(second.points))) > 0.5*a*b) return 'angle';
  const left = first.metres*b, right = second.metres*a;
  if (![left,right].every(positive) || Math.abs(left-right)>0.01*Math.min(left,right)) return 'scale';
  return null;
}

function intersects([a,b],[c,d], strict=false) {
  for (const i of [0,1]) {
    if (Math.max(a[i],b[i]) < Math.min(c[i],d[i]) ||
        Math.max(c[i],d[i]) < Math.min(a[i],b[i])) return false;
  }
  const u = cross(a,b,c)*cross(a,b,d), v = cross(c,d,a)*cross(c,d,b);
  return strict ? u<0 && v<0 : u<=0 && v<=0;
}

function simpleArea(points) {
  const n = points.length;
  if (n<3 || n>32) return 0;
  let sum = 0;
  for (let i=0; i<n; i++) {
    const a = points[i], b = points[(i+1)%n], c = points[(i+2)%n];
    if (!distance(a,b) || (!cross(a,b,c) && dot(vector([a,b]),vector([b,c]))<0)) return 0;
    for (let j=i+2; j<n; j++) {
      if (i===0 && j===n-1) continue;
      if (intersects([a,b],[points[j],points[(j+1)%n]])) return 0;
    }
    sum += cross(points[0],a,b);
  }
  return Math.abs(sum)/2;
}

// Interior spans on the horizontal line y, paired left to right.
function cuts(ring,y) {
  const xs = [];
  for (const [[x1,y1],[x2,y2]] of ring) {
    if ((y1>y)!==(y2>y)) xs.push(x1+(y-y1)*(x2-x1)/(y2-y1));
  }
  return xs.sort((a,b)=>a-b);
}

function overlap(a,b) {
  // With no proper crossing, overlap is constant between successive vertex
  // ordinates. This also catches coincident and reversed rings. Shared edges
  // alone between neighbouring outer areas have no positive interior span.
  if (a.some(edge=>b.some(other=>intersects(edge,other,true)))) return true;
  const ys = [...new Set([...a,...b].map(([p])=>p[1]))].sort((x,y)=>x-y);
  for (let k=1;k<ys.length;k++) {
    const y = (ys[k-1]+ys[k])/2;
    const left = cuts(a,y), right = cuts(b,y);
    for (let i=0;i<left.length;i+=2)
      for (let j=0;j<right.length;j+=2)
        if (left[i]<right[j+1] && right[j]<left[i+1]) return true;
  }
  return false;
}

export function footprint(points,rings=[]) {
  if (!Array.isArray(rings) || rings.length>15) return {error:'limit'};
  const outer = [], holes = [];
  let total = 0;
  for (const ring of [{type:'area',points},...rings]) {
    const size = simpleArea(ring.points);
    if (!positive(size)) return {error:'shape'};
    const boundary = edges(ring.points);
    if (ring.type==='area') {
      if (outer.some(o=>overlap(o,boundary))) return {error:'overlap'};
      outer.push(boundary);
      total += size;
    } else if (ring.type==='hole') {
      const [x,y] = ring.points[0];
      const inside = outer.some(o=>
        !o.some(edge=>boundary.some(other=>intersects(edge,other))) &&
        cuts(o,y).filter(value=>value>x).length%2===1);
      if (!inside) return {error:'outside'};
      if (holes.some(h=>overlap(h,boundary))) return {error:'holes'};
      holes.push(boundary);
      total -= size;
    } else return {error:'shape'};
  }
  return positive(total) ? {area:total} : {error:'shape'};
}
