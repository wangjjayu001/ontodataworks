import {theme} from 'antd';

const font = '"Inter","PingFang SC","Microsoft YaHei UI","Microsoft YaHei","Segoe UI",system-ui,sans-serif';

export function buildTheme(mode) {
  const dark = mode === 'dark';
  return {
    algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    cssVar: true,
    token: {
      colorPrimary: '#2f6bff',
      colorInfo: '#2f6bff',
      colorSuccess: '#12b76a',
      colorWarning: '#f79009',
      colorError: '#f04438',
      borderRadius: 8,
      borderRadiusLG: 12,
      controlHeight: 34,
      fontSize: 14,
      fontFamily: font,
      colorBgLayout: dark ? '#0b0f17' : '#f4f6fa',
      colorBgContainer: dark ? '#121826' : '#ffffff',
      colorBorderSecondary: dark ? '#1f2937' : '#eaecf0',
      colorText: dark ? '#e5e7eb' : '#1d2939',
      colorTextSecondary: dark ? '#98a2b3' : '#667085'
    },
    components: {
      Layout: {siderBg: '#0f1729', headerBg: 'transparent', bodyBg: dark ? '#0b0f17' : '#f4f6fa'},
      Menu: {
        darkItemBg: '#0f1729', darkSubMenuItemBg: '#0f1729', darkPopupBg: '#141e33',
        darkItemSelectedBg: '#2f6bff', darkItemColor: '#a9b4c8', darkItemHoverColor: '#ffffff',
        darkGroupTitleColor: '#5d6b85', itemHeight: 38, itemMarginInline: 10, itemBorderRadius: 8,
        iconSize: 16, collapsedIconSize: 17
      },
      Table: {headerBg: dark ? '#161e2e' : '#f8f9fc', headerColor: dark ? '#98a2b3' : '#475467', cellPaddingBlock: 11, rowHoverBg: dark ? '#172033' : '#f5f8ff'},
      Card: {paddingLG: 20},
      Tabs: {horizontalMargin: '0', titleFontSize: 14},
      Drawer: {footerPaddingBlock: 12},
      Segmented: {itemSelectedBg: dark ? '#1f2a40' : '#ffffff'}
    }
  };
}
