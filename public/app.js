const translations = {
  en: {
    latest:"Latest News",categories:"Categories",about:"About",
    heroEyebrow:"THE WORLD OF GAMING, IN ONE PLACE",heroTitle:"LEVEL UP YOUR<br><span>GAMING NEWS.</span>",
    heroText:"The latest updates, stories and gaming headlines — collected automatically, in Bangla and English.",
    explore:"Explore Latest News",totalNews:"Published stories",activeFeeds:"Active RSS feeds",autoUpdate:"Automatic updates",
    browse:"BROWSE BY GAME",allGames:"All News",allDesc:"Everything gaming",gtaDesc:"Grand Theft Auto",ffDesc:"Garena updates",
    pubgDesc:"Battlegrounds news",efDesc:"Football gaming",other:"Other Gaming",otherDesc:"More games",
    freshStories:"FRESH FROM THE FEED",refresh:"Refresh",loadMore:"Load More",
    aboutEyebrow:"BUILT FOR GAMERS",aboutTitle:"Stay in the game.",
    aboutText:"GameZone BD gathers gaming headlines from RSS sources and uses AI to create short bilingual summaries. Always visit the original publisher for the full story.",
    footer:"Play fair. Stay informed.",search:"Search gaming news...",read:"Read original story ↗",noNews:"No stories yet. Try refreshing after adding RSS feeds."
  },
  bn: {
    latest:"সর্বশেষ খবর",categories:"ক্যাটাগরি",about:"আমাদের সম্পর্কে",
    heroEyebrow:"গেমিং দুনিয়ার খবর, এক জায়গায়",heroTitle:"আপনার গেমিং<br><span>খবর এখন হাতের মুঠোয়।</span>",
    heroText:"নতুন আপডেট, গল্প ও গেমিং সংবাদ — বাংলা ও ইংরেজিতে স্বয়ংক্রিয়ভাবে সংগ্রহ করা হয়।",
    explore:"সর্বশেষ খবর দেখুন",totalNews:"প্রকাশিত খবর",activeFeeds:"সক্রিয় RSS ফিড",autoUpdate:"স্বয়ংক্রিয় আপডেট",
    browse:"গেম অনুযায়ী দেখুন",allGames:"সব খবর",allDesc:"সব ধরনের গেমিং",gtaDesc:"গ্র্যান্ড থেফট অটো",ffDesc:"গ্যারেনা আপডেট",
    pubgDesc:"ব্যাটলগ্রাউন্ডস খবর",efDesc:"ফুটবল গেমিং",other:"অন্যান্য গেমিং",otherDesc:"আরও গেম",
    freshStories:"নতুন সংগ্রহ করা খবর",refresh:"রিফ্রেশ",loadMore:"আরও খবর",
    aboutEyebrow:"গেমারদের জন্য",aboutTitle:"গেমিং দুনিয়ার সঙ্গে থাকুন।",
    aboutText:"GameZone BD RSS সোর্স থেকে গেমিং খবর সংগ্রহ করে এবং AI দিয়ে বাংলা ও ইংরেজিতে সংক্ষিপ্ত সারাংশ তৈরি করে। সম্পূর্ণ খবরের জন্য মূল প্রকাশকের ওয়েবসাইট দেখুন।",
    footer:"সচেতন থাকুন, গেমিং উপভোগ করুন।",search:"গেমিং খবর খুঁজুন...",read:"মূল খবর পড়ুন ↗",noNews:"এখনো কোনো খবর পাওয়া যায়নি। RSS ফিড যোগ করে আবার চেষ্টা করুন।"
  }
};

let language = "en";
let category = "All";
let page = 1;
let searchTimer;
const grid = document.getElementById("newsGrid");
const notice = document.getElementById("notice");

function applyLanguage() {
  document.documentElement.lang = language;
  document.querySelectorAll("[data-i18n]").forEach(el => {
    const key = el.dataset.i18n;
    if (translations[language][key]) el.innerHTML = translations[language][key];
  });
  document.getElementById("languageBtn").textContent = language === "en" ? "বাংলা" : "English";
  document.getElementById("searchInput").placeholder = translations[language].search;
  renderNews(true);
}
document.getElementById("languageBtn").addEventListener("click", () => {
  language = language === "en" ? "bn" : "en";
  applyLanguage();
});

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(language === "bn" ? "bn-BD" : "en-US", {dateStyle:"medium"}).format(date);
}
function iconFor(cat) {
  return {"GTA VI":"🚘","Free Fire":"🔥","PUBG":"🎯","eFootball":"⚽"}[cat] || "🎮";
}
function card(item) {
  const title = language === "bn" ? item.titleBn : item.titleEn;
  const summary = language === "bn" ? item.summaryBn : item.summaryEn;
  const image = item.image && /^https?:\/\//i.test(item.image)
    ? `<img src="${escapeHTML(item.image)}" alt="" loading="lazy" onerror="this.remove()">`
    : `<span class="image-fallback">${iconFor(item.category)}</span>`;
  return `<article class="news-card">
    <div class="news-image">${image}</div>
    <div class="news-body">
      <div class="meta"><span class="pill">${escapeHTML(item.category)}</span><span>${escapeHTML(formatDate(item.publishedAt))}</span></div>
      <h3>${escapeHTML(title || item.titleEn)}</h3>
      <p>${escapeHTML(summary || "")}</p>
      <div class="meta"><span>${escapeHTML(item.source)}</span></div>
      <a class="read-link" href="${escapeHTML(item.url)}" target="_blank" rel="noopener noreferrer">${translations[language].read}</a>
    </div>
  </article>`;
}

async function renderNews(reset = false) {
  if (reset) {
    page = 1;
    grid.innerHTML = `<div class="loading-card">${language === "bn" ? "খবর লোড হচ্ছে…" : "Loading gaming news…"}</div>`;
  }
  const params = new URLSearchParams({
    category,
    search: document.getElementById("searchInput").value.trim(),
    lang: language,
    page: String(page)
  });
  try {
    const response = await fetch(`/api/news?${params}`);
    if (!response.ok) throw new Error("Could not load news");
    const data = await response.json();
    if (reset) grid.innerHTML = "";
    if (!data.news.length && reset) {
      document.getElementById("emptyState").hidden = false;
      document.getElementById("emptyState").textContent = translations[language].noNews;
    } else {
      document.getElementById("emptyState").hidden = true;
      grid.insertAdjacentHTML("beforeend", data.news.map(card).join(""));
    }
    document.getElementById("loadMoreBtn").hidden = data.news.length < 24;
  } catch (error) {
    grid.innerHTML = `<div class="loading-card">${escapeHTML(error.message)}. Is the server running?</div>`;
  }
}

document.querySelectorAll(".category-card").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".category-card").forEach(el => el.classList.remove("active"));
    button.classList.add("active");
    category = button.dataset.category;
    renderNews(true);
  });
});
document.getElementById("searchInput").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => renderNews(true), 350);
});
document.getElementById("loadMoreBtn").addEventListener("click", () => {
  page++;
  renderNews(false);
});
document.getElementById("refreshBtn").addEventListener("click", async () => {
  const button = document.getElementById("refreshBtn");
  button.disabled = true;
  notice.textContent = language === "bn" ? "নতুন খবর খোঁজা হচ্ছে…" : "Checking for new stories…";
  try {
    await fetch("/api/sync", {method:"POST"});
    await renderNews(true);
    notice.textContent = language === "bn" ? "খবর আপডেট সম্পন্ন।" : "News refresh complete.";
    loadStatus();
  } catch {
    notice.textContent = language === "bn" ? "আপডেট করা যায়নি।" : "Could not refresh news.";
  } finally {
    button.disabled = false;
  }
});

async function loadStatus() {
  try {
    const response = await fetch("/api/status");
    const data = await response.json();
    document.getElementById("newsCount").textContent = data.totalNews;
    document.getElementById("feedCount").textContent = data.activeFeeds;
    document.getElementById("syncStatus").textContent = "AUTO";
  } catch {}
}
document.getElementById("year").textContent = new Date().getFullYear();
applyLanguage();
loadStatus();
setInterval(loadStatus, 60000);
