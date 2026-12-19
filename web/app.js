"use strict";
(() => {
  const tg = window.Telegram?.WebApp;
  const cfg = window.LAPMOST_CONFIG || {};
  const endpoint = (cfg.SUPABASE_URL || "").replace(/\/$/, "") + "/functions/v1/lapmost";
  const live = Boolean(cfg.SUPABASE_URL && tg?.initData && !new URLSearchParams(location.search).has("demo"));
  const app = document.querySelector("#root");
  const banner = document.querySelector("#banner");
  const nav = document.querySelector("#bottom-nav");
  const toastNode = document.querySelector("#toast");
  const consentNode = document.querySelector("#consent");
  const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const uid = () => (globalThis.crypto?.randomUUID?.() || "10000000-1000-4000-8000-".concat(Math.random().toString(16).slice(2,14).padEnd(12,"0")));
  const clone = (x) => typeof structuredClone === "function" ? structuredClone(x) : JSON.parse(JSON.stringify(x));
  const statusLabels = {draft:"Черновик",pending:"На модерации",published:"Опубликовано",rejected:"Нужны исправления",meeting:"Знакомство",owner_confirmed:"Ожидает подтверждения",transferred:"Передан в новый дом",closed:"Закрыто"};
  const demoPet = {id:"00000000-0000-4000-8000-000000000001",kind:"pet",owner_id:"other",status:"published",data:{name:"Марта",species:"Кошка",age:"3 года",city:"Москва",mode:"Постоянный дом",character:"Спокойная, любит подоконники, ладит со взрослыми.",cats:"Не знаю",dogs:"Нет",health:"Без известных хронических заболеваний",photos:[]}};
  const db = {records:[],catalog:[demoPet],favorites:[],admin:false,stats:null};
  const ui = {tab:"home",screen:null,step:0,draft:null,detail:null,filter:"",searchInput:"",species:"Все",city:"",mode:"Все",urgency:"Все",filtersOpen:false,openSelect:null,validationErrors:{},busy:false,autosave:null,draftReturn:null,consentOpen:false};
  // Telegram JS SDK may throw on unsupported methods (especially outside Telegram).
  // Do not let optional Telegram theming prevent the whole app from starting.
  if (tg) {
    for (const [method, color] of [["ready"], ["expand"], ["setHeaderColor","#14382C"], ["setBackgroundColor","#F3EEE3"]]) {
      try { if (typeof tg[method] === "function") tg[method](...(color ? [color] : [])); }
      catch (err) { console.warn("Telegram SDK method skipped:", method, err); }
    }
  }

  const ANALYTICS_SETTING="lapmost_statistics_consent_v1";
  function readAnalyticsChoice(){
    try{const x=localStorage.getItem(ANALYTICS_SETTING);return x==="yes"||x==="no"?x:null;}catch{return null;}
  }
  let analyticsChoice=readAnalyticsChoice();
  let openCounted=false;
  function track(event){
    if(!live||analyticsChoice!=="yes")return;
    if(event==="app_open"){if(openCounted)return;openCounted=true;}
    request("track",{event}).catch(()=>{});
  }
  function renderConsent(){
    if(!consentNode)return;
    const visible=ui.consentOpen||(analyticsChoice===null&&ui.screen!=="privacy");
    consentNode.innerHTML=visible?
      '<div class="consent-backdrop"></div><section class="consent-card" role="dialog" aria-modal="true" aria-labelledby="consent-title">'+
        '<div class="consent-mark" aria-hidden="true">♡</div><h2 id="consent-title">Как ЛапМост использует данные</h2>'+
        '<p><b>Статистика — только с вашего разрешения.</b> Мы считаем открытия мини-приложения и действия с его разделами. В таблицу статистики не записываем имена, Telegram ID, IP-адреса, контакты и тексты анкет.</p>'+
        '<p>Для работы сервиса Telegram ID используется для входа, а данные, которые вы сами указываете в анкетах, сохраняются для обработки заявок. Эти данные <b>не входят в статистику</b>.</p>'+
        '<p class="consent-small">Вы можете пользоваться ЛапМостом без аналитики и изменить выбор в профиле. Учет посещений начнется только после согласия.</p>'+
        '<div class="consent-actions"><button type="button" class="btn dark" data-action="analytics-allow">Разрешить статистику</button>'+
        '<button type="button" class="btn secondary" data-action="analytics-deny">Продолжить без статистики</button></div>'+
        '<button type="button" class="consent-details" data-action="privacy-show">Подробнее об использовании данных</button>'+
      '</section>':"";
  }
  function chooseAnalytics(allow){
    analyticsChoice=allow?"yes":"no";
    try{localStorage.setItem(ANALYTICS_SETTING,analyticsChoice);}catch{}
    ui.consentOpen=false;
    renderConsent();
    if(allow)track("app_open");
    notice(allow?"Статистика включена. Выбор можно изменить в профиле.":"Статистика отключена. Приложение доступно без нее.");
  }
  function notice(msg){toastNode.textContent=msg;toastNode.classList.add("show");clearTimeout(notice.timer);notice.timer=setTimeout(()=>toastNode.classList.remove("show"),3500);}
  function setBanner(){banner.innerHTML=live?"":'<div class="notice"><b>Демонстрационная версия.</b> Данные не отправляются на сервер и исчезнут после обновления страницы. Не вводите настоящие контакты или личные сведения.</div>';}
  async function request(action, payload={}){
    if(!live) return demoRequest(action,payload);
    const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json","X-Telegram-Init-Data":tg.initData},body:JSON.stringify({action,...payload})});
    let body;
    try{body=await response.json();}catch{throw Error("Сервер временно недоступен. Попробуйте позже.");}
    if(!response.ok) throw Error(typeof body.error==="string"?body.error:"Не удалось выполнить действие");
    return body;
  }
  function demoRequest(action,p){
    if(action==="state") return clone(db);
    if(action==="track")return {ok:true};
    if(action==="save"){
      const r=clone(p.record), pos=db.records.findIndex(x=>x.id===r.id);
      r.owner_id="demo";r.viewer_role=r.kind==="pet"?"owner":"applicant";
      if(pos>=0) db.records[pos]=r; else db.records.unshift(r);
      r.owner_id="demo";
      if(r.kind==="pet"&&r.status==="published") db.catalog.unshift(r);
      return {ok:true};
    }
    if(action==="favorite"){
      db.favorites=p.pet_id && db.favorites.includes(p.pet_id)?db.favorites.filter(x=>x!==p.pet_id):[...db.favorites,p.pet_id];
      return {ok:true};
    }
    if(action==="status"){const r=db.records.find(x=>x.id===p.id);if(!r)throw Error("Заявка не найдена");r.status=p.status;if(p.reason)r.data.moderation_note=p.reason;return {ok:true};}
    throw Error("Неизвестное действие");
  }
  async function reload(){const x=await request("state");db.records=x.records||[];db.catalog=x.catalog||[];db.favorites=x.favorites||[];db.admin=Boolean(x.admin);db.stats=x.stats||null;}
  function label(key){return statusLabels[key]||key;}
  function badge(status){return '<span class="pill '+(["pending","rejected"].includes(status)?"wait":"neutral")+'">'+h(label(status))+'</span>';}
  function button(action,labelText,cls="",attrs=""){return '<button type="button" class="btn '+cls+'" data-action="'+action+'" '+attrs+'>'+h(labelText)+'</button>';}
  function empty(icon,title,text){return '<div class="empty"><div class="symbol">'+h(icon)+'</div><h2 class="section-title">'+h(title)+'</h2><p class="muted">'+h(text)+'</p></div>';}
  function human(key){
    return {role:"Кто заполняет",mode:"Тип помощи",duration:"Предполагаемый срок",name:"Кличка / имя",species:"Вид",breed:"Порода",age:"Возраст",gender:"Пол",city:"Город",urgency:"Срочность",health:"Здоровье",vaccinations:"Прививки",medication:"Лекарства и расходы",sterilization:"Стерилизация",care:"Уход и питание",character:"Характер",children:"Отношение к детям",cats:"Отношение к кошкам",dogs:"Отношение к собакам",reason:"Причина обращения",contact:"Контакт",housing:"Условия проживания",family:"Семья",animals:"Другие животные",experience:"Опыт ухода",vet:"Готовность к лечению",pet_id:"Питомец"}[key]||key;
  }
  function photo(src){
    return typeof src==="string"&&(/^data:image\/(jpeg|png|webp);base64,/.test(src)||/^https:\/\//.test(src));
  }
  function imageHTML(r){
    const src=(r.data.photos||[]).find(photo);
    return src?'<img class="pet-photo" src="'+h(src)+'" alt="Фото питомца" loading="lazy">':
      '<div class="pet-photo-placeholder"><img src="./assets/paw.svg" alt="" aria-hidden="true"><span>В ожидании нового дома</span></div>';
  }
  function favoriteButton(r,compact=false){
    const active=db.favorites.includes(r.id);
    return '<button type="button" class="favorite-toggle '+(active?'is-saved':'')+(compact?' compact':'')+'" data-action="favorite" data-id="'+h(r.id)+'" aria-label="'+(active?'Убрать из избранного':'Добавить в избранное')+'" aria-pressed="'+active+'">'+icon("heart")+'</button>';
  }
  function petCard(r){
    return '<article class="card pet-card">'+
      '<div class="pet-media">'+imageHTML(r)+favoriteButton(r,true)+'</div>'+
      '<div class="pet-card-body"><div class="tags"><span class="tag">'+h(r.data.species||"Питомец")+'</span><span class="tag">'+h(r.data.city||"Город не указан")+'</span></div>'+
      '<h3 class="section-title">'+h(r.data.name||"Без клички")+'</h3>'+
      '<p class="pet-meta">'+h([r.data.age,r.data.mode].filter(Boolean).join(" · "))+'</p>'+
      (r.data.character?'<p class="pet-description">'+h(String(r.data.character).slice(0,115))+'</p>':'')+
      button("pet-detail","Открыть анкету","dark",'data-id="'+h(r.id)+'"')+'</div></article>';
  }
  function publicEntries(data){
    return Object.entries(data||{}).filter(([k,v])=>v!==undefined&&v!==null&&v!==""&&!["photos","reason","contact","authority","role","pet_id","adult"].includes(k));
  }
  function dataTable(d,privateView=false){
    const entries=privateView?Object.entries(d||{}).filter(([k,v])=>v!==undefined&&v!==null&&v!==""&&!["photos","pet_id","authority","adult"].includes(k)):publicEntries(d);
    return entries.map(([k,v])=>'<div class="kv"><span>'+h(human(k))+'</span><span>'+h(typeof v==="boolean"?(v?"Да":"Нет"):v)+'</span></div>').join("");
  }
  const iconPaths={
    home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
    search:'<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>',
    heart:'<path d="M20.8 4.9a5.4 5.4 0 0 0-7.6 0L12 6.1l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6L12 21l8.8-8.5a5.4 5.4 0 0 0 0-7.6z"/>',
    messages:'<path d="M20 11.6a7.8 7.8 0 0 1-7.8 7.8 9 9 0 0 1-3.1-.6L4 21l1.2-4.1A7.8 7.8 0 1 1 20 11.6Z"/><path d="M8 11.5h8M8 14.5h5"/>',
    user:'<circle cx="12" cy="8" r="4"/><path d="M4.6 21a7.4 7.4 0 0 1 14.8 0"/>',
    arrowLeft:'<path d="m12 19-7-7 7-7M5 12h14"/>',
    sliders:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>'
  };
  function icon(name){
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+(iconPaths[name]||'')+'</svg>';
  }
  function backLink(label="Назад"){
    return '<button class="page-back" type="button" data-action="back-nav">'+icon("arrowLeft")+'<span>'+h(label)+'</span></button>';
  }
  function navRender(){
    const items=[["home","home","Главная"],["catalog","search","Поиск"],["favorites","heart","Избранное"],["responses","messages","Отклики"],["profile","user","Профиль"]];
    nav.innerHTML=items.map(([id,ico,title])=>'<button class="nav-btn '+(ui.tab===id?"active":"")+'" type="button" data-action="tab" data-tab="'+id+'" '+(ui.tab===id?'aria-current="page"':'')+' aria-label="'+title+'"><span class="nav-icon">'+icon(ico)+'</span><span>'+title+'</span></button>').join("");
  }
  function render(){window.__lapmostReady = true;renderConsent();document.querySelector(".shell")?.classList.toggle("wizard-active",ui.screen==="wizard");setBanner();navRender();if(ui.screen==="wizard"){renderWizard();return;}if(ui.screen==="detail"){renderDetail();return;}if(ui.screen==="help"){renderHelp();return;}if(ui.screen==="privacy"){renderPrivacy();return;}if(ui.tab==="home")renderHome();else if(ui.tab==="catalog")renderCatalog();else if(ui.tab==="favorites")renderFavorites();else if(ui.tab==="responses")renderResponses();else renderProfile();}
  function renderHome(){
    const available=db.catalog.filter(r=>r.status==="published").length;
    app.innerHTML=
      '<section class="landing-hero">'+
        '<p class="hero-overline">Из дома в дом</p>'+
        '<h1 class="hero-heading">Мост между питомцем <span>и новым домом</span></h1>'+
        '<p class="hero-description">Помогаем бережно найти новый дом или временный уход для питомца.</p>'+
        '<div class="hero-actions">'+
          button("new-pet","Передать питомца","hero-primary")+
          button("tab","Найти питомца","hero-ghost",'data-tab="catalog"')+
        '</div>'+

        '<img class="hero-cat-art" src="./assets/hero-cat.svg" alt="Черная кошка выглядывает из зеленого блока">'+
      '</section>'+
      '<div class="home-section-heading"><p class="eyebrow">Навстречу друг другу</p><h2 class="home-heading">С чего <span>начнем?</span></h2></div>'+
      '<button class="home-choice choice-pink" type="button" data-action="new-pet">'+
        '<span class="choice-copy"><span class="choice-kicker">01 / Отдающая сторона</span><strong>Найти решение для питомца</strong><span class="choice-description">Новый дом или временный уход, если обстоятельства изменились.</span><span class="choice-link">Заполнить анкету <span aria-hidden="true">→</span></span></span>'+
      '</button>'+
      '<button class="home-choice choice-light" type="button" data-action="tab" data-tab="catalog">'+
        '<span class="choice-copy"><span class="choice-kicker">02 / Принимающая сторона</span><strong>Подарить питомцу дом</strong><span class="choice-description">Познакомиться с теми, кто ищет заботливого человека.</span><span class="choice-link">Смотреть питомцев <span aria-hidden="true">→</span></span></span>'+
      '</button>'+
      '<div class="home-section-heading"><p class="eyebrow">Просто и внимательно</p><h2 class="home-heading">Как это <span>работает</span></h2></div>'+
      '<section class="home-process"><div class="process-item"><span class="process-number">01</span><div><h3>Расскажите о питомце</h3><p>Создайте анкету и поделитесь важными деталями.</p></div></div>'+
      '<div class="process-item"><span class="process-number">02</span><div><h3>Пройдите модерацию</h3><p>Мы проверим карточку перед публикацией.</p></div></div>'+
      '<div class="process-item"><span class="process-number">03</span><div><h3>Познакомьтесь</h3><p>Изучите отклики и выберите подходящее решение.</p></div></div></section>'+
      (available?'<section class="home-catalog-cta"><div><p class="eyebrow">Новые знакомства</p><h2>Сейчас ищут дом</h2><p>В каталоге уже есть питомцы, которые ждут заботы.</p></div>'+button("tab","Смотреть каталог","dark",'data-tab="catalog"')+'</section>':'')+
      '<section class="home-help"><div><p class="eyebrow">Нужна срочная помощь?</p><p>Если животное осталось без ухода, сначала обеспечьте ему безопасное место, воду и корм.</p></div>'+button("help","Что делать","secondary")+'</section>';
  }
  function renderPrivacy(){
    app.innerHTML=backLink("Назад")+
    '<p class="eyebrow">Информация о данных</p><h1 class="page-title">Приватность и статистика</h1>'+
    '<section class="card privacy-content"><h2 class="section-title">Что обрабатывает ЛапМост?</h2>'+
    '<p>Для авторизации приложение проверяет данные Telegram, включая идентификатор пользователя. Если вы заполняете анкету, мы сохраняем указанные вами сведения о животном, условиях передачи и контактах. Эти данные необходимы для работы заявок, модерации и знакомства.</p>'+
    '<h2 class="section-title">Какая статистика собирается?</h2>'+
    '<p>Только если вы разрешите, мы учитываем суммарное количество открытий мини-приложения, просмотров каталога и карточек, добавлений в избранное и начал отклика. В таблицу статистики записываются только дата, тип действия и количество, без Telegram ID, имени, IP и содержимого анкет.</p>'+
    '<h2 class="section-title">Кто видит данные?</h2>'+
    '<p>Статистику видит только администратор в виде общих чисел. Доступ к данным анкет ограничен функциями сервиса и ролями участников. Публичная карточка питомца не раскрывает контактные данные владельца.</p>'+
    '<h2 class="section-title">Как отказаться?</h2>'+
    '<p>Вы можете отказаться от необязательной статистики и продолжить пользоваться приложением. В профиле доступно изменение согласия.</p>'+
    '<p class="privacy-note">Анонимные счетчики нельзя сопоставить с отдельным человеком. Сведения, введенные в анкетах, хранятся отдельно от счетчиков.</p></section>'+
    button("analytics-settings","Настройки статистики","secondary");
  }
  function metric(n){return Number(n||0).toLocaleString("ru-RU");}
  function renderAdminStats(){
    if(!db.admin)return "";
    const s=db.stats;
    if(!s)return '<section class="card analytics-panel"><h2 class="section-title">Аналитика</h2><p class="muted">Статистика временно недоступна.</p></section>';
    const tiles=[
      ["Открытия · 7 дней",s.opens7],["Открытия · 30 дней",s.opens30],
      ["Всего анкет питомцев",s.pets],["Анкеты на модерации",s.pending],
      ["Опубликовано питомцев",s.published],["Черновики",s.drafts],
      ["Отклики всего",s.applications],["Успешные передачи",s.transferred],
      ["Начали отклик · 7 дней",s.applyStarts7],["Просмотры карточек · 7 дней",s.details7],
      ["Открыли каталог · 7 дней",s.catalog7],["В избранное · 7 дней",s.favorite7]
    ];
    const series=Array.isArray(s.series)?s.series:[];
    const max=Math.max(1,...series.map(p=>Number(p.opens||0)));
    const chart=series.map(p=>{
      const label=new Date(p.day+"T12:00:00Z").toLocaleDateString("ru-RU",{day:"numeric",month:"numeric",timeZone:"UTC"});
      const height=Math.max(5,Math.round(Number(p.opens||0)/max*100));
      return '<div class="analytics-day"><span class="analytics-bar" style="height:'+height+'%" title="'+h(label)+': '+metric(p.opens)+' открытий"></span><span class="analytics-day-label">'+h(label)+'</span></div>';
    }).join("");
    return '<section class="card analytics-panel"><div class="analytics-heading"><div><p class="eyebrow">Только администратору</p><h2 class="section-title">Аналитика ЛапМоста</h2></div>'+button("analytics-refresh","Обновить","secondary small")+'</div>'+
      '<p class="analytics-explain">Суммарные действия, без персональных данных в аналитике. Открытия не равны числу уникальных людей.</p>'+
      '<div class="analytics-grid">'+tiles.map(([name,value])=>'<div class="analytics-tile"><strong>'+metric(value)+'</strong><span>'+h(name)+'</span></div>').join("")+'</div>'+
      '<h3 class="analytics-subtitle">Открытия за последние 7 дней</h3><div class="analytics-chart" role="img" aria-label="График открытий мини-приложения за семь дней">'+chart+'</div>'+
      '<p class="analytics-footnote">Открытия и действия учитываются только у пользователей, разрешивших статистику. Данные об анкетах подсчитываются из базы за все время, включая ранее созданные анкеты. Новых анкет за 7 дней: '+metric(s.newPets7)+', новых откликов: '+metric(s.newApps7)+'.</p></section>';
  }
  function renderHelp(){app.innerHTML=backLink("На главную")+'<p class="eyebrow">Важно</p><h1 class="page-title">Если помощь нужна срочно</h1><section class="card"><div class="steps"><div class="step-line"><span class="step-num">1</span><div>Обеспечьте питомцу безопасное место, воду и корм. Если животное ранено — обратитесь к ветеринару.</div></div><div class="step-line"><span class="step-num">2</span><div>Уточните, кто является владельцем или законным представителем. Не передавайте чужое животное без подтверждения полномочий.</div></div><div class="step-line"><span class="step-num">3</span><div>Свяжитесь с родственниками владельца, местными волонтерами или профильными организациями. При необходимости запросите временную передержку.</div></div><div class="step-line"><span class="step-num">4</span><div>Подготовьте сведения о привычках, здоровье и уходе, а затем начните оформление заявки.</div></div></div></section>'+button("new-pet","Заполнить анкету")+'<p class="note">ЛапМост не является экстренной службой и не может гарантировать немедленную передержку.</p>';}
  function selectMenu(key,selected,options,label=""){
    const expanded=ui.openSelect===key;
    return '<div class="custom-select '+(expanded?'expanded':'')+'">'+
      '<button type="button" class="select-trigger" data-action="select-toggle" data-key="'+h(key)+'" aria-label="'+h(label||"Выбор значения")+'" aria-haspopup="dialog" aria-expanded="'+expanded+'"><span>'+h(selected||"Выберите")+'</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>'+
      (expanded?'<div class="select-backdrop" data-action="select-close" aria-hidden="true"></div>'+
        '<div class="select-sheet" role="dialog" aria-modal="true" aria-label="'+h(label||"Выберите значение")+'">'+
          '<div class="select-sheet-heading"><strong>'+h(label||"Выберите значение")+'</strong><button type="button" class="select-close" data-action="select-close">Закрыть</button></div>'+
          '<div class="select-options" role="group">'+options.map(v=>'<button type="button" class="select-option '+(v===selected||v==="Выберите"&&!selected?'selected':'')+'" data-action="select-choice" data-key="'+h(key)+'" data-value="'+h(v==="Выберите"?"":v)+'" aria-pressed="'+(v===selected)+'">'+h(v)+(v===selected?'<span>✓</span>':'')+'</button>').join("")+'</div>'+
        '</div>':'')+'</div>';
  }
  function renderCatalog(){
    let rows=db.catalog.filter(r=>r.status==="published");
    const q=ui.filter.toLowerCase().trim();
    if(q)rows=rows.filter(r=>[r.data.name,r.data.city,r.data.breed,r.data.character,r.data.age].join(" ").toLowerCase().includes(q));
    if(ui.species!=="Все")rows=rows.filter(r=>r.data.species===ui.species);
    if(ui.mode!=="Все")rows=rows.filter(r=>r.data.mode===ui.mode);
    if(ui.urgency!=="Все")rows=rows.filter(r=>r.data.urgency===ui.urgency);
    if(ui.city.trim())rows=rows.filter(r=>(r.data.city||"").toLowerCase().includes(ui.city.trim().toLowerCase()));
    const active=Number(ui.species!=="Все")+Number(ui.mode!=="Все")+Number(ui.urgency!=="Все")+Number(Boolean(ui.city.trim()));
    app.innerHTML='<p class="eyebrow">Принимающая сторона</p><h1 class="page-title">Найти питомца</h1>'+
      '<div class="catalog-search"><label class="field"><span class="field-title">Кличка, город или особенности</span><input id="catalog-search" class="control" type="search" enterkeyhint="search" autocomplete="off" placeholder="Например, спокойная кошка" value="'+h(ui.searchInput)+'"></label><button type="button" class="btn dark search-submit" data-action="search-submit">'+icon("search")+'<span>Найти</span></button></div>'+
      '<div class="catalog-filter-toolbar"><button class="filter-toggle" data-action="filters-toggle" aria-expanded="'+ui.filtersOpen+'">'+icon("sliders")+' Фильтры '+(active?'<span class="filter-count">'+active+'</span>':'')+'</button>'+ (q||active?'<button class="reset-link" data-action="search-reset">Сбросить все</button>':'')+'</div>'+
      (ui.filtersOpen?'<section class="filter-panel"><div class="filter-field"><span class="field-title">Вид животного</span>'+selectMenu("filter-species",ui.species,["Все","Кошка","Собака","Другое"],"Вид животного")+'</div>'+
        '<div class="filter-field"><span class="field-title">Тип помощи</span>'+selectMenu("filter-mode",ui.mode,["Все","Постоянный дом","Временный уход"],"Тип помощи")+'</div>'+
        '<div class="filter-field"><span class="field-title">Срочность</span>'+selectMenu("filter-urgency",ui.urgency,["Все","В ближайшие дни","В течение месяца","Без срочности"],"Срочность")+'</div>'+
        '<label class="filter-field"><span class="field-title">Город</span><input id="filter-city" class="control" placeholder="Введите город" value="'+h(ui.city)+'"></label></section>':'')+
      '<p class="search-count">Найдено питомцев: '+rows.length+'</p>'+
      (rows.length?'<div class="list">'+rows.map(petCard).join("")+'</div>':empty("♡","Питомцы не найдены","Измените запрос или сбросьте фильтры."));
  }
  function renderFavorites(){const pets=db.catalog.filter(r=>db.favorites.includes(r.id));app.innerHTML='<p class="eyebrow">Сохраненное</p><h1 class="page-title">Избранное</h1>'+(pets.length?pets.map(petCard).join(""):empty("♡","Здесь пока пусто","Добавляйте питомцев в избранное, чтобы вернуться к ним позже."));}
  function renderDetail(){
    const r=ui.detail;if(!r){ui.screen=null;render();return;}
    const ownPet=live && db.records.some(x=>x.kind==="pet"&&x.id===r.id&&x.viewer_role==="owner");
    app.innerHTML=backLink("К списку питомцев")+
      '<p class="eyebrow">Знакомство с питомцем</p><h1 class="page-title">'+h(r.data.name||"Питомец")+'</h1>'+
      '<section class="detail-profile">'+
        '<div class="detail-media">'+imageHTML(r)+'</div>'+
        '<div class="detail-overview"><div class="tags"><span class="tag">'+h(r.data.species||"")+'</span><span class="tag">'+h(r.data.mode||"")+'</span></div>'+
        '<p class="detail-subtitle">'+h([r.data.city,r.data.age].filter(Boolean).join(" · "))+'</p></div>'+
        '<div class="detail-actions">'+(ownPet?'':button("apply","Хочу познакомиться","dark",'data-id="'+h(r.id)+'"'))+favoriteButton(r)+'</div>'+
      '</section>'+
      (ownPet?'<p class="note">Это ваша карточка питомца. Для проверки откликов используйте другой Telegram-аккаунт.</p>':'<p class="note">До согласия обеих сторон контакты владельца скрыты. Знакомство не гарантирует передачу.</p>')+
      '<section class="card detail-facts"><h2 class="section-title">О питомце</h2>'+dataTable(r.data)+'</section>';
  }
  function renderResponses(){
    const apps=db.records.filter(r=>r.kind==="application");
    app.innerHTML='<p class="eyebrow">Заявки и знакомства</p><h1 class="page-title">Отклики</h1>'+
    (apps.length?apps.map(r=>'<section class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h2 class="section-title">'+h(r.data.name||"Кандидат")+'</h2>'+badge(r.status)+'</div>'+
    dataTable(r.data,true)+
    (r.status==="pending"&&r.viewer_role==="pet_owner"?'<div class="btn-row">'+button("change-status","Пригласить к знакомству","dark",'data-id="'+h(r.id)+'" data-status="meeting"')+button("change-status","Отклонить","secondary",'data-id="'+h(r.id)+'" data-status="rejected"')+'</div>':"")+
    (r.status==="meeting"&&r.viewer_role==="pet_owner"?button("change-status","Подтвердить передачу","dark",'data-id="'+h(r.id)+'" data-status="owner_confirmed"'):"")+
    (r.status==="owner_confirmed"&&r.viewer_role==="applicant"?button("change-status","Подтвердить получение","dark",'data-id="'+h(r.id)+'" data-status="transferred"'):"")+
    '</section>').join(""):empty("✉","Откликов пока нет","Здесь появятся ваши входящие и отправленные заявки."));
  }
  function renderProfile(){
    const own=db.records.filter(r=>r.kind==="pet"&&(!live||r.viewer_role==="owner"));
    const pending=db.admin?db.records.filter(r=>r.kind==="pet"&&r.status==="pending"):[];
    app.innerHTML='<p class="eyebrow">Личный кабинет</p><h1 class="page-title">Мои анкеты</h1>'+renderAdminStats()+button("new-pet","Добавить питомца","dark")+
    '<div style="height:16px"></div>'+(own.length?own.map(r=>'<section class="card"><div style="display:flex;justify-content:space-between;gap:12px"><h2 class="section-title">'+h(r.data.name||"Анкета питомца")+'</h2>'+badge(r.status)+'</div><p class="muted">'+h([r.data.species,r.data.city].filter(Boolean).join(" · "))+'</p>'+
      (r.data.moderation_note?'<p class="error">Комментарий модератора: '+h(r.data.moderation_note)+'</p>':"")+
      (["draft","rejected"].includes(r.status)?button("edit","Продолжить заполнение","secondary",'data-id="'+h(r.id)+'"'):"")+
      (r.status==="published"?button("change-status","Закрыть карточку","secondary",'data-id="'+h(r.id)+'" data-status="closed"'):"")+
      '</section>').join(""):empty("✧","Пока нет анкет","Начните с создания карточки питомца."))+
    (db.admin?'<p class="eyebrow">Модерация</p><h2 class="section-title">Ожидают проверки</h2>'+ (pending.length?pending.map(r=>'<section class="card"><b>'+h(r.data.name||"Питомец")+'</b>'+dataTable(r.data,true)+'<div class="btn-row">'+button("change-status","Опубликовать","dark",'data-id="'+h(r.id)+'" data-status="published"')+button("change-status","Отклонить","secondary",'data-id="'+h(r.id)+'" data-status="rejected"')+'</div></section>').join(""):'<p class="muted">Новых заявок нет.</p>'):"")+
    '<p class="note">Статус изменяется после проверки заявки. Для внесения изменений используйте черновик или дождитесь комментария модератора.</p>'+
    '<section class="profile-privacy"><p>Статистика использования: <b>'+(analyticsChoice==="yes"?"разрешена":analyticsChoice==="no"?"отключена":"не выбрана")+'</b></p>'+
    button("analytics-settings","Настройки статистики","secondary")+
    '<button type="button" class="privacy-link" data-action="privacy-show">Как используются мои данные</button></section>';
  }
  const petSteps=[
    {title:"Ситуация",fields:[["role","Кто заполняет анкету?","select",["Владелец","Родственник или близкий","Нашедший питомца"]],["mode","Какая помощь нужна?","select",["Постоянный дом","Временный уход"]],["duration","Если временно, на какой срок?","text"],["authority","Подтверждаю, что имею право организовать уход или передачу и предоставляю достоверные сведения","check"]]},
    {title:"О питомце",fields:[["name","Кличка","text"],["species","Вид животного","select",["Кошка","Собака","Другое"]],["breed","Порода (если известна)","text"],["age","Возраст","text"],["gender","Пол","select",["Самка","Самец","Не знаю"]],["city","Город","text"],["urgency","Насколько срочно нужна помощь?","select",["В ближайшие дни","В течение месяца","Без срочности"]]]},
    {title:"Здоровье и уход",fields:[["health","Что важно знать о здоровье?","textarea"],["vaccinations","Прививки","select",["Да","Нет","Не знаю"]],["medication","Лекарства, лечение и регулярные расходы","textarea"],["sterilization","Стерилизация","select",["Да","Нет","Не знаю"]],["care","Питание, режим, особый уход","textarea"]]},
    {title:"Характер и совместимость",fields:[["character","Характер и привычки","textarea"],["children","Отношение к детям","select",["Хорошо","Не подходит","Не знаю"]],["cats","Отношение к кошкам","select",["Хорошо","Не подходит","Не знаю"]],["dogs","Отношение к собакам","select",["Хорошо","Не подходит","Не знаю"]]]},
    {title:"Контакты и фотографии",fields:[["reason","Причина обращения (видна только команде)","textarea"],["contact","Как с вами связаться? (не публикуется)","text"],["photos","Фотографии (до 5)","photos"]]}
  ];
  const applicantSteps=[
    {title:"О вас",fields:[["name","Как к вам обращаться?","text"],["city","Город","text"],["housing","Условия проживания","textarea"],["family","Кто живет вместе с вами?","textarea"],["animals","Есть ли другие животные?","textarea"],["adult","Мне уже исполнилось 18 лет","check"]]},
    {title:"Опыт и готовность",fields:[["experience","Ваш опыт ухода за животными","textarea"],["vet","Готовность к ветеринарным расходам и лечению","textarea"],["reason","Почему хотите взять питомца?","textarea"],["contact","Как с вами связаться? (не публикуется)","text"]]}
  ];
  function required(){
    if(ui.draft.kind==="pet")return ["name","species","city","role","mode","authority","contact"];
    return ["name","city","housing","experience","contact","adult","pet_id"];
  }
  function requiredField(key){
    return required().includes(key)||(key==="duration"&&ui.draft?.kind==="pet"&&ui.draft.data.mode==="Временный уход");
  }
  function fieldIssue(key){
    const value=ui.draft?.data[key];
    if(!value||typeof value==="string"&&!value.trim())return requiredField(key)?"Обязательное поле":"";
    if(typeof value==="string"){
      if(value.trim().length>1500)return "Сократите ответ до 1500 символов";
      if(["name","city"].includes(key)&&value.trim().length<2)return "Укажите хотя бы 2 символа";
      if(key==="contact"){
        const c=value.trim();
        if(/^@/.test(c)&&!/^@[a-zA-Z0-9_]{5,32}$/.test(c))return "Укажите корректный Telegram @username";
        if(!c.includes("@")&&c.replace(/\D/g,"").length<10)return "Укажите Telegram @username или номер телефона";
      }
      if(key==="age"){
        const age=value.trim();
        if(age.length>45)return "Укажите возраст коротко, например: 3 года";
        if(!/[0-9]/.test(age)&&!/^(?:до года|меньше года|год|полгода|около года|несколько месяцев|взрослый|взрослая|котенок|котёнок|щенок|новорожденный|не знаю|неизвестно)$/i.test(age))return "Укажите возраст цифрами, например: 3 года";
      }
    }
    return "";
  }
  function validateStep(){
    const steps=ui.draft.kind==="pet"?petSteps:applicantSteps;
    const activeFields=steps[ui.step]?.fields||[];
    const errors={};
    for(const [key] of activeFields){if(key==="duration"&&ui.draft.data.mode!=="Временный уход")continue;const issue=fieldIssue(key);if(issue)errors[key]=issue;}
    ui.validationErrors=errors;
    if(Object.keys(errors).length){
      renderWizard();
      const first=Object.keys(errors)[0];
      const element=app.querySelector('[data-field="'+first+'"],[data-key="field-'+first+'"]');
      element?.focus({preventScroll:true});element?.scrollIntoView({block:"center",behavior:"smooth"});
      notice("Проверьте выделенные поля анкеты.");
      return false;
    }
    return true;
  }
  function formField([key,title,type,opts]){
    if(key==="duration"&&ui.draft.data.mode!=="Временный уход")return "";
    const v=ui.draft.data[key]??"";
    const hint=key==="role"?'Если вы нашли чужое животное, право передачи дополнительно проверяется.':key==="authority"?"Без согласия владельца или подтвержденных полномочий постоянная передача невозможна.":key==="photos"?"До 5 фотографий. Снимки автоматически уменьшаются.":key==="reason"?"Этот ответ не появится в публичной карточке.":"";
    const error=ui.validationErrors[key]||"";
    const titleHTML=h(title)+(requiredField(key)?'<span class="required-star" aria-label="обязательно"> *</span>':'');
    if(type==="check")return '<label class="field check-row"><input type="checkbox" data-field="'+key+'" '+(v?"checked":"")+' '+(error?'aria-invalid="true"':'')+'><span><b>'+titleHTML+'</b>'+(hint?'<span class="field-hint">'+h(hint)+'</span>':"")+(error?'<span class="field-error">'+h(error)+'</span>':'')+'</span></label>';
    let control="";
    if(type==="select"){
      const options=["Выберите",...opts];
      control=selectMenu("field-"+key,v||"Выберите",options,title);
    }else if(type==="textarea"){
      control='<textarea class="control '+(error?'invalid':'')+'" id="field-'+key+'" data-field="'+key+'" rows="3" maxlength="1500" placeholder="Расскажите своими словами" '+(error?'aria-invalid="true"':'')+'>'+h(v)+'</textarea>';
    }else if(type==="photos"){
      control='<input class="control" type="file" id="upload" accept="image/*" multiple><span class="field-hint">Добавлено: '+(Array.isArray(v)?v.length:0)+' из 5</span>'+ (Array.isArray(v)?'<div class="photo-strip">'+v.filter(photo).map(src=>'<img alt="Фото питомца" src="'+h(src)+'">').join("")+'</div>':"");
    }else{
      const placeholder=key==="contact"?"Telegram @username или телефон":key==="age"?"Например, 3 года":"Введите ответ";
      control='<input class="control '+(error?'invalid':'')+'" id="field-'+key+'" data-field="'+key+'" value="'+h(v)+'" maxlength="'+(key==="age"?45:300)+'" placeholder="'+placeholder+'" '+(error?'aria-invalid="true"':'')+'>';
    }
    return '<div class="field"><label class="field-title" for="field-'+key+'">'+titleHTML+'</label>'+(hint?'<span class="field-hint">'+h(hint)+'</span>':"")+control+(error?'<span class="field-error">'+h(error)+'</span>':'')+'</div>';
  }
  function renderWizard(){
    const steps=ui.draft.kind==="pet"?petSteps:applicantSteps;
    if(ui.step>=steps.length){
      const privateD=ui.draft.data;
      app.innerHTML=backLink("К предыдущему шагу")+'<p class="eyebrow">Проверьте перед отправкой</p><h1 class="page-title">Предпросмотр карточки</h1>'+
      '<section class="card"><p class="eyebrow">Так увидят вашу анкету</p>'+dataTable(privateD,ui.draft.kind!=="pet")+'</section>'+
      (ui.draft.kind==="pet"?'<section class="card pink"><h2 class="section-title">Приватность</h2><p>Причина обращения и контакт не отображаются в публичной карточке. Заявка сначала попадает на модерацию.</p></section>':"")+
      '<p class="note">Отправка анкеты не гарантирует автоматическую публикацию или передачу питомца.</p>'+
      '<div class="wizard-footer">'+button("submit","Отправить на рассмотрение","dark")+
        '<button type="button" class="save-draft-link" data-action="prev">Вернуться к редактированию</button></div>';
      return;
    }
    const s=steps[ui.step];
    app.innerHTML=backLink(ui.step===0?"Выйти с сохранением":"К предыдущему шагу")+'<p class="eyebrow">'+(ui.draft.kind==="pet"?"Карточка питомца":"Анкета кандидата")+'</p><h1 class="page-title">'+h(s.title)+'</h1><p class="muted">Шаг '+(ui.step+1)+' из '+steps.length+'</p><div class="progress"><i style="width:'+((ui.step+1)*100/steps.length)+'%"></i></div>'+
      '<section class="card">'+s.fields.map(formField).join("")+'</section>'+
      '<div class="wizard-footer">'+button("next",ui.step===steps.length-1?"Проверить анкету":"Далее","dark")+
        '<button type="button" class="save-draft-link" data-action="save-exit">Сохранить черновик и выйти</button></div>'+
      '<p class="tiny muted wizard-note">Изменения автоматически сохраняются в черновике.</p>';
  }
  function newDraft(kind,petId=""){
    ui.draft={id:uid(),kind,status:"draft",data:petId?{pet_id:petId}:{}};
    ui.draftReturn={screen:ui.screen,tab:ui.tab};ui.step=0;ui.validationErrors={};ui.openSelect=null;ui.screen="wizard";render();window.scrollTo(0,0);
  }
  let saveChain=Promise.resolve();
  function saveDraft(status="draft"){
    if(!ui.draft)return Promise.resolve();
    const record=clone(ui.draft);record.status=status;
    saveChain=saveChain.catch(()=>{}).then(()=>request("save",{record}));
    return saveChain;
  }
  function scheduleSave(){
    clearTimeout(ui.autosave);
    ui.autosave=setTimeout(()=>saveDraft().catch(e=>notice("Не сохранено: "+e.message)),1800);
  }
  function changeField(target){
    const key=target.dataset.field;if(!key||!ui.draft)return;
    const value=target.type==="checkbox"?target.checked:target.value;
    ui.draft.data[key]=value;
    delete ui.validationErrors[key];
    if(key==="mode"&&value!=="Временный уход")delete ui.draft.data.duration;
    scheduleSave();
  }
  async function advance(dir){
    if(dir>0&&ui.step<(ui.draft.kind==="pet"?petSteps:applicantSteps).length&&!validateStep())return;
    clearTimeout(ui.autosave);
    ui.step=Math.max(0,ui.step+dir);
    ui.validationErrors={};ui.openSelect=null;
    render();window.scrollTo(0,0);
    saveDraft().catch(e=>notice("Не удалось сохранить черновик: "+e.message));
  }
  async function submit(){
    clearTimeout(ui.autosave);
    const steps=ui.draft.kind==="pet"?petSteps:applicantSteps;
    for(let i=0;i<steps.length;i++){
      const missing=steps[i].fields.some(([key])=>(key!=="duration"||ui.draft.data.mode==="Временный уход")&&fieldIssue(key));
      if(missing){ui.step=i;validateStep();return;}
    }
    await saveDraft("pending");
    ui.draft=null;ui.draftReturn=null;ui.screen=null;ui.tab="profile";ui.validationErrors={};
    await reload();render();notice("Анкета отправлена на рассмотрение.");
  }
  async function compress(file){
    if(file.size>8*1024*1024)throw Error("Исходное фото больше 8 МБ");
    const url=URL.createObjectURL(file);
    try{
      const image=new Image();image.src=url;await image.decode();
      const scale=Math.min(1,720/Math.max(image.width,image.height));
      const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
      canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
      return canvas.toDataURL("image/jpeg",.65);
    }finally{URL.revokeObjectURL(url);}
  }
  async function upload(input){
    const files=[...input.files].slice(0,5);
    if(!files.length)return;
    notice("Обрабатываем фотографии...");
    const pics=[];for(const f of files){pics.push(await compress(f));}
    ui.draft.data.photos=pics;
    await saveDraft();render();notice("Фото добавлены.");
  }
  async function changeStatus(id,status){
    let reason="";
    if(status==="rejected"){reason=prompt("Причина отклонения для пользователя:")||"";if(!reason.trim())return;}
    if(["closed","transferred","owner_confirmed"].includes(status)&&!confirm("Подтвердить действие?"))return;
    await request("status",{id,status,reason});await reload();render();notice("Статус обновлен.");
  }
  async function toggleFav(id){
    const wasSaved=db.favorites.includes(id);
    if(!live){
      await request("favorite",{pet_id:id});
      if(ui.screen==="detail")renderDetail();else if(ui.tab==="favorites")renderFavorites();else renderCatalog();
      return;
    }
    const old=[...db.favorites];
    db.favorites=db.favorites.includes(id)?db.favorites.filter(x=>x!==id):[...db.favorites,id];
    if(ui.screen==="detail")renderDetail();
    else if(ui.tab==="favorites")renderFavorites();
    else if(ui.tab==="catalog")renderCatalog();
    try{await request("favorite",{pet_id:id});if(!wasSaved)track("favorite_add");}
    catch(e){db.favorites=old;render();notice("Не удалось обновить избранное: "+e.message);}
  }
  async function navigateBack(){
    if(ui.screen==="wizard"&&ui.draft){
      if(ui.step>0){await advance(-1);return;}
      clearTimeout(ui.autosave);
      saveDraft().catch(e=>notice("Не удалось сохранить черновик: "+e.message));
      const ret=ui.draftReturn||{screen:null,tab:"home"};
      ui.draft=null;ui.screen=ret.screen;ui.tab=ret.tab;ui.draftReturn=null;ui.validationErrors={};ui.openSelect=null;
      render();window.scrollTo(0,0);return;
    }
    if(ui.screen){ui.screen=null;render();window.scrollTo(0,0);return;}
    if(ui.tab!=="home"){ui.tab="home";render();window.scrollTo(0,0);}
  }
  const networkActions=new Set(["submit","change-status","save-exit"]);
  async function handle(action,el){
    if(ui.busy)return;
    const block=networkActions.has(action);
    if(block)ui.busy=true;
    try{
      if(action==="tab"){
        clearTimeout(ui.autosave);
        if(ui.screen==="wizard"&&ui.draft)saveDraft().catch(e=>notice("Черновик не сохранен: "+e.message));
        ui.screen=null;ui.draft=null;ui.openSelect=null;ui.tab=el.dataset.tab;
        if(ui.tab==="catalog")track("catalog_view");
        render();window.scrollTo(0,0);
      }else if(action==="home"||action==="help"){
        if(ui.screen==="wizard"&&ui.draft){
          clearTimeout(ui.autosave);
          saveDraft().catch(e=>notice("Черновик не сохранен: "+e.message));
          ui.draft=null;ui.draftReturn=null;ui.validationErrors={};
        }
        ui.screen=action==="help"?"help":null;ui.openSelect=null;
        if(action==="home")ui.tab="home";
        render();window.scrollTo(0,0);
      }
      else if(action==="analytics-allow"){chooseAnalytics(true);}
      else if(action==="analytics-deny"){chooseAnalytics(false);}
      else if(action==="analytics-settings"){ui.consentOpen=true;renderConsent();}
      else if(action==="privacy-show"){ui.screen="privacy";ui.consentOpen=false;renderConsent();render();window.scrollTo(0,0);}
      else if(action==="analytics-refresh"){await reload();render();notice("Статистика обновлена.");}
      else if(action==="new-pet"){newDraft("pet");}
      else if(action==="pet-detail"){ui.detail=db.catalog.find(x=>x.id===el.dataset.id);ui.screen="detail";render();window.scrollTo(0,0);track("pet_view");}
      else if(action==="back"||action==="back-nav"){await navigateBack();}
      else if(action==="apply"){
        if(live&&db.records.some(r=>r.kind==="pet"&&r.id===el.dataset.id&&r.viewer_role==="owner")){notice("На свою карточку откликнуться нельзя.");return;}
        if(db.records.some(r=>r.kind==="application"&&r.data.pet_id===el.dataset.id&&r.status!=="rejected")){notice("Вы уже отправили отклик");return;}
        newDraft("application",el.dataset.id);track("application_start");
      }else if(action==="favorite"){toggleFav(el.dataset.id);}
      else if(action==="edit"){
        const r=db.records.find(x=>x.id===el.dataset.id);
        if(r){ui.draft=clone(r);ui.draft.status="draft";ui.draftReturn={screen:null,tab:"profile"};ui.validationErrors={};ui.openSelect=null;ui.step=0;ui.screen="wizard";render();}
      }else if(action==="prev"){await advance(-1);}
      else if(action==="next"){await advance(1);}
      else if(action==="save-exit"){
        clearTimeout(ui.autosave);await saveDraft();
        ui.screen=null;ui.draft=null;ui.draftReturn=null;ui.tab="profile";await reload();render();notice("Черновик сохранен.");
      }else if(action==="submit"){await submit();}
      else if(action==="change-status"){await changeStatus(el.dataset.id,el.dataset.status);}
      else if(action==="search-submit"){
        const input=document.querySelector("#catalog-search");ui.searchInput=input?input.value:ui.searchInput;
        const city=document.querySelector("#filter-city");if(city)ui.city=city.value;
        ui.filter=ui.searchInput;ui.openSelect=null;renderCatalog();
      }else if(action==="search-reset"){
        ui.filter="";ui.searchInput="";ui.species="Все";ui.mode="Все";ui.urgency="Все";ui.city="";ui.openSelect=null;renderCatalog();
      }else if(action==="filters-toggle"){ui.filtersOpen=!ui.filtersOpen;ui.openSelect=null;renderCatalog();}
      else if(action==="select-close"){ui.openSelect=null;if(ui.screen==="wizard")renderWizard();else renderCatalog();}
      else if(action==="select-toggle"){
        const key=el.dataset.key;ui.openSelect=ui.openSelect===key?null:key;
        if(ui.screen==="wizard")renderWizard();else renderCatalog();
      }else if(action==="select-choice"){
        const key=el.dataset.key,value=el.dataset.value;
        ui.openSelect=null;
        if(key.startsWith("field-")&&ui.draft){
          const field=key.slice(6);ui.draft.data[field]=value;
          delete ui.validationErrors[field];
          if(field==="mode"&&value!=="Временный уход")delete ui.draft.data.duration;
          scheduleSave();renderWizard();
        }else{
          if(key==="filter-species")ui.species=value;
          else if(key==="filter-mode")ui.mode=value;
          else if(key==="filter-urgency")ui.urgency=value;
          const city=document.querySelector("#filter-city");if(city)ui.city=city.value;
          renderCatalog();
        }
      }
    }catch(e){notice(e.message||"Произошла ошибка.");}finally{if(block)ui.busy=false;}
  }
  document.addEventListener("click",e=>{const el=e.target.closest("[data-action]");if(el)handle(el.dataset.action,el);});
  document.addEventListener("input",e=>{if(e.target.dataset.field)changeField(e.target);if(e.target.id==="catalog-search"){ui.searchInput=e.target.value;}if(e.target.id==="filter-city"){ui.city=e.target.value;}});
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&ui.openSelect){e.preventDefault();ui.openSelect=null;if(ui.screen==="wizard")renderWizard();else renderCatalog();return;}
    if(e.key==="Enter"&&["catalog-search","filter-city"].includes(e.target.id)){e.preventDefault();const btn=document.querySelector("[data-action=search-submit]");if(btn)handle("search-submit",btn);}
  });
  document.addEventListener("change",e=>{if(e.target.dataset.field)changeField(e.target);if(e.target.id==="upload")upload(e.target).catch(e=>notice(e.message));});
  window.addEventListener("unhandledrejection",e=>{notice("Ошибка соединения. Проверьте интернет и повторите действие.");console.error(e.reason);});
  reload().then(()=>{render();if(analyticsChoice==="yes")track("app_open");}).catch(e=>{app.innerHTML='<section class="card"><h2 class="section-title">Не удалось подключиться</h2><p>'+h(e.message)+'</p>'+button("home","Повторить попытку","secondary")+'</section>';setBanner();navRender();});
})();