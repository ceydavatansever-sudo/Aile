/* Ailem GIF picker prototype. No external services, no account data access.
   Integration: call AilemGifPicker.open(async ({name,mime,dataUrl}) => {
     // Validate and persist using Ailem's existing encrypted media-message pipeline.
   });
   This module intentionally does not bypass the encrypted vault or relay. */
(function(){
'use strict';
const MAX_BYTES=5*1024*1024;
let dialog=null;
function close(){if(dialog){dialog.remove();dialog=null;}}
function open(onSend){
 if(typeof onSend!=='function')throw new TypeError('Ailem GIF gönderim işleyicisi gerekli');
 close();
 dialog=document.createElement('div');
 dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','GIF seçici');
 dialog.style.cssText='position:fixed;inset:0;z-index:2147483646;background:#0009;display:grid;place-items:center;padding:16px';
 const panel=document.createElement('section');
 panel.style.cssText='background:#172a2b;color:white;width:min(420px,100%);padding:20px;border-radius:18px;font:15px system-ui;box-shadow:0 20px 70px #0007';
 const title=document.createElement('h2');title.textContent='🎞️ GIF gönder';title.style.margin='0 0 12px';
 const help=document.createElement('p');help.textContent='Cihazından en fazla 5 MB boyutunda bir GIF seç. Dosya, gönder düğmesine basılana kadar yalnızca bu cihazda önizlenir.';
 const input=document.createElement('input');input.type='file';input.accept='image/gif';input.setAttribute('aria-label','GIF dosyası seç');
 const preview=document.createElement('img');preview.alt='GIF önizlemesi';preview.style.cssText='display:none;max-width:100%;max-height:260px;object-fit:contain;margin:12px auto;border-radius:12px';
 const status=document.createElement('p');status.setAttribute('role','status');status.style.minHeight='1.3em';
 const actions=document.createElement('div');actions.style.cssText='display:flex;justify-content:flex-end;gap:10px';
 const cancel=document.createElement('button');cancel.textContent='Vazgeç';cancel.type='button';
 const send=document.createElement('button');send.textContent='GIF gönder';send.type='button';send.disabled=true;
 for(const b of [cancel,send])b.style.cssText='padding:10px 14px;border:0;border-radius:9px;cursor:pointer';
 send.style.background='#30b59a';send.style.color='#092a26';
 actions.append(cancel,send);panel.append(title,help,input,preview,status,actions);dialog.append(panel);document.body.append(dialog);
 let dataUrl='',filename='',busy=false;
 input.addEventListener('change',()=>{
  dataUrl='';send.disabled=true;preview.style.display='none';preview.removeAttribute('src');
  const f=input.files&&input.files[0];if(!f)return;
  if(f.type!=='image/gif'){status.textContent='Yalnızca GIF dosyası seçebilirsin.';return;}
  if(f.size>MAX_BYTES){status.textContent='GIF 5 MB sınırını aşıyor.';return;}
  filename=f.name;
  const reader=new FileReader();
  reader.onload=()=>{if(!dialog)return;dataUrl=String(reader.result||'');if(!dataUrl.startsWith('data:image/gif;base64,')){status.textContent='GIF okunamadı.';return;}preview.src=dataUrl;preview.style.display='block';send.disabled=false;status.textContent='Gönderilmeye hazır.';};
  reader.onerror=()=>{status.textContent='GIF okunamadı.';};
  reader.readAsDataURL(f);
 });
 cancel.addEventListener('click',close);
 dialog.addEventListener('click',e=>{if(e.target===dialog&&!busy)close();});
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'&&!busy)close();});
 send.addEventListener('click',async()=>{
  if(!dataUrl||busy)return;busy=true;send.disabled=true;cancel.disabled=true;status.textContent='Gönderiliyor…';
  try{await onSend({name:filename,mime:'image/gif',dataUrl});close();}
  catch(e){status.textContent='Gönderilemedi: '+(e&&e.message?e.message:'Bilinmeyen hata');send.disabled=false;cancel.disabled=false;}
  finally{busy=false;}
 });
 input.focus();
}
window.AilemGifPicker=Object.freeze({open,close});
})();
