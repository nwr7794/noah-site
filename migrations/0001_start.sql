-- Posts start private. Only a deliberate change makes one public.
CREATE TABLE posts (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  date TEXT NOT NULL,                  -- YYYY-MM-DD, as shown to readers
  html TEXT NOT NULL,
  public INTEGER NOT NULL DEFAULT 0 CHECK (public IN (0, 1)),
  tags TEXT NOT NULL DEFAULT '[]',     -- JSON list from WordPress. Kept for the record, never shown.
  source TEXT NOT NULL UNIQUE,         -- 'wordpress:123' or 'notion:<page id>'. Publishing again updates the same post.
  updated TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX posts_by_date ON posts (date DESC, id DESC);

-- An image is only served while its post is public, or to the owner.
CREATE TABLE images (
  name TEXT PRIMARY KEY,               -- content hash plus extension
  post INTEGER NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  body BLOB NOT NULL
);

CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO settings VALUES ('email_subscribers', 'off');
