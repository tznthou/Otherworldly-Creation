import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { createMockTauriProject, mockTauriCommand } from '../setup';
import { TemplateManager } from '../../../renderer/src/components/Templates/TemplateManager';
import { TemplateService, templateService } from '../../../renderer/src/services/templateService';
import { openModal } from '../../../renderer/src/store/slices/uiSlice';
import type { NovelTemplate, SavedTemplates } from '../../../renderer/src/types/template';

const whaleSong = {
  name: '鯨歌世界',
  type: 'fantasy',
  description: '海上的故事',
  worldSetting: { era: '海洋紀元', technology: '骨笛', society: '島嶼聯盟', specialElements: ['鯨歌'] },
  characterArchetypes: [{ name: '歌者', description: '會唱歌的人', personality: '' }],
} as unknown as NovelTemplate;

/** 後端存的那一份，跨「重新開啟」都在 */
let saved: SavedTemplates | null;
const disk = (first: SavedTemplates | null = null) => {
  saved = first;
  mockTauriCommand('get_saved_templates', () => saved);
  mockTauriCommand('save_templates', args => { saved = JSON.parse(JSON.stringify(args?.templates)); });
};
const names = async (service: TemplateService) => (await service.getAllTemplates()).map(template => template.name);
const row = (name: string) => screen.getByText(name).closest('tr')!;

describe('自己的模板', () => {
  it('匯入的模板重新開啟之後還在，改名和刪除也是', async () => {
    disk();
    const imported = await new TemplateService().createCustomTemplate(whaleSong);
    const copy = await new TemplateService().cloneTemplate(imported.id, '鯨歌世界二');
    expect(await names(new TemplateService())).toEqual(expect.arrayContaining(['鯨歌世界', '鯨歌世界二']));

    await new TemplateService().deleteTemplate(imported.id);
    const left = await names(new TemplateService());
    expect(left).not.toContain('鯨歌世界');
    expect(left).toContain('鯨歌世界二');
    expect(saved!.custom.map(template => template.id)).toEqual([copy.id]);
  });

  it('內建模板停用之後，重新開啟還是停用；重新啟用就恢復', async () => {
    disk();
    const active = async () => (await new TemplateService().getAllTemplates()).find(template => template.id === 'isekai-default')!.isActive;
    await new TemplateService().setActive('isekai-default', false);
    expect(await active()).toBe(false);
    expect(saved).toEqual({ custom: [], disabled: ['isekai-default'] });
    await new TemplateService().setActive('isekai-default', true);
    expect(await active()).toBe(true);
  });

  it('存不進去就當作沒發生，不讓畫面和資料庫不一樣', async () => {
    disk();
    const service = new TemplateService();
    const imported = await service.createCustomTemplate(whaleSong);
    mockTauriCommand('save_templates', () => { throw 'database or disk is full'; });

    await expect(service.cloneTemplate(imported.id, '副本')).rejects.toThrow('database or disk is full');
    await expect(service.deleteTemplate(imported.id)).rejects.toThrow('database or disk is full');
    await expect(service.setActive('isekai-default', false)).rejects.toThrow('database or disk is full');
    const after = await service.getAllTemplates();
    expect(after.map(template => template.name)).toContain('鯨歌世界');
    expect(after.map(template => template.name)).not.toContain('副本');
    expect(after.find(template => template.id === 'isekai-default')!.isActive).toBe(true);
  });

  it('讀不到之前存的就不准存，免得把它們蓋掉；讀得到了就恢復', async () => {
    disk({ custom: [{ ...whaleSong, id: 'old', name: '以前存的', isCustom: true }], disabled: [] });
    mockTauriCommand('get_saved_templates', () => { throw 'disk I/O error'; });
    const service = new TemplateService();
    await expect(service.createCustomTemplate(whaleSong)).rejects.toThrow('disk I/O error');
    expect(saved!.custom.map(template => template.name)).toEqual(['以前存的']);

    mockTauriCommand('get_saved_templates', () => saved);
    await service.createCustomTemplate(whaleSong);
    expect(saved!.custom.map(template => template.name)).toEqual(['以前存的', '鯨歌世界']);
  });

  it('同時存兩份，兩份都在', async () => {
    disk();
    const service = new TemplateService();
    await Promise.all([service.createCustomTemplate(whaleSong), service.createCustomTemplate({ ...whaleSong, name: '第二份' })]);
    expect(saved!.custom.map(template => template.name)).toEqual(['鯨歌世界', '第二份']);
  });

  it.each([
    [{ name: ' ' }, '模板名稱'],
    [{ description: '' }, '模板描述'],
    [{ worldSetting: { ...whaleSong.worldSetting, era: '' } }, '時代背景'],
  ])('少了 %j 不能存，說缺了什麼', async (change, missing) => {
    disk();
    await expect(new TemplateService().createCustomTemplate({ ...whaleSong, ...change })).rejects.toThrow(missing);
    expect(saved).toBeNull();
  });

  it('內建模板不能刪', async () => {
    disk();
    await expect(new TemplateService().deleteTemplate('isekai-default')).rejects.toThrow('內建模板不能刪除');
  });
});

describe('模板管理畫面', () => {
  const importJson = async (template: unknown) => {
    fireEvent.click(await screen.findByRole('button', { name: '匯入模板' }));
    fireEvent.change(screen.getByPlaceholderText('在此貼上您的小說內容...'), { target: { value: JSON.stringify(template).padEnd(600) } });
    fireEvent.click(screen.getByRole('button', { name: '使用此內容' }));
    fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    await screen.findByText('預覽生成的模板');
  };

  it('存不進去時說原因，分析好的內容還在，可以再存一次', async () => {
    disk();
    mockTauriCommand('save_templates', () => { throw 'database or disk is full'; });
    renderWithProviders(<TemplateManager />);
    await importJson(whaleSong);
    fireEvent.click(screen.getByRole('button', { name: '儲存模板' }));

    expect(await screen.findByText(/模板沒有存進去：database or disk is full/)).toBeInTheDocument();
    expect(screen.getByDisplayValue('鯨歌世界')).toBeInTheDocument();

    mockTauriCommand('save_templates', args => { saved = args?.templates as SavedTemplates; });
    fireEvent.click(screen.getByRole('button', { name: '儲存模板' }));
    await waitFor(() => expect(screen.queryByText('預覽生成的模板')).not.toBeInTheDocument());
    expect(await screen.findByText('鯨歌世界')).toBeInTheDocument();
    await act(() => templateService.deleteTemplate(saved!.custom[0].id));
  });

  it('刪掉之後清單上就沒有了', async () => {
    disk();
    await templateService.createCustomTemplate(whaleSong);
    renderWithProviders(<TemplateManager />);
    await screen.findByText('鯨歌世界');
    fireEvent.click(within(row('鯨歌世界')).getByRole('button', { name: '刪除' }));
    fireEvent.click(screen.getByRole('button', { name: '確認刪除' }));

    await waitFor(() => expect(screen.queryByText('鯨歌世界')).not.toBeInTheDocument());
    expect(screen.getByText('奇幻冒險模板')).toBeInTheDocument();
    expect(saved!.custom).toEqual([]);
  });

  it('刪除失敗時收起詢問視窗，看得到原因', async () => {
    disk();
    const { id } = await templateService.createCustomTemplate(whaleSong);
    renderWithProviders(<TemplateManager />);
    await screen.findByText('鯨歌世界');
    mockTauriCommand('save_templates', () => { throw 'database or disk is full'; });
    fireEvent.click(within(row('鯨歌世界')).getByRole('button', { name: '刪除' }));
    fireEvent.click(screen.getByRole('button', { name: '確認刪除' }));

    expect(await screen.findByText(/database or disk is full/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '確認刪除' })).not.toBeInTheDocument();
    expect(screen.getByText('鯨歌世界')).toBeInTheDocument();

    disk(saved);
    fireEvent.click(within(row('鯨歌世界')).getByRole('button', { name: '停用' }));
    await waitFor(() => expect(within(row('鯨歌世界')).getByRole('button', { name: '啟用' })).toBeInTheDocument());
    expect(screen.queryByText(/database or disk is full/)).not.toBeInTheDocument();
    await act(() => templateService.deleteTemplate(id));
  });

  it('停用的模板不再出現在挑選畫面，建立新書也不會用到', async () => {
    disk();
    const created = jest.fn(() => 'c');
    mockTauriCommand('create_character', created);
    mockTauriCommand('get_project_by_id', () => createMockTauriProject({ id: 'new-book' }));
    await templateService.setActive('isekai-default', false);
    const { store } = renderWithProviders(<div />);
    act(() => { store.dispatch(openModal('templateManager')); });
    expect(await screen.findByText('奇幻冒險模板')).toBeInTheDocument();
    expect(screen.queryByText('異世界轉生模板')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '關閉' }));

    act(() => { store.dispatch(openModal('createProject')); });
    fireEvent.change(await screen.findByPlaceholderText('輸入專案名稱'), { target: { value: '新書' } });
    fireEvent.click(screen.getByRole('heading', { name: '異世界' }));
    fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    fireEvent.click(screen.getByRole('button', { name: '創建專案' }));
    await waitFor(() => expect(screen.queryByText('創建新專案')).not.toBeInTheDocument());
    expect(created).not.toHaveBeenCalled();
    await templateService.setActive('isekai-default', true);
  });

  it('打開挑選畫面時不會先閃過停用的模板，再打開時清單直接在', async () => {
    disk();
    await templateService.setActive('isekai-default', false);
    const { store } = renderWithProviders(<div />);
    const drawn: string[] = [];
    const watch = new MutationObserver(changes => changes.forEach(({ addedNodes, removedNodes }) =>
      [...addedNodes, ...removedNodes].forEach(node => drawn.push(node.textContent ?? ''))));
    watch.observe(document.body, { childList: true, subtree: true });

    act(() => { store.dispatch(openModal('templateManager')); });
    await screen.findByText('奇幻冒險模板');
    expect(drawn.join()).not.toContain('異世界轉生模板');

    fireEvent.click(screen.getByRole('button', { name: '關閉' }));
    drawn.length = 0;
    act(() => { store.dispatch(openModal('templateManager')); });
    expect(await screen.findByText('奇幻冒險模板')).toBeInTheDocument();
    expect(drawn.join()).not.toContain('載入模板中');
    watch.disconnect();
    await templateService.setActive('isekai-default', true);
  });

  it('少了幾欄的 JSON 也打得開，不會整頁壞掉', async () => {
    disk();
    const { era, technology, society } = whaleSong.worldSetting;
    renderWithProviders(<TemplateManager />);
    await importJson({ ...whaleSong, worldSetting: { era, technology, society } });
    fireEvent.click(screen.getByRole('button', { name: '儲存模板' }));
    await waitFor(() => expect(saved?.custom).toHaveLength(1));
    const kept = saved!.custom[0];
    expect(kept.worldSetting.specialElements).toEqual([]);
    expect(kept.writingGuidelines.themes).toEqual([]);
    expect(kept.characterArchetypes[0].commonTraits).toEqual([]);
    await act(() => templateService.deleteTemplate(kept.id));
  });

  it('讀不到之前存的模板時說出來，內建的照樣能用', async () => {
    disk();
    mockTauriCommand('get_saved_templates', () => { throw 'disk I/O error'; });
    const fresh = jest.spyOn(templateService, 'getAllTemplates').mockImplementation(() => new TemplateService().getAllTemplates());
    const { store } = renderWithProviders(<div />);
    act(() => { store.dispatch(openModal('templateManager')); });

    expect(await screen.findByRole('alert')).toHaveTextContent('disk I/O error');
    expect(screen.getByText('奇幻冒險模板')).toBeInTheDocument();
    fresh.mockRestore();
  });
});
