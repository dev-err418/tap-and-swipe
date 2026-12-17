export const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
};

export function signIn(destination: string, pair?: string) {
  const nonce = crypto.randomUUID();
  return new Response(
    `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Versy · Sign in</title>
<link rel="icon" type="image/png" href="/community-icons/versy.png">
<style nonce="${nonce}">
:root {color-scheme: light dark}
body{margin:0;min-height:100dvh;display:grid;place-items:center;background:light-dark(#f6f6f6,#0a0a0a);color:light-dark(#171717,#fafafa);font:500 14px/20px system-ui,sans-serif}
main{text-align:center;max-width:min(360px,92vw)}
img{border-radius:24%;margin:0 auto 20px;display:block}
button{color:inherit;font:inherit;display:flex;align-items:center;gap:10px;margin:auto;padding:10px 16px;border-radius:9px;border:1px solid light-dark(#ddd,#333);background:light-dark(#fff,#171717);cursor:pointer}
button:hover{border-color:#888}button:disabled{opacity:.6}
p{font-size:13px;font-weight:400;color:light-dark(#666,#aaa)}
code{display:block;margin:6px auto 20px}
</style></head>
<body><main><img src="/community-icons/versy.png" width="48" height="48" alt="Versy">
${pair ? '<p id="pair">Browser ID<code>' + pair + "</code></p>" : ""}
<button type="button"><svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="4"/><path d="M1 21a7 7 0 0 1 13-3M19 13v8l2-2-2-2 2-2-2-2"/><circle cx="19" cy="10" r="3"/></svg><span>${pair ? "Create passkey" : "Sign in with passkey"}</span></button>
<p aria-live="polite"></p></main>
<script nonce="${nonce}">
let create=${!!pair};
const button=document.querySelector("button"), message=document.querySelector("[aria-live]");
async function post(step,data={}){
 const response=await fetch("/passkey/"+(create?"register":"login")+"/"+step,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data),redirect:"error"});
 if(!response.ok)throw Error(response.status===503?"Dashboard unavailable. Try again shortly.":create?"This browser needs an active setup approval.":"Sign-in failed. Try again with the Versy passkey.");
 return response.json();
}
button.onclick=async()=>{
 button.disabled=true;message.textContent="";
 try{
 if(!window.PublicKeyCredential?.parseCreationOptionsFromJSON)throw Error("Update your browser to use passkeys.");
 const options=await post("options");
 const key=create?await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)}):await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)});
 await post("verify",key.toJSON());
 if(create){
 create=false;document.getElementById("pair").remove();
 button.querySelector("span").textContent="Sign in with passkey";
 message.textContent="Passkey saved. Sign in to finish setup.";
 }else location.replace(${JSON.stringify(destination)});
 }catch(e){message.textContent=e.name==="Error"?e.message:"Passkey request cancelled or unavailable. Try again."}
 finally{button.disabled=false}
};
</script></body></html>`,
    {
      headers: {
        ...privateHeaders,
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
      },
    },
  );
}
