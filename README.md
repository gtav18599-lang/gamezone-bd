# GameZone BD — Automated Gaming News Website

A bilingual (Bangla + English) gaming news starter project using RSS feeds, AI summaries, Node.js, Express and SQLite.

## Features

- GTA VI, Free Fire, PUBG, eFootball and Other Gaming categories
- RSS feed collection on startup and every 30 minutes by default
- Duplicate detection by source URL
- AI-generated Bengali and English headline/summary
- Search, category filters, archive-style listing and language toggle
- Original publisher link shown on every story
- SQLite database persists collected stories

## Requirements

- Node.js 20 or later
- An OpenAI API key for AI bilingual summaries (optional; without it, RSS text is shown as a fallback)
- A hosting service that supports a persistent Node.js process and persistent disk for SQLite

## Run locally

1. Install Node.js.
2. Extract this project.
3. Open a terminal in the project folder.
4. Run:

   ```bash
   npm install
   ```

5. Copy `.env.example` to `.env`.
6. Put your API key in `.env` as `OPENAI_API_KEY=...`.
7. Run:

   ```bash
   npm start
   ```

8. Open `http://localhost:3000`.

Never put the API key in `public/` or share the `.env` file.

## Add or change RSS feeds

The starter includes sample feeds from IGN, PC Gamer and GameSpot. RSS URLs can change or become unavailable. Check each publisher's current feed terms and URL before relying on it.

To add a feed, send a POST request to `/api/feeds` with JSON:

```json
{
  "name": "Publisher name",
  "url": "https://publisher.example/rss.xml"
}
```

This starter endpoint is intentionally simple for local testing. Before public deployment, protect feed management and manual sync routes with admin authentication and rate limits. Do not expose an unprotected feed-management endpoint to the public.

## Environment settings

- `PORT`: server port (default 3000)
- `OPENAI_API_KEY`: secret API key; keep server-side only
- `OPENAI_MODEL`: model name (default `gpt-6.2-astra`)
- `AUTO_SYNC_MINUTES`: RSS sync interval, minimum 5 (default 30)
- `MAX_ITEMS_PER_FEED`: max recent feed entries checked per sync (default 12)

## Important publishing and copyright notes

- RSS feeds do not guarantee complete coverage of every game or every story.
- The AI only receives the feed title and description; it should not invent missing details.
- A feed may not include a full article, and this app does not scrape full publisher articles.
- Keep the source name and original article link visible.
- Respect each publisher's RSS terms, copyright rules, image permissions and attribution requirements. Consider showing no image unless the publisher explicitly permits reuse.
- AI summaries can contain errors. Review important or sensitive news before publication.
- Automatic feed collection does not mean every story on the internet is automatically imported.

## Before going public

1. Add admin authentication to `/api/feeds` and `/api/sync`.
2. Add request rate limiting and input validation.
3. Use HTTPS.
4. Use a hosting provider with persistent storage for `gamezone.db`.
5. Set up backups and monitoring.
6. Confirm all feed URLs and publisher terms.
7. Test Bengali text and mobile layout.
