#pragma once
#include <algorithm>
#include <dwmapi.h>

struct TrayStyle {
    UINT dpi = 0;
    bool stale = false;
    HFONT font = nullptr;

    int px(int dip) const { return MulDiv(dip, dpi, 96); }

    static void CALLBACK roundPopup(HWINEVENTHOOK, DWORD, HWND popup, LONG, LONG, DWORD, DWORD) {
        DWM_WINDOW_CORNER_PREFERENCE corners = DWMWCP_ROUND;
        DwmSetWindowAttribute(popup, DWMWA_WINDOW_CORNER_PREFERENCE, &corners, sizeof(corners));
    }

    void configure(UINT target) {
        if (!stale && dpi == target) return;
        stale = false;
        dpi = target;
        if (font) DeleteObject(font);
        font = nullptr;
        HIGHCONTRASTW contrast{sizeof(contrast)};
        NONCLIENTMETRICSW metrics{sizeof(metrics)};
        if (!SystemParametersInfoW(SPI_GETHIGHCONTRAST, sizeof(contrast), &contrast, 0) ||
            (contrast.dwFlags & HCF_HIGHCONTRASTON) ||
            !SystemParametersInfoForDpi(SPI_GETNONCLIENTMETRICS, sizeof(metrics), &metrics, 0, dpi))
            return;
        font = CreateFontIndirectW(&metrics.lfMenuFont);
    }

    void measure(HWND owner, MEASUREITEMSTRUCT &item) const {
        auto &entry = *reinterpret_cast<const tray_menu *>(item.itemData);
        if (entry.row == TrayRow::separator) {
            item.itemWidth = 0;
            item.itemHeight = px(8);
            return;
        }
        HDC dc = GetDC(owner);
        HGDIOBJ old = SelectObject(dc, font);
        SIZE text{};
        GetTextExtentPoint32W(dc, entry.text, lstrlenW(entry.text), &text);
        SelectObject(dc, old);
        ReleaseDC(owner, dc);
        bool status = entry.row == TrayRow::status || entry.row == TrayRow::syncing;
        item.itemWidth = text.cx + px(status ? 44 : 28);
        if (entry.row == TrayRow::title) item.itemWidth = std::max<UINT>(item.itemWidth, px(209));
        int height = entry.row == TrayRow::title || entry.row == TrayRow::exit ? 26 : 22;
        item.itemHeight = std::max<LONG>(text.cy + px(5), px(height));
    }

    void draw(const DRAWITEMSTRUCT &item) const {
        auto &entry = *reinterpret_cast<const tray_menu *>(item.itemData);
        HDC dc = item.hDC;
        int saved = SaveDC(dc);
        RECT r = item.rcItem;
        SelectObject(dc, font);
        SetBkMode(dc, TRANSPARENT);
        SetDCBrushColor(dc, RGB(243, 243, 243));
        FillRect(dc, &r, static_cast<HBRUSH>(GetStockObject(DC_BRUSH)));
        if (entry.row == TrayRow::separator) {
            InflateRect(&r, -px(6), 0);
            r.top = (r.top + r.bottom) / 2;
            r.bottom = r.top + 1;
            SetDCBrushColor(dc, RGB(212, 212, 212));
            FillRect(dc, &r, static_cast<HBRUSH>(GetStockObject(DC_BRUSH)));
            RestoreDC(dc, saved);
            return;
        }
        if (!entry.disabled && (item.itemState & ODS_SELECTED)) {
            SelectObject(dc, GetStockObject(NULL_PEN));
            SelectObject(dc, GetStockObject(DC_BRUSH));
            SetDCBrushColor(dc, RGB(226, 226, 226));
            RoundRect(dc, r.left + px(2), r.top + 1, r.right - px(2), r.bottom - 1, px(7), px(7));
        }

        r.left += px(14);
        if (entry.row == TrayRow::device) r.top += px(3);
        if (entry.row == TrayRow::player) r.bottom -= px(3);
        if (entry.row == TrayRow::status || entry.row == TrayRow::syncing) {
            r.bottom -= px(3);
            int x = r.left + px(5), y = (r.top + r.bottom) / 2, radius = px(5);
            bool active = entry.row == TrayRow::syncing;
            SelectObject(dc, GetStockObject(NULL_BRUSH));
            SelectObject(dc, GetStockObject(DC_PEN));
            SetDCPenColor(dc, active ? RGB(0, 126, 60) : RGB(93, 93, 93));
            Ellipse(dc, x - radius, y - radius, x + radius + 1, y + radius + 1);
            if (active) {
                POINT tick[] = {{x - px(2), y}, {x - 1, y + px(2)}, {x + px(3), y - px(2)}};
                Polyline(dc, tick, 3);
            }
            r.left += px(15);
        }
        SetTextColor(dc, entry.disabled ? RGB(93, 93, 93) : RGB(13, 13, 13));
        DrawTextW(dc, entry.text, -1, &r, DT_SINGLELINE | DT_VCENTER | DT_NOPREFIX);
        RestoreDC(dc, saved);
    }
};
