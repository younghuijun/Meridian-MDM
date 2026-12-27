import type { ThemeConfig } from 'antd';
import type { ThemeKey } from './types';

export interface MdmThemeSpec {
  key: ThemeKey;
  name: string;
  badge: string;
  description: string;
  primary: string;
  accent: string;
  siderBg: string;
  siderTheme: 'dark' | 'light';
  headerBg: string;
  headerBorder: string;
  bodyBg: string;
  borderRadius: number;
  cardShadow: string;
  antdTheme: ThemeConfig;
}

const sharedTokens: NonNullable<ThemeConfig['token']> = {
  colorText: '#202124',
  colorTextSecondary: '#59636E',
  colorBorder: '#E2E5E9',
  colorSuccess: '#237B4B',
  colorWarning: '#A15C00',
  colorError: '#C42B32',
  colorInfo: '#2458A6',
  fontSize: 14,
  fontSizeSM: 12,
  lineHeight: 1.5,
  borderRadius: 4,
  borderRadiusSM: 3,
  borderRadiusLG: 4,
  controlHeight: 32,
  controlHeightSM: 28,
};

export const MDM_THEMES: Record<ThemeKey, MdmThemeSpec> = {
  tech: {
    key: 'tech',
    name: '科技蓝',
    badge: 'Tech / SaaS',
    description: '现代数据中台风格，高对比度紧凑排版',
    primary: '#1677FF',
    accent: '#0E5FD8',
    siderBg: '#001529',
    siderTheme: 'dark',
    headerBg: '#FFFFFF',
    headerBorder: '#E5E7EB',
    bodyBg: '#F4F6FA',
    borderRadius: 4,
    cardShadow: 'none',
    antdTheme: {
      token: {
        ...sharedTokens,
        colorPrimary: '#1677FF',
        colorBgLayout: '#F4F6FA',
      },
    },
  },
  gov: {
    key: 'gov',
    name: '政府风',
    badge: '政务专版',
    description: '庄严中国红与暖金点缀，直角方正严谨权威',
    primary: '#C31414',
    accent: '#D48806',
    siderBg: '#2B0A0A',
    siderTheme: 'dark',
    headerBg: '#FFFFFF',
    headerBorder: '#D9B8B8',
    bodyBg: '#F7F5F4',
    borderRadius: 2,
    cardShadow: 'none',
    antdTheme: {
      token: {
        ...sharedTokens,
        colorPrimary: '#C31414',
        colorBgLayout: '#F7F5F4',
      },
    },
  },
  soe: {
    key: 'soe',
    name: '国企风',
    badge: '央国企专版',
    description: '工业沉稳蓝与赤红徽标，厚重内敛强调合规',
    primary: '#0D3B66',
    accent: '#8C1D24',
    siderBg: '#0A2540',
    siderTheme: 'dark',
    headerBg: '#FFFFFF',
    headerBorder: '#CBD5E1',
    bodyBg: '#F1F4F8',
    borderRadius: 4,
    cardShadow: 'none',
    antdTheme: {
      token: {
        ...sharedTokens,
        colorPrimary: '#0D3B66',
        colorBgLayout: '#F1F4F8',
      },
    },
  },
  private: {
    key: 'private',
    name: '民企风',
    badge: '敏捷商用版',
    description: '靛青紫轻盈卡片投影，现代消费级 SaaS 体验',
    primary: '#4F46E5',
    accent: '#00B96B',
    siderBg: '#FFFFFF',
    siderTheme: 'light',
    headerBg: '#FFFFFF',
    headerBorder: '#EEF2FF',
    bodyBg: '#F8FAFC',
    borderRadius: 4,
    cardShadow: 'none',
    antdTheme: {
      token: {
        ...sharedTokens,
        colorPrimary: '#4F46E5',
        colorBgLayout: '#F8FAFC',
      },
    },
  },
};

export function applyThemeCssVars(theme: MdmThemeSpec) {
  const root = document.documentElement;
  root.style.setProperty('--mdm-primary', theme.primary);
  root.style.setProperty('--mdm-primary-bg', `${theme.primary}12`);
  root.style.setProperty('--mdm-text', '#202124');
  root.style.setProperty('--mdm-text-secondary', '#59636E');
  root.style.setProperty('--mdm-border', '#E2E5E9');
  root.style.setProperty('--mdm-success', '#237B4B');
  root.style.setProperty('--mdm-warning', '#A15C00');
  root.style.setProperty('--mdm-error', '#C42B32');
  root.style.setProperty('--mdm-sider-bg', theme.siderBg);
  root.style.setProperty('--mdm-header-bg', theme.headerBg);
  root.style.setProperty('--mdm-body-bg', theme.bodyBg);
  root.style.setProperty('--mdm-border-radius', `${theme.borderRadius}px`);
  root.style.setProperty('--mdm-card-shadow', theme.cardShadow);
}
