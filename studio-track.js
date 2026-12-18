(()=>{'use strict';
if(location.hostname!=='cv.phanvietanh-ads.workers.dev')return;
const ref=document.referrer.toLowerCase(),params=new URLSearchParams(location.search);
const source=params.has('fbclid')||/facebook\.com|fb\.com/.test(ref)?'facebook':/google\./.test(ref)?'google':ref&&!(ref.startsWith(location.origin+'/'))?'other':'direct';
const device=/ipad|tablet/i.test(navigator.userAgent)?'tablet':/mobi|android|iphone/i.test(navigator.userAgent)?'mobile':'desktop';
function page(){const h=location.hash.slice(1).split('/')[0];return h==='san-pham'&&location.hash.includes('/')?'product':['fulltime','freelance'].includes(h)?h:'home'}
function send(kind){const data=JSON.stringify({kind,page:page(),source,device});try{if(navigator.sendBeacon&&navigator.sendBeacon('/api/track',new Blob([data],{type:'application/json'})))return;fetch('/api/track',{method:'POST',headers:{'Content-Type':'application/json'},body:data,keepalive:true}).catch(()=>{})}catch{}}
let last='';function visit(){const k=page()+(page()==='product'?location.hash:'');if(k===last)return;last=k;send('page')}
visit();addEventListener('hashchange',visit);
document.addEventListener('click',e=>{const t=e.target.closest?.('a,button');if(!t)return;const href=t.getAttribute('href')||'';if(t.closest('.contact-links'))send('contact');else if(/\.pdf(?:$|[?#])/i.test(href)||/download.*cv|tải.*cv/i.test(t.textContent))send('cv');else if(t.matches('.youtube-preview')||t.closest('.showcase-video-link')&&t.tagName==='BUTTON')send('video');else if(t.closest('.project-actions,.project .thumb,.work-link'))send('project')},true);
})();