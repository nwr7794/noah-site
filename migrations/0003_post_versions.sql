-- Keep the text readers saw. Images stay in the images table.
CREATE TABLE post_versions (
  id INTEGER PRIMARY KEY,
  post INTEGER NOT NULL REFERENCES posts(id),
  saved TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  html TEXT NOT NULL
);
CREATE INDEX versions_by_post ON post_versions(post, id DESC);

-- Start with the current public posts. Earlier text cannot be reconstructed.
INSERT INTO post_versions (post, slug, title, date, html)
SELECT id, slug, title, date, html FROM posts WHERE public = 1;

CREATE TRIGGER archive_public_insert AFTER INSERT ON posts
WHEN NEW.public = 1
BEGIN
  INSERT INTO post_versions (post, slug, title, date, html)
  VALUES (NEW.id, NEW.slug, NEW.title, NEW.date, NEW.html);
END;

-- Compare only with the last version so a return to earlier text counts.
CREATE TRIGGER archive_public_update AFTER UPDATE OF public, slug, title, date, html ON posts
WHEN NEW.public = 1 AND NOT EXISTS (
  SELECT 1 FROM post_versions
  WHERE id = (SELECT max(id) FROM post_versions WHERE post = NEW.id)
    AND slug = NEW.slug AND title = NEW.title AND date = NEW.date AND html = NEW.html
)
BEGIN
  INSERT INTO post_versions (post, slug, title, date, html)
  VALUES (NEW.id, NEW.slug, NEW.title, NEW.date, NEW.html);
END;
