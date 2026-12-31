import React, { lazy, Suspense } from 'react';
import { useAppSelector } from '../../hooks/redux';

const CreateProjectModal = lazy(() => import('../Modals/CreateProjectModal'));
const ProjectManageModal = lazy(() => import('../Modals/ProjectManageModal'));
const DeleteProjectModal = lazy(() => import('../Modals/DeleteProjectModal'));
const ChapterManageModal = lazy(() => import('../Modals/ChapterManageModal'));
const CreateChapterModal = lazy(() => import('../Modals/CreateChapterModal'));
const AISettingsModal = lazy(() => import('../Modals/AISettingsModal'));
const TemplateManagerModal = lazy(() => import('../Modals/TemplateManagerModal'));
const TemplateApplicationModal = lazy(() => import('../Modals/TemplateApplicationModal'));
const SelectProjectModal = lazy(() => import('../Modals/SelectProjectModal'));
const BackupManagerModal = lazy(() => import('../Modals/BackupManagerModal'));
const HelpCenterModal = lazy(() => import('../Modals/HelpCenterModal'));
const EPubGenerationModal = lazy(() => import('../Modals/EPubGenerationModal'));
const PDFGenerationModal = lazy(() => import('../Modals/PDFGenerationModal'));
const AiIllustrationModal = lazy(() => import('../Modals/AiIllustrationModal'));
const CharacterAnalysisModal = lazy(() => import('../Modals/CharacterAnalysisModal'));
const PlotAnalysisModal = lazy(() => import('../Modals/PlotAnalysisModal'));

const ModalContainer: React.FC = () => {
  const { modals, selectedTemplate } = useAppSelector(state => state.ui);
  const { currentProject } = useAppSelector(state => state.projects);
  const { currentChapter, chapters } = useAppSelector(state => state.chapters);

  return (
    <Suspense fallback={null}>
      {modals.createProject && <CreateProjectModal />}
      {modals.projectManage && currentProject && <ProjectManageModal project={currentProject} />}
      {modals.deleteProject && <DeleteProjectModal />}
      {modals.chapterManage && currentChapter && (
        <ChapterManageModal 
          chapter={currentChapter} 
          allChapters={chapters}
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
      {modals.selectProjectForCharacters && <SelectProjectModal purpose="selectProjectForCharacters" />}
      {modals.selectProjectForPlotAnalysis && <SelectProjectModal purpose="selectProjectForPlotAnalysis" />}
      {modals.backupManager && <BackupManagerModal />}
      {modals.helpCenter && <HelpCenterModal />}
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
          chapters={chapters}
          currentChapter={currentChapter}
        />
      )}
    </Suspense>
  );
};

export default ModalContainer;