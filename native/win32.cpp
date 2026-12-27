#define UNICODE
#define NOMINMAX
#include <windows.h>
#include "tray.h"
#include "app_version.h"
#include <tlhelp32.h>
#include <node_api.h>
#include <atomic>
#include <future>
#include <mutex>
#include <string>
#include <thread>

namespace {
constexpr wchar_t title[] = L"NCM PixelBar Lyrics";
constexpr wchar_t variable[] = L"BETTERNCM_PROFILE";

enum Command { none, install, repair, uninstall, exitApp };
const wchar_t* actions[] = {L"", L"安装插件", L"修复插件", L"卸载插件"};
const wchar_t* commands[] = {L"", L"install", L"repair", L"uninstall", L"exit"};

HANDLE instance;
HANDLE player, playerWait;
std::atomic<bool> playerClosed{false};
std::thread ui;
std::atomic<int> pending{none};
std::atomic<bool> stopping{false};
bool busy;
std::wstring logFile;
std::mutex guard;
struct Status {
    std::wstring text, device, player, plugin;
    bool syncing = false;
} status;
std::wstring message, kind;

void confirm(int action) {
    std::wstring prompt = std::wstring(actions[action]) + L"？\n\nBetterNCM 1.3.3 + InfLink-rs 3.4.1 + 歌词启动插件\n";
    prompt += action == uninstall ?
        L"移除本工具安装的组件、目录联接及用户级 BETTERNCM_PROFILE，保留其他文件。" :
        L"在网易云目录添加 msimg32.dll，设置用户级 BETTERNCM_PROFILE 指向程序旁的 .state\\betterncm。"
        L"路径含中文等非 ASCII 字符时，会在 %LOCALAPPDATA% 创建目录联接。第三方插件将在播放器内运行。";
    prompt += L"\n\n请先从托盘完全退出网易云音乐。";
    if (MessageBoxW(hwnd, prompt.c_str(), title, MB_YESNO | MB_DEFBUTTON2 | MB_ICONQUESTION | MB_SETFOREGROUND) == IDYES) {
        busy = true;
        pending = action;
    }
}

void run(std::promise<bool> ready, bool installed) {
    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    wchar_t exe[32768];
    GetModuleFileNameW(nullptr, exe, _countof(exe));
    tray_menu plugins[] = {
        {actions[install], 1, 0, [](tray_menu*) { if (!busy) confirm(install); }},
        {actions[repair], 1, 0, [](tray_menu*) { if (!busy) confirm(repair); }},
        {actions[uninstall], 1, 0, [](tray_menu*) { if (!busy) confirm(uninstall); }}, {}
    };
    tray_menu menu[] = {
        {title, 1}, {L"正在检查", 1}, {L"-"}, {L"Halo PixelBar", 1}, {L"网易云音乐", 1}, {L"-"},
        {L"插件管理", 0, 0, nullptr, nullptr, plugins},
        {L"查看运行日志", 0, 0, [](tray_menu*) {
            if (reinterpret_cast<INT_PTR>(ShellExecuteW(hwnd, L"open", logFile.c_str(), nullptr, nullptr, SW_SHOW)) <= 32)
                MessageBoxW(hwnd, logFile.c_str(), L"无法打开日志", MB_ICONERROR);
        }},
        {L"关于", 0, 0, [](tray_menu*) {
            MessageBoxW(hwnd, L"NCM PixelBar Lyrics  " APP_VERSION L"\n网易云音乐 → 花再 Halo PixelBar\n\nBetterNCM 1.3.3 · InfLink-rs 3.4.1\n本地体验版，仅供个人验证。", title, MB_ICONINFORMATION);
        }},
        {L"-"}, {L"退出并恢复原屏", 0, 0, [](tray_menu*) {
            if (!busy) { busy = true; pending = exitApp; }
        }}, {}
    };
    menu[0].row = TrayRow::title;
    menu[1].row = TrayRow::status;
    menu[3].row = TrayRow::device;
    menu[4].row = TrayRow::player;
    menu[10].row = TrayRow::exit;
    if (installed) std::move(menu + 7, std::end(menu), menu + 6);
    tray icon{exe, title, menu};
    if (tray_init(&icon) != 0) { ready.set_value(false); return; }
    ready.set_value(true);
    Status current;
    std::wstring tip;
    // Apply updates only after tray_loop returns, never inside TrackPopupMenu.
    while (!stopping && tray_loop(1) == 0) {
        std::wstring body, type;
        bool changed;
        {
            std::lock_guard lock(guard);
            changed = !status.text.empty();
            if (changed) { current = std::move(status); status = {}; }
            body.swap(message);
            type.swap(kind);
        }
        if (changed) {
            tip = std::wstring(title) + L"\n" + current.text + L"\n" + current.device + L"\n" + current.player;
            icon.tip = tip.c_str();
            menu[1].row = current.syncing ? TrayRow::syncing : TrayRow::status;
            menu[1].text = current.text.c_str();
            menu[3].text = current.device.c_str();
            menu[4].text = current.player.c_str();
            plugins[0].disabled = current.plugin != L"absent";
            plugins[1].disabled = plugins[2].disabled = current.plugin != L"installed" && current.plugin != L"incomplete";
            tray_update(&icon);
        }
        if (!type.empty()) {
            busy = false;
            if (type == L"install") confirm(install);
            else MessageBoxW(hwnd, body.c_str(), title, MB_SETFOREGROUND |
                             (type == L"error" ? MB_ICONERROR : MB_ICONINFORMATION));
        }
    }
    tray_exit();
    pending = exitApp;
}

void closeTray() {
    if (!ui.joinable()) return;
    stopping = true;
    if (hwnd) {
        PostMessageW(hwnd, WM_CANCELMODE, 0, 0);
        HWND popup = GetLastActivePopup(hwnd);
        if (popup && popup != hwnd) PostMessageW(popup, WM_CLOSE, 0, 0);
        PostMessageW(hwnd, WM_NULL, 0, 0);
    }
    ui.join();
}

std::wstring arg(napi_env env, napi_callback_info info, size_t index = 0) {
    size_t count = 4, length = 0;
    napi_value args[4];
    napi_get_cb_info(env, info, &count, args, nullptr, nullptr);
    if (index >= count) return {};
    napi_get_value_string_utf16(env, args[index], nullptr, 0, &length);
    std::wstring value(length, 0);
    napi_get_value_string_utf16(env, args[index], reinterpret_cast<char16_t*>(value.data()), length + 1, &length);
    return value;
}

napi_value string(napi_env env, const wchar_t* value) {
    napi_value result;
    napi_create_string_utf16(env, reinterpret_cast<const char16_t*>(value), NAPI_AUTO_LENGTH, &result);
    return result;
}

napi_value fail(napi_env env, const char* text) {
    napi_throw_error(env, nullptr, text);
    return nullptr;
}

napi_value lockInstance(napi_env env, napi_callback_info) {
    HANDLE handle = CreateMutexW(nullptr, FALSE, L"Global\\NcmPixelBarLyrics.HaloPixelBar");
    if (!handle || GetLastError() == ERROR_ALREADY_EXISTS) {
        if (handle) CloseHandle(handle);
        return fail(env, "已有 NCM PixelBar Lyrics 正在运行，或无法取得音箱独占锁。");
    }
    instance = handle;
    return nullptr;
}

napi_value openTray(napi_env env, napi_callback_info info) {
    logFile = arg(env, info);
    std::promise<bool> ready;
    auto ok = ready.get_future();
    ui = std::thread(run, std::move(ready), arg(env, info, 1) == L"installed");
    if (!ok.get()) return fail(env, "无法创建托盘窗口");
    return nullptr;
}

napi_value update(napi_env env, napi_callback_info info) {
    Status s{arg(env, info), arg(env, info, 1), arg(env, info, 2), arg(env, info, 3)};
    napi_value args[5];
    size_t count = _countof(args);
    napi_get_cb_info(env, info, &count, args, nullptr, nullptr);
    if (count == 5) napi_get_value_bool(env, args[4], &s.syncing);
    { std::lock_guard lock(guard); status = std::move(s); }
    PostMessageW(hwnd, WM_NULL, 0, 0);
    return nullptr;
}

napi_value notify(napi_env env, napi_callback_info info) {
    auto body = arg(env, info), type = arg(env, info, 1);
    if (!ui.joinable()) {
        MessageBoxW(nullptr, body.c_str(), title, MB_ICONERROR | MB_SETFOREGROUND);
        return nullptr;
    }
    { std::lock_guard lock(guard); message = body; kind = type; }
    PostMessageW(hwnd, WM_NULL, 0, 0);
    return nullptr;
}

napi_value regRead(napi_env env, napi_callback_info info) {
    auto hive = arg(env, info);
    wchar_t data[32768]{};
    DWORD size = sizeof(data);
    auto error = RegGetValueW(hive == L"HKLM" ? HKEY_LOCAL_MACHINE : HKEY_CURRENT_USER,
        hive.empty() ? L"Environment" : L"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\cloudmusic.exe",
        hive.empty() ? variable : nullptr, RRF_RT_REG_SZ, nullptr, data, &size);
    if (error != ERROR_SUCCESS && error != ERROR_FILE_NOT_FOUND && error != ERROR_PATH_NOT_FOUND)
        return fail(env, "无法读取网易云安装位置或用户插件路径");
    return string(env, data);
}

napi_value setProfile(napi_env env, napi_callback_info info) {
    auto value = arg(env, info);
    auto error = value.empty() ? RegDeleteKeyValueW(HKEY_CURRENT_USER, L"Environment", variable)
        : RegSetKeyValueW(HKEY_CURRENT_USER, L"Environment", variable, REG_SZ, value.c_str(),
                          static_cast<DWORD>((value.size() + 1) * sizeof(wchar_t)));
    if (error != ERROR_SUCCESS) return fail(env, "用户插件目录设置失败");
    return nullptr;
}

napi_value broadcast(napi_env env, napi_callback_info) {
    DWORD_PTR result;
    if (!SendMessageTimeoutW(HWND_BROADCAST, WM_SETTINGCHANGE, 0, reinterpret_cast<LPARAM>(L"Environment"),
                             SMTO_ABORTIFHUNG, 1000, &result))
        return fail(env, "已修改用户环境，但部分窗口未确认刷新。请重新登录后再打开网易云。");
    return nullptr;
}

bool imageMatches(HANDLE process, const std::wstring& expected) {
    wchar_t path[32768];
    DWORD size = _countof(path);
    if (!QueryFullProcessImageNameW(process, 0, path, &size)) return false;
    if (!_wcsicmp(path, expected.c_str())) return true;
    // Explorer may have launched the client through Scoop's "current" junction.
    HANDLE file = CreateFileW(path, FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                              nullptr, OPEN_EXISTING, 0, nullptr);
    if (file == INVALID_HANDLE_VALUE) return false;
    size = GetFinalPathNameByHandleW(file, path, _countof(path), FILE_NAME_NORMALIZED);
    CloseHandle(file);
    return size > 4 && size < _countof(path) && !_wcsicmp(path + 4, expected.c_str());
}

napi_value stopTray(napi_env env, napi_callback_info info) {
    HWND tray = FindWindowW(WC_TRAY_CLASS_NAME, nullptr);
    DWORD pid{};
    if (!tray || !GetWindowThreadProcessId(tray, &pid)) return nullptr;
    HANDLE process = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!process) return fail(env, "无法检查正在运行的歌词工具");
    bool ok = imageMatches(process, arg(env, info));
    if (ok) {
        PostMessageW(tray, WM_CANCELMODE, 0, 0);
        PostMessageW(tray, WM_CLOSE, 0, 0);
        ok = WaitForSingleObject(process, 10000) == WAIT_OBJECT_0;
    }
    CloseHandle(process);
    return ok ? nullptr : fail(env, "请先从托盘退出正在运行的歌词工具");
}

void CALLBACK onPlayerExit(void*, BOOLEAN) { playerClosed = true; }

napi_value watchPlayer(napi_env env, napi_callback_info info) {
    if (player) return fail(env, "已绑定网易云进程");
    // The main window survives minimization and tray hiding. Wait on its process, not the HWND.
    HWND main = FindWindowW(L"OrpheusBrowserHost", nullptr);
    DWORD pid{};
    if (!main || !GetWindowThreadProcessId(main, &pid)) return string(env, L"");
    HANDLE h = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!h) return string(env, L"");
    if (!imageMatches(h, arg(env, info))) {
        CloseHandle(h);
        return string(env, L"");
    }
    player = h;
    FILETIME created, ended, kernel, user;
    if (!GetProcessTimes(h, &created, &ended, &kernel, &user) ||
        !RegisterWaitForSingleObject(&playerWait, h, onPlayerExit, nullptr, INFINITE, WT_EXECUTEONLYONCE))
        return fail(env, "无法等待网易云进程退出");
    auto time = (ULONGLONG(created.dwHighDateTime) << 32) | created.dwLowDateTime;
    return string(env, (std::to_wstring(pid) + L"-" + std::to_wstring(time)).c_str());
}

napi_value ensureStopped(napi_env env, napi_callback_info) {
    HANDLE list = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (list == INVALID_HANDLE_VALUE) return fail(env, "无法检查网易云进程");
    PROCESSENTRY32W p{sizeof(p)};
    for (BOOL ok = Process32FirstW(list, &p); ok; ok = Process32NextW(list, &p)) {
        if (!_wcsicmp(p.szExeFile, L"cloudmusic.exe")) {
            CloseHandle(list);
            return fail(env, "请先从系统托盘完全退出网易云音乐，再重试。");
        }
    }
    auto error = GetLastError();
    CloseHandle(list);
    if (error != ERROR_NO_MORE_FILES) return fail(env, "无法检查网易云进程");
    return nullptr;
}
}

bool bindWindows(napi_env env, napi_value fn) {
    auto poll = [](napi_env env, napi_callback_info) {
        return string(env, playerClosed ? L"closed" : commands[pending.exchange(none)]);
    };
    auto close = [](napi_env, napi_callback_info) -> napi_value { closeTray(); return nullptr; };
    napi_property_descriptor methods[] = {
        {"lock", nullptr, lockInstance}, {"openTray", nullptr, openTray}, {"update", nullptr, update},
        {"command", nullptr, poll}, {"notify", nullptr, notify}, {"closeTray", nullptr, close},
        {"regRead", nullptr, regRead}, {"setProfile", nullptr, setProfile}, {"broadcast", nullptr, broadcast},
        {"ensureStopped", nullptr, ensureStopped}, {"watchPlayer", nullptr, watchPlayer},
        {"stopTray", nullptr, stopTray}
    };
    return napi_define_properties(env, fn, _countof(methods), methods) == napi_ok &&
        napi_add_env_cleanup_hook(env, [](void*) {
            closeTray();
            if (playerWait) UnregisterWaitEx(playerWait, INVALID_HANDLE_VALUE);
            if (player) CloseHandle(player);
            if (instance) CloseHandle(instance);
        }, nullptr) == napi_ok;
}
