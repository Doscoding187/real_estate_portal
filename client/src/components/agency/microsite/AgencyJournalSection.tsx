import { Link } from 'wouter';

export type AgencyJournalArticle = {
  id: string;
  category: string;
  title: string;
  readTime?: string | null;
  image: string;
  alt?: string | null;
  href?: string | null;
};

/**
 * Optional editorial module. Production activates this only when genuine
 * published agency content exists; the dev preview shows its approved design
 * with clearly labelled fictional fixtures.
 */
export function AgencyJournalSection({ articles }: { articles: AgencyJournalArticle[] }) {
  if (articles.length === 0) return null;

  return (
    <section
      className="ams-section ams-journal"
      id="insights"
      aria-labelledby="ams-journal-heading"
    >
      <div className="ams-container">
        <div className="ams-sec-head">
          <div>
            <p className="ams-kicker">Journal</p>
            <h2 id="ams-journal-heading">
              Notes from the <em>neighbourhood.</em>
            </h2>
          </div>
          <p className="ams-lede">
            Editorial module preview — agency-specific publishing is not active on this microsite
            yet.
          </p>
        </div>

        <div className="ams-journal-grid">
          {articles.map(article => (
            <article key={article.id} className="ams-journal-item">
              <div className="ams-journal-media">
                <img src={article.image} alt={article.alt || article.title} loading="lazy" />
              </div>
              <div className="ams-journal-meta">
                <span className="ams-journal-cat">{article.category}</span>
                {article.readTime && (
                  <>
                    <span className="ams-dot" aria-hidden="true" />
                    <span>{article.readTime}</span>
                  </>
                )}
              </div>
              <h3>
                {article.href ? <Link href={article.href}>{article.title}</Link> : article.title}
              </h3>
              <span className="ams-journal-preview">Preview only</span>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
