import React, { lazy, Suspense, useCallback } from 'react';
import { useAppSelector, useAppDispatch } from '../../hooks/redux';
import { updateChapter, Chapter } from '../../store/slices/chaptersSlice';
import { createLogger } from '../../utils/logger';

const CreateProjectModal = lazy(() => import('../Modals/CreateProjectModal'));
const ProjectManageModal = lazy(() => import('../Modals/ProjectManageModal'));
const ImportProjectModal = lazy(() => import('../Modals/ImportProjectModal'));
const DeleteProjectModal = lazy(() => import('../Modals/DeleteProjectModal'));
const ChapterManageModal = lazy(() => import('../Modals/ChapterManageModal'));
const CreateChapterModal = lazy(() => import('../Modals/CreateChapterModal'));
const AISettingsModal = lazy(() => import('../Modals/AISettingsModal'));
const TemplateManagerModal = lazy(() => import('../Modals/TemplateManagerModal'));
const TemplateApplicationModal = lazy(() => import('../Modals/TemplateApplicationModal'));
const SelectProjectForCharactersModal = lazy(() => import('../Modals/SelectProjectForCharactersModal'));
const SelectProjectForPlotAnalysisModal = lazy(() => import('../Modals/SelectProjectForPlotAnalysisModal'));
const BackupManagerModal = lazy(() => import('../Modals/BackupManagerModal'));
const HelpCenterModal = lazy(() => import('../Modals/HelpCenterModal'));
const UpdateManagerModal = lazy(() => import('../Modals/UpdateManagerModal'));
const EPubGenerationModal = lazy(() => import('../Modals/EPubGenerationModal'));
const PDFGenerationModal = lazy(() => import('../Modals/PDFGenerationModal'));
const AiIllustrationModal = lazy(() => import('../Modals/AiIllustrationModal'));
const CharacterAnalysisModal = lazy(() => import('../Modals/CharacterAnalysisModal'));
const PlotAnalysisModal = lazy(() => import('../Modals/PlotAnalysisModal'));

const log = createLogger('ModalContainer');

const ModalContainer: React.FC = () => {
  const dispatch = useAppDispatch();
  const { modals, selectedTemplate } = useAppSelector(state => state.ui);
  const { currentProject } = useAppSelector(state => state.projects);
  const { currentChapter, chapters } = useAppSelector(state => state.chapters);

  // 章節重新排序處理函數（使用 useCallback 避免無限重新渲染）
  const handleReorderChapters = useCallback(async (reorderedChapters: Chapter[]) => {
    try {
      // 更新所有章節的順序
      for (const chapter of reorderedChapters) {
        await dispatch(updateChapter(chapter)).unwrap();
      }
      
      // 移除重新獲取章節列表的調用，避免無限循環
      // Redux state 已經通過 updateChapter 更新了
      
    } catch (error) {
      log.error('重新排序章節失敗:', error);
    }
  }, [dispatch]);

  return (
    <Suspense fallback={null}>
      {modals.createProject && <CreateProjectModal />}
      {modals.projectManage && currentProject && <ProjectManageModal project={currentProject} />}
      {modals.importProject && <ImportProjectModal />}
      {modals.deleteProject && <DeleteProjectModal />}
      {modals.chapterManage && currentChapter && (
        <ChapterManageModal 
          chapter={currentChapter} 
          allChapters={chapters}
          onReorder={handleReorderChapters}
        />
      )}
      {modals.createChapter && currentProject && (
        <CreateChapterModal 
          projectId={currentProject.id}
          chaptersCount={chapters.length}
        />
      )}
      {modals.aiSettings && <AISettingsModal />}
      {modals.templateManager && <TemplateManagerModal />}
      {modals.templateApplication && selectedTemplate && <TemplateApplicationModal template={selectedTemplate} />}
      {modals.selectProjectForCharacters && <SelectProjectForCharactersModal />}
      {modals.selectProjectForPlotAnalysis && <SelectProjectForPlotAnalysisModal />}
      {modals.backupManager && <BackupManagerModal />}
      {modals.helpCenter && <HelpCenterModal />}
      {modals.updateManager && <UpdateManagerModal />}
      {modals.epubGeneration && <EPubGenerationModal />}
      {modals.pdfGeneration && <PDFGenerationModal />}
      {modals.aiIllustration && <AiIllustrationModal />}
      {modals.characterAnalysis && currentProject && currentChapter && (
        <CharacterAnalysisModal
          projectId={currentProject.id}
          chapters={chapters}
          currentChapter={currentChapter}
        />
      )}
      {modals.plotAnalysis && currentProject && currentChapter && (
        <PlotAnalysisModal
          projectId={currentProject.id}
          chapters={chapters}
          currentChapter={currentChapter}
        />
      )}
    </Suspense>
  );
};

export default ModalContainer;