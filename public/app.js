const $ = (id) => document.getElementById(id);
let currentLyrics = "";

function makeLyrics(name, details, style, mood) {
  const brand = name.trim() || "Sua marca";
  const info = details.trim() || "qualidade, carinho e um atendimento especial";
  const styleHint = style.toLowerCase();
  return `♪ ${brand.toUpperCase()} — ${mood.toUpperCase()} ♪

[Introdução]
Ôôô, chegou a hora, pode acreditar!
Tem novidade boa pra você aproveitar!

[Verso 1]
Quando o assunto é ${info},
Tem um nome que você já conhece bem.
É ${brand}, pode confiar,
Uma experiência que dá gosto de lembrar!

[Refrão]
${brand}, ${brand}, vem com a gente!
Uma marca especial, sucesso pra toda gente!
${brand}, é bom demais,
Qualidade e alegria que você encontra aqui!

[Final]
Não fique de fora, venha conferir!
${brand}: a escolha certa é aqui!

[Direção musical]
Estilo: ${styleHint}.
Clima: ${mood}.
`;
}

$("generate").addEventListener("click", () => {
  const name = $("business").value;
  const details = $("details").value;
  const style = $("style").value;
  const mood = $("mood").value;
  currentLyrics = makeLyrics(name, details, style, mood);
  $("lyrics").value = currentLyrics;
  $("result").classList.remove("hidden");
  $("notice").textContent = "Rascunho criado! Revise a letra e personalize à vontade.";
  $("result").scrollIntoView({behavior:"smooth",block:"start"});
});

$("copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("lyrics").value); $("notice").textContent = "Letra copiada para a área de transferência."; }
  catch { $("lyrics").select(); document.execCommand("copy"); $("notice").textContent = "Letra copiada."; }
});

$("save").addEventListener("click", () => {
  const lyrics = $("lyrics").value.trim();
  if (!lyrics) return;
  const items = JSON.parse(localStorage.getItem("melodypro_items") || "[]");
  items.unshift({id:Date.now(),name:$("business").value.trim() || "Jingle sem nome",style:$("style").value,lyrics});
  localStorage.setItem("melodypro_items",JSON.stringify(items));
  $("notice").textContent = "Criação salva neste navegador.";
});

function renderLibrary(){
  const items = JSON.parse(localStorage.getItem("melodypro_items") || "[]");
  const root = $("libraryList");
  if (!items.length) { root.innerHTML = '<div class="empty">♫<h3>Nenhuma criação salva ainda</h3><p>Crie uma letra e salve para encontrá-la aqui.</p></div>'; return; }
  root.innerHTML = items.map(x => `<article class="library-item"><div><h3>${escapeHtml(x.name)}</h3><p>${escapeHtml(x.style)}</p></div><button data-id="${x.id}">Abrir letra</button></article>`).join("");
  root.querySelectorAll("button").forEach(btn => btn.addEventListener("click", () => {
    const item = items.find(x => x.id === Number(btn.dataset.id));
    $("lyrics").value = item.lyrics; $("result").classList.remove("hidden"); showView("create"); $("result").scrollIntoView({behavior:"smooth"});
  }));
}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function showView(view){
  ["create","library","guide","voice","samples","admin"].forEach(v => $(v+"View").classList.toggle("hidden",v!==view));
  document.querySelectorAll(".nav").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
  if(view==="library") renderLibrary();
  if(view==="admin") window.checkAdminSession?.();
}
document.querySelectorAll(".nav").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));


// Integração segura com o servidor local e a API Treblo.
$("audio").addEventListener("click", async () => {
  const lyrics = $("lyrics").value.trim();
  if (!lyrics) {
    $("notice").textContent = "Crie ou escreva uma letra antes de gerar a música.";
    return;
  }
  const btn = $("audio");
  const output = $("musicOutput");
  const statusLabel = $("musicStatus");
  btn.disabled = true;
  btn.textContent = "Gerando música...";
  output.classList.remove("hidden");
  statusLabel.textContent = "Enviando solicitação para Treblo...";
  $("notice").textContent = "A geração pode levar alguns minutos. Não feche esta página.";
  $("musicPlayer").removeAttribute("src");
  $("downloadMusic").classList.add("hidden");

  try {
    const prompt = [
      "Create a complete Brazilian Portuguese commercial jingle.",
      "Genre: " + $("style").value + ".",
      "Vocal: " + $("voice").value + ".",
      "Mood: " + $("mood").value + ".",
      "Sing clearly in Brazilian Portuguese. Catchy melody, polished studio production, memorable chorus.",
      "Use the supplied lyrics exactly. Include full instrumental accompaniment and sung vocals."
    ].join(" ");

    const start = await fetch("/api/generate", {
      method: "POST",
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify({prompt, lyrics})
    });
    const started = await start.json();
    if (!start.ok) throw new Error(started.error || "Não foi possível iniciar a geração.");
    const taskId = started.task_id;
    if (!taskId) throw new Error("A API não retornou o identificador da música.");

    statusLabel.textContent = "Música em produção...";
    let finished = false;
    const deadline = Date.now() + 6 * 60 * 1000;
    while (!finished && Date.now() < deadline) {
      const check = await fetch("/api/status/" + encodeURIComponent(taskId));
      const data = await check.json();
      if (!check.ok) throw new Error(data.error || "Erro ao consultar a geração.");
      if (data.status === "SUCCESS" && data.songUrl) {
        $("musicPlayer").src = data.songUrl;
        $("musicPlayer").load();
        $("downloadMusic").href = data.songUrl;
        $("downloadMusic").classList.remove("hidden");
        statusLabel.textContent = "Concluída!";
        $("notice").textContent = "Sua música está pronta. Você já pode ouvir e baixar.";
        finished = true;
      } else if (data.status === "FAILURE") {
        throw new Error(data.error || "A geração falhou. A Treblo informa que tarefas com falha não são cobradas.");
      } else {
        statusLabel.textContent = "Produzindo sua música: " + (data.status || "aguardando") + "...";
      }
    }
    if (!finished) throw new Error("A geração ainda não terminou. Tente consultar novamente em instantes.");
  } catch (err) {
    statusLabel.textContent = "Não foi possível concluir";
    $("notice").textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = "♫ Gerar música completa";
  }
});


// Administração, credenciais protegidas e pagamentos automáticos Mercado Pago.
let activePixOrder=null;
async function apiJson(url,options={}){const r=await fetch(url,options);const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"Falha na solicitação.");return d;}
window.checkAdminSession=async()=>{try{const d=await apiJson("/api/admin/me");$("adminLogin").classList.toggle("hidden",d.authenticated);$("adminDashboard").classList.toggle("hidden",!d.authenticated);if(d.authenticated)loadAdmin();}catch{}};
async function loadAdmin(){try{const [st,orders,mp]=await Promise.all([apiJson("/api/admin/status"),apiJson("/api/admin/orders"),apiJson("/api/admin/mercadopago")]);$("mpStatus").textContent="Treblo: "+(st.trebloConfigured?"conectada":"configure TREBLO_API_KEY no .env")+" | Mercado Pago: "+(mp.configured?"credencial salva":"aguardando Access Token");$("ordersList").innerHTML=orders.length?orders.slice().reverse().map(o=>`<div class="order-row"><span>${o.status==="approved"?"PAGO":o.status==="pending"?"AGUARDANDO PIX":escapeHtml(String(o.status).toUpperCase())}</span><b>R$ ${Number(o.amount).toFixed(2).replace(".",",")}</b><small>${escapeHtml(o.id)}</small>${o.status==="approved"?"<span>Download liberado</span>":"<span>Confirmação automática Mercado Pago</span>"}</div>`).join(""):"Nenhuma venda registrada ainda.";const el=await apiJson("/api/admin/elevenlabs");$("elevenVoiceId").value=el.voiceId||"pCiDQvKdQQYb0sqs9nxv";$("elevenMessage").textContent=el.configured?"ElevenLabs configurado. A chave não é exibida por segurança.":"ElevenLabs ainda não configurado.";
}catch(e){$("mpStatus").textContent=e.message;}}
$("adminLoginBtn").addEventListener("click",async()=>{try{await apiJson("/api/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:$("adminPassword").value})});$("adminLoginMessage").textContent="Acesso autorizado.";window.checkAdminSession();}catch(e){$("adminLoginMessage").textContent=e.message;}});
$("adminLogout").addEventListener("click",async()=>{await fetch("/api/admin/logout",{method:"POST"});window.checkAdminSession();});
$("mercadoPagoForm").addEventListener("submit",async e=>{e.preventDefault();try{const d=await apiJson("/api/admin/mercadopago",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({accessToken:$("mercadoPagoToken").value})});$("mercadoPagoToken").value="";$("mercadoPagoMessage").textContent=d.message;loadAdmin();}catch(err){$("mercadoPagoMessage").textContent=err.message;}});
$("tracksForm").addEventListener("submit",async e=>{e.preventDefault();try{const d=await apiJson("/api/admin/tracks",{method:"POST",body:new FormData(e.currentTarget)});$("tracksMessage").textContent=d.message;}catch(err){$("tracksMessage").textContent=err.message;}});
$("refreshOrders").addEventListener("click",loadAdmin);
$("buyTracks").addEventListener("click",async()=>{try{const email=$("buyerEmail").value.trim();if(!email){$("paymentMessage").textContent="Informe seu e-mail para continuar.";return;}const d=await apiJson("/api/checkout-pro/create",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,kind:"tracks"})});activePixOrder=d.orderId;window.location.href=d.checkoutUrl;}catch(e){$("paymentMessage").textContent=e.message;}});
$("copyPix").addEventListener("click",async()=>{try{await navigator.clipboard.writeText($("pixCode").value);$("paymentMessage").textContent="PIX copia e cola copiado.";}catch{$("pixCode").select();document.execCommand("copy");}});
async function loadDemos(){for(let n=1;n<=2;n++){const el=$("demoAudio"+n);if(el)el.src="/api/demos/"+n;}}loadDemos();

// Configuração administrativa e geração de comerciais/locuções ElevenLabs.
$("elevenLabsForm").addEventListener("submit",async e=>{
  e.preventDefault();
  try{
    const data=await apiJson("/api/admin/elevenlabs",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({apiKey:$("elevenApiKey").value,voiceId:$("elevenVoiceId").value})});
    $("elevenApiKey").value="";
    $("elevenMessage").textContent=data.message;
  }catch(err){$("elevenMessage").textContent=err.message;}
});
let currentAdUrl=null;
async function loadElevenVoices(search=""){const sel=$("adVoice");sel.innerHTML="<option value=\"\">Carregando biblioteca...</option>";try{const data=await apiJson("/api/voices?search="+encodeURIComponent(search));sel.innerHTML="";for(const v of data.voices||[]){const o=document.createElement("option");o.value=v.voice_id;o.textContent=`${v.name} — ${v.source==="shared"?"Biblioteca ElevenLabs":"Minha conta"}`;o.dataset.owner=v.public_owner_id||"";sel.appendChild(o);}if(!sel.options.length)sel.innerHTML="<option value=\"\">Nenhuma voz encontrada</option>";else sel.selectedIndex=0;}catch(e){sel.innerHTML="<option value=\"\">Configure ElevenLabs na Administração</option>";$("adNotice").textContent=e.message;}}
$("refreshVoices")?.addEventListener("click",()=>loadElevenVoices($("adVoiceSearch").value));
let voiceSearchTimer=null;$("adVoiceSearch")?.addEventListener("input",()=>{clearTimeout(voiceSearchTimer);voiceSearchTimer=setTimeout(()=>loadElevenVoices($("adVoiceSearch").value),450);});
loadElevenVoices();
async function selectedElevenVoice(){
  let voiceId=$("adVoice").value;
  const selected=$("adVoice").selectedOptions[0];
  if(!voiceId)throw new Error("Selecione uma voz da biblioteca ElevenLabs.");
  if(selected?.dataset.owner){
    const activated=await apiJson("/api/voices/activate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({voiceId,publicOwnerId:selected.dataset.owner})});
    voiceId=activated.voiceId;
  }
  return voiceId;
}
let previewTimer=null;
function startPreviewLimit(audio){
  const label=$("previewTimer");
  if(previewTimer)clearInterval(previewTimer);
  const update=()=>{const left=Math.max(0,30-Math.floor(audio.currentTime||0));if(label)label.textContent=`00:${String(left).padStart(2,"0")}`;if(left<=0){audio.pause();audio.currentTime=Math.min(audio.duration||30,30);if(label)label.textContent="FIM DA PRÉVIA";clearInterval(previewTimer);}};
  audio.ontimeupdate=update;audio.onplay=()=>{if(previewTimer)clearInterval(previewTimer);previewTimer=setInterval(update,250);};audio.onpause=()=>{if(previewTimer)clearInterval(previewTimer);};
}
$("generateAd").addEventListener("click",async()=>{
  const texto=$("adText").value.trim();
  if(!texto){$("adNotice").textContent="Digite o texto da propaganda.";return;}
  if(texto.length>1000){$("adNotice").textContent="Para a prévia, limite o texto a 1.000 caracteres.";return;}
  const isProduced=$("producedProduction")?.classList.contains("selected");
  const btn=$("generateAd");btn.disabled=true;btn.textContent="Gerando sua prévia...";
  $("adOutput").classList.add("hidden");
  try{
    const voiceId=await selectedElevenVoice();
    const payload={texto,voiceId,kind:isProduced?"produced":"simple",musicStyle:$("adMusicStyle").value,energy:$("adEnergy").value,includeEffects:$("adIncludeEffects")?.checked!==false,previewSeconds:30};
    const r=await fetch("/api/commercial/preview",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.error||"Falha ao gerar a prévia ElevenLabs.");}
    const blob=await r.blob();
    if(currentAdUrl)URL.revokeObjectURL(currentAdUrl);
    currentAdUrl=URL.createObjectURL(blob);
    const player=$("adPlayer");player.src=currentAdUrl;player.load();$("adOutput").classList.remove("hidden");startPreviewLimit(player);
    $("adNotice").textContent=isProduced?"Prévia produzida pronta: voz + trilha no ritmo escolhido + mixagem. Duração máxima de 30 segundos e marca-d'água sonora MÚSICA TESTE.":"Prévia simples pronta: somente voz, sem música. Duração máxima de 30 segundos e marca-d'água sonora MÚSICA TESTE.";
  }catch(err){$("adNotice").textContent=err.message;}
  finally{btn.disabled=false;btn.innerHTML="🎧 Gerar prévia grátis com marca-d'água <span>→</span>";}
});
// Confere o resultado ao retornar do Checkout Pro; o Webhook continua sendo a fonte oficial.
(async()=>{
  const params=new URLSearchParams(location.search);
  const orderId=params.get("order");
  if(!orderId || !["success","pending"].includes(params.get("checkout"))) return;
  const msg=$("paymentMessage");
  if(msg) msg.textContent="Estamos confirmando seu pagamento com o Mercado Pago...";
  for(let attempt=0;attempt<18;attempt++){
    try{
      const st=await apiJson("/api/checkout-pro/status/"+encodeURIComponent(orderId));
      if(st.paid){
        if($("downloads")){
          $("downloads").innerHTML='<a class="download-link" href="/api/download/original/1?order='+encodeURIComponent(orderId)+'">⬇ Baixar música 01</a><a class="download-link" href="/api/download/original/2?order='+encodeURIComponent(orderId)+'">⬇ Baixar música 02</a>';
          $("downloads").classList.remove("hidden");
        }
        if(msg) msg.textContent="Pagamento confirmado! Seus downloads estão liberados.";
        return;
      }
    }catch{}
    await new Promise(resolve=>setTimeout(resolve,5000));
  }
  if(msg) msg.textContent="Pagamento ainda não confirmado. Aguarde alguns instantes e atualize esta página.";
})();
