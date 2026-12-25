import express from "express";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import os from "os";
import { spawn } from "child_process";
import { createRequire } from "module";
import QRCode from "qrcode";
import cookieSession from "cookie-session";
import multer from "multer";
import { fileURLToPath } from "url";

dotenv.config();
const app = express();
app.set("trust proxy", 1);
const PORT = Number(process.env.PORT || 3000);
const API = "https://api.treblo.com/v1";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, "public");
const USE_NETLIFY_BLOBS = process.env.NETLIFY === "true";
const PRIVATE_DIR = USE_NETLIFY_BLOBS ? path.join(os.tmpdir(), "melodypro-private") : (process.env.PRIVATE_DIR || path.join(__dirname, "private", "originals"));
const DATA_DIR = USE_NETLIFY_BLOBS ? path.join(os.tmpdir(), "melodypro-data") : (process.env.DATA_DIR || path.join(__dirname, "data"));
const ORDERS_FILE = path.join(DATA_DIR, "orders.json");
const TRACKS_FILE = path.join(DATA_DIR, "tracks.json");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const COMMERCIAL_DIR = path.join(PRIVATE_DIR, "commercials");
const UPLOAD_TMP_DIR = path.join(os.tmpdir(), "melodypro-upload");
const require = createRequire(import.meta.url);
const commercialJobs = new Map();

fs.mkdirSync(PRIVATE_DIR, {recursive:true});
fs.mkdirSync(COMMERCIAL_DIR, {recursive:true});
fs.mkdirSync(DATA_DIR, {recursive:true});
fs.mkdirSync(UPLOAD_TMP_DIR, {recursive:true});
if (!USE_NETLIFY_BLOBS) fs.mkdirSync(path.join(PUBLIC_DIR,"demos"), {recursive:true});
if (!USE_NETLIFY_BLOBS) {
  if (!fs.existsSync(ORDERS_FILE)) fs.writeFileSync(ORDERS_FILE,"[]");
  if (!fs.existsSync(TRACKS_FILE)) fs.writeFileSync(TRACKS_FILE,JSON.stringify({}));
  if (!fs.existsSync(SETTINGS_FILE)) fs.writeFileSync(SETTINGS_FILE,JSON.stringify({pixKey:"",pixName:"",pixCity:"RIO DO SUL",price:15},null,2));
}

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({extended:true}));
if (process.env.NODE_ENV === "production" && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)) {
  throw new Error("Configure SESSION_SECRET com pelo menos 32 caracteres nas variáveis de ambiente.");
}
app.use(cookieSession({
  name: "melodypro_session", keys: [process.env.SESSION_SECRET || "development-only-change-this-session-secret-123456"],
  httpOnly:true, sameSite:"lax", secure:process.env.NODE_ENV==="production", maxAge:8*60*60*1000
}));
app.use(express.static(PUBLIC_DIR));

const readJson=(file,fallback)=>{try{return JSON.parse(fs.readFileSync(file,"utf8"))}catch{return fallback}};
const writeJson=(file,data)=>fs.writeFileSync(file,JSON.stringify(data,null,2));
let blobStorePromise=null;
async function blobStore(){ if(!USE_NETLIFY_BLOBS) throw new Error("Netlify Blobs não está disponível fora do Netlify."); if(!blobStorePromise){const {getStore}=await import("@netlify/blobs");blobStorePromise=Promise.resolve(getStore("melodypro-ai",{consistency:"strong"}));} return blobStorePromise; }
async function persistentRead(key, file, fallback){
  if(USE_NETLIFY_BLOBS){ const store=await blobStore(); const value=await store.get(key,{type:"json",consistency:"strong"}); return value ?? fallback; }
  return readJson(file,fallback);
}
async function persistentWrite(key,file,value){
  if(USE_NETLIFY_BLOBS){ const store=await blobStore(); await store.setJSON(key,value); return; }
  writeJson(file,value);
}
const readOrders=async()=>{
  if(!USE_NETLIFY_BLOBS)return readJson(ORDERS_FILE,[]);
  const store=await blobStore();
  const {blobs=[]}=await store.list({prefix:"orders/"});
  const rows=await Promise.all(blobs.map(async item=>await store.get(item.key,{type:"json",consistency:"strong"})));
  return rows.filter(Boolean);
};
const writeOrders=async(value)=>{
  if(!USE_NETLIFY_BLOBS){writeJson(ORDERS_FILE,value);return;}
  const store=await blobStore();
  await Promise.all(value.map(order=>store.setJSON(`orders/${order.id}.json`,order)));
};
const readSettings=()=>persistentRead("settings.json",SETTINGS_FILE,{pixKey:"",pixName:"",pixCity:"RIO DO SUL",price:15});
const writeSettings=(value)=>persistentWrite("settings.json",SETTINGS_FILE,value);
const readTracks=()=>persistentRead("tracks.json",TRACKS_FILE,{});
const writeTracks=(value)=>persistentWrite("tracks.json",TRACKS_FILE,value);
async function saveStoredFile(key, buffer, contentType="audio/mpeg"){
  if(USE_NETLIFY_BLOBS){ const store=await blobStore(); await store.set(key,buffer,{metadata:{contentType}}); return; }
  await fs.promises.writeFile(path.join(PRIVATE_DIR,key),buffer);
}
async function loadStoredFile(key){
  if(USE_NETLIFY_BLOBS){ const store=await blobStore(); const value=await store.get(key,{type:"arrayBuffer",consistency:"strong"}); return value ? Buffer.from(value) : null; }
  const file=path.join(PRIVATE_DIR,key); return fs.existsSync(file)?await fs.promises.readFile(file):null;
}
async function savePrivateRef(relativeName, buffer){
  if(USE_NETLIFY_BLOBS){ const key=`private/${relativeName.replaceAll("\\","/")}`; const store=await blobStore(); const bytes=buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength); await store.set(key,bytes,{metadata:{contentType:"audio/mpeg"}}); return `blob:${key}`; }
  await fs.promises.mkdir(path.dirname(path.join(PRIVATE_DIR,relativeName)),{recursive:true});
  await fs.promises.writeFile(path.join(PRIVATE_DIR,relativeName),buffer); return relativeName;
}
async function loadPrivateRef(ref){
  if(!ref)return null;
  if(String(ref).startsWith("blob:"))return loadStoredFile(String(ref).slice(5));
  return loadStoredFile(String(ref));
}
async function saveUploadRef(ref, buffer, contentType="audio/mpeg"){
  if(USE_NETLIFY_BLOBS){const key=`uploads/${ref}`;const store=await blobStore();const bytes=buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength);await store.set(key,bytes,{metadata:{contentType}});return `blob:${key}`;}
  return ref;
}
function sendAudio(res,buffer,name){res.setHeader("Content-Type","audio/mpeg");res.setHeader("Content-Disposition",`attachment; filename="${name}"`);return res.send(buffer);}

const isAdmin=(req,res,next)=>req.session?.isAdmin?next():res.status(401).json({error:"Entre como administrador."});
const upload=multer({storage:multer.diskStorage({
  destination:(req,file,cb)=>cb(null,USE_NETLIFY_BLOBS?UPLOAD_TMP_DIR:(file.fieldname.startsWith("demo")?path.join(PUBLIC_DIR,"demos"):PRIVATE_DIR)),
  filename:(req,file,cb)=>cb(null,file.fieldname+"-"+Date.now()+path.extname(file.originalname).toLowerCase())
}),limits:{fileSize:35*1024*1024},fileFilter:(req,file,cb)=>cb(null,file.mimetype.startsWith("audio/"))});

function treBloHeaders(){
  if(!process.env.TREBLO_API_KEY){const e=new Error("Chave Treblo não configurada no .env.");e.status=500;throw e;}
  return {"Authorization":`Bearer ${process.env.TREBLO_API_KEY}`,"Content-Type":"application/json"};
}

// Login administrativo: a senha fica no servidor, nunca no JavaScript público.
app.post("/api/admin/login",(req,res)=>{
  const configured=process.env.ADMIN_PASSWORD;
  if(!configured)return res.status(503).json({error:"Configure ADMIN_PASSWORD nas variáveis de ambiente do servidor."});
  if(String(req.body.password||"")!==configured)return res.status(401).json({error:"Senha incorreta."});
  req.session.isAdmin=true;res.json({ok:true});
});
app.get("/api/admin/me",(req,res)=>res.json({authenticated:!!req.session.isAdmin}));
app.post("/api/admin/logout",(req,res)=>{req.session=null;res.json({ok:true});});
app.get("/api/admin/status",isAdmin,async(req,res)=>res.json({trebloConfigured:!!process.env.TREBLO_API_KEY,pix:await readSettings()}));
app.get("/api/admin/mercadopago",isAdmin,async(_req,res)=>{const cfg=await readSettings();res.json({configured:!!(cfg.mercadoPagoAccessToken||process.env.MERCADOPAGO_ACCESS_TOKEN),webhookPath:"/api/webhooks/mercadopago"});});
app.post("/api/admin/mercadopago",isAdmin,async(req,res)=>{const token=String(req.body.accessToken||"").trim();if(token&&token.length<20)return res.status(400).json({error:"Access Token parece incompleto."});const cfg=await readSettings();if(token)cfg.mercadoPagoAccessToken=token;await writeSettings(cfg);res.json({ok:true,message:"Access Token do Mercado Pago salvo no armazenamento persistente."});});
// Configuração ElevenLabs: chave guardada no servidor, acessível somente ao administrador.
app.get("/api/admin/elevenlabs",isAdmin,async(_req,res)=>{
  const cfg=await readSettings();
  res.json({configured:!!(cfg.elevenLabsApiKey||process.env.ELEVENLABS_API_KEY),
    voiceId:cfg.elevenLabsVoiceId||process.env.ELEVENLABS_VOICE_ID||"pCiDQvKdQQYb0sqs9nxv"});
});
app.post("/api/admin/elevenlabs",isAdmin,async(req,res)=>{
  const apiKey=String(req.body.apiKey||"").trim();
  const voiceId=String(req.body.voiceId||"").trim();
  if(apiKey && apiKey.length<20)return res.status(400).json({error:"A chave API parece incompleta."});
  if(!voiceId)return res.status(400).json({error:"Informe o Voice ID da sua voz."});
  const cfg=await readSettings();
  if(apiKey)cfg.elevenLabsApiKey=apiKey;
  cfg.elevenLabsVoiceId=voiceId;
  await writeSettings(cfg);
  res.json({ok:true,message:"Configuração ElevenLabs salva com segurança no servidor."});
});
// Catálogo de vozes: vozes da conta + biblioteca compartilhada ElevenLabs.
app.get("/api/voices",async(req,res)=>{try{const cfg=await readSettings();const key=cfg.elevenLabsApiKey||process.env.ELEVENLABS_API_KEY;if(!key)return res.status(503).json({error:"Configure a chave ElevenLabs na Administração."});const search=String(req.query.search||"").slice(0,80);const ownUrl=new URL("https://api.elevenlabs.io/v2/voices");ownUrl.searchParams.set("page_size","100");if(search)ownUrl.searchParams.set("search",search);const ownR=await fetch(ownUrl,{headers:{"xi-api-key":key}});const ownD=await ownR.json().catch(()=>({}));if(!ownR.ok)return res.status(502).json({error:ownD.detail?.message||ownD.detail||"Não foi possível listar as vozes da conta."});const own=(ownD.voices||[]).map(v=>({voice_id:v.voice_id,name:v.name,category:v.category||"Minha biblioteca",preview_url:v.preview_url||null,source:"account",labels:v.labels||{}}));const sharedUrl=new URL("https://api.elevenlabs.io/v1/shared-voices");sharedUrl.searchParams.set("page_size","100");if(search)sharedUrl.searchParams.set("search",search);const sharedR=await fetch(sharedUrl,{headers:{"xi-api-key":key}});const sharedD=await sharedR.json().catch(()=>({}));const shared=sharedR.ok?(sharedD.voices||[]).map(v=>({voice_id:v.voice_id,name:v.name,category:v.category||"Biblioteca ElevenLabs",preview_url:v.preview_url||null,source:"shared",public_owner_id:v.public_owner_id,labels:v.labels||{}})):[];const seen=new Set();const voices=[...own,...shared].filter(v=>v.voice_id&&!seen.has(v.voice_id)&&seen.add(v.voice_id));res.json({voices,hasMore:!!(ownD.has_more||sharedD.has_more)});}catch(e){console.error("ElevenLabs voices",e);res.status(500).json({error:"Erro ao consultar a biblioteca de vozes ElevenLabs."});}});
app.post("/api/voices/activate",async(req,res)=>{try{const {voiceId,publicOwnerId}=req.body||{};if(!/^[\w-]{5,100}$/.test(String(voiceId||"")))return res.status(400).json({error:"Voice ID inválido."});const cfg=await readSettings();const key=cfg.elevenLabsApiKey||process.env.ELEVENLABS_API_KEY;if(!key)return res.status(503).json({error:"ElevenLabs não configurado."});if(publicOwnerId){const r=await fetch(`https://api.elevenlabs.io/v1/voices/add/${encodeURIComponent(publicOwnerId)}/${encodeURIComponent(voiceId)}`,{method:"POST",headers:{"xi-api-key":key,"Content-Type":"application/json"},body:JSON.stringify({new_name:`MelodyPro ${voiceId}`,bookmarked:true})});const d=await r.json().catch(()=>({}));if(!r.ok&&r.status!==409)return res.status(502).json({error:d.detail?.message||d.detail||"Não foi possível adicionar essa voz à sua conta ElevenLabs."});res.json({voiceId:d.voice_id||voiceId});return;}res.json({voiceId});}catch(e){console.error(e);res.status(500).json({error:"Erro ao ativar voz."});}});

// Geração de locução: usa chave e Voice ID armazenados no servidor.
app.post("/api/locucao",async(req,res)=>{
  try{
    const cfg=await readSettings();
    const apiKey=cfg.elevenLabsApiKey||process.env.ELEVENLABS_API_KEY;
    const voiceId=String(req.body?.voiceId||cfg.elevenLabsVoiceId||process.env.ELEVENLABS_VOICE_ID||"pCiDQvKdQQYb0sqs9nxv").trim();
    const texto=String(req.body?.texto||"").trim();
    if(!apiKey)return res.status(503).json({error:"O administrador precisa configurar a chave API do ElevenLabs."});
    if(!texto)return res.status(400).json({error:"Digite o texto da propaganda."});
    if(texto.length>3000)return res.status(400).json({error:"O texto pode ter no máximo 3.000 caracteres."});
    const upstream=await fetch("https://api.elevenlabs.io/v1/text-to-speech/"+encodeURIComponent(voiceId)+"?output_format=mp3_44100_128",{
      method:"POST",
      headers:{"xi-api-key":apiKey,"Content-Type":"application/json","Accept":"audio/mpeg"},
      body:JSON.stringify({text:texto,model_id:"eleven_multilingual_v2"})
    });
    if(!upstream.ok){
      const detail=await upstream.text().catch(()=>"");
      console.error("ElevenLabs HTTP",upstream.status,detail.slice(0,500));
      const friendlyError=upstream.status===401
        ?"A ElevenLabs recusou a chave API (401). Confira se copiou a chave completa e atual, sem espaços, e salve novamente na Administração."
        :upstream.status===403
        ?"A chave foi reconhecida, mas não tem permissão para gerar áudio (403). Confira o acesso de Text to Speech e o plano da conta ElevenLabs."
        :upstream.status===404
        ?"Voice ID não encontrado (404). Confira o Voice ID da voz cadastrada na ElevenLabs."
        :upstream.status===422
        ?"A ElevenLabs não aceitou os dados da locução (422). Confira o Voice ID e os parâmetros da voz."
        :upstream.status===429
        ?"Limite de uso ou créditos da ElevenLabs atingidos (429). Confira o consumo e o plano da conta."
        :`Falha na ElevenLabs (HTTP ${upstream.status}). Confira a chave, o Voice ID e as permissões.`;
      return res.status(502).json({error:friendlyError});
    }
    const audio=Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type","audio/mpeg");
    res.setHeader("Content-Disposition",'attachment; filename="melodypro-locucao.mp3"');
    res.send(audio);
  }catch(e){console.error(e);res.status(500).json({error:"Erro interno ao gerar a locução."});}
});

app.post("/api/admin/pix",isAdmin,async(req,res)=>{
  const {pixKey,pixName,pixCity}=req.body||{};
  if(!String(pixKey||"").trim()||!String(pixName||"").trim())return res.status(400).json({error:"Informe a chave PIX e o nome do recebedor."});
  // Preserve all existing settings (especially the ElevenLabs API key and Voice ID).
  const cfg=await readSettings();
  cfg.pixKey=String(pixKey).trim();
  cfg.pixName=String(pixName).trim().slice(0,25);
  cfg.pixCity=String(pixCity||"RIO DO SUL").trim().slice(0,15).toUpperCase();
  cfg.price=15;
  await writeSettings(cfg);
  res.json({ok:true,message:"Dados PIX salvos sem apagar as configurações da ElevenLabs."});
});
app.get("/api/admin/orders",isAdmin,async(req,res)=>res.json(await readOrders()));
app.post("/api/admin/tracks",isAdmin,(req,res,next)=>upload.fields([
  {name:"demo1",maxCount:1},{name:"original1",maxCount:1},{name:"demo2",maxCount:1},{name:"original2",maxCount:1}
])(req,res,err=>{if(err)return res.status(400).json({error:err.message});next()}),async(req,res)=>{
  const required=["demo1","original1","demo2","original2"];
  if(required.some(k=>!req.files?.[k]?.[0]))return res.status(400).json({error:"Envie os quatro arquivos: duas demonstrações e dois originais."});
  const tracks=await readTracks();
  for(const k of required){
    const f=req.files[k][0];
    if(USE_NETLIFY_BLOBS){
      const bytes=await fs.promises.readFile(f.path);
      tracks[k]=await saveUploadRef(`${k}-${f.filename}`,bytes,f.mimetype||"audio/mpeg");
      await fs.promises.rm(f.path,{force:true});
    } else if(k.startsWith("demo")) tracks[k]="/demos/"+f.filename;
    else tracks[k]=f.filename;
  }
  await writeTracks(tracks);
  res.json({ok:true,message:"As duas faixas foram cadastradas."});
});

// Treblo: preserva os endpoints originais de geração, status e créditos.
app.post("/api/generate",async(req,res)=>{
  try{
    const {prompt,lyrics}=req.body||{};
    if(typeof prompt!=="string"||!prompt.trim())return res.status(400).json({error:"Descreva o estilo da música."});
    if(typeof lyrics!=="string"||!lyrics.trim())return res.status(400).json({error:"Informe a letra que será cantada."});
    const r=await fetch(`${API}/generations/v3`,{method:"POST",headers:treBloHeaders(),body:JSON.stringify({prompt:prompt.slice(0,14000),lyrics:lyrics.slice(0,40000),output_format:"mp3",output_bit_rate:320,enable_streaming:false})});
    const d=await r.json().catch(()=>({}));
    if(!r.ok)return res.status(r.status).json({error:d.detail||d.error||`Treblo respondeu HTTP ${r.status}.`});
    res.json(d);
  }catch(e){res.status(e.status||500).json({error:e.message||"Erro interno."});}
});
app.get("/api/status/:taskId",async(req,res)=>{
  try{
    const id=req.params.taskId;if(!/^[a-zA-Z0-9-]{10,100}$/.test(id))return res.status(400).json({error:"Identificador inválido."});
    const headers=treBloHeaders();
    const sr=await fetch(`${API}/generations/status/${encodeURIComponent(id)}?wait=30`,{headers,signal:AbortSignal.timeout(35000)});
    const sd=await sr.json().catch(()=>null);if(!sr.ok)return res.status(sr.status).json({error:sd?.detail||"Erro ao consultar status."});
    const status=typeof sd==="string"?sd:sd?.status;
    if(status==="FAILURE"){const rr=await fetch(`${API}/generations/${encodeURIComponent(id)}`,{headers});const d=await rr.json().catch(()=>({}));return res.json({status,error:d.error_message||"A geração falhou."});}
    if(status==="SUCCESS"){const rr=await fetch(`${API}/generations/${encodeURIComponent(id)}`,{headers});const d=await rr.json().catch(()=>({}));if(!rr.ok)return res.status(rr.status).json({error:d.detail||"Não foi possível obter a música."});return res.json({status,songUrl:d.song_paths?.[0]||null,lyrics:d.lyrics||null});}
    res.json({status:status||"PROCESSING"});
  }catch(e){res.status(500).json({error:e.message||"Erro ao consultar a música."});}
});
app.get("/api/credits",async(_req,res)=>{try{const r=await fetch(`${API}/credits/balance`,{headers:treBloHeaders()});res.status(r.status).json(await r.json());}catch(e){res.status(e.status||500).json({error:e.message});}});

// Mercado Pago PIX: pagamento real, webhook e verificação no servidor.
async function mpRequest(url,options={}){const cfg=await readSettings();const token=cfg.mercadoPagoAccessToken||process.env.MERCADOPAGO_ACCESS_TOKEN;if(!token){const e=new Error("Configure o Access Token do Mercado Pago na Administração.");e.status=503;throw e;}return fetch(url,{...options,headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json",...(options.headers||{})}});}
async function syncMercadoPagoPayment(paymentId){const r=await mpRequest(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`);const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||"Falha ao consultar pagamento no Mercado Pago.");const orders=await readOrders();const order=orders.find(o=>o.paymentId===String(d.id)||o.id===d.external_reference);if(!order)return null;if(Number(d.transaction_amount)!==Number(order.amount))return order;if(d.status==="approved"&&d.external_reference===order.id){order.status="approved";order.approvedAt=new Date().toISOString();order.paymentMethod="PIX Mercado Pago";order.paymentId=String(d.id);await writeOrders(orders);}else if(["rejected","cancelled","refunded","charged_back"].includes(d.status)){order.status=d.status;await writeOrders(orders);}return order;}

// Checkout Pro moderno via Orders API (/v1/orders).
async function syncMercadoPagoOrder(localOrder){
  const r=await mpRequest(`https://api.mercadopago.com/v1/orders/${encodeURIComponent(localOrder.mpOrderId)}`);
  const d=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(d.message||"Falha ao consultar order do Mercado Pago.");
  if(d.external_reference!==localOrder.id || Number(d.total_amount)!==Number(localOrder.amount)) return localOrder;
  const orders=await readOrders(); const saved=orders.find(o=>o.id===localOrder.id);
  if(!saved) return null;
  if(d.status==="processed" && d.status_detail==="accredited"){
    saved.status="approved"; saved.approvedAt=new Date().toISOString();
  } else if(["failed","canceled","expired","refunded","charged_back"].includes(d.status)){
    saved.status=d.status;
  }
  saved.mpStatus=d.status; saved.mpStatusDetail=d.status_detail;
  await writeOrders(orders); return saved;
}
app.post("/api/checkout-pro/create",async(req,res)=>{
  try{
    const email=String(req.body?.email||"").trim().toLowerCase();
    const kind=String(req.body?.kind||"tracks");
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:"Informe um e-mail válido."});
    if(!["tracks","simple-commercial","commercial"].includes(kind)) return res.status(400).json({error:"Produto inválido."});
    const cfg=await readSettings();
    if(!(cfg.mercadoPagoAccessToken||process.env.MERCADOPAGO_ACCESS_TOKEN)) return res.status(503).json({error:"Configure o Access Token de teste do Mercado Pago na Administração."});
    const amount=kind==="tracks"?15:(kind==="simple-commercial"?15:25);
    const title=kind==="tracks"?"Duas músicas originais — MelodyPro AI":kind==="simple-commercial"?"Locução simples — MelodyPro AI":"Comercial produzido — MelodyPro AI";
    const localId=crypto.randomUUID();
    const base=String(process.env.PUBLIC_BASE_URL||`${req.protocol}://${req.get("host")}`).replace(/\/$/,"");
    if(!base.startsWith("https://") && process.env.NODE_ENV==="production") return res.status(400).json({error:"Configure PUBLIC_BASE_URL com seu domínio HTTPS."});
    const payload={
      type:"online", processing_mode:"manual", capture_mode:"automatic_async",
      total_amount:amount.toFixed(2), external_reference:localId, description:title,
      payer:{email},
      items:[{title,quantity:1,unit_price:amount.toFixed(2)}],
      config:{online:{callback_url:`${base}/?checkout=return`,success_url:`${base}/?checkout=success&order=${localId}`,failure_url:`${base}/?checkout=failure&order=${localId}`,pending_url:`${base}/?checkout=pending&order=${localId}`,auto_return:"approved"}}
    };
    const r=await mpRequest("https://api.mercadopago.com/v1/orders",{
      method:"POST",headers:{"X-Idempotency-Key":localId},
      body:JSON.stringify(payload)
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok){console.error("Checkout Pro order",r.status,d);return res.status(502).json({error:d.message||d.cause?.[0]?.description||"Não foi possível criar o checkout."});}
    if(!d.id||!d.checkout_url) return res.status(502).json({error:"Mercado Pago não retornou o endereço de checkout."});
    const orders=await readOrders();
    orders.push({id:localId,mpOrderId:String(d.id),type:kind,status:"pending",amount,createdAt:new Date().toISOString(),paymentMethod:"Checkout Pro",payerEmail:email});
    await writeOrders(orders);
    res.json({orderId:localId,checkoutUrl:d.checkout_url});
  }catch(e){console.error("Checkout Pro",e);res.status(e.status||500).json({error:e.message||"Erro ao criar checkout."});}
});
app.get("/api/checkout-pro/status/:orderId",async(req,res)=>{
  const local=(await readOrders()).find(o=>o.id===req.params.orderId);
  if(!local) return res.status(404).json({error:"Pedido não encontrado."});
  if(local.mpOrderId && local.status==="pending"){
    try{await syncMercadoPagoOrder(local);}catch(e){console.error("Checkout Pro status",e.message);}
  }
  const updated=(await readOrders()).find(o=>o.id===req.params.orderId);
  res.json({status:updated?.status||"pending",paid:updated?.status==="approved"});
});

app.post("/api/payment/create",async(req,res)=>{try{const email=String(req.body?.email||"").trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({error:"Informe um e-mail válido para gerar o PIX."});const cfg=await readSettings();if(!(cfg.mercadoPagoAccessToken||process.env.MERCADOPAGO_ACCESS_TOKEN))return res.status(503).json({error:"O administrador ainda precisa configurar o Access Token do Mercado Pago."});const orderId=crypto.randomUUID();const amount=15;const payload={transaction_amount:amount,description:"Liberação das duas músicas originais — MelodyPro AI",payment_method_id:"pix",payer:{email},external_reference:orderId,notification_url:`${String(process.env.PUBLIC_BASE_URL||`${req.protocol}://${req.get("host")}`).replace(/\/$/,"")}/api/webhooks/mercadopago`};if(!payload.notification_url.startsWith("https://"))delete payload.notification_url;const r=await mpRequest("https://api.mercadopago.com/v1/payments",{method:"POST",headers:{"X-Idempotency-Key":orderId},body:JSON.stringify(payload)});const d=await r.json().catch(()=>({}));if(!r.ok){console.error("Mercado Pago create",r.status,d);return res.status(502).json({error:d.message||d.cause?.[0]?.description||"Mercado Pago não conseguiu criar o PIX. Confira as credenciais."});}const tx=d.point_of_interaction?.transaction_data;if(!tx?.qr_code)return res.status(502).json({error:"Mercado Pago não retornou o QR Code PIX."});const orders=await readOrders();orders.push({id:orderId,status:"pending",amount,createdAt:new Date().toISOString(),paymentMethod:"PIX Mercado Pago",paymentId:String(d.id),payerEmail:email});await writeOrders(orders);res.json({orderId,pixCode:tx.qr_code,qr:tx.qr_code_base64?`data:image/png;base64,${tx.qr_code_base64}`:null,ticketUrl:tx.ticket_url});}catch(e){console.error(e);res.status(e.status||500).json({error:e.message||"Não foi possível gerar o PIX."});}});
app.post("/api/commercial/payment/create",async(req,res)=>{try{const email=String(req.body?.email||"").trim().toLowerCase();const kind=String(req.body?.kind||"produced");if(!["simple","produced"].includes(kind))return res.status(400).json({error:"Tipo de produção inválido."});if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({error:"Informe um e-mail válido para gerar o PIX."});const cfg=await readSettings();if(!(cfg.mercadoPagoAccessToken||process.env.MERCADOPAGO_ACCESS_TOKEN))return res.status(503).json({error:"O administrador ainda precisa configurar o Access Token do Mercado Pago."});const orderId=crypto.randomUUID();const amount=kind==="simple"?15:25;const base=String(process.env.PUBLIC_BASE_URL||`${req.protocol}://${req.get("host")}`).replace(/\/$/,"");const description=kind==="simple"?"Locução simples sem trilha — MelodyPro AI":"Comercial produzido com voz, trilha e mixagem — MelodyPro AI";const payload={transaction_amount:amount,description,payment_method_id:"pix",payer:{email},external_reference:orderId,notification_url:`${base}/api/webhooks/mercadopago`};if(!payload.notification_url.startsWith("https://"))delete payload.notification_url;const r=await mpRequest("https://api.mercadopago.com/v1/payments",{method:"POST",headers:{"X-Idempotency-Key":orderId},body:JSON.stringify(payload)});const d=await r.json().catch(()=>({}));if(!r.ok){console.error("Mercado Pago commercial create",r.status,d);return res.status(502).json({error:d.message||d.cause?.[0]?.description||"Mercado Pago não conseguiu criar o PIX da produção."});}const tx=d.point_of_interaction?.transaction_data;if(!tx?.qr_code)return res.status(502).json({error:"Mercado Pago não retornou o QR Code PIX."});const orders=await readOrders();orders.push({id:orderId,type:kind==="simple"?"simple-commercial":"commercial",status:"pending",amount,createdAt:new Date().toISOString(),paymentMethod:"PIX Mercado Pago",paymentId:String(d.id),payerEmail:email});await writeOrders(orders);res.json({orderId,pixCode:tx.qr_code,qr:tx.qr_code_base64?`data:image/png;base64,${tx.qr_code_base64}`:null,ticketUrl:tx.ticket_url,amount,kind});}catch(e){console.error(e);res.status(e.status||500).json({error:e.message||"Não foi possível gerar o PIX da produção."});}});
app.post("/api/webhooks/mercadopago",async(req,res)=>{
  try{
    const topic=String(req.query.type||req.body?.type||req.body?.action||"").toLowerCase();
    const resourceId=String(req.query["data.id"]||req.body?.data?.id||req.body?.id||"");
    if(!resourceId)return res.sendStatus(200);
    const orders=await readOrders();
    const localOrder=orders.find(o=>o.mpOrderId===resourceId);
    if(topic.includes("order") || topic.includes("orders_v2") || localOrder){
      if(localOrder) await syncMercadoPagoOrder(localOrder);
      else return res.sendStatus(200);
    } else {
      await syncMercadoPagoPayment(resourceId);
    }
    return res.sendStatus(200);
  }catch(e){console.error("Mercado Pago webhook",e.message);return res.sendStatus(500);}
});
app.get("/api/payment/status/:orderId",async(req,res)=>{const order=(await readOrders()).find(x=>x.id===req.params.orderId);if(!order)return res.status(404).json({error:"Pedido não encontrado."});if(order.status==="pending"&&order.paymentId){try{await syncMercadoPagoPayment(order.paymentId);}catch(e){console.error("Payment status sync",e.message);}}const updated=(await readOrders()).find(x=>x.id===req.params.orderId);res.json({status:updated?.status||"pending",paid:updated?.status==="approved"});});

// Prévia gratuita para o cliente ouvir antes da compra. Limite de 30s e marca-d'água falada.
const commercialPreviewHits = new Map();
app.post("/api/commercial/preview",async(req,res)=>{
  const ip=String(req.ip||req.socket.remoteAddress||"unknown");
  const now=Date.now();const recent=(commercialPreviewHits.get(ip)||[]).filter(t=>now-t<10*60*1000);
  if(recent.length>=3)return res.status(429).json({error:"Limite de 3 prévias a cada 10 minutos. Aguarde um pouco e tente novamente."});
  recent.push(now);commercialPreviewHits.set(ip,recent);
  const cfg=await readSettings();const apiKey=cfg.elevenLabsApiKey||process.env.ELEVENLABS_API_KEY;
  const voiceId=String(req.body?.voiceId||cfg.elevenLabsVoiceId||process.env.ELEVENLABS_VOICE_ID||"").trim();
  const texto=String(req.body?.texto||"").trim();const kind=req.body?.kind==="produced"?"produced":"simple";
  const musicStyle=String(req.body?.musicStyle||"carro-som");const energy=String(req.body?.energy||"alta");
  if(!apiKey)return res.status(503).json({error:"Configure sua chave ElevenLabs na Administração antes de gerar a prévia."});
  if(!voiceId||!texto)return res.status(400).json({error:"Selecione uma voz e escreva o texto do comercial."});
  if(texto.length>1000)return res.status(400).json({error:"A prévia aceita até 1.000 caracteres."});
  let ffmpegPath=process.env.FFMPEG_PATH||"ffmpeg";try{ffmpegPath=require("ffmpeg-static")||ffmpegPath;}catch{}
  let work;
  try{
    const callEleven=async(url,body)=>{
      const response=await fetch(url,{method:"POST",headers:{"xi-api-key":apiKey,"Content-Type":"application/json","Accept":"audio/mpeg"},body:JSON.stringify(body)});
      if(!response.ok){const detail=await response.text().catch(()=>"");const err=new Error(`ElevenLabs recusou a solicitação (HTTP ${response.status}): ${detail.slice(0,220)||"verifique a chave, permissões e créditos"}`);err.status=502;throw err;}
      return Buffer.from(await response.arrayBuffer());
    };
    const voiceBuffer=await callEleven("https://api.elevenlabs.io/v1/text-to-speech/"+encodeURIComponent(voiceId)+"?output_format=mp3_44100_128",{text:texto,model_id:"eleven_multilingual_v2",voice_settings:{stability:0.38,similarity_boost:0.78,style:0.65,use_speaker_boost:true}});
    const watermarkBuffer=await callEleven("https://api.elevenlabs.io/v1/text-to-speech/"+encodeURIComponent(voiceId)+"?output_format=mp3_44100_128",{text:"MÚSICA TESTE",model_id:"eleven_multilingual_v2",voice_settings:{stability:0.55,similarity_boost:0.78,style:0.4,use_speaker_boost:true}});
    work=await fs.promises.mkdtemp(path.join(os.tmpdir(),"melodypro-preview-"));
    const voiceFile=path.join(work,"voice.mp3"),watermarkFile=path.join(work,"watermark.mp3"),musicFile=path.join(work,"music.mp3"),sfxFile=path.join(work,"impact.mp3"),outFile=path.join(work,"preview.mp3");
    await fs.promises.writeFile(voiceFile,voiceBuffer);await fs.promises.writeFile(watermarkFile,watermarkBuffer);
    const inputs=["-y","-i",voiceFile,"-i",watermarkFile];
    const musicStyles={
      "carro-som":"Brazilian street sound truck commercial, loud energetic Paraense brega melody groove, punchy electronic drums, brass synth stabs, catchy bass, instrumental only",
      tecnomelody:"Authentic Paraense tecnomelody and tecnobrega inspired instrumental, northern Brazilian melody synth lead, punchy kick, fast dance groove, bright hooks, deep bass, aparelhagem party energy, instrumental only",
      promocional:"high energy Brazilian retail promo instrumental, upbeat dance pop, punchy drums, bright synths, exciting risers, instrumental only",
      eletronica:"modern electronic dance instrumental, four on the floor beat, powerful synth bass, uplifting leads, instrumental only",
      forro:"upbeat Brazilian forro and piseiro instrumental, accordion lead, zabumba groove, triangle percussion, instrumental only",
      sertanejo:"upbeat Brazilian sertanejo universitario instrumental, acoustic guitar groove, modern drums, melodic hooks, instrumental only",
      funk:"clean upbeat Brazilian funk commercial instrumental, bouncy bass, crisp percussion, instrumental only",
      radio:"radio station promo instrumental, bold brass synths, punchy drums, short dramatic impacts, instrumental only",
      institucional:"polished uplifting corporate advertising instrumental, warm piano, soft percussion, inspiring strings, instrumental only"
    };
    if(kind==="produced"){
      const energyText={alta:"very energetic, impactful and attention grabbing",media:"balanced commercial energy",suave:"smooth, elegant and restrained"}[energy]||"very energetic and impactful";
      const prompt=`Create a fully instrumental 30-second background bed for a Brazilian Portuguese spoken commercial. Style: ${musicStyles[musicStyle]||musicStyles["carro-som"]}. Energy: ${energyText}. No singing, lyrics or speech. Strong recognizable rhythm, professional advertising sound, clear space for announcer voice, impactful intro.`;
      const music=await callEleven("https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128",{prompt,music_length_ms:30000,model_id:"music_v2_5"});
      await fs.promises.writeFile(musicFile,music);inputs.push("-i",musicFile);
      if(req.body?.includeEffects!==false){
        const fx=await callEleven("https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128",{text:"Short energetic radio advertisement opening: rising whoosh, bold bright synth brass impact and sparkling transition. No voice, no words.",duration_seconds:2.2,prompt_influence:0.55,model_id:"eleven_text_to_sound_v3"});
        await fs.promises.writeFile(sfxFile,fx);inputs.push("-i",sfxFile);
      }
    }
    // Every preview carries audible spoken watermark repeats and is hard-capped to 30 seconds.
    let filter;
    if(kind==="produced"){
      const hasFx=fs.existsSync(sfxFile);
      filter="[0:a]atrim=0:30,asetpts=PTS-STARTPTS,asplit=2[voice][voice_sc_raw];[voice_sc_raw]apad=pad_dur=30,atrim=0:30[voice_sc];[1:a]asplit=4[w0][w1][w2][w3];[w0]volume=0.92,adelay=0|0[wm0];[w1]volume=0.92,adelay=7000|7000[wm1];[w2]volume=0.92,adelay=14000|14000[wm2];[w3]volume=0.92,adelay=21000|21000[wm3];[2:a]atrim=0:30,volume=0.30[bg];[bg][voice_sc]sidechaincompress=threshold=0.025:ratio=8:attack=25:release=550[duck];[voice][duck][wm0][wm1][wm2][wm3]amix=inputs=6:duration=longest:dropout_transition=1[mix];";
      if(hasFx){filter+="[3:a]volume=0.45,adelay=250|250[fx];[mix][fx]amix=inputs=2:duration=longest:dropout_transition=1,alimiter=limit=0.96[out]";}else{filter+="[mix]alimiter=limit=0.96[out]";}
    }else{
      filter="[0:a]atrim=0:30,asetpts=PTS-STARTPTS[voice];[1:a]asplit=4[w0][w1][w2][w3];[w0]volume=0.92,adelay=0|0[wm0];[w1]volume=0.92,adelay=7000|7000[wm1];[w2]volume=0.92,adelay=14000|14000[wm2];[w3]volume=0.92,adelay=21000|21000[wm3];[voice][wm0][wm1][wm2][wm3]amix=inputs=5:duration=longest,alimiter=limit=0.96[out]";
    }
    await new Promise((resolve,reject)=>{const args=[...inputs,"-filter_complex",filter,"-map","[out]","-t","30","-codec:a","libmp3lame","-b:a","160k",outFile];const child=spawn(ffmpegPath,args,{stdio:["ignore","ignore","pipe"]});let err="";child.stderr.on("data",d=>err+=d.toString());child.on("error",reject);child.on("close",code=>code===0?resolve():reject(new Error("Falha na mixagem da prévia: "+err.slice(-700))));});
    res.setHeader("Content-Type","audio/mpeg");res.setHeader("Content-Disposition","inline; filename=melodypro-previa-teste.mp3");res.setHeader("Cache-Control","no-store");
    res.sendFile(outFile,err=>{if(work)fs.promises.rm(work,{recursive:true,force:true}).catch(()=>{});if(err&&!res.headersSent)res.status(500).end();});
  }catch(e){if(work)fs.promises.rm(work,{recursive:true,force:true}).catch(()=>{});console.error("Commercial preview",e);res.status(e.status||500).json({error:e.message||"Não foi possível criar a prévia. Confira a configuração ElevenLabs."});}
});

app.post("/api/commercial/generate-simple",async(req,res)=>{const orderId=String(req.body?.orderId||"");const order=(await readOrders()).find(o=>o.id===orderId&&o.type==="simple-commercial"&&o.status==="approved");if(!order)return res.status(402).json({error:"O PIX de R$ 15,00 ainda não foi confirmado."});if(order.generatedFile){const saved=await loadPrivateRef(order.generatedFile);if(saved)return sendAudio(res,saved,"MelodyPro_locucao_simples.mp3");}try{const cfg=await readSettings();const apiKey=cfg.elevenLabsApiKey||process.env.ELEVENLABS_API_KEY;const voiceId=String(req.body?.voiceId||cfg.elevenLabsVoiceId||process.env.ELEVENLABS_VOICE_ID||"").trim();const texto=String(req.body?.texto||"").trim();if(!apiKey)return res.status(503).json({error:"Configure a chave ElevenLabs na Administração."});if(!voiceId||!texto)return res.status(400).json({error:"Selecione uma voz e informe o texto."});if(texto.length>3000)return res.status(400).json({error:"O texto pode ter no máximo 3.000 caracteres."});const upstream=await fetch("https://api.elevenlabs.io/v1/text-to-speech/"+encodeURIComponent(voiceId)+"?output_format=mp3_44100_128",{method:"POST",headers:{"xi-api-key":apiKey,"Content-Type":"application/json","Accept":"audio/mpeg"},body:JSON.stringify({text:texto,model_id:"eleven_multilingual_v2"})});if(!upstream.ok){const detail=await upstream.text().catch(()=>"");console.error("Simple commercial TTS",upstream.status,detail.slice(0,400));return res.status(502).json({error:`Falha na locução ElevenLabs (HTTP ${upstream.status}). Confira a chave, a voz e os créditos.`});}const buffer=Buffer.from(await upstream.arrayBuffer());const fileName=`simple-${orderId}.mp3`;const generatedRef=await savePrivateRef(path.join("commercials",fileName),buffer);const orders=await readOrders();const idx=orders.findIndex(o=>o.id===orderId);if(idx>=0){orders[idx].generatedFile=generatedRef;orders[idx].generatedAt=new Date().toISOString();await writeOrders(orders);}return sendAudio(res,buffer,"MelodyPro_locucao_simples.mp3");}catch(e){console.error("Simple commercial generation",e);return res.status(500).json({error:"Não foi possível gerar a locução simples. Confira os créditos e tente novamente."});}});
app.post("/api/commercial/generate",async(req,res)=>{
  const orderId=String(req.body?.orderId||"");
  const order=(await readOrders()).find(o=>o.id===orderId&&o.type==="commercial"&&o.status==="approved");
  if(!order)return res.status(402).json({error:"O PIX de R$ 25,00 ainda não foi confirmado. A produção só começa após a aprovação do Mercado Pago."});
  if(order.generatedFile){const saved=await loadPrivateRef(order.generatedFile);if(saved)return sendAudio(res,saved,"MelodyPro_comercial_produzido.mp3");}
  if(commercialJobs.has(orderId))return res.status(409).json({error:"Este comercial já está sendo produzido. Aguarde alguns instantes e tente novamente."});
  commercialJobs.set(orderId,true);
  try{
    const cfg=await readSettings();const apiKey=cfg.elevenLabsApiKey||process.env.ELEVENLABS_API_KEY;
    const voiceId=String(req.body?.voiceId||cfg.elevenLabsVoiceId||process.env.ELEVENLABS_VOICE_ID||"").trim();
    const texto=String(req.body?.texto||"").trim();const musicStyle=String(req.body?.musicStyle||"carro-som");const energy=String(req.body?.energy||"alta");
    if(!apiKey)return res.status(503).json({error:"Configure a chave ElevenLabs na Administração."});
    if(!voiceId||!texto)return res.status(400).json({error:"Selecione uma voz e informe o texto do comercial."});
    if(texto.length>3000)return res.status(400).json({error:"O texto pode ter no máximo 3.000 caracteres."});
    const musicStyles={
      "carro-som":"Brazilian street sound truck advertisement, energetic brega melody / tecnomelody inspired instrumental, bright brass synth stabs, punchy electronic drums, catchy bass groove, celebratory retail announcement, instrumental only",
      tecnomelody:"Authentic Paraense tecnomelody / tecnobrega inspired instrumental for a loud street sound-system advertisement, northern Brazilian melody synth lead, punchy electronic kick, fast dance groove, bright brass-like synth hooks, deep bass, festive aparelhagem energy, instrumental only",
      promocional:"high energy Brazilian retail promo instrumental, upbeat dance pop, punchy drums, bright synths, exciting risers and short transitions, instrumental only",
      eletronica:"modern Brazilian electronic dance instrumental, driving four on the floor beat, powerful synth bass, uplifting leads, energetic commercial production, instrumental only",
      forro:"upbeat Brazilian forro and piseiro instrumental, accordion lead, zabumba groove, triangle percussion, festive dance rhythm, instrumental only",
      sertanejo:"upbeat Brazilian sertanejo universitario instrumental, acoustic guitar groove, modern drums, melodic guitar hooks, bright commercial mood, instrumental only",
      funk:"clean upbeat Brazilian funk commercial instrumental, bouncy bass, crisp percussion, energetic rhythmic groove, no explicit content, instrumental only",
      radio:"radio station promo jingle instrumental, bold brass synths, punchy drums, short dramatic impacts, energetic broadcast imaging, instrumental only",
      institucional:"polished uplifting corporate advertising instrumental, warm piano, modern soft percussion, inspiring strings and clean synth textures, instrumental only"
    };
    const energyText={alta:"very energetic, impactful, loud and attention grabbing",media:"balanced commercial energy with clear groove",suave:"smooth, elegant and restrained"}[energy]||"very energetic and impactful";
    const tts=await fetch("https://api.elevenlabs.io/v1/text-to-speech/"+encodeURIComponent(voiceId)+"?output_format=mp3_44100_128",{method:"POST",headers:{"xi-api-key":apiKey,"Content-Type":"application/json","Accept":"audio/mpeg"},body:JSON.stringify({text:texto,model_id:"eleven_multilingual_v2",voice_settings:{stability:0.38,similarity_boost:0.78,style:0.65,use_speaker_boost:true}})});
    if(!tts.ok){const detail=await tts.text().catch(()=>"");console.error("TTS commercial",tts.status,detail.slice(0,400));return res.status(502).json({error:`Falha na geração da voz ElevenLabs (HTTP ${tts.status}). Confira créditos, voz e permissões.`});}
    const voiceBuffer=Buffer.from(await tts.arrayBuffer());
    const estimatedSeconds=Math.min(120,Math.max(18,Math.ceil(texto.length/11)));
    const musicPrompt=`Create a fully instrumental background music bed for a Brazilian Portuguese spoken commercial. Style: ${musicStyles[musicStyle]||musicStyles["carro-som"]}. Energy: ${energyText}. No singing, no lyrics, no spoken words, no voice. Strong rhythmic identity, polished professional advertisement production. Keep a little space in the midrange for a foreground announcer voice. Build a short impactful intro and maintain a consistent groove.`;
    const music=await fetch("https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128",{method:"POST",headers:{"xi-api-key":apiKey,"Content-Type":"application/json","Accept":"audio/mpeg"},body:JSON.stringify({prompt:musicPrompt,music_length_ms:estimatedSeconds*1000,model_id:"music_v2_5"})});
    if(!music.ok){const detail=await music.text().catch(()=>"");console.error("Eleven Music",music.status,detail.slice(0,500));return res.status(502).json({error:`A ElevenLabs não liberou a criação da trilha (HTTP ${music.status}). Verifique o acesso à Music API e a cobrança/limite separado da API.`});}
    const musicBuffer=Buffer.from(await music.arrayBuffer());
    let ffmpegPath=process.env.FFMPEG_PATH||"ffmpeg";try{ffmpegPath=require("ffmpeg-static")||ffmpegPath;}catch{}
    const work=await fs.promises.mkdtemp(path.join(os.tmpdir(),"melodypro-mix-"));
    const voiceFile=path.join(work,"voice.mp3"),musicFile=path.join(work,"music.mp3"),sfxFile=path.join(work,"impact.mp3"),mixFile=path.join(work,"commercial.mp3");
    await fs.promises.writeFile(voiceFile,voiceBuffer);await fs.promises.writeFile(musicFile,musicBuffer);
    const includeEffects=req.body?.includeEffects!==false;let sfxExists=false;
    if(includeEffects){const sfx=await fetch("https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128",{method:"POST",headers:{"xi-api-key":apiKey,"Content-Type":"application/json","Accept":"audio/mpeg"},body:JSON.stringify({text:"A short, polished Brazilian retail radio commercial intro: fast rising whoosh followed by a bright energetic brass-synth impact and sparkling transition. No speech, no words, no music bed.",duration_seconds:2.5,prompt_influence:0.55,model_id:"eleven_text_to_sound_v3"})});if(!sfx.ok){const detail=await sfx.text().catch(()=>"");console.error("Eleven SFX",sfx.status,detail.slice(0,400));return res.status(502).json({error:`A ElevenLabs não liberou os efeitos sonoros (HTTP ${sfx.status}). Desmarque a opção de efeitos ou confira as permissões/créditos.`});}await fs.promises.writeFile(sfxFile,Buffer.from(await sfx.arrayBuffer()));sfxExists=true;}
    await new Promise((resolve,reject)=>{const args=["-y","-i",voiceFile,"-stream_loop","-1","-i",musicFile];if(sfxExists)args.push("-i",sfxFile);const filter=sfxExists?"[1:a]volume=0.32[bg];[bg][0:a]sidechaincompress=threshold=0.025:ratio=8:attack=25:release=550[duck];[2:a]volume=0.38,adelay=250|250[fx];[0:a][duck][fx]amix=inputs=3:duration=first:dropout_transition=2,alimiter=limit=0.96[out]":"[1:a]volume=0.32[bg];[bg][0:a]sidechaincompress=threshold=0.025:ratio=8:attack=25:release=550[duck];[0:a][duck]amix=inputs=2:duration=first:dropout_transition=2,alimiter=limit=0.96[out]";args.push("-filter_complex",filter,"-map","[out]","-codec:a","libmp3lame","-b:a","192k","-shortest",mixFile);const child=spawn(ffmpegPath,args,{stdio:["ignore","ignore","pipe"]});let err="";child.stderr.on("data",d=>err+=d.toString());child.on("error",reject);child.on("close",code=>code===0?resolve():reject(new Error("FFmpeg mix failed: "+err.slice(-1000))));});
    const fileName=`commercial-${orderId}.mp3`;const finalBuffer=await fs.promises.readFile(mixFile);const generatedRef=await savePrivateRef(path.join("commercials",fileName),finalBuffer);await fs.promises.rm(work,{recursive:true,force:true});
    const orders=await readOrders();const idx=orders.findIndex(o=>o.id===orderId);if(idx>=0){orders[idx].generatedFile=generatedRef;orders[idx].generatedAt=new Date().toISOString();await writeOrders(orders);}
    return sendAudio(res,finalBuffer,"MelodyPro_comercial_produzido.mp3");
  }catch(e){console.error("Commercial generation",e);return res.status(500).json({error:"Não foi possível finalizar a produção. Confira os créditos e permissões das APIs ElevenLabs e tente novamente."});}
  finally{commercialJobs.delete(orderId);}
});
app.get("/api/download/original/:track",async(req,res)=>{
  const orderId=String(req.query.order||"");
  const order=(await readOrders()).find(x=>x.id===orderId&&x.status==="approved"&&(!x.type||x.type==="tracks"));
  if(!order)return res.status(403).send("Download bloqueado: pagamento ainda não aprovado.");
  const key=req.params.track==="1"?"original1":req.params.track==="2"?"original2":null;
  if(!key)return res.sendStatus(404);
  const track=(await readTracks())[key];if(!track)return res.status(404).send("Arquivo original ainda não cadastrado pelo administrador.");
  if(String(track).startsWith("blob:")){const buffer=await loadStoredFile(String(track).slice(5));if(!buffer)return res.status(404).send("Arquivo original não encontrado.");return sendAudio(res,buffer,`MelodyPro_AI_original_${req.params.track}.mp3`);}
  return res.download(path.join(PRIVATE_DIR,track),`MelodyPro_AI_original_${req.params.track}.mp3`);
});
app.get("/api/demos/:track",async(req,res)=>{
  const key=req.params.track==="1"?"demo1":req.params.track==="2"?"demo2":null;
  if(!key)return res.sendStatus(404);
  const track=(await readTracks())[key];if(!track)return res.status(404).json({error:"Demonstração ainda não cadastrada."});
  if(String(track).startsWith("blob:")){const buffer=await loadStoredFile(String(track).slice(5));if(!buffer)return res.sendStatus(404);res.setHeader("Content-Type","audio/mpeg");return res.send(buffer);}
  return res.redirect(track);
});
// Exporta o Express para Netlify Functions e mantém execução local via npm start.
export { app };
if (process.env.NETLIFY !== "true" && process.env.AWS_LAMBDA_FUNCTION_NAME === undefined) {
  app.listen(PORT,()=>console.log(`MelodyPro AI em http://localhost:${PORT}`));
}
