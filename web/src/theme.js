// Design tokens of the redesign (docs/design-language.md): dark only, one attention colour (orange), red only for
// no power and derailed. Ant Design supplies every component; this file only sets the tokens.
import {theme as antTheme} from 'antd';

export const C = {
    ground: '#1a1a1c', surface: '#202023', raised: '#28282c', border: '#303034', line: '#6b6b70',
    text: '#f5f5f5', text2: '#d4d4d4', text3: '#a3a3a3', text4: '#8f8f94',
    white: '#ffffff', orange: '#ff6f00', orangeHover: '#ff8326', red: '#ff4d4f', ink: '#1d1d1d',
};

export const themeConfig = {
    algorithm: antTheme.darkAlgorithm,
    token: {
        colorPrimary: C.orange,
        colorWarning: C.orange,
        colorError: C.red,
        colorInfo: C.text2,
        colorSuccess: C.text2,
        colorLink: C.text,
        colorBgBase: C.ground,
        colorBgLayout: C.ground,
        colorBgContainer: C.surface,
        colorBgElevated: C.raised,
        colorBorder: C.line,
        colorBorderSecondary: C.border,
        colorSplit: C.border,
        colorText: C.text,
        colorTextSecondary: C.text2,
        colorTextTertiary: C.text3,
        colorTextQuaternary: C.text4,
        colorTextLightSolid: C.ink,
        fontFamily: "Roboto, 'Segoe UI', system-ui, sans-serif",
        controlItemBgActive: C.border,
        controlItemBgActiveHover: C.border,
        fontSize: 14,
        borderRadius: 4,
        borderRadiusLG: 6,
        borderRadiusSM: 2,
        controlHeight: 32,
        motion: false,
    },
    components: {
        Layout: {
            siderBg: C.surface,
            headerBg: C.surface,
            bodyBg: C.ground,
            triggerBg: C.raised,
            headerHeight: 48,
            headerPadding: '0 16px'
        },
        Menu: {
            itemBg: 'transparent',
            subMenuItemBg: 'transparent',
            itemSelectedBg: C.raised,
            itemSelectedColor: C.orange,
            itemColor: C.text2,
            itemHoverBg: C.raised,
            horizontalItemSelectedColor: C.orange,
            activeBarHeight: 2
        },
        Card: {headerFontSize: 14, colorBgContainer: C.surface},
        // A sorted column keeps the header fill (text3 on the default sort fill was 4.4:1, under AA).
        Table: {
            headerBg: C.raised,
            headerColor: C.text3,
            rowHoverBg: C.raised,
            rowExpandedBg: C.ground,
            headerSplitColor: 'transparent',
            headerSortActiveBg: C.raised,
            headerSortHoverBg: C.border,
            bodySortBg: 'transparent'
        },
        // Switches and the pager are controls, not attention: light grey, never an orange fill.
        Switch: {colorPrimary: C.text2, colorPrimaryHover: C.text, handleBg: C.ink},
        Pagination: {colorPrimary: C.text, colorPrimaryHover: C.white, itemActiveBg: C.raised},
        Segmented: {itemSelectedBg: C.border, trackBg: C.ground, itemColor: C.text3, itemSelectedColor: C.text},
        Statistic: {titleFontSize: 12, contentFontSize: 24},
        // Messages keep Ant Design's dark showcase surface, radius, text and motion; the type icons stay within the
        // design language: orange for attention (warning), red for errors, neutral grey for info and success.
        Message: {
            colorPrimary: C.orange,
            colorSuccess: C.text2,
            colorWarning: C.orange,
            colorError: C.red,
            colorInfo: C.text2,
            colorBgElevated: '#1f1f1f',
            colorText: 'rgba(255, 255, 255, 0.85)',
            borderRadiusLG: 8,
            // The one moving part of the app: a quiet 160 ms fade with a 4 px drop (styles.css .ant-message), so a
            // message neither pops in nor draws the eye. Stacking and leaving use the same 160 ms.
            motion: true,
            motionDurationFast: '0.16s',
            motionDurationMid: '0.16s',
            motionDurationSlow: '0.16s',
            motionEaseInOut: 'ease-out'
        },
        Alert: {
            colorWarningBg: C.raised,
            colorWarningBorder: C.orange,
            colorErrorBg: C.raised,
            colorErrorBorder: C.red,
            colorInfoBg: C.raised,
            colorInfoBorder: C.line
        },
        Descriptions: {labelBg: C.raised, labelColor: C.text3},
        Badge: {textFontSize: 12},
        // Primary button: light grey with dark text. Orange is never a button fill.
        Button: {
            colorPrimary: C.text,
            colorPrimaryHover: C.white,
            colorPrimaryActive: C.text2,
            colorPrimaryBorder: C.text,
            primaryColor: C.ink,
            primaryShadow: 'none',
            colorLink: C.text,
            colorLinkHover: C.white,
            colorLinkActive: C.text2
        },
    },
};
