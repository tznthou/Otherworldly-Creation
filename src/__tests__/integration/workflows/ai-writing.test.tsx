import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { createEditor, Editor, type Descendant } from 'slate';
import { withHistory, type HistoryEditor } from 'slate-history';
import { withReact } from 'slate-react';
import { renderWithProviders } from '../utils/renderWithProviders';
import { mockTauriCommand } from '../setup';
import AIWritingPanel from '../../../renderer/src/components/Editor/AIWritingPanel';
import { fetchAIProviders, setCurrentProvider } from '../../../renderer/src/store/slices/aiSlice';
import { updateAISettings } from '../../../renderer/src/store/slices/settingsSlice';
import { createAppStore } from '../../../renderer/src/store/store';

type Request = Record<string, unknown>;

const paragraph = (text: string): Descendant => ({ type: 'paragraph', children: [{ text }] });

function editorWith(content: Descendant[]) {
  const editor = withHistory(withReact(createEditor()));
  editor.children = content;
  return editor;
}

const linesOf = (editor: Editor) => editor.children.map((_, index) => Editor.string(editor, [index]));

const provider = {
  id: 'svc', name: '我的服務', provider_type: 'openai', model: 'gpt-x', is_enabled: true, has_api_key: true,
};

/** 後端依序回答；沒有準備答案時停在等待中，由測試決定什麼時候回來 */
function answerWith(...answers: (string | { error: string })[]) {
  const requests: Request[] = [];
  const waiting: ((text: string) => void)[] = [];
  mockTauriCommand('generate_ai_text', args => {
    requests.push(args?.request as Request);
    const answer = answers.shift();
    if (answer === undefined) {
      return new Promise(resolve => {
        waiting.push(text => resolve({ success: true, generated_text: text }));
      });
    }
    return typeof answer === 'string'
      ? { success: true, generated_text: answer }
      : { success: false, error: answer.error };
  });
  return { requests, waiting };
}

async function openPanel(editor: HistoryEditor & Editor) {
  mockTauriCommand('get_ai_providers', () => ({ success: true, providers: [provider] }));
  mockTauriCommand('get_available_models', () => ({ success: true, models: [{ id: 'gpt-x' }, { id: 'gpt-y' }] }));
  const store = createAppStore();
  const view = renderWithProviders(<AIWritingPanel projectId="p1" chapterId="c1" editor={editor as Editor} />, { store });
  await act(async () => {
    await store.dispatch(fetchAIProviders());
    store.dispatch(setCurrentProvider('svc'));
  });
  await screen.findByText('gpt-y');
  return { ...view, store };
}

const start = () => fireEvent.click(screen.getByRole('button', { name: /開始 AI 續寫/ }));
const slider = (name: RegExp) => screen.getByText(name).parentElement!.querySelector('input')!;

// fetchAIProviders 兩秒內不會重抓，每個測試往後推一點
let now = Date.now();
beforeEach(() => {
  now += 10_000;
  jest.spyOn(Date, 'now').mockReturnValue(now);
});
afterEach(() => jest.restoreAllMocks());

describe('AI 續寫', () => {
  it('把游標前後的故事和使用者的設定送出去', async () => {
    const { requests } = answerWith('好。');
    const editor = editorWith([paragraph('第一段。'), paragraph('她停下，回頭。'), paragraph('最後一段。')]);
    editor.selection = { anchor: { path: [1, 0], offset: 0 }, focus: { path: [1, 0], offset: 3 } };
    const { store } = await openPanel(editor);
    act(() => {
      store.dispatch(updateAISettings({ earlierChapters: { enabled: true, maxChars: 9000 } }));
    });
    fireEvent.change(slider(/生成長度/), { target: { value: '900' } });
    start();

    await screen.findByText('好。');
    expect(requests).toEqual([{
      provider_id: 'svc', model: 'gpt-x', project_id: 'p1', chapter_id: 'c1',
      text_before: '第一段。\n她停下', text_after: '，回頭。\n最後一段。',
      earlier_chapters_chars: 9000, temperature: 0.7, max_tokens: 900, top_p: 0.9, presence_penalty: 0,
    }]);
  });

  it('多段內容各自成段，選到的文字不會被蓋掉，按一次復原就全部收回', async () => {
    answerWith('她說。\n\n「走吧。」\n兩人離開');
    const editor = editorWith([
      { type: 'heading', level: 1, children: [{ text: '開頭，結尾。' }] } as Descendant,
    ]);
    editor.selection = { anchor: { path: [0, 0], offset: 0 }, focus: { path: [0, 0], offset: 3 } };
    await openPanel(editor);
    start();
    fireEvent.click(await screen.findByText('使用此版本'));

    expect(linesOf(editor)).toEqual(['開頭，她說。', '「走吧。」', '兩人離開結尾。']);
    expect(editor.children.map(node => (node as { type: string }).type)).toEqual(['heading', 'paragraph', 'paragraph']);
    expect(await screen.findByText('已放入，再放一次')).toBeInTheDocument();
    await act(async () => {});
    act(() => editor.undo());
    expect(linesOf(editor)).toEqual(['開頭，結尾。']);
  });

  it('等待時繼續打字、移動游標，內容還是放在原本的位置；沒點過編輯器就接在文末', async () => {
    const { waiting } = answerWith();
    const editor = editorWith([paragraph('甲。'), paragraph('乙。')]);
    await openPanel(editor);
    start();
    await waitFor(() => expect(waiting).toHaveLength(1));
    act(() => editor.insertNode(paragraph('插隊。') as never, { at: [0] } as never));
    await act(async () => waiting[0]('丙。'));
    act(() => editor.select({ path: [0, 0], offset: 0 }));
    fireEvent.click(await screen.findByText('使用此版本'));
    expect(linesOf(editor)).toEqual(['插隊。', '甲。', '乙。丙。']);
  });

  it('取消之後不再送出，也不會冒出結果', async () => {
    const { requests, waiting } = answerWith();
    await openPanel(editorWith([paragraph('甲。')]));
    fireEvent.change(slider(/生成數量/), { target: { value: '3' } });
    start();
    await waitFor(() => expect(waiting).toHaveLength(1));
    fireEvent.click(screen.getByText('取消生成'));
    await act(async () => waiting[0]('太晚了。'));

    expect(requests).toHaveLength(1);
    expect(screen.queryByText('太晚了。')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /開始 AI 續寫/ })).toBeEnabled();
  });

  it('換到別的章節，上一章的結果不會跟過來', async () => {
    const { waiting } = answerWith();
    const editor = editorWith([paragraph('甲。')]);
    const { rerender } = await openPanel(editor);
    start();
    await waitFor(() => expect(waiting).toHaveLength(1));
    rerender(<AIWritingPanel projectId="p1" chapterId="c2" editor={editorWith([paragraph('乙。')])} />);
    await act(async () => waiting[0]('上一章的內容。'));
    expect(screen.queryByText('上一章的內容。')).not.toBeInTheDocument();
  });

  it('重新生成換掉那一版，失敗時留著原本的', async () => {
    const { requests } = answerWith('舊一。', '舊二。', '新二。', { error: '額度用完了' });
    await openPanel(editorWith([paragraph('甲。')]));
    fireEvent.change(slider(/生成數量/), { target: { value: '2' } });
    start();
    await screen.findByText('舊二。');
    await waitFor(() => expect(screen.getAllByText('重新生成')[1]).toBeEnabled());
    fireEvent.click(screen.getAllByText('重新生成')[1]);
    await screen.findByText('新二。');
    expect(screen.queryByText('舊二。')).not.toBeInTheDocument();
    expect(screen.getByText('舊一。')).toBeInTheDocument();
    expect(requests[2].temperature).toBe(requests[1].temperature);

    await waitFor(() => expect(screen.getAllByText('重新生成')).toHaveLength(2));
    fireEvent.click(screen.getAllByText('重新生成')[0]);
    expect(await screen.findByRole('alert')).toHaveTextContent('原本的內容還在。額度用完了');
    expect(screen.getByText('舊一。')).toBeInTheDocument();
  });

  it('失敗時說出原因，成功的版本照樣留下', async () => {
    answerWith({ error: 'AI 只回了思考過程' }, '第二版。');
    await openPanel(editorWith([paragraph('甲。')]));
    fireEvent.change(slider(/生成數量/), { target: { value: '2' } });
    start();
    await screen.findByText('第二版。');
    expect(screen.getByRole('alert')).toHaveTextContent('有 1 次沒有成功');
    expect(screen.getByRole('alert')).toHaveTextContent('AI 只回了思考過程');
  });
});
