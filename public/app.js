const translations = {
  en: {
    latest: "Latest News",
    categories: "Categories",
    about: "About",
    heroEyebrow: "THE WORLD OF GAMING, IN ONE PLACE",
    heroTitle: "LEVEL UP YOUR<br><span>GAMING NEWS.</span>",
    heroText: "The latest updates, stories and gaming headlines — collected automatically, in Bangla and English.",
    explore: "Explore Latest News",
    totalNews: "Published stories",
    activeFeeds: "Active RSS feeds",
    autoUpdate: "Automatic updates",
    browse: "BROWSE BY GAME",
    allGames: "All News",
    allDesc: "Everything gaming",
    gtaDesc: "Grand Theft Auto",
    ffDesc: "Garena updates",
    pubgDesc: "Battlegrounds news",
    efDesc: "Football gaming",
    other: "Other Gaming",
    otherDesc: "More games",
    freshStories: "FRESH FROM THE FEED",
    refresh: "Refresh",
    loadMore: "Load More",
    aboutEyebrow: "BUILT FOR GAMERS",
    aboutTitle: "Stay in the game.",
    aboutText: "GameZone BD collects gaming headlines from RSS sources and creates short rule-based summaries. Always visit the original publisher for the full story.",
    footer: "Play fair. Stay informed.",
    search: "Search gaming news...",
    read: "Read original story ↗",
    noNews: "No stories found. Try another category or refresh."
  },

  bn: {
    latest: "সর্বশেষ খবর",
    categories: "ক্যাটাগরি",
    about: "আমাদের সম্পর্কে",
    heroEyebrow: "গেমিং দুনিয়ার খবর, এক জায়গায়",
    heroTitle: "আপনার গেমিং<br><span>খবর এখন হাতের মুঠোয়।</span>",
    heroText: "নতুন আপডেট, গল্প ও গেমিং সংবাদ — স্বয়ংক্রিয়ভাবে সংগ্রহ করা হয়।",
    explore: "সর্বশেষ খবর দেখুন",
    totalNews: "প্রকাশিত খবর",
    activeFeeds: "সক্রিয় RSS ফিড",
    autoUpdate: "স্বয়ংক্রিয় আপডেট",
    browse: "গেম অনুযায়ী দেখুন",
    allGames: "সব খবর",
    allDesc: "সব ধরনের গেমিং",
    gtaDesc: "গ্র্যান্ড থেফট অটো",
    ffDesc: "গ্যারেনা আপডেট",
    pubgDesc: "ব্যাটলগ্রাউন্ডস খবর",
    efDesc: "ফুটবল গেমিং",
    other: "অন্যান্য গেমিং",
    otherDesc: "আরও গেম",
    freshStories: "নতুন সংগ্রহ করা খবর",
    refresh: "রিফ্রেশ",
    loadMore: "আরও খবর",
    aboutEyebrow: "গেমারদের জন্য",
    aboutTitle: "গেমিং দুনিয়ার সঙ্গে থাকুন।",
    aboutText: "GameZone BD RSS সোর্স থেকে গেমিং খবর সংগ্রহ করে এবং নিয়মভিত্তিক পদ্ধতিতে সংক্ষিপ্ত সারাংশ তৈরি করে। সম্পূর্ণ খবরের জন্য মূল প্রকাশকের ওয়েবসাইট দেখুন।",
    footer: "সচেতন থাকুন, গেমিং উপভোগ করুন।",
    search: "গেমিং খবর খুঁজুন...",
    read: "মূল খবর পড়ুন ↗",
    noNews: "কোনো খবর পাওয়া যায়নি। অন্য ক্যাটাগরি নির্বাচন করুন অথবা রিফ্রেশ করুন।"
  }
};

let language = "en";
let category = "All";
let page = 1;
let searchTimer;
let requestNumber = 0;

const grid = document.getElementById("newsGrid");
const notice = document.getElementById("notice");
const searchInput = document.getElementById("searchInput");
const emptyState = document.getElementById("emptyState");
const loadMoreBtn = document.getElementById("loadMoreBtn");

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function safeURL(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function formatDate(value) {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat(
    language === "bn" ? "bn-BD" : "en-US",
    { dateStyle: "medium" }
  ).format(date);
}

function iconFor(cat) {
  return {
    "GTA VI": "🚘",
    "Free Fire": "🔥",
    "PUBG": "🎯",
    "eFootball": "⚽"
  }[cat] || "🎮";
}

function card(item) {
  // API already returns title and summary according to selected language.
  const title = item.title || "Gaming News";
  const summary = item.summary || "";
  const imageURL = safeURL(item.image);
  const storyURL = safeURL(item.url);

  const image = imageURL
    ? `<img src="${escapeHTML(imageURL)}"
         alt="${escapeHTML(title)}"
         loading="lazy"
         onerror="this.remove()">`
    : `<span class="image-fallback">${iconFor(item.category)}</span>`;

  const readLink = storyURL
    ? `<a class="read-link"
         href="${escapeHTML(storyURL)}"
         target="_blank"
         rel="noopener noreferrer">
         ${translations[language].read}
       </a>`
    : "";

  return `
    <article class="news-card">
      <div class="news-image">
        ${image}
      </div>

      <div class="news-body">
        <div class="meta">
          <span class="pill">${escapeHTML(item.category || "Gaming")}</span>
          <span>${escapeHTML(formatDate(item.publishedAt))}</span>
        </div>

        <h3>${escapeHTML(title)}</h3>

        <p>${escapeHTML(summary)}</p>

        <div class="meta">
          <span>${escapeHTML(item.source || "")}</span>
        </div>

        ${readLink}
      </div>
    </article>
  `;
}

function applyLanguage() {
  document.documentElement.lang = language;

  document.querySelectorAll("[data-i18n]").forEach(element => {
    const key = element.dataset.i18n;

    if (translations[language][key]) {
      element.innerHTML = translations[language][key];
    }
  });

  document.getElementById("languageBtn").textContent =
    language === "en" ? "বাংলা" : "English";

  searchInput.placeholder = translations[language].search;

  renderNews(true);
}

document.getElementById("languageBtn").addEventListener("click", () => {
  language = language === "en" ? "bn" : "en";
  applyLanguage();
});

async function renderNews(reset = false) {
  const thisRequest = ++requestNumber;

  if (reset) {
    page = 1;
    grid.innerHTML = `
      <div class="loading-card">
        ${language === "bn" ? "খবর লোড হচ্ছে…" : "Loading gaming news…"}
      </div>
    `;

    emptyState.hidden = true;
    loadMoreBtn.hidden = true;
  }

  const params = new URLSearchParams({
    category: category,
    search: searchInput.value.trim(),
    lang: language,
    page: String(page)
  });

  try {
    const response = await fetch(`/api/news?${params}`);

    if (!response.ok) {
      throw new Error("Could not load news");
    }

    const data = await response.json();

    // Ignore an older request if a newer search has started.
    if (thisRequest !== requestNumber) return;

    const news = Array.isArray(data.news) ? data.news : [];

    if (reset) {
      grid.innerHTML = "";
    }

    if (news.length === 0 && reset) {
      emptyState.hidden = false;
      emptyState.textContent = translations[language].noNews;
      loadMoreBtn.hidden = true;
      return;
    }

    if (news.length > 0) {
      emptyState.hidden = true;
      grid.insertAdjacentHTML(
        "beforeend",
        news.map(item => card(item)).join("")
      );
    }

    loadMoreBtn.hidden = news.length < 24;

  } catch (error) {
    if (thisRequest !== requestNumber) return;

    if (reset) {
      grid.innerHTML = `
        <div class="loading-card">
          ${escapeHTML(error.message)}
        </div>
      `;
    } else {
      notice.textContent = language === "bn"
        ? "আরও খবর লোড করা যায়নি।"
        : "Could not load more stories.";
    }

    loadMoreBtn.hidden = true;
  }
}

// Category buttons
document.querySelectorAll("[data-category]").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-category]").forEach(element => {
      element.classList.remove("active");
    });

    button.classList.add("active");
    category = button.dataset.category || "All";

    renderNews(true);
  });
});

// Search
searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);

  searchTimer = setTimeout(() => {
    renderNews(true);
  }, 350);
});

// Load more
loadMoreBtn.addEventListener("click", () => {
  page++;
  renderNews(false);
});

// Refresh news
document.getElementById("refreshBtn").addEventListener("click", async () => {
  const button = document.getElementById("refreshBtn");

  button.disabled = true;

  notice.textContent = language === "bn"
    ? "নতুন খবর খোঁজা হচ্ছে…"
    : "Checking for new stories…";

  try {
    const response = await fetch("/api/sync", {
      method: "POST"
    });

    if (!response.ok) {
      throw new Error("Refresh failed");
    }

    await renderNews(true);

    notice.textContent = language === "bn"
      ? "খবর আপডেট সম্পন্ন।"
      : "News refresh complete.";

    await loadStatus();

  } catch (error) {
    notice.textContent = language === "bn"
      ? "আপডেট করা যায়নি। আবার চেষ্টা করুন।"
      : "Could not refresh news. Please try again.";

  } finally {
    button.disabled = false;
  }
});

// Website status
async function loadStatus() {
  try {
    const response = await fetch("/api/status");

    if (!response.ok) return;

    const data = await response.json();

    document.getElementById("newsCount").textContent =
      data.totalNews ?? 0;

    document.getElementById("feedCount").textContent =
      data.activeFeeds ?? 0;

    document.getElementById("syncStatus").textContent =
      "AUTO";

  } catch (error) {
    console.log("Status could not be loaded.");
  }
}

// Footer year
document.getElementById("year").textContent =
  new Date().getFullYear();

// Start website
applyLanguage();
loadStatus();

// Update statistics every minute
setInterval(loadStatus, 60000);
