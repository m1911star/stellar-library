import { $, announce } from './dom';

/** Sidebar collapse and fullscreen: entering fullscreen collapses the sidebar, leaving restores its prior state. */
export function installLayoutControls({ resize, invalidate }: { resize: () => void; invalidate: () => void }) {
  const sidebar = $('#library-sidebar'), toggle = $<HTMLButtonElement>('#sidebar-toggle'), fullscreen = $<HTMLButtonElement>('#fullscreen');
  let sidebarOpen = true, sidebarBeforeFullscreen = true, wasFullscreen = false;

  function setSidebar(open: boolean) {
    const hadFocus = sidebar.contains(document.activeElement);
    sidebarOpen = open; sidebar.hidden = !open; sidebar.inert = !open;
    document.documentElement.dataset.sidebar = open ? 'expanded' : 'collapsed';
    toggle.setAttribute('aria-expanded', String(open));
    const label = open ? '收起信息侧栏' : '展开信息侧栏';
    toggle.setAttribute('aria-label', label); toggle.title = label;
    toggle.querySelector('span')!.textContent = open ? '收起侧栏' : '展开侧栏';
    if (!open && hadFocus) toggle.focus();
    resize(); invalidate();
  }
  toggle.addEventListener('click', () => setSidebar(!sidebarOpen));

  if (!document.fullscreenEnabled) fullscreen.hidden = true;
  fullscreen.addEventListener('click', async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await $('#app').requestFullscreen(); }
    catch { announce('当前浏览器不允许全屏；仍可在窗口中完整探索。'); }
  });
  document.addEventListener('fullscreenchange', () => {
    const isFullscreen = !!document.fullscreenElement;
    if (isFullscreen && !wasFullscreen) { sidebarBeforeFullscreen = sidebarOpen; setSidebar(false); }
    else if (!isFullscreen && wasFullscreen) setSidebar(sidebarBeforeFullscreen);
    wasFullscreen = isFullscreen;
    fullscreen.setAttribute('aria-label', isFullscreen ? '退出全屏' : '进入全屏'); resize();
  });
  return { setSidebar };
}
