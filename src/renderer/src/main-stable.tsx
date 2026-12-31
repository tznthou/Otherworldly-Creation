import React, { lazy, Suspense, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { Provider } from 'react-redux';
import { BrowserRouter as Router, Routes, Route, useNavigate } from 'react-router-dom';
import { store } from './store/store';
import { useAppDispatch } from './hooks/redux';
import { useSettings } from './hooks/useSettings';
import { useSaveBeforeClose } from './hooks/useSaveBeforeClose';
import { fetchAIProviders, setActiveProvider } from './store/slices/aiSlice';
import { fetchProjects } from './store/slices/projectsSlice';
import { AutoBackupService } from './services/autoBackupService';
import { ignoreDroppedFiles } from './utils/ignoreDroppedFiles';
import Layout from './components/Layout/Layout';
import Dashboard from './pages/Dashboard/Dashboard';
import ModalContainer from './components/UI/ModalContainer';
import { NotificationContainer } from './components/UI/NotificationSystem';
import SimpleErrorBoundary from './components/UI/SimpleErrorBoundary';
import ProgressContainer from './components/Progress/ProgressContainer';
import { createLogger } from './utils/logger';
import './index.css';

const log = createLogger('main-stable');

const ProjectEditor = lazy(() => import('./pages/ProjectEditor/ProjectEditor'));
const CharacterManager = lazy(() => import('./pages/CharacterManager/CharacterManager'));
const ChapterStatusPage = lazy(() => import('./pages/ChapterStatus').then(m => ({ default: m.ChapterStatusPage })));
const Statistics = lazy(() => import('./pages/Statistics/Statistics'));
const Settings = lazy(() => import('./pages/Settings/Settings'));
const DatabaseMaintenance = lazy(() => import('./pages/DatabaseMaintenance/DatabaseMaintenanceSimple'));

ignoreDroppedFiles();
window.addEventListener('error', event => log.error('沒接住的錯誤', event.error ?? event.message));
window.addEventListener('unhandledrejection', event => log.error('沒接住的錯誤', event.reason));

const page = (context: string, content: React.ReactNode) => (
  <Layout>
    <SimpleErrorBoundary key={context} context={context}>
      <Suspense fallback={null}>{content}</Suspense>
    </SimpleErrorBoundary>
  </Layout>
);

const NotFound: React.FC = () => {
  const navigate = useNavigate();
  return (
    <div className="flex h-full items-center justify-center text-center">
      <div>
        <h2 className="text-xl text-warm-gold mb-4">頁面不存在</h2>
        <button onClick={() => navigate('/')} className="btn-secondary">回專案總覽</button>
      </div>
    </div>
  );
};

const App: React.FC = () => {
  const dispatch = useAppDispatch();
  useSettings();
  useSaveBeforeClose();

  useEffect(() => {
    document.getElementById('loading')?.remove();

    const connectAI = async () => {
      const providers = await dispatch(fetchAIProviders()).unwrap();
      const chosen = localStorage.getItem('ai_default_provider') ?? providers.find(p => p.is_enabled)?.id;
      if (chosen) await dispatch(setActiveProvider(chosen));
    };

    dispatch(fetchProjects());
    connectAI().catch(error => log.warn('AI 服務沒有載入', error));
    AutoBackupService.initialize().catch(error => log.error('自動備份沒有啟動', error));
  }, [dispatch]);

  return (
    <SimpleErrorBoundary context="主應用程式">
      <Router>
        <div className="min-h-screen bg-bg-dark text-white">
          <Routes>
            <Route path="/" element={page('專案總覽', <Dashboard />)} />
            <Route path="/settings" element={page('設定頁面', <Settings />)} />
            <Route path="/database-maintenance" element={page('資料庫維護', <DatabaseMaintenance />)} />
            <Route path="/characters/:projectId" element={page('角色管理', <CharacterManager />)} />
            <Route path="/project/:id" element={page('寫作編輯器', <ProjectEditor />)} />
            <Route path="/statistics" element={page('創作統計', <Statistics />)} />
            <Route path="/chapter-status/:projectId" element={page('章節管理', <ChapterStatusPage />)} />
            <Route path="*" element={page('找不到頁面', <NotFound />)} />
          </Routes>
        </div>
        <SimpleErrorBoundary context="視窗"><ModalContainer /></SimpleErrorBoundary>
        <SimpleErrorBoundary context="通知"><NotificationContainer /></SimpleErrorBoundary>
        <SimpleErrorBoundary context="進度"><ProgressContainer /></SimpleErrorBoundary>
      </Router>
    </SimpleErrorBoundary>
  );
};

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <Provider store={store}>
    <App />
  </Provider>
);
