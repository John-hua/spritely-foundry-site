const $=id=>document.getElementById(id);
for(let i=0;i<8;i++){
 const el=document.createElementNS("http://www.w3.org/2000/svg","use");
 el.setAttribute("href",i===4?"#dot":"#mark");el.setAttribute("transform","rotate("+i*45+" 180 162)");$("ring").append(el);
}
const raw=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function openSealed(key,box){
 const bytes=typeof box==="string"?raw(box):box;
 return crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},key,bytes.slice(12))
}
const importAES=bytes=>crypto.subtle.importKey("raw",bytes,"AES-GCM",false,["decrypt"]);
async function manifest(){
 const r=await fetch("./access.json?v="+Date.now(),{cache:"no-store",signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error();return r.json()
}
function leave(){document.documentElement.style.visibility="hidden";location.replace("./?v="+Date.now())}
$("auth").onsubmit=async e=>{
 e.preventDefault();$("error").textContent="";$("submit").disabled=true;$("submit").textContent="正在验证…";
 const name=$("account").value.trim().toLowerCase(),pw=$("pass").value.trim(),enc=new TextEncoder();
 try{
 const data=await manifest();
 const bytes=await crypto.subtle.digest("SHA-512",enc.encode("spritely-v16/"+name+"/"+pw));
 const id=Array.from(new Uint8Array(bytes.slice(0,16)),v=>v.toString(16).padStart(2,"0")).join("");
 if(!Object.hasOwn(data.keys,id)){$("error").textContent="账号或密码有误，或账号尚未生效。";return}
 const key=await importAES(await openSealed(await importAES(bytes.slice(16,48)),data.keys[id]));
 $("submit").textContent="正在载入工作台…";
 const r=await fetch("./studio.bin?v="+data.version,{cache:"no-store"});
 if(!r.ok)throw Error();
 const compressed=await openSealed(key,new Uint8Array(await r.arrayBuffer()));
 const app=await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
 $("auth").reset();window.studioAccount=name;
 const css=document.createElement("style");css.textContent=app.css;document.head.querySelector('link[rel=stylesheet]').remove();document.head.append(css);
 document.body.innerHTML=app.html;
 document.title="Spritely Foundry · V1.6";
 $("signOut").onclick=()=>{if(confirm("退出将清空预览，请先保存导出结果。确定退出吗？"))leave()};
 let failures=0;
 const check=async()=>{try{const m=await manifest();failures=0;if(!Object.hasOwn(m.keys,id))leave()}catch{if(++failures>=3)leave()}};
 setInterval(check,60000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)check()});
 const script=document.createElement("script");script.src=URL.createObjectURL(new Blob([app.js],{type:"text/javascript"}));script.onload=()=>URL.revokeObjectURL(script.src);script.onerror=()=>{alert("加载失败，请刷新重试。");leave()};document.body.append(script);
 }catch(err){if($("error"))$("error").textContent="载入失败，请稍后刷新重试。建议使用新版 Chrome 或 Edge。"}
 finally{if($("submit")){$("submit").disabled=false;$("submit").textContent="登录"}}
};
