/** 不小心把檔案拖進視窗時什麼都不做。瀏覽器原本會打開那個檔案，把整個畫面換掉 */
export const ignoreDroppedFiles = (): (() => void) => {
  const ignore = (event: DragEvent) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener('dragover', ignore, true);
  window.addEventListener('drop', ignore, true);
  return () => {
    window.removeEventListener('dragover', ignore, true);
    window.removeEventListener('drop', ignore, true);
  };
};
