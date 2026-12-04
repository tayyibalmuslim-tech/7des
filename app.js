// ============================================================
// حفظ الحديث - المنطق الرئيسي
// ============================================================

// ---------- Firebase Setup (تحميل اختياري، ما يوقفش باقي التطبيق لو فشل) ----------
const firebaseConfig = {
  apiKey: "AIzaSyD8jxpVrvicStETloL8tk5s865dmNatIqE",
  authDomain: "mazen-productivity-bab1c.firebaseapp.com",
  databaseURL: "https://mazen-productivity-bab1c-default-rtdb.firebaseio.com",
  projectId: "mazen-productivity-bab1c",
  storageBucket: "mazen-productivity-bab1c.firebasestorage.app",
  messagingSenderId: "388570583199",
  appId: "1:388570583199:web:45e958a32585b0572252aa",
  measurementId: "G-LCMB1W8DW9"
};

let auth = null;
let db = null;
let fbReady = false;
let currentUser = null;
let authMode = "login"; // login | signup
let fbFns = {}; // سيحتوي على دوال Firebase بعد التحميل

async function initFirebase(){
  try{
    const [{ initializeApp }, authMod, dbMod] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js"),
      import("https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js")
    ]);
    const fbApp = initializeApp(firebaseConfig);
    auth = authMod.getAuth(fbApp);
    db = dbMod.getDatabase(fbApp);
    fbFns = {
      createUserWithEmailAndPassword: authMod.createUserWithEmailAndPassword,
      signInWithEmailAndPassword: authMod.signInWithEmailAndPassword,
      onAuthStateChanged: authMod.onAuthStateChanged,
      signOut: authMod.signOut,
      ref: dbMod.ref, set: dbMod.set, get: dbMod.get
    };
    fbReady = true;

    fbFns.onAuthStateChanged(auth, (user) => {
      currentUser = user;
      const authBtn = document.getElementById("authBtn");
      const logoutBtn = document.getElementById("logoutBtn");
      const syncStatus = document.getElementById("syncStatus");

      if(user){
        authBtn.textContent = "👤 حسابي";
        authBtn.title = user.email;
        logoutBtn.style.display = "block";
        syncStatus.textContent = "متزامن ✓";
        syncStatus.title = user.email;
        loadCloudProgress(user.uid);
      } else {
        authBtn.textContent = "دخول";
        authBtn.title = "";
        logoutBtn.style.display = "none";
        syncStatus.textContent = "محلي فقط";
        syncStatus.title = "غير مسجّل دخول — البيانات محلية فقط";
      }
    });
  }catch(err){
    console.error("فشل تحميل Firebase:", err);
    const syncStatus = document.getElementById("syncStatus");
    if(syncStatus){ syncStatus.textContent = "المزامنة غير متاحة"; syncStatus.title = "المزامنة غير متاحة الآن — البيانات محلية فقط"; }
    showToast("تعذّر الاتصال بخدمة المزامنة، التطبيق شغال بالبيانات المحلية", true);
  }
}

// ---------- App State ----------
// progress structure:
// progress[hadithKey] = {
//   lastReviewDate: "2026-08-18",
//   nextReviewDate: "2026-08-19",
//   intervalDays: 1,
//   history: [{date, rating}]
// }
let progress = {};
let activeQuiz = null; // { key, hadith, chapterTitle, revealedWords }

// ---------- التصحيح اللحظي: حالة التفعيل (محفوظة في localStorage عشان تفضل زي ما اخترتها) ----------
let liveCheckEnabled = (localStorage.getItem("liveCheckEnabled") !== "false"); // مفعّل افتراضياً

const LOCAL_KEY = "hadith_app_progress_v1";

function hadithKey(bookName, chapterId, numInBook){
  return `${bookName}::${chapterId}::${numInBook}`;
}

function loadLocalProgress(){
  try{
    const raw = localStorage.getItem(LOCAL_KEY);
    progress = raw ? JSON.parse(raw) : {};
  }catch(e){ progress = {}; }
}
function saveLocalProgress(){
  localStorage.setItem(LOCAL_KEY, JSON.stringify(progress));
}

function saveProgress(){
  saveLocalProgress();
  if(currentUser && fbReady){
    fbFns.set(fbFns.ref(db, `hadithApp/${currentUser.uid}/progress`), progress)
      .catch(err => showToast("خطأ في المزامنة: " + err.message, true));
  }
}

function loadCloudProgress(uid){
  if(!fbReady) return;
  return fbFns.get(fbFns.ref(db, `hadithApp/${uid}/progress`)).then(snap => {
    if(snap.exists()){
      const cloud = snap.val();
      // دمج: أحدث تعديل يفوز (بنسخة مبسطة: البيانات السحابية تفوز لو موجودة)
      progress = cloud;
      saveLocalProgress();
    } else if(Object.keys(progress).length > 0){
      // مافيش بيانات سحابية بس فيه بيانات محلية -> رفعها
      fbFns.set(fbFns.ref(db, `hadithApp/${uid}/progress`), progress);
    }
    renderCurrentView();
  }).catch(err => {
    showToast("تعذّر تحميل بيانات المزامنة: " + err.message, true);
  });
}

// ---------- Toast ----------
function showToast(msg, isErr){
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.className = "toast show" + (isErr ? " err" : "");
  setTimeout(() => { t.className = "toast" + (isErr ? " err" : ""); }, 2800);
}

// ---------- Navigation (History API) ----------
// كل حالة تنقل بيتم تسجيلها في history عشان زر الرجوع والـ refresh يشتغلوا صح
let currentTab = "books";
let currentBookIdx = null;
let currentChapterId = null;

function updateTabButtons(tab){
  document.querySelectorAll(".header-tabs button").forEach(b => b.classList.remove("active"));
  const btn = document.getElementById("nav-" + tab);
  if(btn) btn.classList.add("active");
}

// state = { view: "books" | "chapters" | "chapter-content" | "review" | "auth", bookIdx, chapterId }
function applyState(state, push){
  currentTab = state.view === "review" ? "review" : "books";
  updateTabButtons(currentTab);

  if(state.view === "books"){
    showView("view-books");
    renderBooksList();
  } else if(state.view === "chapters"){
    currentBookIdx = state.bookIdx;
    const book = BOOKS[currentBookIdx];
    document.getElementById("chaptersBookTitle").textContent = book.bookName;
    document.getElementById("chaptersTitle").textContent = book.bookName;
    renderChaptersList();
    showView("view-chapters");
  } else if(state.view === "chapter-content"){
    currentBookIdx = state.bookIdx;
    currentChapterId = state.chapterId;
    const book = BOOKS[currentBookIdx];
    const chapter = book.chapters.find(c => c.id === currentChapterId);
    if(!chapter){ applyState({view:"books"}, false); return; }
    document.getElementById("crumbBook").textContent = book.bookName;
    document.getElementById("crumbChapter").textContent = chapter.title;
    document.getElementById("chapterContentTitle").textContent = chapter.title;
    renderAyat(chapter);
    renderHadiths(book, chapter);
    showView("view-chapter-content");
  } else if(state.view === "review"){
    showView("view-review");
    renderReviewTab();
  } else if(state.view === "auth"){
    showView("view-auth");
  }

  if(push){
    history.pushState(state, "", "#" + stateToHash(state));
  }
}

function stateToHash(state){
  if(state.view === "books") return "books";
  if(state.view === "chapters") return "chapters/" + state.bookIdx;
  if(state.view === "chapter-content") return "chapter/" + state.bookIdx + "/" + state.chapterId;
  if(state.view === "review") return "review";
  if(state.view === "auth") return "auth";
  return "books";
}

function hashToState(hash){
  const parts = hash.replace(/^#/, "").split("/");
  if(parts[0] === "chapters" && parts[1] !== undefined){
    return { view: "chapters", bookIdx: Number(parts[1]) };
  }
  if(parts[0] === "chapter" && parts[1] !== undefined && parts[2] !== undefined){
    return { view: "chapter-content", bookIdx: Number(parts[1]), chapterId: Number(parts[2]) };
  }
  if(parts[0] === "review") return { view: "review" };
  // رابط قديم من النسخة السابقة؛ افتح الكتاب داخل شاشة الكتب.
  if(parts[0] === "manhaji") return { view: "chapters", bookIdx: 1 };
  if(parts[0] === "auth") return { view: "auth" };
  return { view: "books" };
}

window.addEventListener("popstate", (e) => {
  const state = e.state || hashToState(location.hash);
  applyState(state, false);
});

function switchTab(tab){
  if(tab === "books"){
    applyState({ view: "books" }, true);
  } else if(tab === "review"){
    applyState({ view: "review" }, true);
  }
}

function showView(id){
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
  document.getElementById(id).classList.add("active");
}

function goToBooks(){
  applyState({ view: "books" }, true);
}

function goToChapters(){
  applyState({ view: "chapters", bookIdx: currentBookIdx }, true);
}

function showAuthView(){
  applyState({ view: "auth" }, true);
}

function renderCurrentView(){
  const state = hashToState(location.hash);
  applyState(state, false);
  updateReviewBadge();
}

// ---------- Books List ----------
const BOOKS = [RIYAD_ALSALIHIN, MANHAJI_HADITHS, SAFWAT_ALZUBAD, AJURRUMIYYA, NAZM_ALJALI];

// رقم البيت كما في المطبوعة (label) — وأبيات «الاحمرار» ترقيمها بين معقوفين
function poemNumHtml(h){
  const lbl = h.label || h.numInBook;
  const txt = String(lbl).startsWith("[") ? lbl : `${lbl}.`;
  const note = h.note ? ` title="${String(h.note).replace(/"/g, "&quot;")}"` : "";
  return `<span class="poem-number${h.ihmirar ? " ihmirar" : ""}"${note}>${txt}</span>`;
}

function renderBooksList(){
  const wrap = document.getElementById("booksList");
  wrap.innerHTML = "";
  BOOKS.forEach((book, idx) => {
    const totalHadiths = book.chapters.reduce((s,c) => s + c.hadiths.length, 0);
    const itemLabel = book.contentType === "poem" ? "بيت" : "حديث";
    const el = document.createElement("div");
    el.className = "card-item";
    el.onclick = () => openBook(idx);
    el.innerHTML = `
      <div class="row-main">
        <div class="num-badge">📖</div>
        <div>
          <div class="title">${book.bookName}</div>
          <div class="meta">${book.chapters.length} باب · ${totalHadiths} ${itemLabel}</div>
        </div>
      </div>
      <span class="chev">‹</span>
    `;
    wrap.appendChild(el);
  });
}

function openBook(idx){
  applyState({ view: "chapters", bookIdx: idx }, true);
}

function renderChaptersList(){
  const book = BOOKS[currentBookIdx];
  const wrap = document.getElementById("chaptersList");
  wrap.innerHTML = "";
  book.chapters.forEach(chapter => {
    const reviewKey = book.contentType === "poem"
      ? hadithKey(book.bookName, chapter.id, 0)
      : null;
    const dueCount = book.contentType === "poem"
      ? (isDue(reviewKey) ? 1 : 0)
      : chapter.hadiths.filter(h => isDue(hadithKey(book.bookName, chapter.id, h.numInBook))).length;

    const el = document.createElement("div");
    el.className = "card-item";
    el.onclick = () => openChapter(chapter.id);
    const countLabel = book.contentType === "poem" ? "بيت" : "حديث";
    el.innerHTML = `
      <div class="row-main">
        <div class="num-badge">${chapter.id}</div>
        <div>
          <div class="title">${chapter.title}</div>
          <div class="meta">${chapter.hadiths.length ? `${chapter.hadiths.length} ${countLabel}` : "بانتظار إضافة النص"}${dueCount > 0 ? ` · <span style="color:var(--red-err);font-weight:700;">مستحق للمراجعة</span>` : ""}</div>
        </div>
      </div>
      <span class="chev">‹</span>
    `;
    wrap.appendChild(el);
  });
}

function openChapter(chapterId){
  applyState({ view: "chapter-content", bookIdx: currentBookIdx, chapterId: chapterId }, true);
}

function renderAyat(chapter){
  const wrap = document.getElementById("ayatContainer");
  wrap.innerHTML = "";
  if(!chapter.ayat || chapter.ayat.length === 0) return;

  const block = document.createElement("div");
  block.className = "ayat-block";
  block.innerHTML = `<div class="label">آيات الباب</div>`;
  chapter.ayat.forEach(a => {
    const item = document.createElement("div");
    item.className = "ayah-item";
    item.innerHTML = `
      <div class="ayah-text">﴿ ${a.text} ﴾</div>
      <div class="ayah-ref">[${a.reference}]</div>
    `;
    block.appendChild(item);
  });
  wrap.appendChild(block);
}

function renderHadiths(book, chapter){
  const wrap = document.getElementById("hadithsContainer");
  const isPoem = book.contentType === "poem";
  wrap.innerHTML = "";
  if(chapter.hadiths.length === 0){
    wrap.innerHTML = '<div class="empty-state">النصوص هتظهر هنا بعد إضافتها.</div>';
    return;
  }

  if(isPoem){
    const key = hadithKey(book.bookName, chapter.id, 0);
    const safeKey = key.replace(/[^a-zA-Z0-9]/g,'_');
    const prog = progress[key];
    const due = isDue(key);
    const verses = chapter.hadiths.map(h =>
      (h.sadr && h.ajz)
        ? `<div class="poem-verse poem-bayt${h.ihmirar ? " ihmirar-verse" : ""}">${poemNumHtml(h)}<span class="poem-sadr">${h.sadr}</span><span class="poem-ajz">${h.ajz}</span></div>`
        : `<div class="poem-verse${h.ihmirar ? " ihmirar-verse" : ""}">${poemNumHtml(h)} ${h.text}</div>`
    ).join("");
    const hasIhmirar = chapter.hadiths.some(h => h.ihmirar);
    const card = document.createElement("div");
    card.className = "hadith-card poem-card";
    card.innerHTML = `
      <div class="hh">
        <div class="nums">
          <span class="num-pill">${chapter.hadiths.length} بيتًا</span>
          <span class="num-pill">${chapter.sourceTitle || chapter.title}</span>
          ${hasIhmirar ? '<span class="num-pill ihmirar-pill">[ ] = من الاحمرار</span>' : ""}
        </div>
        ${due ? '<span class="num-pill" style="background:#F5E1DD;color:var(--red-err);font-weight:700;">مستحق للمراجعة</span>' : ""}
      </div>
      <div class="hadith-text poem-text" id="hadithText-${safeKey}"><div class="poem-grid">${verses}</div></div>
      <div class="hh-actions">
        <button class="btn btn-outline btn-sm" onclick="toggleHadithText(this,'${safeKey}')">إظهار / إخفاء الأبيات</button>
        <button class="btn btn-primary btn-sm" onclick="openQuiz('${book.bookName}', ${chapter.id}, 0)">تسميع ${chapter.hadiths.length === 1 ? "البيت" : "الباب كاملًا"} ✍️</button>
      </div>
      ${prog ? `<div class="meta" style="margin-top:10px;font-size:0.76rem;color:var(--ink-soft);">
          آخر مراجعة: ${prog.lastReviewDate || "—"} · المراجعة القادمة: ${prog.nextReviewDate || "—"}
        </div>` : ""}
    `;
    wrap.appendChild(card);
    return;
  }

  chapter.hadiths.forEach(h => {
    const key = hadithKey(book.bookName, chapter.id, h.numInBook);
    const safeKey = key.replace(/[^a-zA-Z0-9]/g,'_');
    const prog = progress[key];
    const due = isDue(key);
    const card = document.createElement("div");
    card.className = "hadith-card";
    card.innerHTML = `
      <div class="hh">
        <div class="nums">
          <span class="num-pill">رقم الباب: <b>${h.numInChapter}</b></span>
          <span class="num-pill">رقم الكتاب: <b>${h.numInBook}</b></span>
        </div>
        ${due ? '<span class="num-pill" style="background:#F5E1DD;color:var(--red-err);font-weight:700;">مستحق للمراجعة</span>' : ""}
      </div>
      ${h.title ? `<div class="hadith-title">${h.title}</div>` : ""}
      <div class="narrator">${h.narrator || ""}</div>
      <div class="hadith-text" id="hadithText-${safeKey}">${h.text}</div>
      <div class="takhrij">${h.takhrij || ""}</div>
      ${h.note ? `<div class="note">${h.note}</div>` : ""}
      <div class="hh-actions">
        <button class="btn btn-outline btn-sm" onclick="toggleHadithText(this,'${safeKey}')">إظهار / إخفاء الحديث</button>
        <button class="btn btn-primary btn-sm" onclick="openQuiz('${book.bookName}', ${chapter.id}, ${h.numInBook})">تسميع (كتابة) ✍️</button>
      </div>
      ${prog ? `<div class="meta" style="margin-top:10px;font-size:0.76rem;color:var(--ink-soft);">
          آخر مراجعة: ${prog.lastReviewDate || "—"} · المراجعة القادمة: ${prog.nextReviewDate || "—"}
        </div>` : ""}
    `;
    wrap.appendChild(card);
  });
}

function toggleHadithText(btn, safeKey){
  const el = document.getElementById("hadithText-" + safeKey);
  el.classList.toggle("shown");
}

// ---------- Arabic text normalization for comparison ----------
function stripDiacritics(text){
  // إزالة التشكيل والتطويل وعلامات الترقيم غير الجوهرية
  return text
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "") // تشكيل
    .replace(/ـ/g, "") // تطويل
    .replace(/[،.,؛:؟!"'«»()"]/g, "")
    .replace(/[إأآا]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeForCompare(text){
  return stripDiacritics(text).toLowerCase();
}

function tokenize(text){
  return text.split(/\s+/).filter(Boolean);
}

// ---------- عرض الأبيات بهيئة الشعر داخل صناديق التصحيح ----------
// يبني خريطة لكل كلمة في نص الباب: رقم البيت، وهل هي في الصدر أم العجز
function buildPoemWordMap(chapter){
  const map = [];
  chapter.hadiths.forEach((h, vIdx) => {
    if(h.sadr && h.ajz){
      tokenize(h.sadr).forEach(() => map.push({ v: vIdx, half: 0 }));
      tokenize(h.ajz).forEach(() => map.push({ v: vIdx, half: 1 }));
    } else {
      tokenize(h.text).forEach(() => map.push({ v: vIdx, half: -1 }));
    }
  });
  return { map, verses: chapter.hadiths };
}

// items: [{ origIdx, html }] — origIdx = موضع الكلمة في النص الأصلي (أو null لكلمة زيادة تلحق بما قبلها)
// onlyTouched: لو true يعرض الأبيات اللي وصل لها المستخدم فقط (للتصحيح اللحظي)
function renderPoemRows(layout, items, onlyTouched){
  const { map, verses } = layout;
  const rows = verses.map(() => [[], []]);
  let lastV = 0, lastHalf = 0, maxV = -1;
  items.forEach(it => {
    let pos = (it.origIdx !== null && it.origIdx !== undefined) ? map[it.origIdx] : null;
    if(pos){ lastV = pos.v; lastHalf = pos.half === 1 ? 1 : 0; }
    rows[lastV][lastHalf].push(it.html);
    if(lastV > maxV) maxV = lastV;
  });
  const upto = onlyTouched ? maxV : verses.length - 1;
  let out = "";
  for(let v = 0; v <= upto; v++){
    const h = verses[v];
    const num = poemNumHtml(h);
    if(h.sadr && h.ajz){
      out += `<div class="poem-verse poem-bayt">${num}<span class="poem-sadr">${rows[v][0].join(" ")}</span><span class="poem-ajz">${rows[v][1].join(" ")}</span></div>`;
    } else {
      out += `<div class="poem-verse">${num} ${rows[v][0].concat(rows[v][1]).join(" ")}</div>`;
    }
  }
  return `<div class="poem-text"><div class="poem-grid">${out}</div></div>`;
}

// ---------- LCS-based word alignment ----------
function lcsAlign(origWords, origNorm, userNorm){
  const n = origNorm.length, m = userNorm.length;
  // dp[i][j] = طول أطول تسلسل مشترك بين origNorm[0..i) و userNorm[0..j)
  const dp = Array.from({length: n+1}, () => new Uint16Array(m+1));
  for(let i = n-1; i >= 0; i--){
    for(let j = m-1; j >= 0; j--){
      if(origNorm[i] === userNorm[j]){
        dp[i][j] = dp[i+1][j+1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i+1][j], dp[i][j+1]);
      }
    }
  }

  // نرجع بالمسار عشان نبني قائمة العمليات: match / missing (من الأصل) / extra (من المستخدم)
  const ops = [];
  let i = 0, j = 0;
  while(i < n && j < m){
    if(origNorm[i] === userNorm[j]){
      ops.push({ type: "match", origIdx: i, userIdx: j });
      i++; j++;
    } else if(dp[i+1][j] >= dp[i][j+1]){
      ops.push({ type: "missing", origIdx: i });
      i++;
    } else {
      ops.push({ type: "extra", userIdx: j });
      j++;
    }
  }
  while(i < n){ ops.push({ type: "missing", origIdx: i }); i++; }
  while(j < m){ ops.push({ type: "extra", userIdx: j }); j++; }

  return ops;
}

// ---------- تصحيح فوري كلمة بكلمة (عند الضغط على مسافة) — لا يمس نظام "تحقق ✓" اليدوي القديم ----------

// تشغيل/تعطيل التصحيح اللحظي من السويتش
function onLiveCheckToggleChange(){
  liveCheckEnabled = document.getElementById("liveCheckToggle").checked;
  localStorage.setItem("liveCheckEnabled", liveCheckEnabled ? "true" : "false");

  const boxN = document.getElementById("liveCheckBoxNarrator");
  const boxH = document.getElementById("liveCheckBoxHadith");
  boxN.classList.toggle("shown", liveCheckEnabled);
  boxH.classList.toggle("shown", liveCheckEnabled);

  if(liveCheckEnabled){
    // لو فعّلنا السويتش ولقينا كلام مكتوب بالفعل، نصحح فوراً
    liveCheckNarrator();
    liveCheckHadith();
  } else {
    boxN.innerHTML = "";
    boxH.innerHTML = "";
  }
}

function lastWordLength(raw){
  const m = raw.match(/(\S+)$/);
  return m ? m[1].length : 0;
}

// عدد/محتوى الكلمات "المكتملة" فعلياً (بعد ما المستخدم كتب مسافة بعدها)
function getCompletedWordsRaw(elId){
  const raw = document.getElementById(elId).value;
  const endsWithSpace = /\s$/.test(raw);
  return endsWithSpace ? raw.trim() : raw.slice(0, raw.length - lastWordLength(raw)).trim();
}

// رسم صندوق تصحيح لحظي عام (يُستخدم لصندوق الراوي وصندوق المتن كل واحد لوحده)
// hintState: كائن { hintWordIndex, hintCount } خاص بهذا الصندوق تحديداً (راوي أو متن كل واحد له حالته)
function renderLiveCheckGeneric(inputElId, boxElId, originalText, hintState){
  if(!activeQuiz || !liveCheckEnabled) return;
  const box = document.getElementById(boxElId);
  const completedRaw = getCompletedWordsRaw(inputElId);

  const originalWords = tokenize(originalText || "");
  const originalNorm = originalWords.map(normalizeForCompare);
  const userCompletedWords = tokenize(completedRaw);

  let html = [];
  const items = []; // نسخة بمواضع الكلمات لعرض الشعر

  if(originalWords.length === 0){
    html = userCompletedWords.map(w => `<span class="word-extra">${w}</span>`);
  } else {
    for(let idx = 0; idx < userCompletedWords.length; idx++){
      const uWord = userCompletedWords[idx];
      const uNorm = normalizeForCompare(uWord);
      if(idx >= originalWords.length){
        html.push(`<span class="word-extra">${uWord}</span>`); // كلمة زيادة عن حد النص الأصلي
        items.push({ origIdx: null, html: html[html.length-1] });
        continue;
      }
      const isMatch = uNorm === originalNorm[idx];
      const displayWord = isMatch ? originalWords[idx] : uWord;
      html.push(`<span class="${isMatch ? 'word-ok' : 'word-wrong'}">${displayWord}</span>`);
      items.push({ origIdx: idx, html: html[html.length-1] });
    }
  }

  // تلميح الكلمات التالية (لو مفعّل لهذا الصندوق تحديداً) بيظهر جوه نفس الصندوق مباشرة بعد آخر كلمة مصححة
  // كل ضغطة Ctrl / زرار "الكلمة التالية" بتزوّد كلمة واحدة (hintCount)، وأول ما المستخدم يكتب التلميح بيختفي
  if(hintState && hintState.hintWordIndex !== null && hintState.hintWordIndex !== undefined && hintState.hintWordIndex < originalWords.length){
    const start = hintState.hintWordIndex;
    const count = Math.max(1, hintState.hintCount || 1);
    const end = Math.min(start + count, originalWords.length);
    for(let k = start; k < end; k++){
      html.push(`<span class="word-hint">${originalWords[k]}</span>`);
      items.push({ origIdx: k, html: html[html.length-1] });
    }
  }

  const poemLayout = (boxElId === "liveCheckBoxHadith" && activeQuiz.poemLayout) ? activeQuiz.poemLayout : null;
  box.innerHTML = (poemLayout && items.length) ? renderPoemRows(poemLayout, items, true) : html.join(" ");
  box.scrollTop = box.scrollHeight;
}

function liveCheckNarrator(){
  if(!activeQuiz) return;
  renderLiveCheckGeneric("narratorInput", "liveCheckBoxNarrator", activeQuiz.hadith.narrator, activeQuiz.narratorHint);
}
function liveCheckHadith(){
  if(!activeQuiz) return;
  renderLiveCheckGeneric("quizInput", "liveCheckBoxHadith", activeQuiz.hadith.text, activeQuiz.hadithHint);
}

// عدد الكلمات المكتملة فعلياً في صندوق معيّن (بعد ما المستخدم كتب مسافة بعدها) — تُستخدم لتحديد "الكلمة التالية" للتلميح
function getCompletedWordCountFor(elId){
  return tokenize(getCompletedWordsRaw(elId)).length;
}

// بعد كل تغيير كتابة في أي صندوق: أي تلميح ظاهر بيتلغي لأن الكلام اتغيّر (المستخدم كتب الكلمة أو تخطاها)
// ملاحظة: كيبورد الموبايل (أندرويد خصوصاً) مش بيبعت مفتاح المسافة في keydown (بيبعت "Unidentified")،
// عشان كده التصحيح بيتعمل من حدث input نفسه: كل ما عدد الكلمات المكتملة يتغير بنعيد الرسم.
// ده بيشتغل كمان مع اللصق والتصحيح التلقائي ومسح الكلمات.
let lastLiveCompleted = { narratorInput: null, quizInput: null };
function liveCheckIfChanged(elId, renderFn, hintState){
  const hintWasShown = hintState.hintWordIndex !== null;
  if(hintWasShown){
    hintState.hintWordIndex = null;
    hintState.hintCount = 0;
  }
  const completed = getCompletedWordsRaw(elId);
  if(hintWasShown || completed !== lastLiveCompleted[elId]){
    lastLiveCompleted[elId] = completed;
    renderFn();
  }
}
function handleNarratorInputChange(){
  if(!liveCheckEnabled || !activeQuiz) return;
  liveCheckIfChanged("narratorInput", liveCheckNarrator, activeQuiz.narratorHint);
}
function handleQuizInputChange(){
  if(!liveCheckEnabled || !activeQuiz) return;
  liveCheckIfChanged("quizInput", liveCheckHadith, activeQuiz.hadithHint);
}

// عند الضغط على مسافة، نصحح آخر كلمة مكتملة (بعد لحظة عشان المسافة تتسجل في value الأول)
// عند الضغط على Ctrl، نظهر الكلمة التالية (تلميح) لنفس الصندوق الواقف فيه، بدون ما ننقل الفوكس لصندوق تاني
function handleNarratorInputKey(e){
  if(e.key === "Control"){
    e.preventDefault();
    if(e.repeat) return; // الضغط المطوّل ما يجريش على الكلمات — كل ضغطة = كلمة
    showLiveWordHintFor("narrator");
    return;
  }
  if(!liveCheckEnabled) return;
  if(e.key === " " || e.key === "Spacebar"){
    setTimeout(liveCheckNarrator, 0);
  }
}
function handleQuizInputKey(e){
  if(e.key === "Control"){
    e.preventDefault();
    if(e.repeat) return; // الضغط المطوّل ما يجريش على الكلمات — كل ضغطة = كلمة
    showLiveWordHintFor("hadith");
    return;
  }
  if(!liveCheckEnabled) return;
  if(e.key === " " || e.key === "Spacebar"){
    setTimeout(liveCheckHadith, 0);
  }
}

// زرار "الكلمة التالية 💡": يورّي كلمة كاملة إضافية في صندوق التصحيح اللحظي نفسه (زي تطبيق القرآن بالظبط)
// target: "narrator" أو "hadith" — بيحدد صندوق التلميح مباشرة بدل الاعتماد على الـ focus
function showLiveWordHintFor(target){
  if(!activeQuiz || !liveCheckEnabled){
    showNextWordHint(); // fallback للنظام القديم (hintBox) لو التصحيح اللحظي متعطّل
    return;
  }
  const useNarrator = (target === "narrator");

  const inputElId = useNarrator ? "narratorInput" : "quizInput";
  const originalText = useNarrator ? activeQuiz.hadith.narrator : activeQuiz.hadith.text;
  const hintState = useNarrator ? activeQuiz.narratorHint : activeQuiz.hadithHint;

  const words = tokenize(originalText || "");
  if(words.length === 0){
    showToast(useNarrator ? "الراوي غير مسجّل لهذا الحديث" : "متن الحديث غير متاح", true);
    return;
  }

  const targetIdx = getCompletedWordCountFor(inputElId);
  if(targetIdx >= words.length){ showToast("وصلت لنهاية النص", true); return; }

  if(hintState.hintWordIndex !== targetIdx){
    // أول ضغطة من المكان الحالي: كلمة واحدة
    hintState.hintWordIndex = targetIdx;
    hintState.hintCount = 1;
  } else {
    // ضغطات متتالية من غير كتابة: كل ضغطة تزوّد كلمة
    if(targetIdx + (hintState.hintCount || 1) >= words.length){ showToast("وصلت لنهاية النص", true); return; }
    hintState.hintCount = (hintState.hintCount || 1) + 1;
  }

  if(useNarrator) liveCheckNarrator(); else liveCheckHadith();
}

// نسخة قديمة (كانت بتعتمد على الـ focus) — متسابة لأي استدعاء خارجي قديم محتمل، بترجّع لصندوق المتن افتراضياً
function showLiveWordHint(){
  const active = document.activeElement;
  const useNarrator = (active && active.id === "narratorInput");
  showLiveWordHintFor(useNarrator ? "narrator" : "hadith");
}

// ---------- محرر الشعر (صدر/عجز) ----------
// في كتب الشعر صندوق الكتابة بيتقسم لسطور، كل سطر = بيت فيه خانتين: الصدر (يمين) والعجز (يسار).
// Tab: من الصدر للعجز (ومن العجز للبيت اللي بعده) — Shift+Tab: للخانة اللي قبلها
// Enter: بيت جديد يبدأ من الصدر — Backspace في خانة فاضية: يرجع للخانة اللي قبلها (ويشيل البيت لو فاضي)
// الـ textarea الأصلي (quizInput) بيفضل مخفي وهو مصدر النص، فالتصحيح اللحظي والتحقق والتلميح شغالين زي ما هم.
function poemEditorFields(){
  return Array.from(document.querySelectorAll("#poemEditor .poem-edit-half"));
}

function poemEditorAddRow(afterRow){
  const editor = document.getElementById("poemEditor");
  const row = document.createElement("div");
  row.className = "poem-edit-row";
  row.innerHTML = `<span class="poem-edit-num"></span>
    <input type="text" class="poem-edit-half sadr" dir="rtl" autocomplete="off" spellcheck="false" enterkeyhint="next" placeholder="الصدر">
    <input type="text" class="poem-edit-half ajz" dir="rtl" autocomplete="off" spellcheck="false" enterkeyhint="enter" placeholder="العجز">`;
  if(afterRow && afterRow.nextSibling) editor.insertBefore(row, afterRow.nextSibling);
  else editor.appendChild(row);
  poemEditorRenumber();
  return row;
}

function poemEditorRenumber(){
  document.querySelectorAll("#poemEditor .poem-edit-row").forEach((r, i) => {
    r.querySelector(".poem-edit-num").textContent = (i + 1) + ".";
  });
}

function poemEditorReset(){
  document.getElementById("poemEditor").innerHTML = "";
  poemEditorAddRow(null);
}

// تجميع الخانات في الـ textarea المخفي.
// بناخد الخانات لحد آخر خانة فيها كلام أو الخانة الواقف فيها (أيهما أبعد)،
// عشان لما تنتقل بـ Tab/Enter لخانة فاضية، آخر كلمة قبلها تتحسب "مكتملة" وتتصحح فوراً.
function poemEditorSync(){
  const fields = poemEditorFields();
  const focusedIdx = fields.indexOf(document.activeElement);
  let lastNonEmpty = -1;
  fields.forEach((f, i) => { if(f.value.trim()) lastNonEmpty = i; });
  const lastIdx = Math.max(focusedIdx, lastNonEmpty);
  const parts = fields.slice(0, lastIdx + 1).map((f, i, arr) =>
    i < arr.length - 1 ? f.value.trim() : f.value.replace(/^\s+/, "")
  ).filter((v, i, arr) => v !== "" || i === arr.length - 1);
  const ta = document.getElementById("quizInput");
  ta.value = parts.length ? parts.join(" ") : "";
  handleQuizInputChange();
}

function poemEditorFocus(field, atEnd){
  if(!field) return;
  field.focus();
  const pos = atEnd ? field.value.length : 0;
  try{ field.setSelectionRange(pos, pos); }catch(_){}
}

function poemEditorKeyDown(e){
  const field = e.target;
  if(!field.classList || !field.classList.contains("poem-edit-half")) return;
  const row = field.closest(".poem-edit-row");
  const isSadr = field.classList.contains("sadr");

  if(e.key === "Control"){
    e.preventDefault();
    if(e.repeat) return;
    showLiveWordHintFor("hadith");
    return;
  }

  if(e.key === "Tab"){
    e.preventDefault();
    if(e.shiftKey){
      if(!isSadr) poemEditorFocus(row.querySelector(".sadr"), true);
      else if(row.previousElementSibling) poemEditorFocus(row.previousElementSibling.querySelector(".ajz"), true);
      return;
    }
    if(isSadr){ poemEditorFocus(row.querySelector(".ajz"), false); return; }
    const next = row.nextElementSibling || poemEditorAddRow(row);
    poemEditorFocus(next.querySelector(".sadr"), false);
    return;
  }

  if(e.key === "Enter"){
    e.preventDefault();
    // بيت جديد تحت البيت الحالي مباشرة (لو اللي تحته فاضي ننزل له بدل ما نضيف سطر زيادة)
    let next = row.nextElementSibling;
    const nextEmpty = next && !next.querySelector(".sadr").value && !next.querySelector(".ajz").value;
    if(!nextEmpty) next = poemEditorAddRow(row);
    poemEditorFocus(next.querySelector(".sadr"), false);
    return;
  }

  if(e.key === "Backspace" && field.value === "" ){
    if(!isSadr){
      e.preventDefault();
      poemEditorFocus(row.querySelector(".sadr"), true);
      return;
    }
    const prev = row.previousElementSibling;
    if(prev){
      e.preventDefault();
      const rowEmpty = !row.querySelector(".ajz").value;
      if(rowEmpty){ row.remove(); poemEditorRenumber(); }
      poemEditorFocus(prev.querySelector(".ajz"), true);
      poemEditorSync();
    }
  }
}

// صندوق الكتابة ارتفاعه ثابت وبيعمل scroll جواه: نخلي السطر اللي بتكتب فيه ظاهر جوه الصندوق،
// وبعدين نتأكد إن صندوق التصحيح اللي تحته ظاهر في النافذة (من غير ما نزق الصندوق لفوق بزيادة)
function poemEditorKeepVisible(field){
  const editor = document.getElementById("poemEditor");
  const row = field && field.closest(".poem-edit-row");
  if(!editor || !row) return;
  const top = row.offsetTop, bottom = top + row.offsetHeight;
  if(top < editor.scrollTop) editor.scrollTop = top - 4;
  else if(bottom > editor.scrollTop + editor.clientHeight) editor.scrollTop = bottom - editor.clientHeight + 4;

  const liveBox = document.getElementById("liveCheckBoxHadith");
  const modal = editor.closest(".modal-box");
  if(!modal || !liveBox || !liveBox.classList.contains("shown")) return;
  const mRect = modal.getBoundingClientRect();
  const eRect = editor.getBoundingClientRect();
  const lRect = liveBox.getBoundingClientRect();
  const overflowBottom = lRect.bottom - mRect.bottom;
  if(overflowBottom > 0){
    // ننزل بالقدر اللي يظهر التصحيح بس من غير ما أول الصندوق يختفي فوق
    const room = eRect.top - mRect.top;
    modal.scrollTop += Math.min(overflowBottom + 8, Math.max(0, room));
  }
}

(function initPoemEditor(){
  const editor = document.getElementById("poemEditor");
  if(!editor) return;
  editor.addEventListener("keydown", poemEditorKeyDown);
  editor.addEventListener("input", (e) => { poemEditorSync(); poemEditorKeepVisible(e.target); });
  editor.addEventListener("focusin", (e) => { poemEditorSync(); poemEditorKeepVisible(e.target); });
})();

// ---------- Quiz (تسميع) ----------
function openQuiz(bookName, chapterId, numInBook){
  const book = BOOKS.find(b => b.bookName === bookName);
  const chapter = book.chapters.find(c => c.id === chapterId);
  const isPoem = book.contentType === "poem";
  const h = isPoem
    ? { numInBook: 0, text: chapter.hadiths.map(item => item.text).join(" ") }
    : chapter.hadiths.find(x => x.numInBook === numInBook);
  const key = hadithKey(bookName, chapterId, isPoem ? 0 : numInBook);

  activeQuiz = { key, hadith: h, chapterTitle: chapter.title, isPoem, poemLayout: isPoem ? buildPoemWordMap(chapter) : null, revealedWordsCount: 0, lastRating: null, takhrijCorrect: null,
                 hintWordIndex: null, hintCharsRevealed: 0,
                 narratorHint: { hintWordIndex: null, hintCount: 0 },
                 hadithHint: { hintWordIndex: null, hintCount: 0 } };

  document.getElementById("quizTitle").textContent = isPoem ? `تسميع ${chapter.hadiths.length === 1 ? "البيت" : "الباب كاملًا"}: ${chapter.title}` : `تسميع ${h.title || `حديث رقم ${h.numInBook}`} (باب: ${chapter.title})`;
  document.getElementById("quizInput").value = "";
  lastLiveCompleted = { narratorInput: null, quizInput: null };
  document.getElementById("quizInput").placeholder = isPoem ? "اكتب أبيات الباب هنا..." : "اكتب متن الحديث هنا بدون تشكيل...";
  document.querySelector(".hadith-field-label").textContent = isPoem ? "أبيات الباب" : "متن الحديث";
  // الشعر: محرر بخانتين لكل بيت بدل الصندوق الواحد
  document.getElementById("quizInput").style.display = isPoem ? "none" : "";
  document.getElementById("poemEditor").classList.toggle("shown", isPoem);
  document.getElementById("poemEditorHelp").classList.toggle("shown", isPoem);
  if(isPoem) poemEditorReset(); else document.getElementById("poemEditor").innerHTML = "";
  document.querySelector(".narrator-field-label").style.display = isPoem ? "none" : "";
  document.getElementById("narratorInput").style.display = isPoem ? "none" : "";
  document.getElementById("liveCheckBoxNarrator").style.display = isPoem ? "none" : "";
  document.getElementById("liveCheckBoxNarrator").nextElementSibling.style.display = isPoem ? "none" : "";
  document.getElementById("takhrijQuizBox").style.display = isPoem ? "none" : "";
  document.getElementById("narratorInput").value = "";
  document.getElementById("hintBox").className = "hint-box";
  document.getElementById("hintBox").textContent = "";
  document.getElementById("compareResult").innerHTML = "";
  document.getElementById("takhrijQuizBox").className = "takhrij-quiz-box";
  document.getElementById("takhrijResult").innerHTML = "";
  document.getElementById("selfRateBox").className = "self-rate";
  document.getElementById("manualReviewDate").value = "";

  // إعداد سويتش التصحيح اللحظي وصناديقه
  document.getElementById("liveCheckToggle").checked = liveCheckEnabled;
  const boxN = document.getElementById("liveCheckBoxNarrator");
  const boxH = document.getElementById("liveCheckBoxHadith");
  boxN.innerHTML = ""; boxH.innerHTML = "";
  boxN.classList.toggle("shown", liveCheckEnabled);
  boxH.classList.toggle("shown", liveCheckEnabled);

  // بناء خانات اختيار التخريج
  const checksWrap = document.getElementById("takhrijChecks");
  checksWrap.innerHTML = TAKHRIJ_SOURCES.filter(s => s !== "أخرى").map((src, idx) => `
    <label class="takhrij-check-item">
      <input type="checkbox" name="takhrijCheck" value="${src}">
      <span>${src}</span>
    </label>
  `).join("");

  document.getElementById("quizModal").classList.add("active");
}

function closeQuizModal(){
  document.getElementById("quizModal").classList.remove("active");
  document.getElementById("liveCheckBoxNarrator").innerHTML = "";
  document.getElementById("liveCheckBoxHadith").innerHTML = "";
  activeQuiz = null;
}

function showNextWordHint(){
  if(!activeQuiz) return;
  const words = tokenize(activeQuiz.hadith.narrator || "").concat(tokenize(activeQuiz.hadith.text || ""));
  activeQuiz.revealedWordsCount = Math.min(activeQuiz.revealedWordsCount + 1, words.length);
  const revealed = words.slice(0, activeQuiz.revealedWordsCount).join(" ");
  const box = document.getElementById("hintBox");
  box.className = "hint-box shown";
  box.innerHTML = `<b>البداية:</b> ${revealed} ...`;
}

function checkQuizAnswer(){
  if(!activeQuiz) return;
  const isPoem = activeQuiz.isPoem;
  const hadithText = document.getElementById("quizInput").value.trim();
  const narratorText = document.getElementById("narratorInput").value.trim();

  if(!hadithText){
    showToast("اكتب الأبيات قبل التحقق", true);
    return;
  }

  const narratorWords = tokenize(activeQuiz.hadith.narrator || "");
  const hadithWords = tokenize(activeQuiz.hadith.text);

  // الراوي والمتن بقوا في صندوقين منفصلين، فمفيش داعي لتخمين نقطة الفصل بالـ LCS —
  // كل صندوق بيتقارن مباشرة بجزئه المقابل من بيانات الحديث الأصلية.
  // (لو الراوي اتسيب فاضي، بيتعامل معاه كـ "لم يُكتب" لأنه اختياري)
  const userNarratorWords = tokenize(narratorText);
  const userNarratorNorm = userNarratorWords.map(normalizeForCompare);
  const userHadithWords = tokenize(hadithText);
  const userHadithNorm = userHadithWords.map(normalizeForCompare);

  const narratorNorm = narratorWords.map(normalizeForCompare);
  const hadithNorm = hadithWords.map(normalizeForCompare);

  function buildResult(origWords, origNorm, uWords, uNorm){
    const ops = lcsAlign(origWords, origNorm, uNorm);
    let correctCount = 0;
    let htmlParts = [];
    const items = [];
    ops.forEach(op => {
      if(op.type === "match"){
        htmlParts.push(`<span class="word-ok">${origWords[op.origIdx]}</span>`);
        items.push({ origIdx: op.origIdx, html: htmlParts[htmlParts.length-1] });
        correctCount++;
      } else if(op.type === "missing"){
        htmlParts.push(`<span class="word-missing">${origWords[op.origIdx]}</span>`);
        items.push({ origIdx: op.origIdx, html: htmlParts[htmlParts.length-1] });
      } else if(op.type === "extra"){
        htmlParts.push(`<span class="word-extra">${uWords[op.userIdx]}</span>`);
        items.push({ origIdx: null, html: htmlParts[htmlParts.length-1] });
      }
    });
    const percentage = origWords.length > 0 ? Math.round((correctCount / origWords.length) * 100) : 0;
    return { html: htmlParts.join(" "), items, correctCount, total: origWords.length, percentage };
  }

  const narratorResult = buildResult(narratorWords, narratorNorm, userNarratorWords, userNarratorNorm);
  const hadithResult = buildResult(hadithWords, hadithNorm, userHadithWords, userHadithNorm);

  const resultBox = document.getElementById("compareResult");
  resultBox.innerHTML = isPoem ? `
    <div style="margin-top:14px;">
      <div class="compare-section-label">نص الباب</div>
      <div class="compare-output">${activeQuiz.poemLayout ? renderPoemRows(activeQuiz.poemLayout, hadithResult.items, false) : hadithResult.html}</div>
      <div class="compare-percentage">
        نسبة الصحة: <b style="color:${hadithResult.percentage >= 80 ? 'var(--green-ok)' : 'var(--red-err)'}">${hadithResult.percentage}%</b>
        (${hadithResult.correctCount} من ${hadithResult.total})
      </div>
    </div>
    <div class="compare-legend">
      <span class="word-ok">أخضر = صحيح</span> ·
      <span class="word-missing">أحمر باهت = ناقص من كلامك</span> ·
      <span class="word-extra">مشطوب = كتبته زيادة أو غلط</span>
    </div>
  ` : `
    <div style="margin-top:14px;">
      <div class="compare-section-label">الراوي</div>
      <div class="compare-output">${narratorResult.html || "<span style='color:var(--ink-soft)'>(لم يُكتب)</span>"}</div>
      <div class="compare-percentage">
        نسبة الصحة: <b style="color:${narratorResult.percentage >= 80 ? 'var(--green-ok)' : 'var(--red-err)'}">${narratorResult.percentage}%</b>
        (${narratorResult.correctCount} من ${narratorResult.total})
      </div>
    </div>
    <div style="margin-top:14px;">
      <div class="compare-section-label">متن الحديث</div>
      <div class="compare-output">${hadithResult.html}</div>
      <div class="compare-percentage">
        نسبة الصحة: <b style="color:${hadithResult.percentage >= 80 ? 'var(--green-ok)' : 'var(--red-err)'}">${hadithResult.percentage}%</b>
        (${hadithResult.correctCount} من ${hadithResult.total})
      </div>
    </div>
    <div class="compare-legend">
      <span class="word-ok">أخضر = صحيح</span> ·
      <span class="word-missing">أحمر باهت = ناقص من كلامك</span> ·
      <span class="word-extra">مشطوب = كتبته زيادة أو غلط</span>
    </div>
  `;

  if(!activeQuiz.isPoem) document.getElementById("takhrijQuizBox").className = "takhrij-quiz-box shown";
  // بعد التحقق تظهر اختيارات المراجعة الأربعة مباشرة (زي tasme3)
  renderRateButtons();
  document.getElementById("selfRateBox").className = "self-rate shown";
}

function checkTakhrijAnswer(){
  if(!activeQuiz) return;
  const checked = Array.from(document.querySelectorAll('input[name="takhrijCheck"]:checked')).map(el => el.value);
  const correct = activeQuiz.hadith.correctTakhrij || [];

  if(checked.length === 0){
    showToast("اختر مصدر واحد على الأقل قبل التحقق", true);
    return;
  }

  // النجاح: نفس المجموعة تماماً (لا زيادة ولا نقصان)
  const sortedChecked = [...checked].sort();
  const sortedCorrect = [...correct].sort();
  const isCorrect = sortedChecked.length === sortedCorrect.length &&
    sortedChecked.every((v, i) => v === sortedCorrect[i]);

  activeQuiz.takhrijCorrect = isCorrect;

  const resultBox = document.getElementById("takhrijResult");
  if(isCorrect){
    resultBox.innerHTML = `<div class="takhrij-result-box correct">✓ صحيح! هذا الحديث ${correct.join(" و")}</div>`;
  } else {
    resultBox.innerHTML = `<div class="takhrij-result-box wrong">✗ غير صحيح. التخريج الصحيح: ${correct.join(" و")}</div>`;
  }

  renderRateButtons();
  document.getElementById("selfRateBox").className = "self-rate shown";
}

// ---------- Spaced Repetition ----------
const BASE_INTERVAL_DAYS = 1;
// نفس نظام مستودع tasme3: الفاصل الجديد = الفاصل السابق × المعامل (أقل حاجة يوم واحد)
// أول تسميع لأي باب/حديث (حفظ جديد) يرجع بعد يوم واحد مهما كان التقييم، وبعدها تبدأ المضاعفة
const RATINGS = {
  reset:  ["تصفير العداد", 1],
  hard:   ["صعب", 1.2],
  medium: ["متوسط", 2],
  easy:   ["سهل", 3]
};

function previousInterval(p){
  return Math.max(1, Math.round(+(p && p.intervalDays) || 1));
}
function nextInterval(p, rating){
  const isNew = !p || !p.lastReviewDate;
  if(rating === "reset" || isNew) return 1;
  return Math.max(1, Math.round(previousInterval(p) * RATINGS[rating][1]));
}
function daysLabel(n){
  return n === 1 ? "بعد يوم" : n === 2 ? "بعد يومين" : (n <= 10 ? `بعد ${n} أيام` : `بعد ${n} يومًا`);
}
function renderRateButtons(){
  const grid = document.getElementById("rateGrid");
  if(!grid || !activeQuiz) return;
  const p = progress[activeQuiz.key];
  grid.innerHTML = Object.entries(RATINGS).map(([key, [label]]) =>
    `<button class="rate-btn rate-${key}" onclick="submitSelfRating('${key}')">${label}<small>${daysLabel(nextInterval(p, key))}</small></button>`
  ).join("");
}

// التاريخ بالتوقيت المحلي (مش UTC) عشان «بعد يوم» تبقى فعلاً اليوم اللي بعده في مصر
function localDateStr(d){
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function todayStr(){
  return localDateStr(new Date());
}

function addDays(dateStr, days){
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + days);
  return localDateStr(d);
}

function isDue(key){
  const p = progress[key];
  if(!p || !p.nextReviewDate) return false;
  return p.nextReviewDate <= todayStr();
}

function daysDiff(a, b){
  const d1 = new Date(a + "T00:00:00");
  const d2 = new Date(b + "T00:00:00");
  return Math.round((d2 - d1) / (1000*60*60*24));
}

function recordReview(key, reviewDate, rating){
  const p = progress[key] || { history: [] };
  const prevInterval = p.intervalDays || 0;

  let newInterval;
  if(rating === "manual"){
    // تسجيل تاريخ يدوي بدون تقييم: نحافظ على نفس الفترة القديمة أو نبدأ بالأساسية
    newInterval = prevInterval > 0 ? prevInterval : BASE_INTERVAL_DAYS;
  } else {
    newInterval = nextInterval(progress[key], rating);
  }

  p.lastReviewDate = reviewDate;
  p.intervalDays = newInterval;
  p.nextReviewDate = addDays(reviewDate, newInterval);
  p.history = p.history || [];
  p.history.push({ date: reviewDate, rating: rating, intervalBefore: prevInterval || null, intervalAfter: newInterval, successful: rating === "manual" ? null : rating !== "reset" });
  p.rating = rating === "manual" ? (p.rating || null) : rating;

  progress[key] = p;
  saveProgress();
}

function submitSelfRating(rating){
  if(!activeQuiz) return;
  recordReview(activeQuiz.key, todayStr(), rating);
  showToast(`تم تسجيل «${RATINGS[rating][0]}» ✓ — المراجعة القادمة ${daysLabel(progress[activeQuiz.key].intervalDays)}`);
  closeQuizModal();
  refreshAfterProgress();
}

function submitManualDate(){
  if(!activeQuiz) return;
  const dateVal = document.getElementById("manualReviewDate").value;
  if(!dateVal){
    showToast("اختر تاريخ أولاً", true);
    return;
  }
  recordReview(activeQuiz.key, dateVal, "manual");
  showToast("تم تسجيل تاريخ المراجعة اليدوي ✓");
  closeQuizModal();
  refreshAfterProgress();
}

function refreshAfterProgress(){
  if(document.getElementById("view-review").classList.contains("active")){
    renderReviewTab();
  }
  if(document.getElementById("view-chapter-content").classList.contains("active")){
    const book = BOOKS[currentBookIdx];
    const chapter = book.chapters.find(c => c.id === currentChapterId);
    renderHadiths(book, chapter);
  }
  if(document.getElementById("view-chapters").classList.contains("active") && currentBookIdx !== null){
    renderChaptersList();
  }
  updateReviewBadge();
}

// ---------- Review Tab ----------
function getAllDueHadiths(){
  const results = [];
  BOOKS.forEach(book => {
    book.chapters.forEach(chapter => {
      if(book.contentType === "poem"){
        const key = hadithKey(book.bookName, chapter.id, 0);
        const p = progress[key];
        if(p && p.nextReviewDate && p.nextReviewDate <= todayStr()){
          results.push({
            key, book, chapter, hadith: { numInBook: 0, numInChapter: 0, text: chapter.hadiths.map(h => h.text).join(" ") },
            nextReviewDate: p.nextReviewDate,
            overdueDays: daysDiff(p.nextReviewDate, todayStr())
          });
        }
        return;
      }
      chapter.hadiths.forEach(h => {
        const key = hadithKey(book.bookName, chapter.id, h.numInBook);
        const p = progress[key];
        if(p && p.nextReviewDate && p.nextReviewDate <= todayStr()){
          results.push({ key, book, chapter, hadith: h, nextReviewDate: p.nextReviewDate, overdueDays: daysDiff(p.nextReviewDate, todayStr()) });
        }
      });
    });
  });
  results.sort((a,b) => b.overdueDays - a.overdueDays);
  return results;
}

function renderReviewTab(){
  const due = getAllDueHadiths();
  const overdueOnly = due.filter(d => d.overdueDays > 0);
  const todayOnly = due.filter(d => d.overdueDays === 0);

  const summary = document.getElementById("reviewSummary");
  summary.innerHTML = `
    <div class="stat-box overdue">
      <div class="num">${overdueOnly.length}</div>
      <div class="lbl">متأخرة</div>
    </div>
    <div class="stat-box">
      <div class="num">${todayOnly.length}</div>
      <div class="lbl">مستحقة اليوم</div>
    </div>
    <div class="stat-box">
      <div class="num">${due.length}</div>
      <div class="lbl">الإجمالي</div>
    </div>
  `;

  const list = document.getElementById("reviewList");
  list.innerHTML = "";

  if(due.length === 0){
    list.innerHTML = `
      <div class="empty-state">
        <div class="emoji">✅</div>
        <div>مافيش أحاديث مستحقة للمراجعة دلوقتي، تبارك الله عليك</div>
      </div>
    `;
    return;
  }

  due.forEach(item => {
    const el = document.createElement("div");
    el.className = "review-item " + (item.overdueDays > 0 ? "overdue" : "today");
    let tagText = item.overdueDays > 0 ? `متأخر ${item.overdueDays} يوم` : "مستحق اليوم";
    el.innerHTML = `
      <div class="info">
        <div class="title">${item.book.contentType === "poem" ? `تسميع ${item.hadith.numInChapter === 0 ? "الباب" : "البيت"} كاملًا — ${item.chapter.title}` : (item.hadith.title || `حديث رقم ${item.hadith.numInBook}`)} — ${item.chapter.title}</div>
        <div class="sub">${item.book.bookName} · ${item.book.contentType === "poem" ? `${item.chapter.hadiths.length} بيتًا — تسميع واحد` : `حديث رقم ${item.hadith.numInChapter} في الباب` }</div>
      </div>
      <span class="due-tag">${tagText}</span>
    `;
    el.onclick = () => openQuiz(item.book.bookName, item.chapter.id, item.book.contentType === "poem" ? 0 : item.hadith.numInBook);
    list.appendChild(el);
  });
}

function updateReviewBadge(){
  const due = getAllDueHadiths();
  const badge = document.getElementById("reviewBadge");
  if(due.length > 0){
    badge.style.display = "flex";
    badge.textContent = due.length > 99 ? "99+" : due.length;
  } else {
    badge.style.display = "none";
  }
}

// ---------- Auth ----------
function switchAuthTab(mode){
  authMode = mode;
  document.getElementById("tabLogin").classList.toggle("active", mode === "login");
  document.getElementById("tabSignup").classList.toggle("active", mode === "signup");
  document.getElementById("authSubmitBtn").textContent = mode === "login" ? "تسجيل الدخول" : "إنشاء الحساب";
  document.getElementById("authMsg").textContent = "";
}

function submitAuth(){
  const msgEl = document.getElementById("authMsg");
  msgEl.className = "auth-msg";
  msgEl.textContent = "";

  if(!fbReady){
    msgEl.className = "auth-msg err";
    msgEl.textContent = "خدمة المزامنة غير متاحة الآن، حاول تاني بعد قليل";
    return;
  }

  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;

  if(!email || !password){
    msgEl.className = "auth-msg err";
    msgEl.textContent = "من فضلك اكتب البريد وكلمة المرور";
    return;
  }

  const action = authMode === "login"
    ? fbFns.signInWithEmailAndPassword(auth, email, password)
    : fbFns.createUserWithEmailAndPassword(auth, email, password);

  action
    .then(() => {
      msgEl.className = "auth-msg ok";
      msgEl.textContent = authMode === "login" ? "تم تسجيل الدخول ✓" : "تم إنشاء الحساب ✓";
      setTimeout(() => goToBooks(), 700);
    })
    .catch(err => {
      msgEl.className = "auth-msg err";
      msgEl.textContent = translateAuthError(err.code);
    });
}

function translateAuthError(code){
  const map = {
    "auth/invalid-email": "البريد الإلكتروني غير صحيح",
    "auth/user-not-found": "لا يوجد حساب بهذا البريد",
    "auth/wrong-password": "كلمة المرور غير صحيحة",
    "auth/invalid-credential": "بيانات الدخول غير صحيحة",
    "auth/email-already-in-use": "هذا البريد مسجّل من قبل، سجّل دخول بدل إنشاء حساب",
    "auth/weak-password": "كلمة المرور ضعيفة، لازم تكون ٦ أحرف على الأقل",
    "auth/too-many-requests": "محاولات كتير، حاول بعد شوية"
  };
  return map[code] || ("حصل خطأ: " + code);
}

function doLogout(){
  if(!fbReady) return;
  fbFns.signOut(auth).then(() => {
    showToast("تم تسجيل الخروج");
    goToBooks();
  });
}

// ---------- Init ----------
loadLocalProgress();
const initialState = location.hash ? hashToState(location.hash) : { view: "books" };
history.replaceState(initialState, "", "#" + stateToHash(initialState));
applyState(initialState, false);
updateReviewBadge();
initFirebase(); // تحميل Firebase بشكل غير معطّل لباقي التطبيق

// جعل الدوال متاحة من onclick في الـ HTML (لأن الملف module)
window.switchTab = switchTab;
window.goToBooks = goToBooks;
window.goToChapters = goToChapters;
window.showAuthView = showAuthView;
window.openBook = openBook;
window.openChapter = openChapter;
window.toggleHadithText = toggleHadithText;
window.openQuiz = openQuiz;
window.closeQuizModal = closeQuizModal;
window.showNextWordHint = showNextWordHint;
window.showLiveWordHint = showLiveWordHint;
window.showLiveWordHintFor = showLiveWordHintFor;
window.checkQuizAnswer = checkQuizAnswer;
window.checkTakhrijAnswer = checkTakhrijAnswer;
window.submitSelfRating = submitSelfRating;
window.submitManualDate = submitManualDate;
window.switchAuthTab = switchAuthTab;
window.submitAuth = submitAuth;
window.doLogout = doLogout;

// التصحيح اللحظي
window.onLiveCheckToggleChange = onLiveCheckToggleChange;
window.handleNarratorInputChange = handleNarratorInputChange;
window.handleQuizInputChange = handleQuizInputChange;
window.handleNarratorInputKey = handleNarratorInputKey;
window.handleQuizInputKey = handleQuizInputKey;
