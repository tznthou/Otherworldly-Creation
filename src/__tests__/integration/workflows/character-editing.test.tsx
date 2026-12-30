import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { renderWithProviders } from '../utils/renderWithProviders';
import { createMockTauriCharacter, mockTauriCommand } from '../setup';
import CharacterManager from '../../../renderer/src/pages/CharacterManager/CharacterManager';

interface Sent {
  id?: string;
  name: string;
  description: string;
  attributes: string;
  relationships?: { to_character_id: string; relationship_type: string; description: string }[];
}

const mei = createMockTauriCharacter({
  id: 'mei', name: '林小美', description: '船家的女兒',
  attributes: JSON.stringify({ archetype: '勇者', age: 17, gender: '女', appearance: '短髮', personality: '倔強', background: '船家的女兒' }),
  relationships: [{ id: 'r1', to_character_id: 'zhou', relationship_type: '師徒', description: '教她掌舵' }],
});
const zhou = createMockTauriCharacter({ id: 'zhou', name: '老周', attributes: '{}', relationships: [] });

const show = () => renderWithProviders(
  <Routes><Route path="/characters/:projectId" element={<CharacterManager />} /></Routes>,
  { initialEntries: ['/characters/book'] },
);

const recordSaves = (command: string, reply?: () => unknown) => {
  const sent: Sent[] = [];
  mockTauriCommand(command, args => {
    sent.push((args as { character: Sent }).character);
    return reply?.();
  });
  return sent;
};

beforeEach(() => mockTauriCommand('get_characters_by_project_id', () => [mei, zhou]));

describe('新增和編輯角色', () => {
  it('新角色填的每一欄都會存進去', async () => {
    const sent = recordSaves('create_character', () => 'new');
    show();
    fireEvent.click((await screen.findAllByRole('button', { name: /新增角色/ }))[0]);
    fireEvent.change(screen.getByLabelText(/角色名稱/), { target: { value: '阿海' } });
    fireEvent.change(screen.getByLabelText(/年齡/), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText(/外觀/), { target: { value: '滿臉鬍子' } });
    fireEvent.change(screen.getByLabelText(/性格/), { target: { value: '寡言' } });
    fireEvent.change(screen.getByLabelText(/背景/), { target: { value: '守燈塔的人' } });
    fireEvent.submit(screen.getByLabelText(/角色名稱/).closest('form')!);

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].name).toBe('阿海');
    expect(JSON.parse(sent[0].attributes)).toMatchObject({ age: 30, appearance: '滿臉鬍子', personality: '寡言', background: '守燈塔的人' });
  });

  const edit = async () => {
    show();
    fireEvent.click((await screen.findAllByRole('button', { name: /編輯/ }))[0]);
    return screen.getByLabelText(/角色名稱/) as HTMLInputElement;
  };

  it('角色和他的關係一次存完，不會先清掉再補', async () => {
    const commands: string[] = [];
    for (const command of ['clear_character_relationships', 'create_character_relationship', 'delete_character_relationship']) {
      mockTauriCommand(command, () => { commands.push(command); });
    }
    const sent = recordSaves('update_character');
    const name = await edit();
    const id = name.value === '林小美' ? 'mei' : 'zhou';
    fireEvent.change(name, { target: { value: '改過的名字' } });
    fireEvent.submit(name.closest('form')!);

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ id, name: '改過的名字' });
    expect(sent[0].relationships).toEqual(
      id === 'mei' ? [{ to_character_id: 'zhou', relationship_type: '師徒', description: '教她掌舵' }] : [],
    );
    expect(commands).toEqual([]);
  });

  it('存不進去時留在原地並說出原因', async () => {
    recordSaves('update_character', () => { throw '資料庫是唯讀的'; });
    const name = await edit();
    fireEvent.submit(name.closest('form')!);
    expect(await screen.findByText(/資料庫是唯讀的/)).toBeInTheDocument();
    expect(name).toBeInTheDocument();
  });

  it('關係讀不到時不讓人編輯，免得存成沒有關係', async () => {
    mockTauriCommand('get_characters_by_project_id', () => { throw '關係表損壞'; });
    show();
    expect(await screen.findByText(/關係表損壞/)).toBeInTheDocument();
    expect(screen.queryByText('林小美')).not.toBeInTheDocument();
  });

  it('刪除前列出會一起消失的關係，刪不掉時說出原因', async () => {
    mockTauriCommand('delete_character', () => { throw '資料庫忙線中'; });
    show();
    const open = async (name: string) => {
      const buttons = await screen.findAllByRole('button', { name: /刪除/ });
      buttons.forEach(button => screen.queryByRole('dialog', { name: `刪除 ${name}` }) ?? fireEvent.click(button));
      return screen.getByRole('dialog', { name: `刪除 ${name}` });
    };
    expect(await open('林小美')).toHaveTextContent('林小美 → 老周：師徒');
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    const dialog = await open('老周');
    expect(dialog).toHaveTextContent('林小美 → 老周：師徒');

    fireEvent.click(within(dialog).getByRole('button', { name: '刪除' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('資料庫忙線中');
  });
});
