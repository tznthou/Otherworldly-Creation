import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../../hooks/redux';
import { closeModal, openModal } from '../../store/slices/uiSlice';
import ProjectListFailure from '../UI/ProjectListFailure';

const PURPOSES = {
  selectProjectForCharacters: { title: '要管理哪一本書的角色？', path: (id: string) => `/characters/${id}` },
  selectProjectForPlotAnalysis: { title: '要看哪一本書的劇情線索？', path: (id: string) => `/project/${id}?plotAnalysis=true` },
};

const SelectProjectModal: React.FC<{ purpose: keyof typeof PURPOSES }> = ({ purpose }) => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { projects, loading, error } = useAppSelector(state => state.projects);
  const { title, path } = PURPOSES[purpose];

  const close = () => dispatch(closeModal(purpose));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-lg border border-warm-gold/30 bg-bg-dark shadow-xl">
        <header className="flex items-center justify-between border-b border-warm-gold/10 p-6">
          <h2 className="text-xl font-serif-tc text-warm-gold">{title}</h2>
          <button type="button" onClick={close} aria-label="關閉" className="text-gray-400 hover:text-white">✕</button>
        </header>
        <div className="space-y-3 overflow-y-auto p-6">
          <ProjectListFailure />
          {projects.length === 0 && !loading && error === null && (
            <div className="space-y-4 py-8 text-center">
              <p className="text-text-secondary">還沒有任何一本書。</p>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  close();
                  dispatch(openModal('createProject'));
                }}
              >
                建立新書
              </button>
            </div>
          )}
          {projects.map(({ id, name, description }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                close();
                navigate(path(id));
              }}
              className="w-full rounded-lg border border-warm-gold/10 bg-bg-light/50 p-4 text-left transition-colors hover:border-warm-gold"
            >
              <span className="block font-medium text-white">{name}</span>
              {description && <span className="mt-1 block text-sm text-text-secondary">{description}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default SelectProjectModal;
