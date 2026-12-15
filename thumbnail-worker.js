// Same-origin YouTube thumbnails allow the UI to inspect and remove letterboxing.
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const match = /^\/__ytthumb\/([A-Za-z0-9_-]{11})\/(maxresdefault|sddefault|hqdefault|mqdefault|default|0|1|2|3)\.jpg$/.exec(path);
    if (!path.startsWith('/__ytthumb/')) return env.ASSETS.fetch(request);
    if (!match) return new Response('Not found', {status:404});
    if (!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed', {status:405});
    try {
      const upstream = await fetch('https://i.ytimg.com/vi/'+match[1]+'/'+match[2]+'.jpg', {
        cf: {cacheEverything:true,cacheTtl:86400}, redirect:'error'
      });
      if (!upstream.ok || !/^image\//i.test(upstream.headers.get('content-type')||'')) return new Response('Not found',{status:404});
      return new Response(request.method==='HEAD'?null:upstream.body,{headers:{
        'Content-Type':upstream.headers.get('content-type'),
        'Cache-Control':'public, max-age=86400',
        'X-Content-Type-Options':'nosniff'
      }});
    } catch { return new Response('Thumbnail unavailable',{status:502}); }
  }
};
