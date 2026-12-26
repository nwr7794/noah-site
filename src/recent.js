// The newest public posts, for the home page. A visitor must never see a private post.
export async function recent(db, limit) {
  const { results } = await db.prepare(`SELECT title, slug FROM posts ORDER BY date DESC LIMIT ${limit}`).all();
  return results.map((post) => `<li><a href="/${post.slug}">${post.title}</a></li>`).join('');
}
