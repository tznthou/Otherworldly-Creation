import { createLogger } from '../logger';

it('日誌的時間是使用者電腦上的時間', () => {
  const shown = jest.spyOn(console, 'error').mockImplementation(() => {});
  const clock = jest.spyOn(Date.prototype, 'toTimeString').mockReturnValue('23:59:58 GMT+0800');
  createLogger('測試').error('出事了');
  expect(shown).toHaveBeenCalledWith('[23:59:58] [ERROR] [測試] 出事了');
  clock.mockRestore();
  shown.mockRestore();
});
