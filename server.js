import express from "express";
import Parser from "rss-parser";
import OpenAI from "openai";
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
const SYNC_MINUTES = Math.max(5, Number(process.env.AUTO_SYNC_MINUTES || 30));

const openai = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

app.use(express.json());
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
`);

const defaultFeeds = [
  ["IGN Gaming", "https://feeds.feedburner.com/ign/games-all"],
  ["PC Gamer", "https://www.pcgamer.com/rss/"],
  ["GameSpot", "https://www.gamespot.com/feeds/news/"]
];

const insertFeed = db.prepare(
  "INSERT OR IGNORE INTO feeds (name, url, enabled) VALUES (?, ?, 1)"
);
for (const feed of defaultFeeds) insertFeed.run(...feed);

const insertNews = db.prepare(`
  INSERT OR IGNORE INTO news
  (url, title_en, title_bn, summary_en, summary_bn, category, source, image_url, published_at, created_at)
  VALUES (@url, @title_en, @title_bn, @summary_en, @summary_bn, @category, @source, @image_url, @published_at, @created_at)
`);

function detectCategory(text) {
  const s = String(text || "").toLowerCase();
  if (/gta|grand theft auto|rockstar/.test(s)) return "GTA VI";
  if (/free fire|garena/.test(s)) return "Free Fire";
  if (/pubg|battlegrounds|krafton/.test(s)) return "PUBG";
  if (/efootball|e-football|konami/.test(s)) return "eFootball";
  return "Other Gaming";
}

function cleanText(value, max = 5000) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function getImage(item) {
  if (item.enclosure?.url) return item.enclosure.url;
  const html = item.content || item["content:encoded"] || item.summary || "";
  const match = String(html).match(/<img[^>]+src=["']([^"']+)["']/i);
  return match?.[1] || null;
}

async function makeBilingual(title, description, sourceName) {
  const fallback = {
    title_en: title,
    title_bn: title,
    summary_en: description.slice(0, 420) || "Open the original source for details.",
    summary_bn: description.slice(0, 420) || "বিস্তারিত জানতে মূল খবরটি পড়ুন।"
  };

  if (!openai) return fallback;

  try {
    const response = await openai.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-6.2-astra",
      instructions: [
        "You are a careful bilingual gaming-news editor.",
        "Use only facts present in the supplied title and feed description.",
        "Never invent dates, quotes, features, release details, or claims.",
        "If the description is too short, say so rather than guessing.",
        "Write concise, neutral Bengali and English headlines and summaries.",
        "Return valid JSON only with keys title_en, title_bn, summary_en, summary_bn."
      ].join(" "),
      input: JSON.stringify({ source: sourceName, title, description }),
      max_output_tokens: 350
    });

    const raw = response.output_text || "";
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end < start) return fallback;
    const parsed = JSON.parse(raw.slice(start, end + 1));
    return {
      title_en: cleanText(parsed.title_en || title, 220),
      title_bn: cleanText(parsed.title_bn || title, 220),
      summary_en: cleanText(parsed.summary_en || fallback.summary_en, 650),
      summary_bn: cleanText(parsed.summary_bn || fallback.summary_bn, 650)
    };
  } catch (error) {
    console.error("AI summary failed:", error.message);
    return fallback;
  }
}

let syncRunning = false;
async function syncFeeds() {
  if (syncRunning) return { skipped: true };
  syncRunning = true;
  let added = 0;
  let checked = 0;

  try {
    const feeds = db.prepare("SELECT * FROM feeds WHERE enabled = 1").all();

    for (const feed of feeds) {
      try {
        const parsed = await parser.parseURL(feed.url);
        const items = (parsed.items || []).slice(0, MAX_ITEMS);

        for (const item of items) {
          const url = item.link;
          const title = cleanText(item.title, 220);
          if (!url || !title) continue;

          const exists = db.prepare("SELECT 1 FROM news WHERE url = ?").get(url);
          if (exists) continue;

          const description = cleanText(
            item.contentSnippet || item.summary || item.content || item["content:encoded"] || "",
            1800
          );
          const category = detectCategory(`${title} ${description}`);
          const bilingual = await makeBilingual(title, description, feed.name);

          const result = insertNews.run({
            url,
            ...bilingual,
            category,
            source: feed.name,
            image_url: getImage(item),
            published_at: item.isoDate || item.pubDate || null,
            created_at: new Date().toISOString()
          });
          if (result.changes) added++;
          checked++;
        }
      } catch (error) {
        console.error(`Feed error (${feed.name}):`, error.message);
      }
    }
    console.log(`RSS sync complete. Checked ${checked}, added ${added}.`);
    return { checked, added };
  } finally {
    syncRunning = false;
  }
}

app.get("/api/news", (req, res) => {
  const category = String(req.query.category || "All");
  const search = String(req.query.search || "").trim().slice(0, 100);
  const lang = req.query.lang === "bn" ? "bn" : "en";
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = 24;
  const offset = (page - 1) * limit;

  let where = [];
  let params = [];

  if (category !== "All") {
    where.push("category = ?");
    params.push(category);
  }
  if (search) {
    where.push("(title_en LIKE ? OR title_bn LIKE ? OR summary_en LIKE ? OR summary_bn LIKE ?)");
    const term = `%${search}%`;
    params.push(term, term, term, term);
  }

  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const rows = db.prepare(`
    SELECT id, url, title_en, title_bn, summary_en, summary_bn,
           category, source, image_url, published_at
    FROM news ${clause}
    ORDER BY COALESCE(published_at, created_at) DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  res.json({
    news: rows.map(row => ({
      id: row.id,
      url: row.url,
      title: lang === "bn" ? row.title_bn : row.title_en,
      summary: lang === "bn" ? row.summary_bn : row.summary_en,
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

app.get("/api/status", (req, res) => {
  const total = db.prepare("SELECT COUNT(*) AS count FROM news").get().count;
  const feeds = db.prepare("SELECT COUNT(*) AS count FROM feeds WHERE enabled = 1").get().count;
  res.json({ totalNews: total, activeFeeds: feeds, aiEnabled: Boolean(openai), syncEveryMinutes: SYNC_MINUTES });
});

// Simple feed-management endpoint. Protect this with authentication before public production use.
app.get("/api/feeds", (req, res) => {
  res.json(db.prepare("SELECT id, name, url, enabled FROM feeds ORDER BY name").all());
});

app.post("/api/feeds", (req, res) => {
  const name = cleanText(req.body.name, 100);
  const url = cleanText(req.body.url, 500);
  if (!name || !/^https:\/\/.+/i.test(url)) {
    return res.status(400).json({ error: "A name and HTTPS RSS URL are required." });
  }
  try {
    const result = db.prepare("INSERT INTO feeds (name, url, enabled) VALUES (?, ?, 1)").run(name, url);
    res.status(201).json({ id: result.lastInsertRowid, name, url });
  } catch {
    res.status(409).json({ error: "This feed may already exist." });
  }
});

app.post("/api/sync", async (req, res) => {
  const result = await syncFeeds();
  res.json(result);
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`GameZone BD running at http://localhost:${PORT}`);
  syncFeeds().catch(console.error);
  cron.schedule(`*/${SYNC_MINUTES} * * * *`, () => syncFeeds().catch(console.error));
});
