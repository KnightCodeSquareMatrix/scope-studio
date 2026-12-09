import type { ThemeConfig } from "antd";

export const ATELIER_ANTD_THEME: ThemeConfig = {
  token: {
    colorPrimary: "#C85A32",
    colorSuccess: "#2F6F5E",
    colorWarning: "#B87D3B",
    colorInfo: "#5C544B",
    colorBgLayout: "#F6F3EC",
    colorBgContainer: "#FFFFFF",
    colorBgElevated: "#FDFBF7",
    colorText: "#1F1D1A",
    colorTextSecondary: "#696259",
    colorBorder: "#E4DDD1",
    colorBorderSecondary: "#EFE8DC",
    borderRadius: 8,
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif',
  },
  components: {
    Layout: {
      headerBg: "#FDFBF7",
      bodyBg: "#F6F3EC",
      headerHeight: 56,
    },
    Table: {
      headerBg: "#FAF7F2",
      headerColor: "#4A443E",
      borderColor: "#EBE4D8",
      rowHoverBg: "#FAF7F2",
    },
    Card: {
      colorBorderSecondary: "#E6E0D6",
    },
    Segmented: {
      trackBg: "#EFE8DC",
      itemSelectedBg: "#FFFFFF",
      itemSelectedColor: "#1F1D1A",
    },
  },
};
