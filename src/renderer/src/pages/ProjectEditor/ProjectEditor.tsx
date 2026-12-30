import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Descendant, Editor } from 'slate';
import { useAppDispatch, useAppSelector } from '../../hooks/redux';
import { 
  fetchChaptersByProjectId, 
  setCurrentChapter, 
  updateCurrentChapterContent,
  updateChapter,
  Chapter
} from '../../store/slices/chaptersSlice';
import { fetchProjectById } from '../../store/slices/projectsSlice';
import { openModal } from '../../store/slices/uiSlice';
import { updateEditorStats, setCurrentChapterTitle, setEditorActive } from '../../store/slices/editorStatsSlice';
import { useEditorStats } from '../../hooks/useEditorStats';
import SlateEditor from '../../components/Editor/SlateEditor';
import EditorSettingsPanel from '../../components/Editor/EditorSettingsPanel';
import ReadingModeOverlay from '../../components/Editor/ReadingModeOverlay';
import FocusWritingModeOverlay from '../../components/Editor/FocusWritingModeOverlay';
import ChapterList from '../../components/Editor/ChapterList';
import ChapterNotes from '../../components/Editor/ChapterNotes';
import AIWritingPanel from '../../components/Editor/AIWritingPanel';
// 劇情分析和角色分析現在使用模態框，不需要直接 import 面板組件
import AIStatusIndicator from '../../components/UI/AIStatusIndicator';
import SaveStatusIndicator from '../../components/UI/SaveStatusIndicator';
import { flushChapters } from '../../store/chapterSaving';
import { soundManager } from '../../services/SoundManager';
import { selectIsSettingsOpen, selectIsReadingMode, selectIsFocusWritingMode } from '../../store/slices/editorSlice';
import { ErrorHandler, withErrorBoundary } from '../../utils/errorUtils';
import { useNotification } from '../../components/UI/NotificationSystem';
import { OperationStatus } from '../../components/UI/StatusIndicator';
import { SimpleProgressBar } from '../../components/UI/ProgressIndicator';
import { MiniErrorFallback } from '../../components/UI/ErrorFallback';
import TutorialOverlay, { useTutorial } from '../../components/Tutorial/TutorialOverlay';
import { editorTutorial, aiTutorial } from '../../data/tutorialSteps';

const ProjectEditorContent: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const dispatch = useAppDispatch();
  const notification = useNotification();
  
  const { currentProject } = useAppSelector(state => state.projects);
  const { chapters, currentChapter, loading, saving } = useAppSelector(state => state.chapters);
  const { generating: isGenerating } = useAppSelector(state => state.ai);
  const isSettingsOpen = useAppSelector(selectIsSettingsOpen);
  const _isReadingMode = useAppSelector(selectIsReadingMode);
  const _isFocusWritingMode = useAppSelector(selectIsFocusWritingMode);
  const selectedChapterId = currentChapter?.id ?? null;
  const [showAIPanel, setShowAIPanel] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [currentEditor, setCurrentEditor] = useState<Editor | undefined>(undefined); // 新增：存儲當前編輯器實例
  
  // 編輯器統計數據
  const editorStats = useEditorStats(currentEditor, currentChapter?.content);
  
  // 同步編輯器統計數據到 Redux store
  useEffect(() => {
    dispatch(updateEditorStats(editorStats));
  }, [dispatch, editorStats]);
  
  // 同步當前章節標題到 Redux store
  useEffect(() => {
    dispatch(setCurrentChapterTitle(currentChapter?.title));
  }, [dispatch, currentChapter?.title]);
  
  // 設置編輯器活動狀態
  useEffect(() => {
    dispatch(setEditorActive(true));
    
    return () => {
      dispatch(setEditorActive(false));
    };
  }, [dispatch]);
  
  // 教學系統
  const {
    isActive: isTutorialActive,
    currentStep,
    currentTutorialId,
    setCurrentStep,
    completeTutorial,
    skipTutorial
  } = useTutorial();
  
  const soundEnabled = useAppSelector(state => state.settings.settings.ui.soundEnabled);

  // 平常由 store/chapterSaving.ts 自動存；這裡是使用者自己按儲存
  const saveNow = useCallback(async () => {
    if (!await dispatch(flushChapters())) return;
    notification.success('儲存成功', '章節已儲存');
    if (soundEnabled) soundManager.playSaveSound();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, soundEnabled]);

  // 載入專案和章節資料
  useEffect(() => {
    const loadProjectData = async () => {
      if (!id) return;
      
      try {
        setLoadingProgress(20);
        
        // 載入專案資料
        await dispatch(fetchProjectById(id)).unwrap();
        setLoadingProgress(60);
        
        // 載入章節資料
        await dispatch(fetchChaptersByProjectId(id)).unwrap();
        setLoadingProgress(100);
        
        notification.success('專案載入完成', '專案資料已成功載入');
      } catch (error) {
        ErrorHandler.handleDatabaseError(error, { projectId: id });
        notification.error('載入失敗', '無法載入專案資料，請重試');
        
        // 如果載入失敗，返回首頁
        setTimeout(() => navigate('/'), 3000);
      }
    };

    loadProjectData();
    // 移除 notification 依賴項，避免因為 notification 對象變化導致重複載入
  }, [id, dispatch, navigate]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!currentChapter && chapters.length > 0) dispatch(setCurrentChapter(chapters[0]));
  }, [chapters, currentChapter, dispatch]);

  // 檢查 URL 參數，自動開啟劇情分析模態框
  useEffect(() => {
    const shouldOpenPlotAnalysis = searchParams.get('plotAnalysis') === 'true';
    if (shouldOpenPlotAnalysis && currentChapter) {
      dispatch(openModal('plotAnalysis'));
      setShowAIPanel(false);
      notification.info('劇情分析', '正在為您開啟劇情分析...');

      // 清除 URL 參數，避免重複觸發
      searchParams.delete('plotAnalysis');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, currentChapter, notification, dispatch]);

  // 處理章節選擇
  const handleChapterSelect = useCallback((chapterId: string) => {
    const chapter = chapters.find(c => c.id === chapterId);
    if (chapter) dispatch(setCurrentChapter(chapter));
  }, [chapters, dispatch]);
  
  // 處理章節重新排序
  const handleReorderChapters = useCallback(async (reorderedChapters: Chapter[]) => {
    try {
      notification.info('重新排序中', '正在更新章節順序...');
      
      // 更新所有章節的順序
      for (const chapter of reorderedChapters) {
        await dispatch(updateChapter(chapter)).unwrap();
      }
      
      // 移除重新獲取章節列表的調用，避免無限循環
      // 章節順序已通過 updateChapter 在 Redux 中更新
      
      notification.success('排序完成', '章節順序已更新');
    } catch (error) {
      ErrorHandler.handleDatabaseError(error, { action: 'reorder_chapters', projectId: id });
      notification.error('排序失敗', '無法更新章節順序，請重試');
    }
  }, [dispatch, id, notification]);

  const handleEditorChange = useCallback((value: Descendant[]) => {
    dispatch(updateCurrentChapterContent(value));
  }, [dispatch]);

  // 創建新章節
  const handleCreateChapter = useCallback(() => {
    dispatch(openModal('createChapter'));
  }, [dispatch]);

  // 處理編輯器就緒回調
  const handleEditorReady = useCallback((editor: Editor) => setCurrentEditor(editor), []);

  // 處理 AI 續寫 - 開啟 AI 面板
  const handleAIWrite = useCallback(() => {
    if (!showAIPanel) {
      setShowAIPanel(true);
      notification.info('AI 續寫', '請在右側面板中設定參數並生成續寫內容');
    } else {
      setShowAIPanel(false);
    }
  }, [showAIPanel, notification]);

  // 處理劇情分析 - 開啟劇情分析模態框
  const handlePlotAnalysis = useCallback(() => {
    dispatch(openModal('plotAnalysis'));
    notification.info('劇情分析', '準備開始深度分析您的故事劇情');
  }, [dispatch, notification]);

  // 處理角色分析 - 開啟角色分析模態框
  const handleCharacterAnalysis = useCallback(() => {
    dispatch(openModal('characterAnalysis'));
    notification.info('角色分析', '準備開始深度分析您的角色特徵');
  }, [dispatch, notification]);

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-center max-w-md">
          <div className="mb-6">
            <div className="text-6xl mb-4 animate-bounce">📚</div>
            <h2 className="text-2xl font-serif-tc font-bold text-warm-gold mb-2">載入專案中</h2>
            <p className="text-gray-400">正在載入專案資料...</p>
          </div>
          
          <SimpleProgressBar 
            progress={loadingProgress} 
            label="載入進度"
            className="mb-4"
          />
          
          <OperationStatus
            isLoading={loading}
            loadingText="載入專案資料中..."
          />
        </div>
      </div>
    );
  }

  if (!currentProject) {
    return (
      <MiniErrorFallback
        error={new Error('專案不存在或載入失敗')}
        resetError={() => navigate('/')}
        title="專案不存在"
      />
    );
  }

  const editorContent = (
    <div className="h-full flex" style={{ overflowX: 'auto' }}>
      {/* 章節列表側邊欄 */}
      <div className="w-80 flex-shrink-0 bg-bg-dark border-r border-warm-gold/10 flex flex-col">
        {/* 專案標題 */}
        <div className="p-4 border-b border-warm-gold/10">
          <h1 className="text-xl font-serif-tc font-bold text-warm-gold mb-2">
            {currentProject.name}
          </h1>
          <div className="flex items-center justify-between">
            <p className="text-sm text-gray-400">
              {currentProject.type === 'isekai' && '異世界'}
              {currentProject.type === 'school' && '校園'}
              {currentProject.type === 'scifi' && '科幻'}
              {currentProject.type === 'fantasy' && '奇幻'}
            </p>
            <div className="flex items-center space-x-2">
              <span className="text-xs px-2 py-1 rounded-full bg-bg-light/50 backdrop-blur-sm text-warm-gold" style={{ backgroundColor: '#2a2139' }}>
                {currentProject?.novelLength === 'short' && '短篇'}
                {currentProject?.novelLength === 'medium' && '中篇'}
                {currentProject?.novelLength === 'long' && '長篇'}
                {!currentProject?.novelLength && '中篇'}
              </span>
            </div>
          </div>
        </div>

        {/* 章節列表 */}
        <div className="flex-1 overflow-y-auto custom-scrollbar" data-tutorial="chapter-list">
          <ChapterList
            chapters={chapters}
            selectedChapterId={selectedChapterId}
            onSelectChapter={handleChapterSelect}
            onCreateChapter={handleCreateChapter}
            onReorderChapters={handleReorderChapters}
          />
        </div>

        {/* 狀態欄 */}
        <div className="p-4 border-t border-warm-gold/10">
          <div className="text-xs text-gray-400 mb-2">共 {chapters.length} 章節</div>
          
          {/* 儲存狀態指示器 */}
          <div className="mb-2">
            <SaveStatusIndicator />
          </div>
          
          <AIStatusIndicator />
        </div>
      </div>

      {/* 編輯器區域 */}
      <div className="flex-1 flex relative" style={{ minWidth: '800px' }}>
        {/* 主編輯區 */}
        <div className="flex-1 min-w-0 flex flex-col">
          {currentChapter ? (
            <>
              {/* 章節標題欄 */}
              <div className="bg-bg-light/50 backdrop-blur-sm border-b border-warm-gold/10 px-6 py-4 flex items-center justify-between" style={{ backgroundColor: '#2a2139', borderColor: '#3d3557', zIndex: 10 }}>
                <div className="flex items-center">
                  <div className="w-8 h-8 rounded-full bg-warm-gold text-bg-dark flex items-center justify-center font-bold text-sm mr-3">
                    {currentChapter?.chapterNumber || currentChapter?.order || '1'}
                  </div>
                  <div>
                    <h2 className="text-lg font-serif-tc text-warm-gold">
                      第 {currentChapter?.chapterNumber || currentChapter?.order || '1'} 章
                    </h2>
                    <h3 className="text-white font-medium">
                      {currentChapter?.title || '章節標題'}
                    </h3>
                  </div>
                </div>
                <div className="flex items-center space-x-4 flex-shrink-0 whitespace-nowrap">
                  <div className="text-xs text-gray-400">
                    {currentChapter?.wordCount ? `${currentChapter.wordCount} 字` : '未統計'}
                  </div>
                  <div className="flex items-center space-x-2">
                    {/* 劇情分析按鈕 */}
                    <button
                      onClick={handlePlotAnalysis}
                      className="px-3 py-1 rounded-lg text-xs font-medium transition-colors flex items-center space-x-1 bg-bg-dark/80 hover:bg-clay-orange/20 text-clay-orange hover:text-clay-orange/80 hover:scale-105 transform"
                      title="劇情分析"
                    >
                      <span>🎭</span>
                      <span>劇情</span>
                    </button>

                    {/* 角色分析按鈕 */}
                    <button
                      onClick={handleCharacterAnalysis}
                      className="px-3 py-1 rounded-lg text-xs font-medium transition-colors flex items-center space-x-1 bg-bg-dark/80 hover:bg-warm-gold/20 text-warm-gold hover:text-warm-gold/80 hover:scale-105 transform"
                      title="角色分析"
                    >
                      <span>👥</span>
                      <span>角色</span>
                    </button>
                    
                    <button
                      onClick={() => {
                        const currentIndex = chapters.findIndex(c => c.id === currentChapter?.id);
                        if (currentIndex > 0) {
                          handleChapterSelect(chapters[currentIndex - 1].id);
                        }
                      }}
                      disabled={chapters.findIndex(c => c.id === currentChapter?.id) === 0}
                      className="w-8 h-8 rounded-full bg-bg-dark/80 hover:bg-bg-light disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center text-warm-gold text-sm"
                      title="上一章"
                    >
                      ←
                    </button>
                    <button
                      onClick={() => {
                        const currentIndex = chapters.findIndex(c => c.id === currentChapter?.id);
                        if (currentIndex < chapters.length - 1) {
                          handleChapterSelect(chapters[currentIndex + 1].id);
                        }
                      }}
                      disabled={chapters.findIndex(c => c.id === currentChapter?.id) === chapters.length - 1}
                      className="w-8 h-8 rounded-full bg-bg-dark/80 hover:bg-bg-light disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center text-warm-gold text-sm"
                      title="下一章"
                    >
                      →
                    </button>
                  </div>
                </div>
              </div>

              {/* 編輯器區域 */}
              <div className="flex-1 min-h-0 flex overflow-hidden" data-tutorial="writing-area">
                {/* 主編輯器 */}
                <div className="flex-1 min-w-0 overflow-auto">
                  <SlateEditor
                    key={`editor-${currentChapter.id}`}
                    value={currentChapter.content}
                    onChange={handleEditorChange}
                    placeholder="開始寫作..."
                    onSave={saveNow}
                    onAIWrite={handleAIWrite}
                    onEditorReady={handleEditorReady}
                    isSaving={saving}
                    isGenerating={isGenerating}
                    showToolbar={true}
                  />
                  
                  {/* 章節筆記 (可折疊) */}
                  <div className="p-4 border-t border-warm-gold/10" data-tutorial="chapter-notes">
                    <ChapterNotes chapter={currentChapter} />
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center">
                <div className="text-6xl mb-6">📝</div>
                <h2 className="text-2xl font-serif-tc font-bold text-warm-gold mb-4">
                  選擇一個章節開始寫作
                </h2>
                <p className="text-gray-400 mb-8">
                  從左側選擇章節，或創建新的章節
                </p>
                <button
                  onClick={handleCreateChapter}
                  className="btn-primary"
                >
                  創建新章節
                </button>
              </div>
            </div>
          )}
        </div>

        {/* AI 續寫面板 */}
        {showAIPanel && currentChapter && id && (
          <div className="w-96 border-l border-warm-gold/10 flex-shrink-0 overflow-y-auto" style={{ minWidth: '384px' }} data-tutorial="ai-panel-btn">
            <AIWritingPanel 
              projectId={id} 
              chapterId={currentChapter.id}
              editor={currentEditor} // 新增：傳遞編輯器實例
            />
          </div>
        )}

        {/* 劇情分析和角色分析現在使用模態框顯示 */}

        {/* 編輯器設定面板 */}
        {isSettingsOpen && (
          <div className="absolute top-16 right-4 z-50 w-96">
            <EditorSettingsPanel />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* 專注寫作模式覆蓋層 */}
      <FocusWritingModeOverlay 
        currentChapter={currentChapter}
        onSave={saveNow}
        onEditorReady={handleEditorReady}
        onEditorChange={handleEditorChange}
        isSaving={saving}
      >
        {/* 閱讀模式覆蓋層 */}
        <ReadingModeOverlay currentChapter={currentChapter}>
          {editorContent}
        </ReadingModeOverlay>
      </FocusWritingModeOverlay>

      {/* 編輯器教學覆蓋層 */}
      <TutorialOverlay
        steps={editorTutorial}
        isActive={isTutorialActive && currentTutorialId === 'editor'}
        currentStepIndex={currentStep}
        onStepChange={setCurrentStep}
        onComplete={() => completeTutorial('editor')}
        onSkip={() => skipTutorial('editor')}
      />

      {/* AI 輔助教學覆蓋層 */}
      <TutorialOverlay
        steps={aiTutorial}
        isActive={isTutorialActive && currentTutorialId === 'ai'}
        currentStepIndex={currentStep}
        onStepChange={setCurrentStep}
        onComplete={() => completeTutorial('ai')}
        onSkip={() => skipTutorial('ai')}
      />

      {/* 章節管理模態框已移至 ModalContainer 中統一管理 */}
    </>
  );
};

// 使用錯誤邊界包裝的 ProjectEditor 組件
const ProjectEditor = withErrorBoundary(ProjectEditorContent, MiniErrorFallback);

export default ProjectEditor;