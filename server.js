import express from "express";
import Parser from "rss-parser";
import Database from "better-sqlite3";
import cron from "node-cron";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const parser = new Parser({ timeout: 15000 });

const db = new Database(path.join(__dirname, "gamezone.db"));

const PORT = Number(process.env.PORT || 3000);
const MAX_ITEMS = Number(process.env.MAX_ITEMS_PER_FEED || 12);
const SYNC_MINUTES = Math.max(
  5,
  Number(process.env.AUTO_SYNC_MINUTES || 30)
);

// Translation safety limits
const DAILY_TRANSLATION_LIMIT = 3500;
const MAX_TRANSLATIONS_PER_SYNC = 2;
const MAX_TRANSLATION_LENGTH = 450;

app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "public")));

db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS news (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    url TEXT NOT NULL UNIQUE,
    title_en TEXT NOT NULL,
    title_bn TEXT NOT NULL,
    summary_en TEXT NOT NULL,
    summary_bn TEXT NOT NULL,
    category TEXT NOT NULL,
    source TEXT NOT NULL,
    image_url TEXT,
    published_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS feeds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    url TEXT NOT NULL UNIQUE,
    enabled INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS translation_usage (
    usage_date TEXT PRIMARY KEY,
    characters INTEGER NOT NULL DEFAULT 0
  );
`);

const defaultFeeds = [
  ["IGN Gaming", "https://feeds.feedburner.com/ign/games-all"],
  ["PC Gamer", "https://www.pcgamer.com/rss/"],
  ["GameSpot", "https://www.gamespot.com/feeds/news/"]
];

const insertFeed = db.prepare(`
  INSERT OR IGNORE INTO feeds (name, url, enabled)
  VALUES (?, ?, 1)
`);

for (const feed of defaultFeeds) {
  insertFeed.run(...feed);
}

const insertNews = db.prepare(`
  INSERT OR IGNORE INTO news (
    url, title_en, title_bn, summary_en, summary_bn,
    category, source, image_url, published_at, created_at
  )
  VALUES (
    @url, @title_en, @title_bn, @summary_en, @summary_bn,
    @category, @source, @image_url, @published_at, @created_at
  )
`);

const updateNews = db.prepare(`
  UPDATE news SET
    title_en = @title_en,
    title_bn = @title_bn,
    summary_en = @summary_en,
    summary_bn = @summary_bn,
    category = @category,
    source = @source,
    image_url = @image_url,
    published_at = @published_at
  WHERE url = @url
`);

const findNews = db.prepare(`
  SELECT title_en, title_bn, summary_en, summary_bn
  FROM news
  WHERE url = ?
`);

function cleanText(value, max = 5000) {
  return String(value || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function detectCategory(text) {
  const s = String(text || "").toLowerCase();

  if (/gta|grand theft auto|rockstar/.test(s)) {
    return "GTA VI";
  }

  if (/free fire|garena/.test(s)) {
    return "Free Fire";
  }

  if (/pubg|battlegrounds|krafton/.test(s)) {
    return "PUBG";
  }

  if (/efootball|e-football|konami/.test(s)) {
    return "eFootball";
  }

  return "Other Gaming";
}

function getImage(item) {
  if (item.enclosure?.url) {
    return item.enclosure.url;
  }

  const html =
    item.content ||
    item["content:encoded"] ||
    item.summary ||
    "";

  const match = String(html).match(
    /<img[^>]+src=["']([^"']+)["']/i
  );

  return match?.[1] || null;
}

function todayUTC() {
  return new Date().toISOString().slice(0, 10);
}

function getTranslationUsage() {
  const row = db.prepare(`
    SELECT characters
    FROM translation_usage
    WHERE usage_date = ?
  `).get(todayUTC());

  return row?.characters || 0;
}

// Reserve characters before calling the translation service.
// Failed requests also count toward our local safety limit.
function reserveTranslationCharacters(amount) {
  const date = todayUTC();

  const result = db.prepare(`
    INSERT INTO translation_usage (usage_date, characters)
    VALUES (?, ?)
    ON CONFLICT(usage_date)
    DO UPDATE SET characters = characters + excluded.characters
    WHERE characters + excluded.characters <= ?
  `).run(date, amount, DAILY_TRANSLATION_LIMIT);

  return result.changes > 0;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// MyMemory English-to-Bengali translator
async function translateToBengali(text) {
  const original = cleanText(text, MAX_TRANSLATION_LENGTH);

  if (!original) return null;

  if (/[ঀ-৿]/.test(original)) {
    return original;
  }

  if (!reserveTranslationCharacters(original.length)) {
    console.log("Daily translation budget reached.");
    return null;
  }

  try {
    const params = new URLSearchParams({
      q: original,
      langpair: "en|bn"
    });

    const response = await fetch(
      `https://api.mymemory.translated.net/get?${params}`,
      {
        signal: AbortSignal.timeout(12000),
        headers: {
          "Accept": "application/json"
        }
      }
    );

    if (!response.ok) {
      throw new Error(`Translation HTTP ${response.status}`);
    }

    const data = await response.json();

    if (data.responseStatus !== 200) {
      throw new Error(
        data.responseDetails || "Translation service error"
      );
    }

    const translated = cleanText(
      data.responseData?.translatedText || "",
      1500
    );

    if (
      !translated ||
      /MYMEMORY WARNING/i.test(translated)
    ) {
      throw new Error("Invalid translation response");
    }

    return translated;

  } catch (error) {
    console.error("Translation error:", error.message);
    return null;
  }
}

function makeFallbackSummary() {
  return "বাংলা অনুবাদ আপাতত পাওয়া যাচ্ছে না। সম্পূর্ণ খবরের জন্য মূল প্রকাশকের ওয়েবসাইট দেখুন।";
}

function needsTranslation(existing, title, summary) {
  if (!existing) return true;

  const titleNeedsWork =
    existing.title_en !== title ||
    !existing.title_bn ||
    existing.title_bn === existing.title_en;

  const summaryNeedsWork =
    existing.summary_en !== summary ||
    !existing.summary_bn ||
    existing.summary_bn === existing.summary_en ||
    existing.summary_bn.startsWith("এই খবরের সংক্ষিপ্ত বিবরণ:") ||
    existing.summary_bn === makeFallbackSummary();

  return titleNeedsWork || summaryNeedsWork;
}

let syncRunning = false;

async function syncFeeds() {
  if (syncRunning) {
    return { skipped: true };
  }

  syncRunning = true;

  let added = 0;
  let updated = 0;
  let checked = 0;
  let translated = 0;

  try {
    const feeds = db
      .prepare("SELECT * FROM feeds WHERE enabled = 1")
      .all();

    for (const feed of feeds) {
      try {
        const parsed = await parser.parseURL(feed.url);
        const items = (parsed.items || []).slice(0, MAX_ITEMS);

        for (const item of items) {
          const url = item.link;
          const title = cleanText(item.title, 220);

          if (!url || !title) continue;

          const description = cleanText(
            item.contentSnippet ||
            item.summary ||
            item.content ||
            item["content:encoded"] ||
            "",
            1800
          );

          const excerpt = description
            ? description.slice(0, 350)
            : `${title}. Read the original source for more details.`;

          const category = detectCategory(
            `${title} ${description}`
          );

          const existing = findNews.get(url);

          // Preserve valid translations when the source text is unchanged.
          let title_bn =
            existing && existing.title_en === title
              ? existing.title_bn
              : title;

          let summary_bn =
            existing && existing.summary_en === excerpt
              ? existing.summary_bn
              : makeFallbackSummary();

          const canTranslate =
            needsTranslation(existing, title, excerpt) &&
            translated < MAX_TRANSLATIONS_PER_SYNC;

          if (canTranslate) {
            // Translate one article at a time.
            const translatedTitle = await translateToBengali(title);

            await sleep(1100);

            const translatedSummary =
              await translateToBengali(excerpt);

            if (translatedTitle) {
              title_bn = translatedTitle;
            }

            if (translatedSummary) {
              summary_bn = translatedSummary;
            }

            if (translatedTitle || translatedSummary) {
              translated++;
            }
          }

          const newsData = {
            url,
            title_en: title,
            title_bn: title_bn || title,
            summary_en: excerpt,
            summary_bn: summary_bn || makeFallbackSummary(),
            category,
            source: feed.name,
            image_url: getImage(item),
            published_at: item.isoDate || item.pubDate || null,
            created_at: new Date().toISOString()
          };

          if (existing) {
            updateNews.run(newsData);
            updated++;
          } else {
            const result = insertNews.run(newsData);

            if (result.changes) {
              added++;
            }
          }

          checked++;
        }

      } catch (error) {
        console.error(
          `Feed error (${feed.name}):`,
          error.message
        );
      }
    }

    const usage = getTranslationUsage();

    console.log(
      `RSS sync complete. Checked: ${checked}, Added: ${added}, Updated: ${updated}, Translated: ${translated}, Translation characters today: ${usage}.`
    );

    return {
      checked,
      added,
      updated,
      translated,
      translationCharactersToday: usage
    };

  } finally {
    syncRunning = false;
  }
}

// News API
app.get("/api/news", (req, res) => {
  const category = String(req.query.category || "All");

  const search = String(req.query.search || "")
    .trim()
    .slice(0, 100);

  const lang = req.query.lang === "bn" ? "bn" : "en";

  const requestedPage = Number(req.query.page || 1);
  const page = Number.isFinite(requestedPage)
    ? Math.max(1, Math.floor(requestedPage))
    : 1;

  const limit = 24;
  const offset = (page - 1) * limit;

  const where = [];
  const params = [];

  if (category !== "All") {
    where.push("category = ?");
    params.push(category);
  }

  if (search) {
    where.push(`
      (
        title_en LIKE ?
        OR title_bn LIKE ?
        OR summary_en LIKE ?
        OR summary_bn LIKE ?
      )
    `);

    const term = `%${search}%`;
    params.push(term, term, term, term);
  }

  const clause = where.length
    ? `WHERE ${where.join(" AND ")}`
    : "";

  const rows = db.prepare(`
    SELECT
      id, url, title_en, title_bn,
      summary_en, summary_bn,
      category, source, image_url, published_at
    FROM news
    ${clause}
    ORDER BY COALESCE(published_at, created_at) DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  res.json({
    news: rows.map(row => ({
      id: row.id,
      url: row.url,

      title: lang === "bn"
        ? row.title_bn
        : row.title_en,

      summary: lang === "bn"
        ? row.summary_bn
        : row.summary_en,

      titleEn: row.title_en,
      titleBn: row.title_bn,
      summaryEn: row.summary_en,
      summaryBn: row.summary_bn,

      category: row.category,
      source: row.source,
      image: row.image_url,
      publishedAt: row.published_at
    })),

    page
  });
});

// Status API
app.get("/api/status", (req, res) => {
  const total = db
    .prepare("SELECT COUNT(*) AS count FROM news")
    .get().count;

  const feeds = db
    .prepare("SELECT COUNT(*) AS count FROM feeds WHERE enabled = 1")
    .get().count;

  const used = getTranslationUsage();

  res.json({
    totalNews: total,
    activeFeeds: feeds,
    aiEnabled: false,
    summaryMode: "mymemory-translation",
    translationEnabled: true,
    translationProvider: "MyMemory",
    dailyTranslationLimit: DAILY_TRANSLATION_LIMIT,
    translationCharactersUsed: used,
    translationCharactersRemaining: Math.max(
      0,
      DAILY_TRANSLATION_LIMIT - used
    ),
    syncEveryMinutes: SYNC_MINUTES
  });
});

// RSS Feed list
app.get("/api/feeds", (req, res) => {
  const feeds = db.prepare(`
    SELECT id, name, url, enabled
    FROM feeds
    ORDER BY name
  `).all();

  res.json(feeds);
});

// Add RSS feed
app.post("/api/feeds", (req, res) => {
  const name = cleanText(req.body.name, 100);
  const url = cleanText(req.body.url, 500);

  if (!name || !/^https:\/\/.+/i.test(url)) {
    return res.status(400).json({
      error: "A name and HTTPS RSS URL are required."
    });
  }

  try {
    const result = db.prepare(`
      INSERT INTO feeds (name, url, enabled)
      VALUES (?, ?, 1)
    `).run(name, url);

    res.status(201).json({
      id: result.lastInsertRowid,
      name,
      url
    });

  } catch {
    res.status(409).json({
      error: "This feed may already exist."
    });
  }
});

// Manual RSS Sync
app.post("/api/sync", async (req, res) => {
  try {
    const result = await syncFeeds();
    res.json(result);

  } catch (error) {
    console.error("Manual sync error:", error.message);

    res.status(500).json({
      error: "RSS sync failed."
    });
  }
});

// Website homepage
app.get("*", (req, res) => {
  res.sendFile(
    path.join(__dirname, "public", "index.html")
  );
});

// Start server
app.listen(PORT, "0.0.0.0", () => {
  console.log(`GameZone BD running on port ${PORT}`);

  syncFeeds().catch(error => {
    console.error("Initial sync error:", error.message);
  });

  cron.schedule(
    `*/${SYNC_MINUTES} * * * *`,
    () => {
      syncFeeds().catch(error => {
        console.error("Scheduled sync error:", error.message);
      });
    }
  );
});
