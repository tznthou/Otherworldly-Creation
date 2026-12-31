import React, { useEffect } from 'react';
import { useAppDispatch, useAppSelector } from '../../../hooks/redux';
import { useTutorialManager } from '../../../hooks/visual-creation/useTutorialManager';
import { fetchAIProviders } from '../../../store/slices/aiSlice';
import { fetchCharactersByProjectId } from '../../../store/slices/charactersSlice';
import { addNotification } from '../../../store/slices/notificationSlice';
import { setCurrentProject } from '../../../store/slices/projectsSlice';
import { enterProject, fetchDrafts, setActiveTab } from '../../../store/slices/visualCreationSlice';
import { saveDrawingPreferences } from '../../../utils/drawingPreferences';
import ProjectListFailure from '../../UI/ProjectListFailure';
import { CreateTab } from './CreateTab';
import GalleryTab from './GalleryTab/GalleryTab';
import ImagePreviewModal from './ImagePreviewModal';
import ServiceConfigurationPanel from './panels/ServiceConfigurationPanel';
import TutorialOverlay from './shared/TutorialOverlay';

const TABS = [
  { id: 'create', label: '畫圖' },
  { id: 'gallery', label: '圖庫' },
] as const;

const ChooseProject: React.FC = () => {
  const dispatch = useAppDispatch();
  const { projects, loading, error } = useAppSelector(state => state.projects);
  const hasNoBooks = projects.length === 0 && !loading && error === null;
  return (
    <div className="mx-auto max-w-lg space-y-3 p-10">
      <h3 className="text-xl font-serif-tc text-warm-gold">{hasNoBooks ? '還沒有書' : '要幫哪一本書畫？'}</h3>
      <ProjectListFailure />
      {hasNoBooks && <p className="text-text-secondary">先到總覽建立一本書，再回來畫插畫。</p>}
      {projects.map(project => (
        <button
          key={project.id}
          type="button"
          onClick={() => dispatch(setCurrentProject(project))}
          className="block w-full rounded-lg border border-warm-gold/10 bg-bg-light/50 p-4 text-left text-white hover:border-warm-gold/40"
        >
          {project.name}
        </button>
      ))}
    </div>
  );
};

const VisualCreationCenter: React.FC = () => {
  const dispatch = useAppDispatch();
  const currentProject = useAppSelector(state => state.projects.currentProject);
  const { activeTab, projectId, provider, models } = useAppSelector(state => state.visualCreation);
  const hasLoadedProviders = useAppSelector(state => state.ai.providers.length > 0);
  const { showTutorial, handleTutorialComplete, handleTutorialSkip, resetTutorial } = useTutorialManager(currentProject);
  const currentId = currentProject?.id;

  useEffect(() => {
    if (!currentId) return;
    const report = (title: string) => (message: unknown) => {
      dispatch(addNotification({
        type: 'error', title, message: (message as Error)?.message ?? String(message), duration: 0,
      }));
    };
    dispatch(enterProject(currentId));
    dispatch(fetchCharactersByProjectId(currentId)).unwrap().catch(report('讀不到角色'));
    dispatch(fetchDrafts(currentId)).unwrap().catch(report('讀不到之前的草稿'));
  }, [dispatch, currentId]);

  // 「翻成英文」要用寫作的那個 AI
  useEffect(() => {
    if (!hasLoadedProviders) dispatch(fetchAIProviders());
  }, [dispatch, hasLoadedProviders]);

  useEffect(() => saveDrawingPreferences({ provider, models }), [provider, models]);

  if (!currentProject) return <ChooseProject />;
  if (projectId !== currentProject.id) return null;

  return (
    <div className="flex h-full">
      <aside className="w-80 flex-shrink-0 overflow-y-auto border-r border-warm-gold/10 p-4">
        <ServiceConfigurationPanel />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center border-b border-warm-gold/10 px-4">
          <div role="tablist" aria-label="插畫中心" className="flex">
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                onClick={() => dispatch(setActiveTab(id))}
                className={`border-b-2 px-4 py-3 text-sm font-medium transition-colors ${
                  activeTab === id ? 'border-warm-gold text-warm-gold' : 'border-transparent text-text-secondary hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="ml-auto truncate px-4 text-sm text-text-secondary">{currentProject.name}</span>
          <button type="button" onClick={resetTutorial} className="flex-shrink-0 text-sm text-text-secondary underline hover:text-white">
            怎麼用
          </button>
        </div>
        <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto p-4">
          {activeTab === 'create' ? <CreateTab projectId={currentProject.id} /> : <GalleryTab />}
        </div>
      </div>

      <ImagePreviewModal />
      <TutorialOverlay isVisible={showTutorial} onComplete={handleTutorialComplete} onSkip={handleTutorialSkip} />
    </div>
  );
};

export default VisualCreationCenter;
