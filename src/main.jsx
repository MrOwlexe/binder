import '@fontsource-variable/handjet/wght.css';
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import React, { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { getLanguage, onLanguage, setLanguage } from '../shared/i18n.mjs';
import { isMac } from '../shared/platform.mjs';
import { api } from './lib/api.js';
import { ensureClicks } from './lib/press.js';
import { App } from './App.jsx';
import { Menu } from './windows/Menu.jsx';
import { Palette } from './windows/Palette.jsx';
import { RunWindow } from './windows/RunWindow.jsx';
import './styles.css';

const view = new URLSearchParams(location.search).get('view') || 'main';
const View = { palette: Palette, run: RunWindow, menu: Menu }[view] || App;
document.documentElement.dataset.view = view;
if (View !== App) ensureClicks();
if (isMac) document.documentElement.dataset.platform = 'mac';
// Головне вікно чекає на анімацію запуску: її починає краєвид, коли вікно стає активним.
if (View === App) document.documentElement.dataset.intro = 'wait';

/** Уся програма перемальовується, коли змінюється мова. */
function Root() {
  const language = useSyncExternalStore(onLanguage, getLanguage);
  document.documentElement.lang = language;
  return <View />;
}

const applyLanguage = (state) => setLanguage(state.settings.language);
api.onState(applyLanguage);
api.getState().then(applyLanguage).catch(() => undefined).finally(() => {
  createRoot(document.getElementById('root')).render(<Root />);
});
