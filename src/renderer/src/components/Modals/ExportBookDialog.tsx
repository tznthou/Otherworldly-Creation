import React, { useEffect, useState } from 'react';
import { Node } from 'slate';
import { useAppDispatch, useAppSelector } from '../../hooks/redux';
import { closeModal } from '../../store/slices/uiSlice';
import { addNotification } from '../../store/slices/notificationSlice';
import { api } from '../../api';
import type { Chapter, ExportedBook } from '../../api/models';
import { Icon, type IconName } from '../UI/Icon';
import ProjectListFailure from '../UI/ProjectListFailure';
import { createLogger } from '../../utils/logger';

const log = createLogger('ExportBookDialog');

export const fieldClass =
  'w-full px-3 py-2 bg-bg-dark/80 border border-warm-gold/10 rounded-lg text-white text-sm focus:outline-none focus:border-warm-gold';

interface ExportBookDialogProps {
  modal: 'epubGeneration' | 'pdfGeneration';
  format: 'EPUB' | 'PDF';
  title: string;
  icon: IconName;
  action: string;
  /** 真正產生檔案的那一步 */
  exportBook: (projectId: string) => Promise<ExportedBook>;
  /** 這個格式自己的選項，匯出期間會一起停用 */
  children: React.ReactNode;
}

interface Problem {
  blocks: boolean;
  text: string;
}

const findProblem = (chapters: Chapter[]): Problem | null => {
  if (chapters.length === 0) {
    return { blocks: true, text: '這本作品還沒有章節' };
  }
  const empty = chapters.filter(({ content }) => !content?.some(node => Node.string(node).trim()));
  if (empty.length === chapters.length) {
    return { blocks: true, text: '所有章節都還沒有內容' };
  }
  return empty.length > 0
    ? { blocks: false, text: `這些章節沒有內容，匯出後會是空白的：${empty.map(c => c.title).join('、')}` }
    : null;
};

const formatFileSize = (bytes: number): string =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const describe = (book: ExportedBook): string =>
  [
    `${book.chapter_count} 章`,
    book.page_count ? `${book.page_count} 頁` : '',
    formatFileSize(book.file_size),
  ].filter(Boolean).join('，') + `\n${book.file_path}`;

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const ExportBookDialog: React.FC<ExportBookDialogProps> = ({
  modal, format, title, icon, action, exportBook, children,
}) => {
  const dispatch = useAppDispatch();
  const { projects, currentProject } = useAppSelector(state => state.projects);
  const [projectId, setProjectId] = useState(currentProject?.id ?? '');
  const [checked, setChecked] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let stale = false;
    setChecked(false);
    setProblem(null);
    setError('');
    if (projectId) {
      api.chapters.getByProjectId(projectId)
        .then(findProblem, reason => ({ blocks: true, text: `讀不到章節：${reasonOf(reason)}` }))
        .then(found => {
          if (stale) return;
          setProblem(found);
          setChecked(true);
        });
    }
    return () => { stale = true; };
  }, [projectId]);

  const close = () => dispatch(closeModal(modal));
  const ready = checked && !problem?.blocks;

  const handleExport = async () => {
    setExporting(true);
    setError('');
    try {
      const book = await exportBook(projectId);
      dispatch(addNotification({
        type: 'success',
        title: `《${book.title}》${format} 匯出完成`,
        message: describe(book),
      }));
      close();
      api.system.showInFolder(book.file_path).catch(reason => log.warn('無法打開檔案所在的資料夾', reason));
    } catch (reason) {
      log.error(`${format} 匯出失敗`, reason);
      setError(reasonOf(reason));
      setExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div
        role="dialog"
        aria-label={`匯出 ${format}`}
        className="bg-bg-dark border border-warm-gold/10 rounded-lg p-6 max-w-2xl w-full mx-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-serif-tc text-warm-gold flex items-center gap-2">
            <Icon name={icon} variant="solid" className="w-6 h-6" />
            {title}
          </h2>
          <button
            onClick={close}
            disabled={exporting}
            aria-label="關閉"
            className="text-gray-400 hover:text-white transition-colors disabled:invisible"
          >
            ✕
          </button>
        </div>

        <fieldset disabled={exporting} className="space-y-6">
          <label className="block text-sm font-medium text-warm-gold">
            選擇作品
            <select value={projectId} onChange={e => setProjectId(e.target.value)} className={`${fieldClass} mt-2`}>
              <option value="">選擇要匯出的作品</option>
              {projects.map(project => (
                <option key={project.id} value={project.id}>{project.name}</option>
              ))}
            </select>
          </label>
          <ProjectListFailure />

          {problem && (
            <p
              role={problem.blocks ? 'alert' : 'status'}
              className={`p-4 rounded-lg border text-sm ${
                problem.blocks
                  ? 'bg-red-500/10 border-red-500/30 text-red-300'
                  : 'bg-yellow-500/10 border-yellow-500/30 text-yellow-300'
              }`}
            >
              {problem.text}
            </p>
          )}

          {ready && children}
        </fieldset>

        {error && (
          <p role="alert" className="mt-6 p-4 rounded-lg border bg-red-500/10 border-red-500/30 text-sm text-red-300 select-text">
            匯出失敗：{error}
          </p>
        )}

        <div className="flex items-center justify-end gap-4 mt-6">
          {exporting && <span role="status" className="mr-auto text-sm text-gray-300">章節和插圖多的時候要等一下</span>}
          <button onClick={close} disabled={exporting} className="btn-secondary disabled:opacity-50">
            取消
          </button>
          <button
            onClick={handleExport}
            disabled={!ready || exporting}
            className="btn-primary flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Icon
              name={exporting ? 'ArrowPath' : 'DocumentArrowDown'}
              variant="solid"
              className={`w-4 h-4 ${exporting ? 'animate-spin' : ''}`}
            />
            {exporting ? `正在製作 ${format}` : action}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ExportBookDialog;
