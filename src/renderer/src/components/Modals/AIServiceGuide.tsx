import React from 'react';
import { api } from '../../api';
import { useAppDispatch } from '../../hooks/redux';
import { addNotification } from '../../store/slices/notificationSlice';

const SERVICES = [
  { name: 'Ollama', writing: true, pictures: false, note: '在這台電腦上跑，稿子不會送出去。要先安裝並下載模型。', link: 'https://ollama.com/download', action: '下載 Ollama' },
  { name: 'OpenAI', writing: true, pictures: false, note: '需要金鑰，費用照用量算。', link: 'https://platform.openai.com/api-keys', action: '取得金鑰' },
  { name: 'Google Gemini', writing: true, pictures: true, note: '需要金鑰。', link: 'https://aistudio.google.com/apikey', action: '取得金鑰' },
  { name: 'Claude', writing: true, pictures: false, note: '需要金鑰，費用照用量算。', link: 'https://console.anthropic.com/settings/keys', action: '取得金鑰' },
  { name: 'OpenRouter', writing: true, pictures: true, note: '一組金鑰可以用很多家的模型。', link: 'https://openrouter.ai/keys', action: '取得金鑰' },
];

const AIServiceGuide: React.FC = () => {
  const dispatch = useAppDispatch();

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
    <section aria-labelledby="ai-service-guide">
      <h3 id="ai-service-guide" className="mb-4 text-lg font-medium text-warm-gold">可以接哪些服務</h3>
      <div className="overflow-x-auto rounded-lg border border-warm-gold/10">
        <table className="w-full text-left text-sm text-white">
          <thead className="bg-bg-light/50 text-text-secondary">
            <tr>
              <th className="p-3 font-medium">服務</th>
              <th className="p-3 font-medium">續寫</th>
              <th className="p-3 font-medium">插畫</th>
              <th className="p-3 font-medium">說明</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {SERVICES.map(({ name, writing, pictures, note, link, action }) => (
              <tr key={name} className="border-t border-warm-gold/10">
                <td className="whitespace-nowrap p-3 font-medium">{name}</td>
                <td className="p-3">{writing ? '可以' : '不行'}</td>
                <td className="p-3">{pictures ? '可以' : '不行'}</td>
                <td className="p-3 text-text-secondary">{note}</td>
                <td className="whitespace-nowrap p-3">
                  <button type="button" onClick={() => open(link)} className="text-warm-gold underline">{action}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-text-secondary">
        Ollama 以外的服務會收到你送去續寫或分析的文字。費用和資料怎麼處理，以各家網站為準。
      </p>
    </section>
  );
};

export default AIServiceGuide;
