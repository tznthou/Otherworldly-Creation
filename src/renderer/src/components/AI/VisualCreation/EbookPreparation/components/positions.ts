import { EbookImagePosition } from '../../../../../types/ebookPreparation';

export const POSITION_LABELS: Record<EbookImagePosition, string> = {
  [EbookImagePosition.Cover]: '封面',
  [EbookImagePosition.BackCover]: '封底',
  [EbookImagePosition.ChapterHeader]: '章節開頭',
  [EbookImagePosition.ChapterEnd]: '章節結尾',
  [EbookImagePosition.InlineText]: '文中插圖',
  [EbookImagePosition.FullPage]: '全頁插圖',
  [EbookImagePosition.CharacterPortrait]: '人物肖像',
  [EbookImagePosition.SceneIllustration]: '場景插圖',
  [EbookImagePosition.Map]: '地圖',
  [EbookImagePosition.Diagram]: '圖表',
};
