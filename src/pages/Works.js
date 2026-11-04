import React, { useContext, useEffect, useMemo, useState } from 'react';
import { useYamlData } from '../hooks/useYamlData';
import LanguageContext from '../context/LanguageContext';
import { FaGithub, FaExternalLinkAlt } from 'react-icons/fa';
import InkAnnotation from '../components/InkAnnotation';
import { InkUnderline } from '../components/InkMarks';
import { useSearchFilters } from '../hooks/useSearchFilters';
import { highlightText } from '../utils/highlight';
import '../styles/search.css';
import './Works.css';

const workSections = [
  { id: 'publications', title: 'Publications & Academic Talks' },
  { id: 'project', title: 'Projects & Activities' },
  { id: 'talks', title: 'Selected Talks' },
];

const ownAuthorNames = new Set(['YuchiYamaguchi', '山口悠地']);

function PublicationCitation({ work, keywordTokens, keyPrefix, showTitle = true }) {
  return (
    <>
      <span className="publication-authors">
        {work.authors.map((author, index) => (
          <React.Fragment key={author}>
            {index > 0 && '，'}
            {ownAuthorNames.has(author.replace(/\s/g, '')) ? (
              <strong>{highlightText(author, keywordTokens, `${keyPrefix}-author-${index}`)}</strong>
            ) : highlightText(author, keywordTokens, `${keyPrefix}-author-${index}`)}
          </React.Fragment>
        ))}．
      </span>{' '}
      {showTitle && (
        <>
          <span className="publication-title">
            {highlightText(work.title, keywordTokens, `${keyPrefix}-title`)}
          </span>．{' '}
        </>
      )}
      <cite>{highlightText(work.venue, keywordTokens, `${keyPrefix}-venue`)}</cite>
      {work.pages && `，pp. ${work.pages}`}
      {work.publisher && `，${work.publisher}`}
      {work.publication_date && `，${work.publication_date}`}．
      {work.presentation_type && ` ${work.presentation_type}．`}
    </>
  );
}

function Publication({ id, work, keywordTokens, onOpen }) {
  return (
    <article className="publication-row">
      <button
        type="button"
        className="publication-citation"
        aria-haspopup="dialog"
        aria-label={`${work.title} の要旨を表示`}
        onClick={onOpen}
      >
        <PublicationCitation work={work} keywordTokens={keywordTokens} keyPrefix={`publication-${id}`} />
      </button>
      {work.doi && (
        <a className="publication-doi" href={`https://doi.org/${work.doi}`} target="_blank" rel="noopener noreferrer">
          https://doi.org/{work.doi}
        </a>
      )}
    </article>
  );
}

export default function Works({ limit = null, showSearch = true, showTitle = true }) {
  const { language } = useContext(LanguageContext);
  const { data: worksData, isLoading } = useYamlData('/data/works.yaml');
  const [selectedWork, setSelectedWork] = useState(null);
  const { keyword, tags: selectedTags, setKeyword, addTag, removeTag, clearTags } = useSearchFilters();
  const activeKeyword = showSearch ? keyword : '';
  const activeTags = useMemo(
    () => showSearch ? selectedTags : [],
    [showSearch, selectedTags]
  );
  const [searchInput, setSearchInput] = useState(activeKeyword);
  const keywordTokens = useMemo(
    () => activeKeyword.trim().toLowerCase().split(/\s+/).filter(Boolean),
    [activeKeyword]
  );

  useEffect(() => {
    setSearchInput(activeKeyword);
  }, [activeKeyword]);

  useEffect(() => {
    if (!selectedWork) return;

    const handleEscape = (event) => {
      if (event.key === 'Escape') setSelectedWork(null);
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [selectedWork]);

  const works = useMemo(() => Object.entries(worksData || {}), [worksData]);

  const filteredWorks = useMemo(() => {
    const keywords = keywordTokens;
    const loweredTags = activeTags.map((tag) => tag.toLowerCase());

    return works.filter(([_, work]) => {
      const workTags = work.tags || [];

      const matchesTags = loweredTags.every((tag) =>
        workTags.some((workTag) => workTag.toLowerCase() === tag)
      );
      if (!matchesTags) return false;

      const searchableText = [
        work.title,
        work.short_desc,
        work.desc,
        work.repo,
        work.period,
        (work.authors || []).join(' '),
        work.venue,
        work.publisher,
        work.publication_date,
        work.presentation_type,
        work.doi,
        work.abstract,
        (work.lang || []).join(' '),
        workTags.join(' ')
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return keywords.every((kw) => searchableText.includes(kw));
    });
  }, [works, keywordTokens, activeTags]);

  const displayWorks = limit ? filteredWorks.slice(0, limit) : filteredWorks;
  const displaySections = workSections
    .map((section) => {
      const sectionWorks = displayWorks.filter(([_, work]) => (work.category || 'project') === section.id);
      return {
        ...section,
        works: sectionWorks.filter(([_, work]) => work.group !== 'other-software'),
        otherWorks: sectionWorks.filter(([_, work]) => work.group === 'other-software'),
      };
    })
    .filter((section) => section.works.length > 0 || section.otherWorks.length > 0);
  const resultsCount = displayWorks.length;
  const hasActiveFilters = activeKeyword.trim().length > 0 || activeTags.length > 0;
  const isPublication = selectedWork?.category === 'publications';

  if (isLoading) {
    return <div className="loading">Loading...</div>;
  }

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    setKeyword(searchInput);
  };

  const handleTagFilter = (tag, event) => {
    if (!showSearch) return;
    if (event?.stopPropagation) {
      event.stopPropagation();
    }
    addTag(tag);
    setSelectedWork(null);
  };

  const openWork = (work) => {
    setSelectedWork(work);
  };

  const handleWorkKeyDown = (event, work) => {
    if (event.target !== event.currentTarget) return;

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openWork(work);
    }
  };

  return (
    <div className={`works-page${showTitle ? '' : ' works-page-embedded'}`}>
      {showTitle && (
        <div className="page-header">
          {showSearch && (
            <>
              <form className="search-form" onSubmit={handleSearchSubmit}>
                <input
                  type="text"
                  placeholder="Search works..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="search-input"
                />
                <button type="submit" className="search-submit">
                  Search
                </button>
              </form>
              {selectedTags.length > 0 && (
                <div className="active-filters">
                  <span className="active-filters-label">Tags:</span>
                  <div className="active-tags">
                    {selectedTags.map((tag) => (
                      <button
                        type="button"
                        key={tag}
                        className="filter-chip"
                        onClick={() => removeTag(tag)}
                      >
                        <InkAnnotation type="circle" padding={3}>{tag}</InkAnnotation>
                      </button>
                    ))}
                    <button type="button" className="filter-clear" onClick={clearTags}>
                      Clear
                    </button>
                  </div>
                </div>
              )}
              <div className="search-meta">
                <span>
                  <strong>{resultsCount}</strong> works
                </span>
                {hasActiveFilters && <span>matching current filters</span>}
              </div>
            </>
          )}
        </div>
      )}

      {resultsCount === 0 ? (
        <div className="empty-state">
          条件に一致する作品がありません。別のキーワードやタグを試してみてください。
        </div>
      ) : (
        <div className="works-sections">
          {displaySections.map((section) => (
            <section
              key={section.id}
              id={section.id}
              className="works-section"
              aria-labelledby={`works-${section.id}-title`}
            >
              <h2 className="works-section-title" id={`works-${section.id}-title`}>
                <InkUnderline variant="settle">{section.title}</InkUnderline>
              </h2>
              <div className="works-list">
                {section.works.map(([id, work]) => {
                  if (work.category === 'publications') {
                    return (
                      <Publication
                        key={id}
                        id={id}
                        work={work}
                        keywordTokens={keywordTokens}
                        onOpen={() => openWork(work)}
                      />
                    );
                  }

                  const isTalk = work.category === 'talks';
                  const speakerDeckUrl = isTalk
                    ? (work.relatedlinks || [])
                      .map((link) => typeof link === 'string' ? link : link.url)
                      .find((url) => url.startsWith('https://speakerdeck.com/'))
                    : null;
                  const summary = (
                    <>
                      <div className="work-title-line">
                        <h3 className="work-title">
                          {highlightText(work.title, keywordTokens, `work-title-${id}`)}
                        </h3>
                        {work.period && <span className="work-period">{work.period}</span>}
                        {work.repo && (
                          <span className="work-repo">
                            <FaGithub size={11} />
                            <span>{work.repo.split('/').pop()}</span>
                          </span>
                        )}
                      </div>
                      {work.short_desc || work.desc ? (
                        <p className="work-summary">
                          {highlightText(
                            work.short_desc || work.desc || '',
                            keywordTokens,
                            `work-desc-${id}`
                          )}
                        </p>
                      ) : null}
                    </>
                  );

                  return (
                    <article
                      key={id}
                      className="work-row"
                      role={isTalk ? undefined : 'button'}
                      tabIndex={isTalk ? undefined : 0}
                      aria-label={isTalk ? undefined : `${work.title} の詳細を表示`}
                      onClick={isTalk ? undefined : () => openWork(work)}
                      onKeyDown={isTalk ? undefined : (event) => handleWorkKeyDown(event, work)}
                    >
                      <div className="work-row-body">
                        {isTalk ? (
                          <a
                            className="work-row-link"
                            href={speakerDeckUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {summary}
                          </a>
                        ) : summary}
                        {work.tags && work.tags.length > 0 && (
                          <div className="tags">
                            {work.tags.map((tag, i) =>
                              showSearch ? (
                                <button
                                  type="button"
                                  key={`${id}-${tag}-${i}`}
                                  className="tag tag-button"
                                  onClick={(event) => handleTagFilter(tag, event)}
                                >
                                  {tag}
                                </button>
                              ) : (
                                <span key={`${id}-${tag}-${i}`} className="tag">
                                  {tag}
                                </span>
                              )
                            )}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
              {section.otherWorks.length > 0 && (
                <div className="other-software">
                  <h3>{language === 'en' ? 'Other Software' : 'その他のソフトウェア'}</h3>
                  <ul>
                    {section.otherWorks.map(([id, work]) => (
                      <li key={id}>
                        <a
                          href={work.blog_url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {highlightText(work.title, keywordTokens, `other-title-${id}`)}
                        </a>
                        {'：'}
                        {highlightText(work.short_desc, keywordTokens, `other-desc-${id}`)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {selectedWork && (
        <div className="modal" onClick={() => setSelectedWork(null)}>
          <div
            className="modal-content"
            role="dialog"
            aria-modal="true"
            aria-labelledby="work-detail-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close"
              aria-label="Close details"
              onClick={() => setSelectedWork(null)}
            >
              ×
            </button>
            <h2 id="work-detail-title">
              <InkUnderline variant="rise">
                {highlightText(selectedWork.title, keywordTokens, 'modal-title')}
              </InkUnderline>
            </h2>
            {isPublication && (
              <>
                <div className="modal-publication-citation">
                  <p>
                    <PublicationCitation
                      work={selectedWork}
                      keywordTokens={keywordTokens}
                      keyPrefix="modal-publication"
                      showTitle={false}
                    />
                  </p>
                  {selectedWork.doi && (
                    <p>
                      <a href={`https://doi.org/${selectedWork.doi}`} target="_blank" rel="noopener noreferrer">
                        https://doi.org/{selectedWork.doi}
                      </a>
                    </p>
                  )}
                </div>
                <section className="publication-abstract" aria-labelledby="work-abstract-title">
                  <h3 id="work-abstract-title">Abstract</h3>
                  <div lang={selectedWork.abstract_lang}>
                    {selectedWork.abstract.split(/\n\s*\n/).filter(Boolean).map((paragraph, index) => (
                      <p key={index}>
                        {highlightText(paragraph, keywordTokens, `modal-abstract-${index}`)}
                      </p>
                    ))}
                  </div>
                </section>
              </>
            )}
            {!isPublication && selectedWork.period && <p className="modal-period">{selectedWork.period}</p>}
            {selectedWork.img && (
              <div className="modal-image-frame">
                <img
                  src={selectedWork.img}
                  alt={`${selectedWork.title} preview`}
                  className="modal-image"
                />
              </div>
            )}
            {selectedWork.repo && (
              <a
                href={`https://github.com/${selectedWork.repo}`}
                target="_blank"
                rel="noopener noreferrer"
                className="modal-repo"
              >
                <FaGithub /> {selectedWork.repo}
              </a>
            )}
            {selectedWork.lang && selectedWork.lang.length > 0 && (
              <div className="modal-meta">
                {selectedWork.lang.map((lang) => (
                  <span key={lang}>{lang}</span>
                ))}
              </div>
            )}
            {selectedWork.desc && (
              <div className="modal-description">
                {highlightText(selectedWork.desc, keywordTokens, 'modal-desc')}
              </div>
            )}
            {selectedWork.tags && selectedWork.tags.length > 0 && (
              <div className="modal-tags">
                {selectedWork.tags.map((tag, i) =>
                  showSearch ? (
                    <button
                      type="button"
                      key={`${selectedWork.title}-${tag}-${i}`}
                      className="tag tag-button"
                      onClick={(event) => handleTagFilter(tag, event)}
                    >
                      {tag}
                    </button>
                  ) : (
                    <span key={`${selectedWork.title}-${tag}-${i}`} className="tag">
                      {tag}
                    </span>
                  )
                )}
              </div>
            )}
            {selectedWork.relatedlinks && selectedWork.relatedlinks.length > 0 && (
              <div className="modal-links">
                <h3>Related Links</h3>
                {selectedWork.relatedlinks.map((link, i) => {
                  const { url, label } = typeof link === 'string' ? { url: link, label: link } : link;
                  return (
                    <a key={i} href={url} target="_blank" rel="noopener noreferrer">
                      <FaExternalLinkAlt size={12} />
                      {label}
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
