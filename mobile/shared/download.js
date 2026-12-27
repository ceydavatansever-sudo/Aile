// Native export adapter. Only installed into the first-party main frame.
// File bytes are passed to the native picker; never uploaded to a server.
(() => {
  if (window.__ailemNativeExport) return;
  const native = window.ailemSave || window.webkit?.messageHandlers?.ailemSave;
  if (!native || typeof native.postMessage !== 'function') return;
  const allowed = location.protocol === 'https:' && location.hostname === 'ceydavatansever-sudo.github.io' && location.pathname === '/Aile/Ailem_8_1.html';
  if (!allowed || window.top !== window) return;
  window.__ailemNativeExport = true;
  const max = 16 * 1024 * 1024;
  const blobs = new Map();
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = function(obj) {
    const url = create(obj);
    if (obj instanceof Blob && obj.size <= max) blobs.set(url, obj);
    return url;
  };
  URL.revokeObjectURL = function(url) { blobs.delete(url); return revoke(url); };
  function dataURL(blob) {
    return new Promise((resolve,reject) => {
      const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob);
    });
  }
  document.addEventListener('click', async e => {
    const a = e.target instanceof Element ? e.target.closest('a[download]') : null;
    if (!a || !/^(data:|blob:)/.test(a.href)) return;
    e.preventDefault();
    try {
      const data = a.href.startsWith('blob:') ? await dataURL(blobs.get(a.href) || (() => {throw Error('Dosya çok büyük veya tekrar oluşturulmalı.')})()) : a.href;
      const match = /^data:([\w.+\/-]+)(?:;[^,;]+)*;base64,([A-Za-z0-9+/=]+)$/i.exec(data);
      if (!match || match[2].length > Math.ceil(max/3)*4) throw Error('Mobil pilotta dosya indirme sınırı 16 MB.');
      const id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random();
      const post = v => native.postMessage(JSON.stringify(v));
      post({kind:'start',id,name:a.download || 'Ailem-dosya',mime:match[1],length:match[2].length});
      for (let i=0; i<match[2].length; i+=65536) post({kind:'part',id,base64:match[2].slice(i,i+65536)});
      post({kind:'end',id});
    } catch(err) { alert((err && err.message) || 'Dosya kaydedilemedi.'); }
  }, true);
})();

