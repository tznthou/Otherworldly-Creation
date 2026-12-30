import { mockTauriCommand } from '../setup';
import { novelAnalysisService, type AnalysisProgress } from '../../../renderer/src/services/novelAnalysisService';
import { novelParserService } from '../../../renderer/src/services/novelParserService';

const analyze = async (onProgress?: (progress: AnalysisProgress) => void) =>
  novelAnalysisService.analyzeNovel(
    await novelParserService.parseNovel('第一章\n很久以前，城裡住著一位魔法師。'.repeat(20), '書.txt'),
    { providerId: 'svc', model: 'gpt-x', focusAreas: ['world', 'character'] },
    onProgress,
  );

describe('從小說建立模板', () => {
  it('用使用者選的服務與模型', async () => {
    const asked: unknown[] = [];
    mockTauriCommand('ask_ai', args => {
      asked.push([args?.providerId, args?.model]);
      return '```json\n{"era":"中古","characters":[{"name":"艾倫"}]}\n```';
    });
    const template = await analyze();
    expect(asked[0]).toEqual(['svc', 'gpt-x']);
    expect(template.worldSetting.era).toBe('中古');
  });

  it('全部失敗要說原因，不能給一份空模板', async () => {
    mockTauriCommand('ask_ai', () => { throw new Error('金鑰不正確'); });
    await expect(analyze()).rejects.toThrow('金鑰不正確');
    mockTauriCommand('ask_ai', () => '我不知道');
    await expect(analyze()).rejects.toThrow('沒有照要求的格式回答');
  });

  it('只有一部分失敗時照實說', async () => {
    mockTauriCommand('ask_ai', args => String(args?.prompt).includes('世界觀') ? '{"era":"中古"}' : '抱歉');
    let last: AnalysisProgress | undefined;
    await analyze(progress => { last = progress; });
    expect(last).toMatchObject({ stage: 'complete', incomplete: true });
    expect(last!.message).toContain('沒有分析成功');
  });
});
