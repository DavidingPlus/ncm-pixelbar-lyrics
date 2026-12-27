// zserge/tray 8dd1358b92562faf7c032cf5362fa97cbc7e13e9, Windows backend only.
// Copyright (c) 2017 Serge Zaitsev. MIT, see ../licenses/tray.txt.
// Local changes: UTF-16, C++17 initialization, tooltip, menu styling, taskbar recreation and cleanup.
#ifndef TRAY_H
#define TRAY_H

struct tray_menu;

struct tray {
  const wchar_t *icon;
  const wchar_t *tip;
  struct tray_menu *menu;
};

enum class TrayRow { command, title, status, syncing, device, player, separator, exit };

struct tray_menu {
  const wchar_t *text;
  int disabled;
  int checked;

  void (*cb)(struct tray_menu *);
  void *context;

  struct tray_menu *submenu;
  TrayRow row;
};

static void tray_update(struct tray *tray);

#include <windows.h>

#include <shellapi.h>
#include "tray_style.h"

#define WM_TRAY_CALLBACK_MESSAGE (WM_USER + 1)
#define WC_TRAY_CLASS_NAME L"NcmPixelBarLyrics.Tray"
#define ID_TRAY_FIRST 1000

static WNDCLASSEX wc;
static NOTIFYICONDATA nid;
static HWND hwnd;
static HMENU hmenu = NULL;
static UINT taskbar_created;
static TrayStyle style;
static tray_menu *items;

static void _tray_rebuild_menu();

static LRESULT CALLBACK _tray_wnd_proc(HWND hwnd, UINT msg, WPARAM wparam,
                                       LPARAM lparam) {
  if (msg == taskbar_created && nid.hWnd) {
    Shell_NotifyIcon(NIM_ADD, &nid);
    return 0;
  }
  switch (msg) {
  case WM_SETTINGCHANGE:
    style.stale = true;
    break;
  case WM_MEASUREITEM: {
    auto &item = *reinterpret_cast<MEASUREITEMSTRUCT *>(lparam);
    if (item.CtlType != ODT_MENU || !item.itemData) break;
    style.measure(hwnd, item);
    return TRUE;
  }
  case WM_DRAWITEM: {
    auto &item = *reinterpret_cast<DRAWITEMSTRUCT *>(lparam);
    if (item.CtlType != ODT_MENU || !item.itemData) break;
    style.draw(item);
    return TRUE;
  }
  case WM_CLOSE:
    DestroyWindow(hwnd);
    return 0;
  case WM_DESTROY:
    PostQuitMessage(0);
    return 0;
  case WM_TRAY_CALLBACK_MESSAGE:
    if (lparam == WM_LBUTTONUP || lparam == WM_RBUTTONUP) {
      POINT p;
      GetCursorPos(&p);
      // Keep the hidden owner on the monitor where Windows will open the menu.
      SetWindowPos(hwnd, NULL, p.x, p.y, 1, 1, SWP_NOACTIVATE | SWP_NOZORDER);
      if (style.stale || style.dpi != GetDpiForWindow(hwnd)) _tray_rebuild_menu();
      SetForegroundWindow(hwnd);
      // TrackPopupMenu creates the popup HWNDs internally, including the submenu.
      HWINEVENTHOOK popup = style.font ? SetWinEventHook(EVENT_SYSTEM_MENUPOPUPSTART,
          EVENT_SYSTEM_MENUPOPUPSTART, NULL, TrayStyle::roundPopup, GetCurrentProcessId(),
          GetCurrentThreadId(), WINEVENT_OUTOFCONTEXT) : NULL;
      WORD cmd = TrackPopupMenu(hmenu, TPM_LEFTALIGN | TPM_RIGHTBUTTON |
                                           TPM_RETURNCMD | TPM_NONOTIFY,
                                p.x, p.y, 0, hwnd, NULL);
      if (popup) UnhookWinEvent(popup);
      SendMessage(hwnd, WM_COMMAND, cmd, 0);
      return 0;
    }
    break;
  case WM_COMMAND:
    if (wparam >= ID_TRAY_FIRST) {
      MENUITEMINFO item = {sizeof(MENUITEMINFO), MIIM_ID | MIIM_DATA};
      if (GetMenuItemInfo(hmenu, wparam, FALSE, &item)) {
        struct tray_menu *menu = (struct tray_menu *)item.dwItemData;
        if (menu != NULL && menu->cb != NULL) {
          menu->cb(menu);
        }
      }
      return 0;
    }
    break;
  }
  return DefWindowProc(hwnd, msg, wparam, lparam);
}

static HMENU _tray_menu(struct tray_menu *m, UINT *id) {
  HMENU hmenu = CreatePopupMenu();
  for (; m != NULL && m->text != NULL; m++, (*id)++) {
    bool separator = wcscmp(m->text, L"-") == 0;
    if (separator) m->row = TrayRow::separator;
    MENUITEMINFO item{sizeof(MENUITEMINFO)};
    item.fMask = MIIM_ID | MIIM_FTYPE | MIIM_STRING | MIIM_STATE | MIIM_DATA;
    item.fType = style.font ? MFT_OWNERDRAW : MFT_STRING;
    if (separator) item.fType |= MFT_SEPARATOR;
    if (m->submenu != NULL) {
      item.fMask |= MIIM_SUBMENU;
      item.hSubMenu = _tray_menu(m->submenu, id);
    }
    if (m->disabled) item.fState |= MFS_DISABLED;
    if (m->checked) item.fState |= MFS_CHECKED;
    item.wID = *id;
    item.dwTypeData = const_cast<wchar_t *>(separator ? L"" : m->text);
    item.dwItemData = (ULONG_PTR)m;
    InsertMenuItem(hmenu, *id, TRUE, &item);
  }
  return hmenu;
}

static int tray_init(struct tray *tray) {
  memset(&wc, 0, sizeof(wc));
  wc.cbSize = sizeof(WNDCLASSEX);
  wc.lpfnWndProc = _tray_wnd_proc;
  wc.hInstance = GetModuleHandle(NULL);
  wc.lpszClassName = WC_TRAY_CLASS_NAME;
  if (!RegisterClassEx(&wc)) {
    return -1;
  }

  taskbar_created = RegisterWindowMessage(L"TaskbarCreated");
  hwnd = CreateWindowEx(WS_EX_TOOLWINDOW, WC_TRAY_CLASS_NAME, NULL, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  if (hwnd == NULL) {
    return -1;
  }
  UpdateWindow(hwnd);

  memset(&nid, 0, sizeof(nid));
  nid.cbSize = sizeof(NOTIFYICONDATA);
  nid.hWnd = hwnd;
  nid.uID = 0;
  nid.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
  nid.uCallbackMessage = WM_TRAY_CALLBACK_MESSAGE;
  if (ExtractIconEx(tray->icon, 0, NULL, &nid.hIcon, 1) != 1 ||
      !Shell_NotifyIcon(NIM_ADD, &nid)) {
    return -1;
  }

  tray_update(tray);
  return 0;
}

static int tray_loop(int blocking) {
  MSG msg;
  if (blocking) {
    if (GetMessage(&msg, NULL, 0, 0) <= 0) return -1;
  } else {
    if (!PeekMessage(&msg, NULL, 0, 0, PM_REMOVE)) return 0;
  }
  if (msg.message == WM_QUIT) {
    return -1;
  }
  TranslateMessage(&msg);
  DispatchMessage(&msg);
  return 0;
}

static void _tray_rebuild_menu() {
  style.configure(GetDpiForWindow(hwnd));
  HMENU prevmenu = hmenu;
  UINT id = ID_TRAY_FIRST;
  hmenu = _tray_menu(items, &id);
  SendMessage(hwnd, WM_INITMENUPOPUP, (WPARAM)hmenu, 0);
  if (prevmenu != NULL) {
    DestroyMenu(prevmenu);
  }
}

static void tray_update(struct tray *tray) {
  items = tray->menu;
  _tray_rebuild_menu();
  wcsncpy_s(nid.szTip, tray->tip, _TRUNCATE);
  Shell_NotifyIcon(NIM_MODIFY, &nid);
}

static void tray_exit() {
  Shell_NotifyIcon(NIM_DELETE, &nid);
  if (nid.hIcon != 0) {
    DestroyIcon(nid.hIcon);
  }
  if (hmenu != 0) {
    DestroyMenu(hmenu);
  }
  if (style.font) DeleteObject(style.font);
  if (IsWindow(hwnd)) DestroyWindow(hwnd);
  UnregisterClass(WC_TRAY_CLASS_NAME, GetModuleHandle(NULL));
}
#endif /* TRAY_H */
