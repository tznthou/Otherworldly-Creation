import React, { useState } from 'react';
import { api } from '../../api';
import { findTopics, HELP_SECTIONS } from '../../data/helpTopics';
import { useAppDispatch } from '../../hooks/redux';
import { addNotification } from '../../store/slices/notificationSlice';
import { closeModal } from '../../store/slices/uiSlice';

const HelpCenterModal: React.FC = () => {
  const dispatch = useAppDispatch();
  const [query, setQuery] = useState('');
  const [topicId, setTopicId] = useState(HELP_SECTIONS[0].topics[0].id);

  const sections = findTopics(query);
  const topics = sections.flatMap(section => section.topics);
  const topic = topics.find(({ id }) => id === topicId) ?? topics[0];

  const open = async (url: string) => {
    try {
      await api.system.openExternal(url);
    } catch (error) {
      dispatch(addNotification({
        type: 'error',
        title: '打不開瀏覽器',
        message: `請自己打開 ${url}。原因：${error instanceof Error ? error.message : String(error)}`,
        duration: 0,
      }));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div role="dialog" aria-modal="true" aria-label="使用說明" className="flex h-[85vh] w-full max-w-5xl flex-col rounded-lg border border-warm-gold/30 bg-bg-dark shadow-2xl">
        <header className="flex items-center gap-4 border-b border-warm-gold/10 p-4">
          <h2 className="text-2xl font-serif-tc text-warm-gold">使用說明</h2>
          <input
            type="search"
            aria-label="搜尋說明"
            placeholder="搜尋，例如：備份、金鑰"
            value={query}
            onChange={event => setQuery(event.target.value)}
            className="ml-auto w-64 rounded border border-warm-gold/20 bg-bg-light/50 px-3 py-2 text-white focus:border-warm-gold focus:outline-none"
          />
          <button
            type="button"
            onClick={() => dispatch(closeModal('helpCenter'))}
            aria-label="關閉"
            className="px-2 text-xl text-text-secondary hover:text-white"
          >
            ✕
          </button>
        </header>

        <div className="flex min-h-0 flex-1">
          <nav aria-label="說明主題" className="w-64 flex-shrink-0 overflow-y-auto border-r border-warm-gold/10 p-3">
            {sections.map(section => (
              <div key={section.title} className="mb-4">
                <h3 className="px-3 pb-1 text-xs text-text-secondary">{section.title}</h3>
                {section.topics.map(({ id, title }) => (
                  <button
                    key={id}
                    type="button"
                    aria-current={id === topic?.id}
                    onClick={() => setTopicId(id)}
                    className={`block w-full rounded px-3 py-2 text-left text-sm ${
                      id === topic?.id ? 'bg-gold-900/30 text-warm-gold' : 'text-white hover:bg-bg-light/50'
                    }`}
                  >
                    {title}
                  </button>
                ))}
              </div>
            ))}
          </nav>

          <article className="flex-1 space-y-4 overflow-y-auto p-6 leading-relaxed text-white">
            {!topic && <p className="text-text-secondary">找不到「{query}」。換一個說法試試看。</p>}
            {topic && (
              <>
                <h3 className="text-xl font-serif-tc text-warm-gold">{topic.title}</h3>
                {topic.steps && (
                  <ol className="list-decimal space-y-2 pl-6">
                    {topic.steps.map(step => <li key={step}>{step}</li>)}
                  </ol>
                )}
                {topic.points && (
                  <ul className="list-disc space-y-2 pl-6">
                    {topic.points.map(point => <li key={point}>{point}</li>)}
                  </ul>
                )}
                {topic.link && (
                  <button type="button" onClick={() => open(topic.link!.url)} className="text-warm-gold underline">
                    {topic.link.label}
                  </button>
                )}
              </>
            )}
          </article>
        </div>
      </div>
    </div>
  );
};

export default HelpCenterModal;
