import type { Theme } from '../../shared/settings';

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}
