import { en } from '../i18n/en';
import { sitePath } from './site-path';

export const ROUTES = {
  home: { href: sitePath(), label: en.navigation.home },
  models: { href: sitePath('models/'), label: en.navigation.models },
} as const;
