// ЛапМост API. All database access goes through this function after Telegram initData validation.
// Never expose BOT_TOKEN or SUPABASE_SERVICE_ROLE_KEY to the browser or GitHub.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type Body = { action: string; record?: RecordInput; id?: string; status?: string; reason?: string; pet_id?: string; event?: string };
type RecordInput = { id: string; kind: "pet" | "application"; status: "draft" | "pending"; data: Record<string, unknown> };
type DbRecord = { id: string; owner_id: string; kind: string; status: string; pet_id: string | null; payload: Record<string, unknown>; updated_at?: string };
class HttpError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }

const enc = new TextEncoder();
const BOT_TOKEN = Deno.env.get("BOT_TOKEN") || "";
const ADMINS = new Set((Deno.env.get("ADMIN_IDS") || "").split(",").map(x => x.trim()).filter(Boolean));
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const APP_ORIGIN = Deno.env.get("APP_ORIGIN") || "https://kqatte.github.io";
const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {auth: {persistSession: false, autoRefreshToken: false}});

function cors(origin: string) {
  return {
    "Access-Control-Allow-Origin": origin === APP_ORIGIN ? APP_ORIGIN : APP_ORIGIN,
    "Access-Control-Allow-Headers": "content-type,x-telegram-init-data",
    "Access-Control-Allow-Methods": "POST,OPTIONS",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  };
}
function json(value: unknown, status: number, origin: string): Response {
  return new Response(JSON.stringify(value), {status, headers: {...cors(origin), "Content-Type": "application/json; charset=utf-8"}});
}
function isUuid(value: unknown): value is string { return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value); }
async function hmac(keyBytes: Uint8Array, value: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", keyBytes, {name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC",key,value));
}
function safeEqual(a: string, b: string): boolean {
  if(a.length !== b.length) return false;
  let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
async function telegramUser(initData: string): Promise<string> {
  if (!BOT_TOKEN) throw new HttpError(503,"Telegram-авторизация еще не настроена.");
  if (!initData || initData.length>10000) throw new HttpError(401,"Откройте ЛапМост через Telegram.");
  const params=new URLSearchParams(initData);
  const given=params.get("hash")||"";
  const authDate=Number(params.get("auth_date"));
  const now=Math.floor(Date.now()/1000);
  if (!/^[0-9a-f]{64}$/i.test(given) || !Number.isInteger(authDate) || authDate>now+60 || now-authDate>86400) throw new HttpError(401,"Сессия Telegram устарела. Откройте приложение заново.");
  const data=[...params.entries()].filter(([k])=>k!=="hash").sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+"="+v).join("\n");
  const secret=await hmac(enc.encode("WebAppData"),enc.encode(BOT_TOKEN));
  const signature=await hmac(secret,enc.encode(data));
  const expected=[...signature].map(b=>b.toString(16).padStart(2,"0")).join("");
  if(!safeEqual(given.toLowerCase(),expected))throw new HttpError(401,"Ошибка проверки Telegram-авторизации.");
  let tgUser: {id?: number | string};
  try {tgUser=JSON.parse(params.get("user")||"");} catch {throw new HttpError(401,"Не удалось определить пользователя Telegram.");}
  if(!tgUser.id || !/^\d+$/.test(String(tgUser.id)))throw new HttpError(401,"Не удалось определить пользователя Telegram.");
  return String(tgUser.id);
}
function must(value: unknown, name: string) {if(value===null||value===undefined||value===""||value===false)throw new HttpError(400,"Заполните поле: "+name);}
function checkPayload(data: unknown, kind: string) {
  if(!data || typeof data!=="object" || Array.isArray(data))throw new HttpError(400,"Некорректная анкета");
  const x=data as Record<string, unknown>;
  if(JSON.stringify(x).length>2_500_000)throw new HttpError(413,"Данные анкеты слишком большие");
  const photos=x.photos;
  if(photos!==undefined){
    if(!Array.isArray(photos)||photos.length>5||photos.some(p=>typeof p!=="string"||p.length>420000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p)))throw new HttpError(400,"Не более 5 фотографий JPEG по 300 КБ.");
  }
  for(const [k,v] of Object.entries(x)){
    if(typeof v==="string"&&k!=="photos"&&v.length>3000)throw new HttpError(400,"Слишком длинное значение поля: "+k);
  }
  if(kind==="application" && !isUuid(x.pet_id))throw new HttpError(400,"Не выбран питомец");
  return x;
}
function validateSubmit(kind: string, data: Record<string, unknown>) {
  const required = kind==="pet"
    ? ["name","species","city","role","mode","authority","contact"]
    : ["pet_id","name","city","housing","experience","contact","adult"];
  for(const key of required)must(data[key],key);
  if(kind==="pet" && !["Владелец","Родственник или близкий","Нашедший питомца"].includes(String(data.role)))throw new HttpError(400,"Некорректная роль");
  if(kind==="pet" && !["Временный уход","Постоянный дом"].includes(String(data.mode)))throw new HttpError(400,"Некорректный тип помощи");
  if(kind==="pet" && data.authority!==true)throw new HttpError(400,"Подтвердите полномочия");
  if(kind==="application" && data.adult!==true)throw new HttpError(400,"Анкеты доступны только совершеннолетним");
}
function checkDb(error: {message?:string}|null) {if(error){console.error("Database failure",error);throw new HttpError(503,"Временная ошибка хранения данных. Попробуйте позже.");}}
function sanitized(row: DbRecord) {
  const excluded=new Set(["reason","contact","role","authority","adult","moderation_note"]);
  const data=Object.fromEntries(Object.entries(row.payload||{}).filter(([k])=>!excluded.has(k)));
  return {id:row.id,kind:"pet",status:row.status,data};
}
function owned(row: DbRecord,role: string) {return {id:row.id,kind:row.kind,status:row.status,owner_id:row.owner_id,viewer_role:role,data:row.payload};}
async function getRecord(id: string): Promise<DbRecord | null> {
  const {data,error}=await supabase.from("records").select("*").eq("id",id).maybeSingle();
  checkDb(error); return (data as DbRecord|null);
}

const ANALYTICS_EVENTS = new Set(["app_open","catalog_view","pet_view","favorite_add","application_start"]);
async function actionTrack(event: string) {
  // This table contains only counters, never a Telegram ID, IP or profile details.
  if(!ANALYTICS_EVENTS.has(event))throw new HttpError(400,"Неизвестный тип события");
  const {error}=await supabase.rpc("lapmost_count_event",{p_event:event});
  checkDb(error);
  return {ok:true};
}
async function adminStats() {
  // Called exclusively for a verified Telegram ID in ADMIN_IDS; no individual activity is returned.
  const count = async (kind:string, status?:string, after?:string)=>{
    let q=supabase.from("records").select("id",{head:true,count:"exact"}).eq("kind",kind);
    if(status)q=q.eq("status",status);
    if(after)q=q.gte("created_at",after);
    const {count,error}=await q;checkDb(error);return count||0;
  };
  const last7 = new Date(Date.now()-6*86400000).toISOString().slice(0,10);
  const last30 = new Date(Date.now()-29*86400000).toISOString().slice(0,10);
  const [pets,applications,drafts,pending,published,closed,transferred,newPets7,newApps7,daysResult] = await Promise.all([
    count("pet"),count("application"),count("pet","draft"),count("pet","pending"),
    count("pet","published"),count("pet","closed"),count("application","transferred"),
    count("pet",undefined,last7),count("application",undefined,last7),
    supabase.from("analytics_daily").select("day,event,total").gte("day",last30).order("day",{ascending:true})
  ]);
  checkDb(daysResult.error);
  const daily=daysResult.data||[];
  const sum=(event:string,since:string)=>daily.filter((r:{event:string;day:string})=>r.event===event&&r.day>=since).reduce((a:number,r:{total:number})=>a+Number(r.total||0),0);
  const series=Array.from({length:7},(_,i)=>{
    const day=new Date(Date.now()-(6-i)*86400000).toISOString().slice(0,10);
    return {day,opens:daily.filter((r:{day:string;event:string})=>r.day===day&&r.event==="app_open").reduce((a:number,r:{total:number})=>a+Number(r.total||0),0)};
  });
  return {pets,applications,drafts,pending,published,closed,transferred,newPets7,newApps7,
    opens7:sum("app_open",last7),opens30:sum("app_open",last30),
    catalog7:sum("catalog_view",last7),details7:sum("pet_view",last7),
    favorite7:sum("favorite_add",last7),applyStarts7:sum("application_start",last7),
    series,from:last30};
}

async function actionState(userId:string) {
  const {data:mine,error:errMine}=await supabase.from("records").select("*").eq("owner_id",userId).order("updated_at",{ascending:false}).limit(150);
  checkDb(errMine);
  const myRows=(mine||[]) as DbRecord[];
  const petIds=myRows.filter(r=>r.kind==="pet").map(r=>r.id);
  let incoming:DbRecord[]=[];
  if(petIds.length){
    const {data,error}=await supabase.from("records").select("*").eq("kind","application").in("pet_id",petIds).order("updated_at",{ascending:false}).limit(150);
    checkDb(error);incoming=(data||[]) as DbRecord[];
  }
  const {data:published,error:errPub}=await supabase.from("records").select("*").eq("kind","pet").eq("status","published").order("updated_at",{ascending:false}).limit(100);
  checkDb(errPub);
  const {data:favorites,error:errFav}=await supabase.from("favorites").select("pet_id").eq("user_id",userId).limit(200);
  checkDb(errFav);
  let moderation:DbRecord[]=[];
  if(ADMINS.has(userId)){
    const {data,error}=await supabase.from("records").select("*").eq("kind","pet").eq("status","pending").order("updated_at",{ascending:true}).limit(100);
    checkDb(error);moderation=(data||[]) as DbRecord[];
  }
  const myIds=new Set(myRows.map(r=>r.id));
  const all=[...myRows.map(r=>owned(r,r.kind==="application"?"applicant":"owner")),...incoming.filter(r=>!myIds.has(r.id)).map(r=>owned(r,"pet_owner")),...moderation.filter(r=>!myIds.has(r.id)).map(r=>owned(r,"admin"))];
  return {records:all,catalog:((published||[]) as DbRecord[]).map(sanitized),favorites:(favorites||[]).map(f=>f.pet_id),admin:ADMINS.has(userId),stats:ADMINS.has(userId)?await adminStats():null};
}
async function actionSave(userId:string,record:RecordInput){
  if(!record || !isUuid(record.id) || !["pet","application"].includes(record.kind) || !["draft","pending"].includes(record.status))throw new HttpError(400,"Некорректная анкета.");
  const payload=checkPayload(record.data,record.kind);
  if(record.status==="pending")validateSubmit(record.kind,payload);
  const old=await getRecord(record.id);
  if(old && (old.owner_id!==userId || old.kind!==record.kind || !["draft","rejected"].includes(old.status)))throw new HttpError(403,"Нельзя изменить эту анкету.");
  let petId:string|null=null;
  if(record.kind==="application"){
    petId=String(payload.pet_id);
    const pet=await getRecord(petId);
    if(!pet || pet.kind!=="pet" || pet.status!=="published" || pet.owner_id===userId)throw new HttpError(400,"Карточка недоступна для отклика.");
    if(!old && record.status==="pending"){
      const {data:duplicate,error}=await supabase.from("records").select("id").eq("kind","application").eq("owner_id",userId).eq("pet_id",petId).neq("status","rejected").limit(1);
      checkDb(error);
      if(duplicate?.length)throw new HttpError(409,"Вы уже отправили отклик на этого питомца.");
    }
  }
  const values={id:record.id,kind:record.kind,owner_id:userId,status:record.status,pet_id:petId,payload,updated_at:new Date().toISOString()};
  if(old){
    const {data,error}=await supabase.from("records").update(values).eq("id",old.id).eq("owner_id",userId).eq("status",old.status).select("id");
    checkDb(error);if(!data?.length)throw new HttpError(409,"Состояние анкеты изменилось. Обновите страницу.");
  }else{
    const {error}=await supabase.from("records").insert(values);
    checkDb(error);
  }
  return {ok:true};
}
async function actionFavorite(userId:string,petId:string){
  if(!isUuid(petId))throw new HttpError(400,"Некорректный питомец");
  const pet=await getRecord(petId);
  if(!pet || pet.kind!=="pet" || pet.status!=="published")throw new HttpError(404,"Карточка недоступна");
  const {data:exists,error}=await supabase.from("favorites").select("pet_id").eq("pet_id",petId).eq("user_id",userId).maybeSingle();
  checkDb(error);
  if(exists){const {error}=await supabase.from("favorites").delete().eq("pet_id",petId).eq("user_id",userId);checkDb(error);}
  else{const {error}=await supabase.from("favorites").insert({pet_id:petId,user_id:userId});checkDb(error);}
  return {ok:true};
}
async function actionStatus(userId:string,id:string,status:string,reason:string){
  if(!isUuid(id))throw new HttpError(400,"Некорректный ID");
  const row=await getRecord(id);if(!row)throw new HttpError(404,"Заявка не найдена");
  let allowed=false;
  if(row.kind==="pet")allowed=(ADMINS.has(userId)&&row.status==="pending"&&["published","rejected"].includes(status)) || (row.owner_id===userId&&row.status==="published"&&status==="closed");
  if(row.kind==="application"){
    const pet=row.pet_id?await getRecord(row.pet_id):null;
    const isPetOwner=Boolean(pet&&pet.owner_id===userId);
    allowed=(isPetOwner&&((row.status==="pending"&&["meeting","rejected"].includes(status))||(row.status==="meeting"&&status==="owner_confirmed"))) || (row.owner_id===userId&&row.status==="owner_confirmed"&&status==="transferred");
  }
  if(!allowed)throw new HttpError(403,"Недостаточно прав для изменения статуса.");
  if(status==="rejected" && !reason.trim())throw new HttpError(400,"Укажите причину отклонения.");
  const payload={...row.payload};
  if(status==="rejected")payload.moderation_note=reason.slice(0,1000);
  if(status==="transferred")payload.transferred_at=new Date().toISOString();
  const {data,error}=await supabase.from("records").update({status,payload,updated_at:new Date().toISOString()}).eq("id",id).eq("status",row.status).select("id");
  checkDb(error);if(!data?.length)throw new HttpError(409,"Статус изменился. Обновите страницу.");
  return {ok:true};
}

Deno.serve(async req=>{
  const origin=req.headers.get("origin")||"";
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors(origin)});
  if(req.method!=="POST")return json({error:"Method not allowed"},405,origin);
  if(origin && origin!==APP_ORIGIN)return json({error:"Forbidden origin"},403,origin);
  try{
    if(!SUPABASE_URL||!SERVICE_KEY)throw new HttpError(503,"База данных не настроена");
    const userId=await telegramUser(req.headers.get("x-telegram-init-data")||"");
    const size=Number(req.headers.get("content-length")||"0");
    if(size>2_700_000)throw new HttpError(413,"Слишком большой запрос");
    const body=await req.json() as Body;
    let result:unknown;
    switch(body?.action){
      case "state":result=await actionState(userId);break;
      case "track":result=await actionTrack(String(body.event||""));break;
      case "save":result=await actionSave(userId,body.record as RecordInput);break;
      case "favorite":result=await actionFavorite(userId,String(body.pet_id||""));break;
      case "status":result=await actionStatus(userId,String(body.id||""),String(body.status||""),String(body.reason||""));break;
      default:throw new HttpError(404,"Неизвестное действие");
    }
    return json(result,200,origin);
  }catch(e){
    const status=e instanceof HttpError?e.status:500;
    if(status===500)console.error("Unexpected API error",e);
    return json({error:e instanceof HttpError?e.message:"Неожиданная ошибка сервера"},status,origin);
  }
});
